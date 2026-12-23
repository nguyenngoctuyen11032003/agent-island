import type { Activity } from "../../core/activity";
import type { Settings } from "../settings";

export type ModuleStatus = "off" | "running" | "error";

export interface ModuleContext {
  settings(): Settings;
  /** Thêm/cập nhật một hoạt động (theo key). */
  emit(a: Omit<Activity, "moduleId" | "createdAt"> & { createdAt?: number }): void;
  remove(key: string): void;
  /** Dữ liệu riêng của module cho tab bung. */
  setData(data: unknown): void;
  /** Module yêu cầu bật/tắt Không làm phiền (ví dụ đang họp, đang tập trung). */
  setDnd(on: boolean): void;
  /** Phát âm báo (renderer kiểm tra cài đặt). */
  chime(kind: "waiting" | "done"): void;
  /** Cho island biết khi nào cần đọc nhanh hơn (đang bung). */
  isExpanded(): boolean;
  log(msg: string): void;
}

export interface MainModule {
  id: string;
  /** Quyền hệ điều hành cần có (hiển thị ở trang "Dữ liệu của bạn"). */
  requiredPermissions: string[];
  start(ctx: ModuleContext): Promise<void> | void;
  stop(): Promise<void> | void;
}

interface Entry { mod: MainModule; status: ModuleStatus; error?: string; busyMs: number; since: number; /** Tự chạy lại sau lỗi: số lần đã thử, hẹn giờ đang chờ, lúc chạy gần nhất. */ /** Lần chạy hiện tại; ctx của lần chạy cũ thành vô tác dụng. */ run?: number; retries?: number; retryTimer?: NodeJS.Timeout; startedAt?: number; /** Chuỗi thao tác start/stop của riêng module này: không bao giờ chạy chồng nhau. */ op: Promise<void> }

/** Trần số hoạt động sống của mọi module (B5): quá trần thì bỏ mục ưu tiên thấp, cũ nhất; không bao giờ bỏ mức 4 hay mục vừa phát. */
export const MAX_ACTIVITIES = 100;

/** Module đang chạy mà hỏng: chạy lại sau các khoảng này rồi thôi (chờ người dùng bật lại hoặc đổi cài đặt). Chạy yên đủ RETRY_RESET_MS thì đếm lại từ đầu. */
const RETRY_MS = [2_000, 10_000, 30_000, 120_000, 600_000];
const RETRY_RESET_MS = 600_000;

/** Chạy từng module trong try/catch riêng: một module hỏng không kéo sập module khác. */
export class ModuleHost {
  private entries = new Map<string, Entry>();
  private activities = new Map<string, Activity>();
  private data = new Map<string, unknown>();
  private dnd = new Set<string>();
  private dndListeners = new Set<() => void>();
  private syncQueue: Promise<void> = Promise.resolve();
  onChange: () => void = () => {};
  chimeFn: (k: "waiting" | "done") => void = () => {};
  expanded = false;

  constructor(private getSettings: () => Settings, private logFn: (m: string) => void = () => {}) {}

  register(mod: MainModule) { this.entries.set(mod.id, { mod, status: "off", busyMs: 0, since: Date.now(), op: Promise.resolve() }); }

  private serial<T>(e: Entry, fn: () => Promise<T>): Promise<T> {
    const r = e.op.then(fn, fn);
    e.op = r.then(() => undefined, () => undefined);
    return r;
  }

  /** Bỏ hoạt động không giữ lại đã quá hạn (trọng tài cũng đã lọc chúng) và giữ trần MAX_ACTIVITIES. `keep` = khóa vừa phát, không bị bỏ. */
  private prune(now: number, keep?: string) {
    for (const [k, a] of this.activities) if (!a.persistent && a.expiresAt !== undefined && a.expiresAt <= now) this.activities.delete(k);
    let over = this.activities.size - MAX_ACTIVITIES;
    if (over <= 0) return;
    const victims = [...this.activities.entries()].filter(([k, a]) => k !== keep && a.priority < 4)
      .sort(([, a], [, b]) => a.priority - b.priority || Number(!!a.persistent) - Number(!!b.persistent) || a.createdAt - b.createdAt);
    for (const [k] of victims) { if (over-- <= 0) break; this.activities.delete(k); }
    if (this.activities.size > MAX_ACTIVITIES) this.logFn(`[host] ${this.activities.size} hoạt động mức 4/vừa phát vượt trần ${MAX_ACTIVITIES}`);
  }

  /**
   * Ngữ cảnh của MỘT lần chạy. Module đã dừng/hỏng mà còn việc bất đồng bộ dở (lệnh hệ thống chưa trả lời) thì kết quả về muộn bị bỏ:
   * không để lại thẻ, dữ liệu hay Không làm phiền của một tính năng đã tắt.
   */
  private ctx(id: string, e: Entry): ModuleContext {
    const run = e.run = (e.run ?? 0) + 1;
    const live = () => e.run === run;
    return {
      settings: this.getSettings,
      emit: (a) => {
        if (!live()) return;
        const prev = this.activities.get(`${id}|${a.key}`);
        this.activities.set(`${id}|${a.key}`, { ...a, moduleId: id, createdAt: a.createdAt ?? prev?.createdAt ?? Date.now() });
        this.prune(Date.now(), `${id}|${a.key}`);
        this.onChange();
      },
      remove: (key) => { if (this.activities.delete(`${id}|${key}`)) this.onChange(); },
      setData: (d) => { if (!live()) return; this.data.set(id, d); this.onChange(); },
      setDnd: (on) => { if (on && !live()) return; const had = this.dnd.has(id); if (on) this.dnd.add(id); else this.dnd.delete(id); if (had !== on) { this.fireDnd(); this.onChange(); } },
      chime: (k) => { if (live()) this.chimeFn(k); },
      isExpanded: () => this.expanded,
      log: (m) => this.logFn(`[${id}] ${m}`),
    };
  }

  /** Tuần tự theo từng module: gọi lặp/chồng (bật-tắt-bật nhanh, sync chồng) không bao giờ start hai lần hay start trong lúc đang stop. */
  startModule(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e) return Promise.resolve();
    return this.serial(e, async () => {
      if (e.status === "running") return;
      clearTimeout(e.retryTimer); e.retryTimer = undefined;
      try {
        await e.mod.start(this.ctx(id, e));
        e.status = "running"; e.error = undefined; e.startedAt = Date.now();
      } catch (err) {
        // Hỏng ngay lúc khởi động (tệp đang bị giữ, phần mềm diệt virus chặn spawn): cũng chạy lại có giãn cách, không nằm chết tới lần đổi cài đặt sau.
        this.fail(id, err);
        this.scheduleRetry(id, e);
      }
      this.onChange();
    });
  }

  stopModule(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e) return Promise.resolve();
    clearTimeout(e.retryTimer); e.retryTimer = undefined; e.retries = 0;
    return this.serial(e, async () => {
      clearTimeout(e.retryTimer); e.retryTimer = undefined;
      try { await e.mod.stop(); } catch { /* đang tắt */ }
      e.status = "off"; e.run = (e.run ?? 0) + 1;
      for (const k of [...this.activities.keys()]) if (k.startsWith(id + "|")) this.activities.delete(k);
      this.data.delete(id);
      if (this.dnd.delete(id)) this.fireDnd();
      this.onChange();
    });
  }

  /**
   * Module báo lỗi nặng: dừng, bỏ dữ liệu cũ (nút trên thẻ cũ không còn tác dụng), ghi log, các module khác vẫn chạy.
   * `retry`: lỗi lúc đang chạy (tiến trình phụ chết, một nhịp hỏng) thì tự chạy lại, lùi dần theo RETRY_MS.
   */
  fail(id: string, err: unknown, retry = false) {
    const e = this.entries.get(id);
    if (!e) return;
    const wasRunning = e.status === "running";
    e.status = "error";
    e.error = (err as Error)?.message ?? String(err);
    this.logFn(`[${id}] LỖI: ${e.error}`);
    try { void Promise.resolve(e.mod.stop()).catch(() => { /* đang hỏng sẵn */ }); } catch { /* bỏ qua */ }
    e.run = (e.run ?? 0) + 1;
    for (const k of [...this.activities.keys()]) if (k.startsWith(id + "|")) this.activities.delete(k);
    this.data.delete(id);
    if (this.dnd.delete(id)) this.fireDnd();
    if (retry && wasRunning) this.scheduleRetry(id, e);
    this.onChange();
  }

  private scheduleRetry(id: string, e: Entry) {
    if (e.startedAt !== undefined && Date.now() - e.startedAt >= RETRY_RESET_MS) e.retries = 0;
    e.startedAt = undefined; // chỉ tính cho lần chạy vừa rồi: lần khởi động hỏng kế tiếp không được đếm lại từ đầu
    const wait = RETRY_MS[e.retries ?? 0];
    if (wait === undefined) { this.logFn(`[${id}] đã thử chạy lại ${RETRY_MS.length} lần, dừng hẳn`); return; }
    e.retries = (e.retries ?? 0) + 1;
    clearTimeout(e.retryTimer);
    e.retryTimer = setTimeout(() => { e.retryTimer = undefined; if (e.status === "error") void this.startModule(id); }, wait);
    e.retryTimer.unref?.();
  }

  /** Bọc callback của module để bắt lỗi và đo thời gian chạy. */
  guard<T extends unknown[]>(id: string, fn: (...a: T) => void | Promise<void>) {
    return (...args: T) => {
      const t0 = performance.now();
      const done = () => { const e = this.entries.get(id); if (e) e.busyMs += performance.now() - t0; };
      try {
        const r = fn(...args);
        if (r && typeof (r as Promise<void>).then === "function") (r as Promise<void>).then(done, (err) => { done(); this.fail(id, err, true); });
        else done();
      } catch (err) { done(); this.fail(id, err, true); }
    };
  }

  /** Hàng đợi: mỗi lần sync chạy sau lần trước xong (trước đây hai sync chồng nhau có thể start một module hai lần → tiến trình/interval mồ côi). */
  sync(enabled: Record<string, boolean>): Promise<void> {
    const r = this.syncQueue.then(() => this.doSync(enabled));
    this.syncQueue = r.then(() => undefined, () => undefined);
    return r;
  }
  private async doSync(enabled: Record<string, boolean>) {
    for (const [id, e] of this.entries) {
      const want = enabled[id] !== false;
      if (want && e.status !== "running") { if (e.status === "error") e.status = "off"; await this.startModule(id); }
      if (!want && e.status !== "off") await this.stopModule(id);
    }
  }

  async stopAll() { for (const id of this.entries.keys()) await this.stopModule(id); }

  allActivities(): Activity[] { this.prune(Date.now()); return [...this.activities.values()]; }
  dataOf(id: string) { return this.data.get(id); }
  dataAll(): Record<string, unknown> { return Object.fromEntries(this.data); }
  dndRequested(): boolean { return this.dnd.size > 0; }
  /** Mic/camera đang được dùng (module calls giữ DND đúng lúc đó): tự bật làm mờ. Pomodoro/lịch chỉ là "đừng làm phiền", không làm mờ. */
  privacyRequested(): boolean { return this.dnd.has("calls"); }
  /** Nghe thay đổi bộ giữ DND của module (thay cho việc hỏi lại theo chu kỳ, A8-06). Trả hàm gỡ. */
  onDndChange(fn: () => void): () => void { this.dndListeners.add(fn); return () => { this.dndListeners.delete(fn); }; }
  private fireDnd() { for (const f of [...this.dndListeners]) { try { f(); } catch { /* người nghe lỗi không được làm hỏng module khác */ } } }
  /** Các module đang giữ DND (để trọng tài không ẩn chính chúng). */
  dndOwners(): string[] { return [...this.dnd]; }
  status(): Record<string, { status: ModuleStatus; error?: string; busyMsPerMin: number; permissions: string[] }> {
    const mins = (id: string) => Math.max(1 / 60, (Date.now() - (this.entries.get(id)?.since ?? Date.now())) / 60000);
    // Module ngầm của onboarding ("onb-*": nút "Thử ngay") không phải tính năng của người dùng: không liệt kê.
    return Object.fromEntries([...this.entries].filter(([id]) => !id.startsWith("onb-")).map(([id, e]) => [id, { status: e.status, error: e.error, busyMsPerMin: Math.round(e.busyMs / mins(id)), permissions: e.mod.requiredPermissions }]));
  }
}

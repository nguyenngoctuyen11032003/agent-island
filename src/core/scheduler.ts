/**
 * Bộ lập lịch thống nhất (thuần: đồng hồ và hàm hẹn giờ được tiêm qua `Clock`, không đụng timer thật, đĩa hay mạng).
 * Mục tiêu: thay các setInterval rải rác bằng MỘT bộ hẹn duy nhất ở mỗi thời điểm, để
 *   - gộp nhiều tác vụ gần nhịp vào một lần đánh thức CPU (coalescing, mặc định ±250 ms);
 *   - tiết kiệm pin (eco: nhân chu kỳ), dừng hẳn khi màn hình tắt/khóa/ngủ (paused);
 *   - đúng giờ sau khi máy dậy / sau khi đổi giờ hệ thống (onResume / onTimeChange);
 *   - một tác vụ hỏng không kéo theo tác vụ khác, không chạy chồng, hủy được giữa chừng;
 *   - có số liệu (đánh thức, số lần chạy, thời gian bận) để nối vào chỉ số `busyMsPerMin`.
 *
 * Quy ước thời gian: `clock.now()` là giờ thực (epoch ms). Lịch của tác vụ lưu theo giờ thực; bộ hẹn thật của hệ điều hành
 * là đơn điệu nên khi giờ hệ thống nhảy, nơi gọi báo `onTimeChange()` (hoặc bộ lập lịch tự phát hiện giờ lùi ở lần thức kế tiếp).
 * Mỗi lần thức tối đa ngủ `maxSleepMs` để lưới an toàn này luôn hoạt động.
 *
 * Trạng thái: THUẦN, ĐÃ TEST; CHƯA NỐI VÀO APP (xem NOTES/island-state.md).
 */

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Đồng hồ thật (Date.now + setTimeout, timer không giữ tiến trình sống). Chỉ chạm timer thật khi được gọi. */
export function createSystemClock(): Clock {
  return {
    now: () => Date.now(),
    setTimeout: (fn, ms) => { const h = setTimeout(fn, ms); (h as { unref?: () => void }).unref?.(); return h; },
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
}

/**
 * Đồng hồ giả cho test: `advance` chạy bộ hẹn theo thứ tự; `jump` đổi giờ hệ thống mà KHÔNG đụng bộ hẹn đơn điệu
 * (giống WM_TIMECHANGE / máy ngủ rồi dậy); `burn` tiêu thời gian như CPU bận (không chạy bộ hẹn).
 */
export class FakeClock implements Clock {
  private mono = 0;
  private offset: number;
  private seq = 0;
  private timers = new Map<number, { at: number; fn: () => void }>();
  constructor(startWall = 0) { this.offset = startWall; }
  now(): number { return this.mono + this.offset; }
  setTimeout(fn: () => void, ms: number): number {
    const id = ++this.seq;
    this.timers.set(id, { at: this.mono + Math.max(0, ms), fn });
    return id;
  }
  clearTimeout(handle: unknown): void { this.timers.delete(handle as number); }
  get pending(): number { return this.timers.size; }
  advance(ms: number): void {
    const target = this.mono + ms;
    for (;;) {
      let best: { id: number; at: number; fn: () => void } | undefined;
      for (const [id, t] of this.timers) if (t.at <= target && (!best || t.at < best.at || (t.at === best.at && id < best.id))) best = { id, ...t };
      if (!best) break;
      this.timers.delete(best.id);
      this.mono = Math.max(this.mono, best.at);
      best.fn();
    }
    this.mono = Math.max(this.mono, target);
  }
  burn(ms: number): void { this.mono += ms; }
  jump(deltaMs: number): void { this.offset += deltaMs; }
}

export type RunWhen = "always" | "visible" | "expanded" | "ac-power";
export type SchedulerMode = "normal" | "eco" | "paused";
export interface SchedulerContext { visible: boolean; expanded: boolean; onBattery: boolean }

export interface TaskContext {
  id: string;
  now: number;
  /** true: lần chạy bù sau khi máy dậy (onResume). */
  catchUp: boolean;
  /** Với chạy bù: đã trễ bao lâu so với hạn (ms); thường thì 0. */
  missedMs: number;
  /** Bị abort khi tác vụ bị hủy / thay thế lúc đang chạy. */
  signal: AbortSignal;
}
export type TaskFn = (ctx: TaskContext) => void | Promise<void>;

export interface EveryOptions {
  intervalMs: number;
  /** Khoảng cách tối thiểu giữa hai lần chạy (chặn việc gộp nhịp kéo sớm). Mặc định: intervalMs − coalesceMs. */
  minIntervalMs?: number;
  /** Tỉ lệ nhiễu ngẫu nhiên ±jitter của mỗi chu kỳ (0..1), để tránh các máy/tác vụ đồng pha. */
  jitter?: number;
  group?: string;
  runWhen?: RunWhen;
  /** Chạy bù một lần sau khi máy dậy nếu đã lỡ hạn (mặc định true). false: chỉ đặt lại pha. */
  catchUp?: boolean;
  /** Hệ số giãn khi eco cho riêng tác vụ này (1 = không giãn). Mặc định: hệ số chung. */
  ecoFactor?: number;
  /** false: không được kéo sớm để gộp nhịp (tác vụ nhịp ngắn, nhạy độ trễ như dò con trỏ 120 ms). Mặc định true. */
  coalesce?: boolean;
  /** Độ trễ lần chạy đầu (mặc định = intervalMs; 0 = chạy ở lượt kế tiếp, không chạy đồng bộ trong every()). */
  initialDelayMs?: number;
}
export interface OnceOptions {
  /** Trễ tương đối (mặc định 0). Khi giờ hệ thống lùi, hạn không bao giờ xa hơn delayMs kể từ giờ mới. */
  delayMs?: number;
  /** Mốc giờ thực tuyệt đối (epoch ms); ưu tiên hơn delayMs. */
  at?: number;
  group?: string;
  runWhen?: RunWhen;
  /** Quá hạn lúc máy ngủ thì chạy bù (mặc định true); false thì bỏ. */
  catchUp?: boolean;
}

export interface SchedulerOptions {
  /** Cửa sổ gộp nhịp (mặc định 250 ms). 0 = tắt. */
  coalesceMs?: number;
  /** Hệ số eco chung (mặc định 3, như ECO_FACTOR của core/power). */
  ecoFactor?: number;
  /** Ngủ tối đa mỗi lần (mặc định 5 phút): lưới an toàn để phát hiện giờ hệ thống lùi mà không được báo. */
  maxSleepMs?: number;
  /** Trần hệ số backoff khi lỗi liên tiếp (mặc định 16). */
  maxBackoffFactor?: number;
  /** Nguồn ngẫu nhiên cho jitter (mặc định Math.random). */
  random?: () => number;
  onError?: (id: string, error: unknown) => void;
}

export interface TaskStats {
  runs: number;
  errors: number;
  skipped: number;
  consecutiveErrors: number;
  busyMs: number;
  lastRunAt?: number;
  lastError?: string;
}
export interface SchedulerStats {
  /** Số lần bộ hẹn của bộ lập lịch kích hoạt (mỗi lần = một lần đánh thức CPU). */
  wakeups: number;
  /** Trong đó số lần thức dậy mà không có tác vụ nào chạy (do trần maxSleepMs, hoặc bị chặn minInterval). */
  idleWakeups: number;
  resumes: number;
  timeChanges: number;
  busyMs: number;
  uptimeMs: number;
  /** busyMs / số phút từ lúc tạo (hoặc resetStats): nối vào chỉ số busyMsPerMin. */
  busyMsPerMin: number;
  tasks: Record<string, TaskStats>;
}

interface Task {
  id: string;
  kind: "every" | "once";
  fn: TaskFn;
  group?: string;
  runWhen: RunWhen;
  catchUp: boolean;
  intervalMs: number;
  minIntervalMs: number;
  jitter: number;
  ecoFactor?: number;
  coalesce: boolean;
  /** once theo delay: dùng để kẹp hạn khi giờ lùi. */
  delayMs?: number;
  nextAt: number;
  lastRunAt?: number;
  running: boolean;
  consecutive: number;
  pendingCatchUp: boolean;
  missedMs: number;
  force: boolean;
  abort: AbortController;
  seq: number;
}

/** Giờ lùi quá ngưỡng này (giữa hai lần quan sát) mới coi là đổi giờ hệ thống. */
const BACKWARD_TOLERANCE_MS = 1000;

export class Scheduler {
  private readonly coalesceMs: number;
  private readonly ecoFactor: number;
  private readonly maxSleepMs: number;
  private readonly maxBackoff: number;
  private readonly random: () => number;
  private readonly onError?: (id: string, error: unknown) => void;
  private readonly tasks = new Map<string, Task>();
  private readonly taskStats = new Map<string, TaskStats>();
  private mode: SchedulerMode = "normal";
  private ctx: SchedulerContext = { visible: true, expanded: false, onBattery: false };
  private handle: unknown = undefined;
  private seq = 0;
  private inWake = false;
  private lastSeen: number;
  private startedAt: number;
  private counters = { wakeups: 0, idleWakeups: 0, resumes: 0, timeChanges: 0, busyMs: 0 };

  constructor(private readonly clock: Clock, opts: SchedulerOptions = {}) {
    this.coalesceMs = Math.max(0, opts.coalesceMs ?? 250);
    this.ecoFactor = Math.max(1, opts.ecoFactor ?? 3);
    this.maxSleepMs = Math.max(1, opts.maxSleepMs ?? 300_000);
    this.maxBackoff = Math.max(1, opts.maxBackoffFactor ?? 16);
    this.random = opts.random ?? Math.random;
    this.onError = opts.onError;
    this.startedAt = this.lastSeen = clock.now();
  }

  // ---- đăng ký ----

  /** Đăng ký tác vụ lặp. Cùng id thì thay thế tác vụ cũ (abort lượt đang chạy của nó). */
  every(id: string, fn: TaskFn, o: EveryOptions): void {
    if (!Number.isFinite(o.intervalMs) || o.intervalMs <= 0) throw new RangeError(`intervalMs không hợp lệ: ${o.intervalMs}`);
    const now = this.clock.now();
    const t = this.newTask(id, "every", fn, o);
    t.intervalMs = o.intervalMs;
    t.coalesce = o.coalesce !== false;
    t.minIntervalMs = Math.max(0, o.minIntervalMs ?? (t.coalesce ? o.intervalMs - this.coalesceMs : o.intervalMs));
    t.jitter = Math.min(1, Math.max(0, o.jitter ?? 0));
    t.ecoFactor = o.ecoFactor !== undefined ? Math.max(1, o.ecoFactor) : undefined;
    t.nextAt = now + Math.max(0, o.initialDelayMs ?? o.intervalMs);
    this.install(t);
  }

  /** Đăng ký tác vụ chạy một lần (theo delayMs hoặc mốc tuyệt đối at). */
  once(id: string, fn: TaskFn, o: OnceOptions = {}): void {
    const now = this.clock.now();
    const t = this.newTask(id, "once", fn, o);
    t.intervalMs = 0; t.minIntervalMs = 0; t.jitter = 0;
    if (o.at !== undefined) t.nextAt = o.at;
    else { t.delayMs = Math.max(0, o.delayMs ?? 0); t.nextAt = now + t.delayMs; }
    this.install(t);
  }

  cancel(id: string): boolean {
    const t = this.tasks.get(id);
    if (!t) return false;
    this.tasks.delete(id);
    t.abort.abort();
    this.rearm();
    return true;
  }

  cancelGroup(group: string): number {
    let n = 0;
    for (const t of [...this.tasks.values()]) if (t.group === group) { this.tasks.delete(t.id); t.abort.abort(); n++; }
    if (n) this.rearm();
    return n;
  }

  has(id: string): boolean { return this.tasks.has(id); }
  list(): string[] { return [...this.tasks.keys()]; }

  /** Cho chạy tác vụ ở lượt thức kế tiếp (không chạy đồng bộ), bỏ qua minInterval một lần. */
  runNow(id: string): boolean {
    const t = this.tasks.get(id);
    if (!t) return false;
    t.nextAt = this.clock.now(); t.force = true;
    this.rearm();
    return true;
  }

  /** Dừng mọi tác vụ và bộ hẹn (khi thoát app). */
  dispose(): void {
    for (const t of this.tasks.values()) t.abort.abort();
    this.tasks.clear();
    this.clearHandle();
  }

  // ---- chế độ, ngữ cảnh, sự kiện hệ thống ----

  /** normal / eco (nhân chu kỳ) / paused (màn hình tắt, khóa, ngủ: không còn bộ hẹn nào). Rời paused KHÔNG tự chạy bù: gọi onResume(). */
  setMode(mode: SchedulerMode): void {
    if (mode === this.mode) return;
    const prev = this.mode;
    this.mode = mode;
    if (mode === "paused") { this.clearHandle(); return; }
    if (prev !== "paused") {
      // eco ↔ normal: tính lại hạn kế tiếp từ lần chạy gần nhất theo chu kỳ mới.
      for (const t of this.tasks.values()) if (t.kind === "every" && t.lastRunAt !== undefined && !t.pendingCatchUp) t.nextAt = t.lastRunAt + this.delayOf(t);
    }
    this.rearm();
  }

  getMode(): SchedulerMode { return this.mode; }
  private isPaused(): boolean { return this.mode === "paused"; }

  setContext(c: Partial<SchedulerContext>): void {
    this.ctx = { ...this.ctx, ...c };
    this.rearm();
  }

  /**
   * Máy vừa dậy (resume / unlock). Đặt lại mọi bộ hẹn theo giờ thực: tác vụ đã lỡ hạn và đáng chạy bù thì chạy ĐÚNG MỘT lần
   * (ctx.catchUp = true, sau delayMs để chờ mạng...), tác vụ catchUp:false chỉ đặt lại pha, tác vụ chưa tới hạn giữ nguyên.
   * Thứ tự gọi với setMode không quan trọng; không có lượt chạy đồng bộ nào xảy ra bên trong lời gọi.
   */
  onResume(opts: { delayMs?: number } = {}): void {
    this.counters.resumes++;
    const now = this.clock.now();
    const delay = Math.max(0, opts.delayMs ?? 0);
    this.normalizeTime(now);
    for (const t of [...this.tasks.values()]) {
      if (t.running || t.nextAt > now) continue;
      if (t.catchUp) { t.pendingCatchUp = true; t.missedMs = now - t.nextAt; t.nextAt = now + delay; t.force = true; }
      else if (t.kind === "every") t.nextAt = now + this.delayOf(t);
      else { this.tasks.delete(t.id); t.abort.abort(); }
    }
    this.lastSeen = now;
    this.rearm();
  }

  /** Giờ hệ thống vừa đổi (WM_TIMECHANGE, đổi múi giờ). Tính lại lịch theo giờ thực; không chạy dồn nhiều lần. */
  onTimeChange(): void {
    this.counters.timeChanges++;
    const now = this.clock.now();
    this.normalizeTime(now);
    this.lastSeen = now;
    this.rearm();
  }

  // ---- thống kê ----

  stats(): SchedulerStats {
    const uptimeMs = Math.max(0, this.clock.now() - this.startedAt);
    const tasks: Record<string, TaskStats> = {};
    for (const [id, s] of this.taskStats) tasks[id] = { ...s };
    return {
      ...this.counters, uptimeMs, tasks,
      busyMsPerMin: uptimeMs > 0 ? this.counters.busyMs / (uptimeMs / 60_000) : 0,
    };
  }

  resetStats(): void {
    this.counters = { wakeups: 0, idleWakeups: 0, resumes: 0, timeChanges: 0, busyMs: 0 };
    this.taskStats.clear();
    this.startedAt = this.clock.now();
  }

  // ---- bên trong ----

  private newTask(id: string, kind: "every" | "once", fn: TaskFn, o: { group?: string; runWhen?: RunWhen; catchUp?: boolean }): Task {
    return {
      id, kind, fn, group: o.group, runWhen: o.runWhen ?? "always", catchUp: o.catchUp !== false,
      intervalMs: 0, minIntervalMs: 0, jitter: 0, coalesce: true, nextAt: 0, running: false, consecutive: 0,
      pendingCatchUp: false, missedMs: 0, force: false, abort: new AbortController(), seq: ++this.seq,
    };
  }

  private install(t: Task): void {
    this.tasks.get(t.id)?.abort.abort();
    this.tasks.set(t.id, t);
    if (!this.taskStats.has(t.id)) this.taskStats.set(t.id, { runs: 0, errors: 0, skipped: 0, consecutiveErrors: 0, busyMs: 0 });
    this.rearm();
  }

  private stat(id: string): TaskStats {
    let s = this.taskStats.get(id);
    if (!s) { s = { runs: 0, errors: 0, skipped: 0, consecutiveErrors: 0, busyMs: 0 }; this.taskStats.set(id, s); }
    return s;
  }

  private eligible(t: Task): boolean {
    switch (t.runWhen) {
      case "visible": return this.ctx.visible;
      case "expanded": return this.ctx.expanded;
      case "ac-power": return !this.ctx.onBattery;
      default: return true;
    }
  }

  private ecoMult(t: Task): number { return this.mode === "eco" ? (t.ecoFactor ?? this.ecoFactor) : 1; }
  private effInterval(t: Task): number { return t.intervalMs * this.ecoMult(t); }
  private effMin(t: Task): number { return t.minIntervalMs * this.ecoMult(t); }
  private backoff(t: Task): number { return t.consecutive > 1 ? Math.min(this.maxBackoff, 2 ** (t.consecutive - 1)) : 1; }
  /** Độ dài một chu kỳ kế tiếp: chu kỳ hiệu dụng × nhiễu (× backoff nếu đang lỗi liên tiếp và `withBackoff`). */
  private delayOf(t: Task, withBackoff = true): number {
    const jitter = t.jitter > 0 ? 1 + t.jitter * (2 * this.random() - 1) : 1;
    return this.effInterval(t) * (withBackoff ? this.backoff(t) : 1) * jitter;
  }
  /** Hạn kế tiếp sau một lần chạy theo hạn `due` lúc `now`: không bao giờ dồn các nhịp đã lỡ. Backoff do settle() áp sau khi biết kết quả. */
  private followUp(t: Task, due: number, now: number): number {
    const d = this.delayOf(t, false);
    const cand = due + d;
    return cand <= now ? now + d : Math.max(cand, now + this.effMin(t));
  }
  private readyAt(t: Task): number {
    return t.lastRunAt === undefined || t.force ? t.nextAt : Math.max(t.nextAt, t.lastRunAt + this.effMin(t));
  }
  private runnable(t: Task, now: number): boolean {
    if (t.nextAt > now + (t.coalesce ? this.coalesceMs : 0)) return false;
    return t.force || t.lastRunAt === undefined || now - t.lastRunAt >= this.effMin(t);
  }

  private clearHandle(): void {
    if (this.handle !== undefined) { this.clock.clearTimeout(this.handle); this.handle = undefined; }
  }

  private rearm(): void {
    if (this.inWake) return; // wake() tự đặt lại ở cuối
    this.clearHandle();
    if (this.mode === "paused") return;
    let earliest = Infinity;
    for (const t of this.tasks.values()) if (this.eligible(t)) earliest = Math.min(earliest, this.readyAt(t));
    if (earliest === Infinity) return;
    const now = this.clock.now();
    this.lastSeen = now;
    const delay = Math.min(this.maxSleepMs, Math.max(0, earliest - now));
    this.handle = this.clock.setTimeout(() => this.wake(), delay);
  }

  private wake(): void {
    this.handle = undefined;
    const now = this.clock.now();
    this.counters.wakeups++;
    if (now < this.lastSeen - BACKWARD_TOLERANCE_MS) { this.counters.timeChanges++; this.normalizeTime(now); }
    this.lastSeen = now;
    if (this.mode === "paused") { this.counters.idleWakeups++; return; }
    const due = [...this.tasks.values()]
      .filter((t) => !t.running && this.eligible(t) && this.runnable(t, now))
      .sort((a, b) => this.readyAt(a) - this.readyAt(b) || a.seq - b.seq);
    if (due.length === 0) this.counters.idleWakeups++;
    this.inWake = true;
    try {
      for (const t of due) {
        if (this.tasks.get(t.id) !== t || this.isPaused()) continue; // bị hủy / thay thế / bị dừng bởi tác vụ trước
        this.start(t);
      }
      // Tác vụ đang chạy mà đến hạn: bỏ qua lượt này (skip-if-running), không chạy chồng.
      const nowAfter = this.clock.now();
      for (const t of this.tasks.values()) {
        if (t.running && t.kind === "every" && t.nextAt <= nowAfter && this.eligible(t)) {
          this.stat(t.id).skipped++;
          t.nextAt = this.followUp(t, t.nextAt, nowAfter);
        }
      }
    } finally {
      this.inWake = false;
    }
    this.rearm();
  }

  private start(t: Task): void {
    const now = this.clock.now();
    const due = t.nextAt;
    const catchUp = t.pendingCatchUp, missedMs = t.missedMs;
    t.pendingCatchUp = false; t.missedMs = 0; t.force = false;
    t.lastRunAt = now;
    t.nextAt = t.kind === "once" ? Infinity : this.followUp(t, due, now);
    t.running = true;
    const st = this.stat(t.id);
    st.runs++; st.lastRunAt = now;
    let result: void | Promise<void>;
    try {
      result = t.fn({ id: t.id, now, catchUp, missedMs, signal: t.abort.signal });
    } catch (e) {
      this.settle(t, now, e, true);
      return;
    }
    if (result && typeof (result as Promise<void>).then === "function") {
      (result as Promise<void>).then(() => this.settle(t, now, undefined, false), (e: unknown) => this.settle(t, now, e, true));
    } else this.settle(t, now, undefined, false);
  }

  private settle(t: Task, startedAt: number, error: unknown, failed: boolean): void {
    const busy = Math.max(0, this.clock.now() - startedAt);
    t.running = false;
    const st = this.stat(t.id);
    st.busyMs += busy; this.counters.busyMs += busy;
    if (failed) {
      st.errors++; t.consecutive++; st.consecutiveErrors = t.consecutive;
      st.lastError = error instanceof Error ? error.message : String(error);
      try { this.onError?.(t.id, error); } catch { /* callback hỏng không được làm hỏng lịch */ }
    } else { t.consecutive = 0; st.consecutiveErrors = 0; }
    if (this.tasks.get(t.id) !== t) return; // đã bị hủy / thay thế trong lúc chạy: bỏ kết quả
    if (t.kind === "once") { this.tasks.delete(t.id); this.rearm(); return; }
    if (failed) {
      const f = this.backoff(t);
      if (f > 1 && t.lastRunAt !== undefined) t.nextAt = Math.max(t.nextAt, t.lastRunAt + this.effInterval(t) * f);
    }
    this.rearm();
  }

  /** Sửa lịch khi giờ hệ thống đổi: giờ lùi thì kéo hạn xa quá về gần; giờ tiến thì tác vụ quá hạn tự chạy một lần (followUp bỏ nhịp lỡ). */
  private normalizeTime(now: number): void {
    for (const t of this.tasks.values()) {
      if (t.lastRunAt !== undefined && t.lastRunAt > now) t.lastRunAt = now;
      if (t.running || t.nextAt === Infinity) continue;
      if (t.kind === "every") {
        const limit = now + this.effInterval(t) * this.backoff(t) * (1 + t.jitter);
        if (t.nextAt > limit) t.nextAt = now + this.delayOf(t);
      } else if (t.delayMs !== undefined) {
        t.nextAt = Math.min(t.nextAt, now + t.delayMs);
      }
    }
  }
}

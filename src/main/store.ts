import { existsSync, rmSync, statSync } from "node:fs";
import { newestTranscriptMtime } from "../adapters/claude-live";
import { lastWrite } from "../adapters/codex-discover";
import { closeDenied, holdWaiting, reduce, resolveOne, resolvePermissionWait, shiftClock, tick, type HeldPermission } from "../core/reducer";
import { stalePermsFor } from "../core/notify-class";
import { HISTORY_MS, type AgentEvent, type AgentSource, type Session } from "../core/types";
import { SESSIONS_FILE } from "./paths";
import { encryptPlainBackup, readJsonSafe, writeJsonAtomic, type FileCodec } from "./safe-fs";
import { dataCodec } from "./secure/data-codec";

export type { SessionView } from "../core/types";

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"; // tồn tại nhưng không có quyền
  }
}

/** Phiên giả (npm run simulate, thử nghiệm): không bao giờ được lưu hay nạp lại, kẻo kẹt "chờ bạn" mãi. */
export const isFakeSession = (id: string) => /^(demo|sim)-/i.test(id);
/** Một phiên chưa kết thúc mà đã im lặng quá lâu lúc nạp lại thì không thể còn chạy (app đã tắt giữa chừng). */
const RESTORE_GRACE_MS = 30 * 60 * 1000;
/** Chờ tối đa bấy lâu giữa thay đổi đầu tiên và lần ghi đĩa, dù sự kiện cứ đến liên tục. */
export const SAVE_MAX_WAIT_MS = 5000;
/** Giờ máy lệch khỏi đồng hồ đơn điệu quá mức này = giờ vừa bị chỉnh (dưới mức này là dao động bình thường, cộng dồn tới ngưỡng thì mới dời). */
export const CLOCK_STEP_MS = 250;
/** Hai lượt quét cách nhau quá mức này (bình thường 20–60 s) = máy vừa ngủ dậy. */
export const SLEEP_GAP_MS = 150_000;

/** Kho phiên trong bộ nhớ + lưu bền JSON; không phụ thuộc Electron. */
export class SessionStore {
  private sessions = new Map<string, Session>();
  private saveTimer?: NodeJS.Timeout;
  /** Lúc thay đổi đầu tiên chưa ghi: giới hạn thời gian chờ tối đa để dòng sự kiện liên tục không làm đói lần ghi. */
  private dirtySince = 0;
  onChange: (prev: Map<string, Session>) => void = () => {};
  /** Giờ máy vừa bị chỉnh `d` ms và mốc của mọi phiên đã dời theo (LÙI: mọi mốc; TỚI: chỉ lượt đang chạy). */
  onClockShift: (d: number) => void = () => {};
  staleMs = 120_000;
  /** Yêu cầu quyền island đang giữ (nối ở perm-wait.ts). Phiên còn yêu cầu chưa trả lời không bao giờ rời "Cần bạn". */
  heldPermissions: () => readonly HeldPermission[] = () => [];
  /** Giờ máy + đồng hồ đơn điệu (test thay được). */
  clock = { now: (): number => Date.now(), mono: (): number => performance.now() };
  /** Tiến trình còn sống không (test thay được). */
  pidAlive: (pid: number) => boolean = pidAlive;
  private clockOffset?: number;
  private lastSweep?: number;
  /** Phiên mà sổ phiên của Claude Code đang báo bận (app/discover.ts thay cả tập mỗi lượt dò): không coi là im lặng. */
  busy: ReadonlySet<string> = new Set();
  /** Lần gần nhất máy ngủ dậy (0 = chưa). */
  awakeSince = 0;

  /** `codec`: mã hóa nghỉ (mặc định bộ mã của app; chưa gắn khóa dữ liệu thì ghi chữ thường như cũ). */
  constructor(private file = SESSIONS_FILE, private codec: FileCodec = dataCodec) {}

  load() {
    // M11: hỏng/cụt → khôi phục từ sessions.json.bak; chưa có file → trống.
    const r = readJsonSafe<Session[]>(this.file, { label: "sessions", codec: this.codec, shape: (v) => (Array.isArray(v) ? (v as Session[]) : undefined) });
    const arr = r.value;
    try {
      if (!arr) throw new Error("trống");
      const now = this.clock.now();
      for (let s of arr) {
        if (isFakeSession(s.id)) continue;
        if (s.lastEventAt > now) s = shiftClock(s, now - s.lastEventAt); // giờ máy đã lùi trong lúc app tắt
        const gone = s.state !== "ended" && now - s.lastEventAt > RESTORE_GRACE_MS && !(s.pid && this.pidAlive(s.pid));
        this.sessions.set(s.id, gone ? { ...s, state: "ended", endedAt: s.lastEventAt, endedBy: "probe", probedAt: now, currentAction: undefined, waitingMessage: undefined } : { ...s, waitingPerm: undefined });
      }
    } catch { /* chưa có */ }
    this.prune(Date.now());
    // Đọc được từ tệp chữ thường cũ (hoặc .bak chữ thường): ghi lại NGAY dạng mã hóa; .bak chữ thường được giữ lại một lần (safe-fs xoay từ tệp chính cũ).
    if (r.reencode) this.flush();
    else if (r.source === "main") encryptPlainBackup(this.file, this.codec); // lần nạp sau khi di chuyển: .bak chữ thường (giữ một lần) → mã hóa
  }

  apply(ev: AgentEvent) {
    this.syncClock();
    // Mốc ở tương lai (hook khởi động trước lúc giờ máy lùi, máy từ xa lệch giờ): nếu giữ, mọi sự kiện sau đó bị coi là "cũ".
    const now = this.clock.now();
    const e = ev.ts > now ? { ...ev, ts: now } : ev;
    const before = new Map(this.sessions);
    const prev = this.sessions.get(e.sessionId);
    let next = reduce(prev, e);
    const pending = this.heldPermissions();
    if (pending.length) {
      // Yêu cầu mà chính sự kiện này chứng tỏ đã được trả lời (ở terminal) không tính là còn giữ.
      const gone = new Set(stalePermsFor(e, pending, now));
      next = holdWaiting(next, pending.filter((p) => p.sessionId === e.sessionId && !gone.has(p.id)), prev);
    }
    this.sessions.set(e.sessionId, next);
    this.changed(before);
  }

  /** Hàng đợi quyền vừa đổi: phiên còn yêu cầu nào thì "Cần bạn" theo đúng yêu cầu đó. */
  syncHeld() {
    const pending = this.heldPermissions();
    if (!pending.length) return;
    const before = new Map(this.sessions);
    let any = false;
    for (const id of new Set(pending.map((p) => p.sessionId))) {
      const s = this.sessions.get(id);
      const n = s && holdWaiting(s, pending.filter((p) => p.sessionId === id));
      if (n && n !== s) { this.sessions.set(id, n); any = true; }
    }
    if (any) this.changed(before);
  }

  /** Giờ máy bị chỉnh giữa chừng: dời mốc của các phiên theo (so với đồng hồ đơn điệu, không bao giờ lùi). */
  private syncClock() {
    const offset = this.clock.now() - this.clock.mono();
    if (this.clockOffset === undefined) { this.clockOffset = offset; return; }
    const d = Math.round(offset - this.clockOffset);
    if (Math.abs(d) < CLOCK_STEP_MS) return;
    this.clockOffset = offset;
    for (const [id, s] of this.sessions) this.sessions.set(id, shiftClock(s, d));
    this.onClockShift(d);
  }

  /** Thẻ quyền của phiên đã được trả lời: bỏ trạng thái "chờ" ngay (E2E-06). */
  permissionResolved(id: string, agentId = "") {
    const s = this.sessions.get(id);
    if (!s) return;
    const held = this.heldPermissions().filter((p) => p.sessionId === id);
    const next = held.length ? resolveOne(s, agentId, held) : resolvePermissionWait(s); // còn yêu cầu khác: vẫn chờ yêu cầu đó
    if (next === s) return;
    const before = new Map(this.sessions);
    this.sessions.set(id, next);
    this.changed(before);
  }

  /** Bạn vừa từ chối một yêu cầu: công cụ đó không chạy và sẽ không có hook nào báo nó xong. */
  permissionDenied(p: { sessionId: string; tool: string; target?: string; agentId?: string }) {
    const s = this.sessions.get(p.sessionId);
    const next = s && closeDenied(s, p, this.clock.now());
    if (!next || next === s) return;
    const before = new Map(this.sessions);
    this.sessions.set(p.sessionId, next);
    this.changed(before);
  }

  /** Bổ sung thông tin từ adapter khác (desktop) mà không tạo sự kiện. */
  patch(id: string, p: { source?: AgentSource; title?: string; taskTitle?: string; transcriptPath?: string; cloudTurnAt?: number; cloudSettledAt?: number; cloudPending?: boolean }) {
    const s = this.sessions.get(id);
    if (!s) return;
    const before = new Map(this.sessions);
    this.sessions.set(id, { ...s, ...(p.source ? { source: p.source } : {}), ...(p.title ? { title: p.title } : {}), ...(p.taskTitle ? { taskTitle: p.taskTitle } : {}), ...(p.transcriptPath ? { transcriptPath: p.transcriptPath } : {}), ...(p.cloudTurnAt ? { cloudTurnAt: p.cloudTurnAt } : {}), ...(p.cloudSettledAt ? { cloudSettledAt: p.cloudSettledAt } : {}), ...(p.cloudPending !== undefined ? { cloudPending: p.cloudPending } : {}) });
    this.changed(before);
  }

  /** Nguồn không phải hook (phiên đám mây) xác nhận phiên vẫn đang chạy/chờ: chỉ dời mốc "còn sống". */
  touch(id: string, ts: number) {
    const s = this.sessions.get(id);
    if (!s || s.state === "ended" || ts <= s.lastEventAt) return;
    this.sessions.set(id, { ...s, lastEventAt: ts });
  }

  setStats(id: string, stats: Partial<Session["stats"]>) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.sessions.set(id, { ...s, stats: { ...s.stats, ...stats } });
    this.changed(new Map(this.sessions));
  }

  hide(id: string, hidden = true) {
    const s = this.sessions.get(id);
    if (!s) return;
    const before = new Map(this.sessions);
    this.sessions.set(id, { ...s, hidden });
    this.changed(before);
  }

  /** Hiện lại mọi phiên đang ẩn mà chưa kết thúc (nút "Đã ẩn (n)" của bảng Agent). */
  unhideAll() {
    const before = new Map(this.sessions);
    let any = false;
    for (const [id, s] of this.sessions) if (s.hidden && s.state !== "ended") { this.sessions.set(id, { ...s, hidden: undefined }); any = true; }
    if (any) this.changed(before);
  }

  clearHistory() {
    const before = new Map(this.sessions);
    for (const [id, s] of this.sessions) if (s.state === "ended") this.sessions.delete(id);
    this.changed(before);
  }

  /** Người dùng tắt "lưu bản rút gọn của prompt": xóa phần đã lưu (tên việc, dòng thời gian), ghi đĩa ngay cả bản .bak. */
  forgetPrompts() {
    const before = new Map(this.sessions);
    for (const [id, s] of this.sessions) {
      this.sessions.set(id, { ...s, taskTitle: undefined, timeline: s.timeline.map((i) => (i.kind === "prompt" ? { ...i, label: "(prompt ẩn)" } : i)) });
    }
    this.changed(before);
    this.flush();
    rmSync(`${this.file}.bak`, { force: true });
  }

  get(id: string) { return this.sessions.get(id); }
  all(): Session[] { return [...this.sessions.values()]; }

  /** Quét định kỳ: PID còn sống không, transcript có mới không => stale / ended. */
  sweep(now = this.clock.now()) {
    this.syncClock();
    if (this.lastSweep !== undefined && now - this.lastSweep > SLEEP_GAP_MS) this.awakeSince = now;
    this.lastSweep = now;
    const before = new Map(this.sessions);
    let any = false;
    for (const [id, s] of this.sessions) {
      if (s.state === "ended") continue;
      let mtime: number | undefined;
      if (s.transcriptPath) {
        try { const st = statSync(s.transcriptPath); mtime = s.source === "codex" ? lastWrite(st) : st.mtimeMs; } catch { /* không đọc được */ }
        // Phiên đang chạy mà transcript chính đứng yên: agent phụ / workflow có thể vẫn đang ghi.
        if (mtime !== undefined && (s.state === "running" || s.state === "stale") && now - mtime > this.staleMs / 2) mtime = newestTranscriptMtime(s.transcriptPath, mtime);
      }
      // Phiên từ xa (WSL/SSH/container) mang PID của máy khác: không kiểm PID cục bộ.
      const n = tick(s, { now, staleMs: this.staleMs, pidAlive: s.pid && !s.envLabel && !s.pidSuspect ? this.pidAlive(s.pid) : undefined, transcriptMtime: mtime, busy: this.busy.has(id), ...(this.awakeSince ? { awakeSince: this.awakeSince } : {}) });
      if (n !== s) { this.sessions.set(id, n); any = true; }
    }
    if (this.prune(now)) any = true;
    if (any) this.changed(before);
  }

  private prune(now: number): boolean {
    let any = false;
    for (const [id, s] of this.sessions) {
      const last = s.endedAt ?? s.lastEventAt;
      if (s.state === "ended" && now - last > HISTORY_MS) { this.sessions.delete(id); any = true; }
      else if (now - s.lastEventAt > HISTORY_MS * 2) { this.sessions.delete(id); any = true; }
    }
    return any;
  }

  private changed(before: Map<string, Session>) {
    this.onChange(before);
    clearTimeout(this.saveTimer);
    const now = Date.now();
    if (!this.dirtySince) this.dirtySince = now;
    // Gộp 1 giây, nhưng không quá SAVE_MAX_WAIT_MS kể từ thay đổi đầu tiên (trước đây 3 sự kiện/giây khiến lần ghi không bao giờ chạy).
    const wait = Math.max(0, Math.min(1000, this.dirtySince + SAVE_MAX_WAIT_MS - now));
    this.saveTimer = setTimeout(() => this.flush(), wait);
  }

  flush() {
    clearTimeout(this.saveTimer);
    this.dirtySince = 0;
    // Trước đây ghi thẳng (chết giữa chừng = file cụt); nay ghi tạm → đổi tên. .bak xoay tối đa 5 phút/lần.
    try { writeJsonAtomic(this.file, this.all().filter((x) => !isFakeSession(x.id)), { backup: { minIntervalMs: 300_000 }, codec: this.codec }); } catch { /* đĩa lỗi: bỏ qua */ }
  }

  static exists(file = SESSIONS_FILE) { return existsSync(file); }
}

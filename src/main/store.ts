import { existsSync, rmSync, statSync } from "node:fs";
import { reduce, resolvePermissionWait, tick } from "../core/reducer";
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

/** Kho phiên trong bộ nhớ + lưu bền JSON; không phụ thuộc Electron. */
export class SessionStore {
  private sessions = new Map<string, Session>();
  private saveTimer?: NodeJS.Timeout;
  /** Lúc thay đổi đầu tiên chưa ghi: giới hạn thời gian chờ tối đa để dòng sự kiện liên tục không làm đói lần ghi. */
  private dirtySince = 0;
  onChange: (prev: Map<string, Session>) => void = () => {};
  staleMs = 120_000;

  /** `codec`: mã hóa nghỉ (mặc định bộ mã của app; chưa gắn khóa dữ liệu thì ghi chữ thường như cũ). */
  constructor(private file = SESSIONS_FILE, private codec: FileCodec = dataCodec) {}

  load() {
    // M11: hỏng/cụt → khôi phục từ sessions.json.bak; chưa có file → trống.
    const r = readJsonSafe<Session[]>(this.file, { label: "sessions", codec: this.codec, shape: (v) => (Array.isArray(v) ? (v as Session[]) : undefined) });
    const arr = r.value;
    try {
      if (!arr) throw new Error("trống");
      const now = Date.now();
      for (const s of arr) {
        if (isFakeSession(s.id)) continue;
        const gone = s.state !== "ended" && now - s.lastEventAt > RESTORE_GRACE_MS && !(s.pid && pidAlive(s.pid));
        this.sessions.set(s.id, gone ? { ...s, state: "ended", endedAt: s.lastEventAt, endedBy: "probe", currentAction: undefined, waitingMessage: undefined } : { ...s, waitingPerm: undefined });
      }
    } catch { /* chưa có */ }
    this.prune(Date.now());
    // Đọc được từ tệp chữ thường cũ (hoặc .bak chữ thường): ghi lại NGAY dạng mã hóa; .bak chữ thường được giữ lại một lần (safe-fs xoay từ tệp chính cũ).
    if (r.reencode) this.flush();
    else if (r.source === "main") encryptPlainBackup(this.file, this.codec); // lần nạp sau khi di chuyển: .bak chữ thường (giữ một lần) → mã hóa
  }

  apply(e: AgentEvent) {
    const before = new Map(this.sessions);
    const next = reduce(this.sessions.get(e.sessionId), e);
    this.sessions.set(e.sessionId, next);
    this.changed(before);
  }

  /** Thẻ quyền của phiên đã được trả lời: bỏ trạng thái "chờ" ngay (E2E-06). */
  permissionResolved(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    const next = resolvePermissionWait(s);
    if (next === s) return;
    const before = new Map(this.sessions);
    this.sessions.set(id, next);
    this.changed(before);
  }

  /** Bổ sung thông tin từ adapter khác (desktop) mà không tạo sự kiện. */
  patch(id: string, p: { source?: AgentSource; title?: string }) {
    const s = this.sessions.get(id);
    if (!s) return;
    const before = new Map(this.sessions);
    this.sessions.set(id, { ...s, ...(p.source ? { source: p.source } : {}), ...(p.title ? { title: p.title } : {}) });
    this.changed(before);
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
  sweep(now = Date.now()) {
    const before = new Map(this.sessions);
    let any = false;
    for (const [id, s] of this.sessions) {
      if (s.state === "ended") continue;
      let mtime: number | undefined;
      if (s.transcriptPath) {
        try { mtime = statSync(s.transcriptPath).mtimeMs; } catch { /* không đọc được */ }
      }
      // Phiên từ xa (WSL/SSH/container) mang PID của máy khác: không kiểm PID cục bộ.
      const n = tick(s, { now, staleMs: this.staleMs, pidAlive: s.pid && !s.envLabel && !s.pidSuspect ? pidAlive(s.pid) : undefined, transcriptMtime: mtime });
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

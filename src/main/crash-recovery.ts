import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { redact } from "../core/redact";
import { describeError, createLogLimiter, type LogLimiterOptions } from "../core/recovery-errors";
import { DEFAULT_RENDERER_POLICY, planRendererCrash } from "../core/recovery-renderer";

/**
 * Phục hồi lỗi + log cục bộ:
 *  - RotatingLog: ~/.agent-island/logs/main.log, xoay vòng theo dung lượng, che secret và đường dẫn home trước khi ghi.
 *  - CrashLoopGuard: renderer crash → tải lại với trễ tăng dần; crash dồn dập → dừng (không vòng lặp vô hạn).
 *  - installProcessHandlers: lỗi chưa bắt ở main → ghi log + thông báo thân thiện (giới hạn tần suất).
 * Không gửi gì ra mạng.
 */

const MAX_LINE = 4000;

/**
 * Lọc một dòng trước khi ghi log (M10): che khóa/token/mật khẩu/thẻ/IBAN/STK/mã OTP/URL DB/khóa riêng, cả email và số điện thoại
 * (`pii: true`), rồi mới rút đường dẫn home và cắt dài (cắt SAU khi che để không bao giờ để lại nửa khóa ở chỗ cắt).
 * Lỗi bất ngờ khi lọc → trả hằng số thay vì dòng gốc (thất bại thì đóng, không rò).
 */
export function sanitizeForLog(text: string, home: string = homedir()): string {
  try {
    let s = redact(String(text), { pii: true });
    if (home) s = s.split(home).join("~");
    return s.length > MAX_LINE ? s.slice(0, MAX_LINE - 1) + "…" : s;
  } catch {
    return "[không lọc được nội dung log]";
  }
}

export interface RotatingLogOptions { maxBytes?: number; keep?: number; home?: string; now?: () => number; name?: string }

export class RotatingLog {
  private readonly maxBytes: number;
  private readonly keep: number;
  private readonly home: string | undefined;
  private readonly now: () => number;
  readonly file: string;

  constructor(readonly dir: string, o: RotatingLogOptions = {}) {
    this.maxBytes = Math.max(64, o.maxBytes ?? 1024 * 1024);
    this.keep = Math.max(1, o.keep ?? 3);
    this.home = o.home;
    this.now = o.now ?? Date.now;
    this.file = join(dir, o.name ?? "main.log");
  }

  /** Không bao giờ ném: log hỏng không được làm sập app. */
  write(level: "info" | "warn" | "error", text: string): void {
    try {
      let line = `${new Date(this.now()).toISOString()} ${level.toUpperCase()} ${sanitizeForLog(text, this.home).replace(/\r?\n/g, " | ")}\n`;
      if (Buffer.byteLength(line) > this.maxBytes) line = line.slice(0, Math.floor(this.maxBytes / 4)) + "…\n";
      mkdirSync(this.dir, { recursive: true });
      let size = 0;
      try { size = statSync(this.file).size; } catch { /* chưa có */ }
      if (size > 0 && size + Buffer.byteLength(line) > this.maxBytes) this.rotate();
      appendFileSync(this.file, line, { encoding: "utf8", mode: 0o600 });
    } catch { /* bỏ qua */ }
  }

  private rotate() {
    rmSync(`${this.file}.${this.keep}`, { force: true });
    for (let i = this.keep - 1; i >= 1; i--) {
      try { renameSync(`${this.file}.${i}`, `${this.file}.${i + 1}`); } catch { /* không có */ }
    }
    renameSync(this.file, `${this.file}.1`);
  }
}

export type CrashDecision = { action: "reload"; delayMs: number } | { action: "give-up" };

export class CrashLoopGuard {
  private times: number[] = [];
  constructor(private o: { max?: number; windowMs?: number; baseDelayMs?: number } = {}) {}

  onCrash(now = Date.now()): CrashDecision {
    const plan = planRendererCrash(this.times, now, {
      max: this.o.max ?? DEFAULT_RENDERER_POLICY.max,
      windowMs: this.o.windowMs ?? DEFAULT_RENDERER_POLICY.windowMs,
      baseDelayMs: this.o.baseDelayMs ?? DEFAULT_RENDERER_POLICY.baseDelayMs,
    });
    this.times = plan.history;
    return plan.action === "give-up" ? { action: "give-up" } : { action: "reload", delayMs: plan.delayMs };
  }

  reset() { this.times = []; }
}

/** Trạng thái khôi phục renderer báo cho người tích hợp (tray/thông báo): đang tạo lại, đã xong, hoặc tạm bỏ cuộc (sẽ tự thử lại sau cooldown). */
export type RendererRecoveryState =
  | { phase: "recovering"; reason: string; delayMs: number }
  | { phase: "recovered"; reason: string; ms: number }
  | { phase: "given-up"; retryInMs: number };

/** Phần của webContents mà attachRendererRecovery dùng. */
export interface WebContentsLike {
  on(ev: "render-process-gone", fn: (e: unknown, d: { reason: string; exitCode?: number }) => void): unknown;
  on(ev: "unresponsive" | "responsive" | "did-finish-load", fn: () => void): unknown;
  reload(): void;
  isDestroyed(): boolean;
  /** Electron ≥ 22: giết renderer đang treo để reload() dựng tiến trình mới. Vắng (đối tượng giả) thì chỉ reload. */
  forcefullyCrashRenderer?(): void;
}

export interface RendererRecoveryOptions {
  name: string;
  log: RotatingLog;
  guard?: CrashLoopGuard;
  /** Quá nhiều lần chết: ví dụ hiện thông báo. Sau `cooldownMs` app tự thử lại một lần nên cửa sổ không trống vĩnh viễn. */
  onGiveUp?: () => void;
  /** Ngay trước khi hẹn tải lại (ví dụ cho chuột đi xuyên cửa sổ trong suốt). */
  before?: () => void;
  onState?: (s: RendererRecoveryState) => void;
  /** Mặc định 500 ms: renderer báo treo mà không tự hồi trong khoảng này thì bị ép tạo lại. */
  unresponsiveGraceMs?: number;
  /** Mặc định 60 000 ms: thử lại một lần sau khi bỏ cuộc. 0 = không tự thử lại. */
  cooldownMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

/**
 * Renderer chết (crash/bị giết) hoặc treo (`unresponsive`) → tạo lại. Hàng đợi quyền nằm ở tiến trình chính (PermissionBroker giữ kết nối
 * của hook) nên KHÔNG mất khi renderer chết: cửa sổ mới nạp xong sẽ nhận lại ảnh chụp trạng thái (did-finish-load → pushState).
 *  - render-process-gone: tải lại sau trễ tăng dần (CrashLoopGuard), trừ thoát sạch;
 *  - unresponsive: chờ `unresponsiveGraceMs` cho tự hồi (`responsive`); không hồi thì forcefullyCrashRenderer() + reload;
 *  - chết dồn dập: onGiveUp, nghỉ `cooldownMs` rồi thử lại một lần;
 *  - mỗi sự cố chỉ tính MỘT lần vào bộ chống vòng lặp và chỉ hẹn MỘT lần tải lại (không tải đôi).
 * Dùng thay cho các handler render-process-gone viết tay trong index.ts (người tích hợp); đã nối ở index.ts/windows.ts.
 */
export function attachRendererRecovery(wc: WebContentsLike, o: RendererRecoveryOptions) {
  const guard = o.guard ?? new CrashLoopGuard();
  const now = o.now ?? Date.now;
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => { const h = setTimeout(fn, ms); h.unref?.(); return h; });
  const clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const graceMs = o.unresponsiveGraceMs ?? DEFAULT_RENDERER_POLICY.unresponsiveGraceMs;
  const cooldownMs = o.cooldownMs ?? DEFAULT_RENDERER_POLICY.cooldownMs;
  let pending: unknown = null;       // hẹn tải lại đang chờ
  let hangTimer: unknown = null;     // hẹn ép tạo lại sau "unresponsive"
  let coolTimer: unknown = null;     // hẹn thử lại sau khi bỏ cuộc
  let startedAt = 0;                 // mốc sự cố đang xử lý (đo thời gian khôi phục)
  let reason = "";
  let ignoreGoneUntil = 0;           // sau forcefullyCrashRenderer: render-process-gone của chính nó không tính thêm
  const emit = (s: RendererRecoveryState) => { try { o.onState?.(s); } catch { /* người nghe hỏng không làm sập */ } };
  const reload = () => { if (!wc.isDestroyed()) { try { wc.reload(); } catch (e) { o.log.write("error", `renderer "${o.name}": reload lỗi: ${(e as Error)?.message}`); } } };

  const recover = (why: string, force: boolean) => {
    if (pending !== null || coolTimer !== null) return; // đã có hẹn: không tính thêm, không tải đôi
    if (wc.isDestroyed()) return;
    startedAt = now(); reason = why;
    const decision = guard.onCrash(startedAt);
    if (decision.action === "give-up") {
      o.log.write("error", `renderer "${o.name}" crash liên tục: ngừng tự tải lại${cooldownMs > 0 ? `, thử lại sau ${Math.round(cooldownMs / 1000)} s` : ""}`);
      try { o.onGiveUp?.(); } catch { /* bỏ qua */ }
      emit({ phase: "given-up", retryInMs: cooldownMs });
      if (cooldownMs > 0) coolTimer = setTimer(() => { coolTimer = null; guard.reset(); recover("thử lại sau khi nghỉ", true); }, cooldownMs);
      return;
    }
    try { o.before?.(); } catch { /* bỏ qua */ }
    emit({ phase: "recovering", reason: why, delayMs: decision.delayMs });
    if (force && wc.forcefullyCrashRenderer) {
      ignoreGoneUntil = startedAt + 3000;
      try { wc.forcefullyCrashRenderer(); } catch (e) { o.log.write("warn", `renderer "${o.name}": forcefullyCrashRenderer lỗi: ${(e as Error)?.message}`); }
    }
    pending = setTimer(() => { pending = null; reload(); }, decision.delayMs);
  };

  wc.on("render-process-gone", (_e, d) => {
    o.log.write("error", `renderer "${o.name}" dừng: ${d.reason} (mã ${d.exitCode ?? "?"})`);
    if (d.reason === "clean-exit") return;
    if (hangTimer !== null) { clearTimer(hangTimer); hangTimer = null; } // đã chết hẳn: không cần ép nữa (tránh giết nhầm renderer mới)
    if (now() < ignoreGoneUntil) return; // do chính ta ép tạo lại sau khi treo: đã xử lý
    recover(d.reason, false);
  });
  wc.on("unresponsive", () => {
    o.log.write("warn", `renderer "${o.name}" không phản hồi: ép tạo lại sau ${graceMs} ms nếu không tự hồi`);
    if (hangTimer !== null) return;
    hangTimer = setTimer(() => { hangTimer = null; if (!wc.isDestroyed()) recover("unresponsive", true); }, graceMs);
  });
  wc.on("responsive", () => {
    if (hangTimer === null) return;
    clearTimer(hangTimer); hangTimer = null;
    o.log.write("info", `renderer "${o.name}" đã phản hồi lại, không cần tạo lại`);
  });
  wc.on("did-finish-load", () => {
    if (hangTimer !== null) { clearTimer(hangTimer); hangTimer = null; } // vừa nạp xong trang mới: không còn treo
    if (startedAt === 0) return;
    const ms = now() - startedAt;
    o.log.write("info", `renderer "${o.name}" đã tạo lại sau ${ms} ms (${reason})`);
    emit({ phase: "recovered", reason, ms });
    startedAt = 0;
  });
}

export interface ProcessLike {
  on(ev: "uncaughtException" | "unhandledRejection", fn: (err: unknown) => void): unknown;
}

export interface ProcessHandlerOptions {
  /**
   * Chạy mỗi khi có lỗi chưa bắt (tối đa 1 lần/`flushEveryMs`, từng hàm bọc try/catch): ví dụ `() => store.flush()`, `() => chatStore.flush()`
   * để dữ liệu còn nằm trong bộ nhớ được ghi xuống đĩa trước khi trạng thái có thể xấu hơn. Hộp thư SQLite ghi từng giao dịch (synchronous=FULL)
   * nên không cần flush riêng.
   */
  /** Cộng thêm các hàm đăng ký qua onFatalFlush(). */
  flush?: Array<() => void>;
  flushEveryMs?: number;
  /** Giới hạn log lặp (mặc định 5 dòng / 10 s / khóa). */
  limit?: LogLimiterOptions;
}

/** Hàm flush đăng ký sau khi installProcessHandlers đã cài (index.ts biết store/chatStore, release.ts thì không). */
const fatalFlushers = new Set<() => void>();
/** Đăng ký một hàm ghi dữ liệu trong bộ nhớ xuống đĩa, chạy mỗi khi có lỗi chưa bắt. Trả về hàm gỡ. */
export function onFatalFlush(fn: () => void): () => void { fatalFlushers.add(fn); return () => { fatalFlushers.delete(fn); }; }

/**
 * Lỗi main chưa bắt: ghi log đã che + thông báo thân thiện tối đa 1 lần/phút. KHÔNG BAO GIỜ ném (kể cả khi giá trị bị ném là đối tượng
 * có toString ném lỗi), không để một lỗi lặp nuốt hết file log, và chạy các hàm flush để không mất dữ liệu đang nằm trong bộ nhớ.
 */
export function installProcessHandlers(proc: ProcessLike, log: RotatingLog, notify: (logFile: string) => void, now: () => number = Date.now, opts: ProcessHandlerOptions = {}) {
  let last = -Infinity;
  let lastFlush = -Infinity;
  const limiter = createLogLimiter(opts.limit, now);
  const flushEvery = opts.flushEveryMs ?? 2000;
  const handle = (kind: string) => (err: unknown) => {
    try {
      const text = describeError(err);
      const v = limiter.check(`${kind}:${text.split("\n", 1)[0]!.slice(0, 160)}`) /* khóa = dòng đầu (thông điệp), không kèm stack */;
      if (v.log) log.write("error", `${kind}: ${text}${v.suppressed > 0 ? ` (đã lược ${v.suppressed} lần lặp trước đó)` : ""}`);
      const t = now();
      if ((opts.flush?.length || fatalFlushers.size) && t - lastFlush >= flushEvery) {
        lastFlush = t;
        for (const f of [...(opts.flush ?? []), ...fatalFlushers]) { try { f(); } catch (e) { log.write("warn", `flush sau ${kind} lỗi: ${describeError(e)}`); } }
      }
      if (t - last < 60_000) return;
      last = t;
      try { notify(log.file); } catch { /* bỏ qua */ }
    } catch { /* bộ xử lý lỗi không bao giờ được ném: sẽ thành lỗi chưa bắt mới */ }
  };
  proc.on("uncaughtException", handle("uncaughtException"));
  proc.on("unhandledRejection", handle("unhandledRejection"));
}

import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { redact } from "../core/redact";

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
    const max = this.o.max ?? 3, windowMs = this.o.windowMs ?? 60_000, base = this.o.baseDelayMs ?? 500;
    this.times = this.times.filter((t) => now - t < windowMs);
    this.times.push(now);
    if (this.times.length > max) return { action: "give-up" };
    return { action: "reload", delayMs: base * 2 ** (this.times.length - 1) };
  }

  reset() { this.times = []; }
}

/** Phần của webContents mà attachRendererRecovery dùng. */
export interface WebContentsLike {
  on(ev: "render-process-gone", fn: (e: unknown, d: { reason: string; exitCode?: number }) => void): unknown;
  reload(): void;
  isDestroyed(): boolean;
}

/**
 * Renderer crash → tải lại (trừ khi thoát sạch), dừng khi crash dồn dập và gọi onGiveUp (ví dụ hiện thông báo).
 * Dùng thay cho các handler render-process-gone viết tay trong index.ts (người tích hợp).
 */
export function attachRendererRecovery(wc: WebContentsLike, o: { name: string; log: RotatingLog; guard?: CrashLoopGuard; onGiveUp?: () => void; before?: () => void }) {
  const guard = o.guard ?? new CrashLoopGuard();
  wc.on("render-process-gone", (_e, d) => {
    o.log.write("error", `renderer "${o.name}" dừng: ${d.reason} (mã ${d.exitCode ?? "?"})`);
    if (d.reason === "clean-exit") return;
    const decision = guard.onCrash();
    if (decision.action === "give-up") { o.log.write("error", `renderer "${o.name}" crash liên tục: ngừng tự tải lại`); o.onGiveUp?.(); return; }
    o.before?.();
    setTimeout(() => { if (!wc.isDestroyed()) wc.reload(); }, decision.delayMs);
  });
}

export interface ProcessLike {
  on(ev: "uncaughtException" | "unhandledRejection", fn: (err: unknown) => void): unknown;
}

/** Lỗi main chưa bắt: ghi log đã che + thông báo thân thiện tối đa 1 lần/phút. */
export function installProcessHandlers(proc: ProcessLike, log: RotatingLog, notify: (logFile: string) => void, now: () => number = Date.now) {
  let last = -Infinity;
  const handle = (kind: string) => (err: unknown) => {
    const e = err as Error;
    log.write("error", `${kind}: ${e?.stack ?? e?.message ?? String(err)}`);
    if (now() - last < 60_000) return;
    last = now();
    try { notify(log.file); } catch { /* bỏ qua */ }
  };
  proc.on("uncaughtException", handle("uncaughtException"));
  proc.on("unhandledRejection", handle("unhandledRejection"));
}

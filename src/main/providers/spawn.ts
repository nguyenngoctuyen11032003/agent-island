import { execFile, spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { redact } from "../../core/redact";

/**
 * Chạy một CLI cho trợ lý — dùng chung cho mọi provider.
 *  - spawn bằng MẢNG tham số, không shell (không nối chuỗi lệnh, không diễn giải ký tự đặc biệt);
 *  - prompt đi qua stdin (dòng lệnh Windows giới hạn ~32 K ký tự);
 *  - timeout + AbortSignal → giết CẢ CÂY tiến trình (Windows: taskkill /T /F, vì CLI có thể sinh tiến trình con);
 *  - giới hạn tổng đầu ra và độ dài một dòng; bỏ mã ANSI; stderr giữ phần cuối, đã che secret.
 */
export interface SpawnOpts {
  exe: string;
  args: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdin?: string;
  /** Tổng thời gian tối đa (ms). 0/undefined = không giới hạn. */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Tổng byte stdout tối đa (mặc định 8 MB). Vượt → dừng tiến trình, truncated=true. */
  maxBytes?: number;
  /** Một dòng dài hơn mức này bị bỏ (mặc định 2 MB). */
  maxLineBytes?: number;
  onLine(line: string): void;
}

export interface ExitInfo {
  code: number | null;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
  truncated: boolean;
  /** Lỗi khi spawn (ENOENT, EACCES…). */
  error?: string;
}

export interface SpawnDeps {
  spawn?: typeof nodeSpawn;
  killTree?: (child: ChildProcess) => void;
}

const STDERR_KEEP = 16_000;
// CSI / OSC / các mã thoát đơn.
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
export const stripAnsi = (s: string) => s.replace(ANSI, "");

/** Giết tiến trình và mọi tiến trình con. */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === "win32") {
    execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 5000 }, () => {
      try { child.kill(); } catch { /* đã thoát */ }
    });
  } else {
    try { child.kill("SIGKILL"); } catch { /* đã thoát */ }
  }
}

export function runLines(o: SpawnOpts, deps: SpawnDeps = {}): Promise<ExitInfo> {
  const maxBytes = o.maxBytes ?? 8 * 1024 * 1024;
  const maxLine = o.maxLineBytes ?? 2 * 1024 * 1024;
  const kill = deps.killTree ?? killTree;
  const base = { code: null, stderr: "", timedOut: false, cancelled: false, truncated: false };
  if (o.signal?.aborted) return Promise.resolve({ ...base, cancelled: true });

  return new Promise<ExitInfo>((resolve) => {
    let child: ChildProcess;
    try {
      child = (deps.spawn ?? nodeSpawn)(o.exe, [...o.args], { cwd: o.cwd, env: o.env, windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      resolve({ ...base, error: (e as Error).message });
      return;
    }
    let buf = "", total = 0, skipping = false, stderr = "";
    let timedOut = false, cancelled = false, truncated = false, spawnError: string | undefined, settled = false;
    const stop = () => kill(child);
    const onAbort = () => { cancelled = true; stop(); };
    o.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = o.timeoutMs ? setTimeout(() => { timedOut = true; stop(); }, o.timeoutMs) : undefined;

    const emit = (line: string) => {
      const l = stripAnsi(line).replace(/\r$/, "");
      if (l.trim()) { try { o.onLine(l); } catch { /* lỗi của bên nhận không làm hỏng luồng đọc */ } }
    };
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (truncated || cancelled || timedOut) return;
      total += Buffer.byteLength(chunk);
      if (total > maxBytes) { truncated = true; stop(); return; }
      buf += chunk;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (skipping) { skipping = false; continue; }
        if (line.length > maxLine) continue;
        emit(line);
      }
      if (buf.length > maxLine) { buf = ""; skipping = true; } // dòng quá dài: bỏ tới hết dòng
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (c: string) => { stderr = (stderr + c).slice(-STDERR_KEEP); });

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", onAbort);
      if (buf && !skipping && !truncated && !cancelled && !timedOut) emit(buf);
      resolve({ code, stderr: redact(stripAnsi(stderr)).trim(), timedOut, cancelled, truncated, ...(spawnError ? { error: spawnError } : {}) });
    };
    child.on("error", (e) => { spawnError = `${(e as NodeJS.ErrnoException).code ?? ""} ${e.message}`.trim(); finish(null); });
    child.on("close", (code) => finish(code));

    child.stdin?.on("error", () => { /* tiến trình đóng stdin sớm */ });
    if (o.stdin !== undefined) child.stdin?.end(o.stdin, "utf8");
    else child.stdin?.end();
  });
}

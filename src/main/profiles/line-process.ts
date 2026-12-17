import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

/**
 * Tiến trình con thường trú in từng dòng (dùng cho probe PowerShell/C#). Electron-free; `spawnFn` tiêm được để test.
 * stop(): đóng stdin (probe C# thấy EOF và tự thoát), nếu còn sống sau 1,5 s thì mới kill.
 */
export type SpawnFn = (file: string, args: string[], opts: { windowsHide: boolean }) => ChildProcessWithoutNullStreams;

export const MAX_LINE_BUFFER = 64 * 1024;

export function spawnLineProcess(
  file: string,
  args: string[],
  onLine: (line: string) => void,
  onExit: (err: Error) => void,
  spawnFn: SpawnFn = spawn as unknown as SpawnFn,
): () => void {
  let stopped = false;
  let p: ChildProcessWithoutNullStreams;
  try { p = spawnFn(file, args, { windowsHide: true }); }
  catch (e) { queueMicrotask(() => { if (!stopped) { stopped = true; onExit(e as Error); } }); return () => { stopped = true; }; }
  let buf = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (c: string) => {
    buf += c;
    if (buf.length > MAX_LINE_BUFFER) buf = ""; // dòng quá dài không có xuống dòng: bỏ, tránh phình bộ nhớ
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (l) { try { onLine(l); } catch { /* người nghe hỏng không làm sập luồng đọc */ } }
    }
  });
  p.stderr.on("data", () => { /* im lặng */ });
  p.stdin.on("error", () => { /* EPIPE khi đã chết */ });
  p.on("error", (e) => { if (!stopped) { stopped = true; onExit(e); } });
  p.on("exit", (code) => { if (!stopped) { stopped = true; onExit(new Error(`probe thoát (mã ${code ?? "?"})`)); } });
  return () => {
    if (stopped) { try { p.kill(); } catch { /* đã chết */ } return; }
    stopped = true;
    try { p.stdin.end(); } catch { /* bỏ qua */ }
    const t = setTimeout(() => { try { p.kill(); } catch { /* đã chết */ } }, 1500);
    t.unref?.();
    p.once("exit", () => clearTimeout(t));
  };
}

export interface SuperviseOptions {
  /** Khởi động tiến trình dòng; trả hàm dừng. */
  start(onLine: (line: string) => void, onExit: (err: Error) => void): () => void;
  onLine(line: string): void;
  /** Gọi khi tiến trình chết ngoài ý muốn (trước khi lên lịch khởi động lại). */
  onDead?(err: Error): void;
  backoff?: { initialMs: number; maxMs: number };
}
/** Giữ một tiến trình dòng luôn sống: chết thì khởi động lại, lùi dần 1 s → 60 s; có dòng đầu thì đặt lại bộ đếm. */
export function superviseLineProcess(o: SuperviseOptions): { start(): void; stop(): void } {
  const bo = o.backoff ?? { initialMs: 1000, maxMs: 60_000 };
  let running = false, attempt = 0;
  let stopFn: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const launch = () => {
    timer = undefined;
    if (!running) return;
    let dead = false;
    const stop = o.start(
      (l) => { if (!dead) { attempt = 0; o.onLine(l); } },
      (err) => {
        if (dead) return;
        dead = true; stopFn = undefined;
        try { o.onDead?.(err); } catch { /* bỏ qua */ }
        if (!running) return;
        const wait = Math.min(bo.maxMs, bo.initialMs * 2 ** attempt);
        attempt++;
        timer = setTimeout(launch, wait);
      },
    );
    if (!dead) stopFn = () => { dead = true; stop(); };
  };
  return {
    start() { if (running) return; running = true; attempt = 0; launch(); },
    stop() {
      running = false;
      if (timer) { clearTimeout(timer); timer = undefined; }
      const s = stopFn; stopFn = undefined;
      try { s?.(); } catch { /* đã chết */ }
    },
  };
}

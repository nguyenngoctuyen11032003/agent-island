/**
 * Danh sách tên tiến trình đang chạy cho nhắc theo ứng dụng. CHỈ tên tiến trình (không cửa sổ, không tiêu đề, không đường dẫn, không vị trí).
 * Dùng `tasklist /FO CSV /NH` (có sẵn trong Windows). `run` được tiêm để test không chạy tiến trình thật.
 */
import { execFile } from "node:child_process";

export type RunFn = (cmd: string, args: readonly string[], timeoutMs: number) => Promise<string>;

/** Đọc đầu ra `tasklist /FO CSV /NH`: mỗi dòng `"Tên.exe","PID",…`. Dòng hỏng bị bỏ; trả về tên duy nhất. */
export function parseTasklistCsv(out: string): string[] {
  const names = new Set<string>();
  for (const line of String(out ?? "").split(/\r?\n/)) {
    const m = /^"([^"]{1,128})"\s*,/.exec(line.trim());
    if (m && m[1]) names.add(m[1]);
  }
  return [...names];
}

export const realRun: RunFn = (cmd, args, timeoutMs) => new Promise((resolve, reject) => {
  execFile(cmd, [...args], { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: "utf8" }, (e, stdout) => (e ? reject(e) : resolve(String(stdout))));
});

/** Trên hệ không phải Windows trả rỗng (dịch vụ coi là lần đọc hỏng, không bắn gì). */
export function createProcessLister(opts: { run?: RunFn; platform?: string; timeoutMs?: number } = {}): () => Promise<string[]> {
  const run = opts.run ?? realRun;
  const platform = opts.platform ?? process.platform;
  const timeout = opts.timeoutMs ?? 5000;
  return async () => {
    if (platform !== "win32") return [];
    return parseTasklistCsv(await run("tasklist.exe", ["/FO", "CSV", "/NH"], timeout));
  };
}

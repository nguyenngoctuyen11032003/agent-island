import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../paths";

/** Ghi script PowerShell ra ~/.agent-island/ (có BOM để PS 5.1 đọc UTF-8). */
export function writeScript(name: string, body: string): string {
  mkdirSync(DATA_DIR, { recursive: true });
  const p = join(DATA_DIR, name);
  const content = "\ufeff" + body;
  // Nội dung không đổi: không ghi lại (PowerShell đang chạy script này giữ khóa file → EBUSY trên Windows).
  try { if (readFileSync(p, "utf8") === content) return p; } catch { /* chưa có file */ }
  try { writeFileSync(p, content); return p; }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EBUSY" && (e as NodeJS.ErrnoException).code !== "EPERM") throw e;
    // File đang bị khóa (bản cũ của app vẫn chạy script): ghi sang tên khác theo PID.
    const alt = join(DATA_DIR, name.replace(/\.ps1$/i, `.${process.pid}.ps1`));
    writeFileSync(alt, content);
    return alt;
  }
}

export function runPs(script: string, args: string[] = [], timeout = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, ...args], { timeout, windowsHide: true, maxBuffer: 4 << 20 }, (e, out) => (e ? reject(e) : resolve(out)));
  });
}

/** PowerShell sống lâu hơn app một chút: Windows giết con trực tiếp ngay khi app chết, còn con của cmd.exe thì không, nên script kịp thấy stdin đóng và dọn dẹp. */
export const looseArgs = (script: string): string[] => ["/d", "/s", "/c", `"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${script}""`];
export function spawnLoose(script: string): ChildProcessWithoutNullStreams {
  return spawn("cmd.exe", looseArgs(script), { windowsHide: true, windowsVerbatimArguments: true, stdio: ["pipe", "pipe", "pipe"] });
}

/** Tiến trình PowerShell thường trú, giao tiếp theo dòng JSON. */
export function spawnPs(script: string, onLine: (l: string) => void): ChildProcessWithoutNullStreams {
  return spawnLines("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script], onLine);
}

/** Tiến trình con thường trú in từng dòng (PowerShell hoặc exe biên dịch sẵn), stdin nhận lệnh. */
export function spawnLines(file: string, args: string[], onLine: (l: string) => void): ChildProcessWithoutNullStreams {
  const p = spawn(file, args, { windowsHide: true });
  let buf = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (c: string) => {
    buf += c;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) onLine(l); }
  });
  p.stderr.on("data", () => { /* im lặng */ });
  // Không để lỗi luồng (EPIPE khi PowerShell đã chết, ENOENT) làm sập tiến trình chính.
  p.on("error", () => { /* "exit" sẽ báo lỗi module */ });
  p.stdin.on("error", () => { /* bỏ qua */ });
  return p;
}

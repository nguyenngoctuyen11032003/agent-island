/** Đọc phần CUỐI một file nhật ký (không nạp cả file vào RAM). Không bao giờ ném. Việc che bí mật làm ở `buildDiagnostics`, không ở đây. */
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import type { DiagLog } from "../../core/health-diag";

export function tailLines(file: string, maxBytes = 256 * 1024, maxLines = 400): string[] {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const size = fstatSync(fd).size;
    const len = Math.min(size, maxBytes);
    if (len <= 0) return [];
    const buf = Buffer.alloc(len);
    let got = 0;
    while (got < len) { const n = readSync(fd, buf, got, len - got, size - len + got); if (n <= 0) break; got += n; }
    let text = buf.subarray(0, got).toString("utf8");
    if (size > len) text = text.slice(text.indexOf("\n") + 1); // bỏ dòng đầu có thể bị cắt dở
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
    return lines.slice(-maxLines);
  } catch { return []; } finally { if (fd !== undefined) { try { closeSync(fd); } catch { /* bỏ qua */ } } }
}

/** `main.log` (mới nhất) và `main.log.1` (xoay vòng trước đó) trong thư mục nhật ký. */
export function readLogs(dir: string, maxLines = 400): DiagLog[] {
  const out: DiagLog[] = [];
  for (const name of ["main.log.1", "main.log"]) {
    const lines = tailLines(join(dir, name), 256 * 1024, maxLines);
    if (lines.length) out.push({ name, lines });
  }
  return out;
}

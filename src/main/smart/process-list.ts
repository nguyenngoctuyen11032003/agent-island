import { execFile } from "node:child_process";
import { parseTasklistCsv } from "../../adapters/process-watch";
import { procNameSet } from "../../core/smart-capture";

/**
 * Tên các tiến trình CÔNG CỤ CHỤP/QUAY đang chạy (đã lọc theo danh sách đã biết, không giữ danh sách tiến trình của người dùng).
 * `tasklist /FO CSV /NH` (không shell, đối số cố định, hạn 6 s). Lỗi/không phải Windows → null (không biết, KHÔNG phải "không có").
 */
export function listCaptureProcesses(platform: NodeJS.Platform = process.platform): Promise<Set<string> | null> {
  if (platform !== "win32") return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile("tasklist.exe", ["/FO", "CSV", "/NH"], { timeout: 6000, windowsHide: true, maxBuffer: 4 << 20 }, (e, out) => {
      if (e) return resolve(null);
      resolve(procNameSet(parseTasklistCsv(String(out)).map((p) => p.name)));
    });
  });
}

/**
 * Lưu bền thống kê tập trung: `<dir>/focus.json`. KHÔNG import "electron": thư mục, fs, đồng hồ đều truyền vào.
 * Ghi nguyên tử (file tạm rồi đổi tên). JSON hỏng/quá lớn → đổi tên `focus.json.corrupt-<ms>` và bắt đầu rỗng.
 */
import * as nodeFs from "node:fs";
import { join } from "node:path";
import { emptyLog, sanitizeLog, type FocusLog } from "../../core/focus-stats";

export const FOCUS_FILE = "focus.json";
const MAX_BYTES = 2 * 1024 * 1024;

export interface FocusFs {
  readFileSync(p: string, enc: "utf8"): string;
  writeFileSync(p: string, data: string): void;
  renameSync(from: string, to: string): void;
  mkdirSync(p: string, opts: { recursive: true }): unknown;
  statSync(p: string): { size: number };
  unlinkSync(p: string): void;
}
const defaultFs = nodeFs as unknown as FocusFs;

export interface FocusStore {
  log: FocusLog;
  /** Ghi ra đĩa; false nếu lỗi (dữ liệu trong RAM vẫn giữ). */
  save(): boolean;
  /** Đường dẫn file đã đổi tên nếu lần nạp gặp file hỏng. */
  readonly corruptBackup?: string;
}

export function openFocusStore(dir: string, fs: FocusFs = defaultFs, now: () => number = Date.now): FocusStore {
  const file = join(dir, FOCUS_FILE);
  let corruptBackup: string | undefined;
  let log = emptyLog();
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ghi sau sẽ báo lỗi */ }

  let text: string | undefined;
  try {
    if (fs.statSync(file).size > MAX_BYTES) throw new Error("quá lớn");
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as { code?: string }).code !== "ENOENT") text = "\u0000bad"; // không đọc được / quá lớn: coi như hỏng
  }
  if (text !== undefined) {
    try {
      const raw = JSON.parse(text) as unknown;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("không phải đối tượng");
      log = sanitizeLog(raw, now());
    } catch {
      const bak = `${file}.corrupt-${now()}`;
      try { fs.renameSync(file, bak); corruptBackup = bak; } catch { /* thôi */ }
      log = emptyLog();
    }
  }

  return {
    get log() { return log; },
    set log(v: FocusLog) { log = v; },
    get corruptBackup() { return corruptBackup; },
    save() {
      const tmp = `${file}.${now()}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify(log));
        fs.renameSync(tmp, file);
        return true;
      } catch {
        try { fs.unlinkSync(tmp); } catch { /* không có thì thôi */ }
        return false;
      }
    },
  };
}

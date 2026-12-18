/**
 * Lưu bền thống kê tập trung: `<dir>/focus.json`. KHÔNG import "electron": thư mục, fs, đồng hồ đều truyền vào.
 * Ghi nguyên tử (file tạm rồi đổi tên) + `focus.json.bak` xoay 10 phút/lần (safe-fs, M11). JSON hỏng/quá lớn → khôi phục từ .bak (báo qua safe-fs);
 * không còn bản nào dùng được → đổi tên `focus.json.corrupt-<ms>` và bắt đầu rỗng.
 */
import * as nodeFs from "node:fs";
import { join } from "node:path";
import { emptyLog, sanitizeLog, type FocusLog } from "../../core/focus-stats";
import { nodeOps, readJsonSafe, writeAtomic, type SafeFsOps } from "../safe-fs";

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

/** FocusFs (tối thiểu, test thay bằng RAM) → tầng của safe-fs. fs thật dùng `nodeOps` (có fsync). */
function opsOf(fs: FocusFs): SafeFsOps {
  if (fs === defaultFs) return nodeOps;
  return {
    readFileSync: (p, e) => fs.readFileSync(p, e),
    writeFileSync: (p, d) => fs.writeFileSync(p, String(d)),
    renameSync: (a, b) => fs.renameSync(a, b),
    unlinkSync: (p) => fs.unlinkSync(p),
    mkdirSync: (p, o) => fs.mkdirSync(p, o),
    existsSync: (p) => { try { fs.statSync(p); return true; } catch { return false; } },
    statSync: (p) => fs.statSync(p),
  };
}

export function openFocusStore(dir: string, fs: FocusFs = defaultFs, now: () => number = Date.now): FocusStore {
  const file = join(dir, FOCUS_FILE);
  const ops = opsOf(fs);
  let corruptBackup: string | undefined;
  let log = emptyLog();
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ghi sau sẽ báo lỗi */ }

  const r = readJsonSafe<FocusLog>(file, {
    fs: ops, now, label: "focus", maxBytes: MAX_BYTES,
    shape: (raw) => (raw && typeof raw === "object" && !Array.isArray(raw) ? sanitizeLog(raw, now()) : undefined),
    quarantine: (f, t) => `${f}.corrupt-${t}`,
  });
  if (r.value) log = r.value;
  corruptBackup = r.quarantinedTo;

  return {
    get log() { return log; },
    set log(v: FocusLog) { log = v; },
    get corruptBackup() { return corruptBackup; },
    save() {
      try {
        // Tên file tạm giữ như cũ (`<file>.<ms>.tmp`); safe-fs dọn nó nếu lỗi.
        writeAtomic(file, JSON.stringify(log), { fs: ops, now, tmpPath: `${file}.${now()}.tmp`, backup: { minIntervalMs: 600_000 } });
        return true;
      } catch { return false; }
    },
  };
}

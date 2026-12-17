import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { EMPTY_SEEN, parseSeenState, type UpdateSeenState } from "../../core/update-policy";
import type { SeenStore } from "../updater";

/** Đọc JSON; không có/hỏng → null (kèm cờ `corrupt` khi tệp có nhưng không đọc được). */
export function readJsonFile(file: string): { value: unknown; corrupt: boolean } {
  let text: string;
  try { text = readFileSync(file, "utf8"); } catch { return { value: null, corrupt: false }; }
  try { return { value: JSON.parse(text) as unknown, corrupt: false }; } catch { return { value: null, corrupt: true }; }
}

/**
 * Ghi NGUYÊN TỬ: ghi tệp tạm cùng thư mục → fsync → đổi tên đè (cùng ổ đĩa nên là một thao tác). Mất điện giữa chừng thì
 * hoặc còn bản cũ nguyên vẹn, hoặc đã có bản mới đầy đủ; không bao giờ còn tệp nửa vời. Quyền 0600. Ném lỗi nếu ghi hỏng.
 */
export function writeJsonAtomic(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeSync(fd, JSON.stringify(value));
    fsyncSync(fd);
  } catch (e) {
    closeSync(fd);
    rmSync(tmp, { force: true });
    throw e;
  }
  closeSync(fd);
  try { renameSync(tmp, file); } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

/** Kho seq/lược đồ đã thấy, lưu ở tệp riêng trong thư mục dữ liệu. Tệp hỏng → coi như rỗng và báo qua `onCorrupt`. */
export function createFileSeenStore(file: string, onCorrupt?: () => void): SeenStore {
  return {
    load(): UpdateSeenState {
      const r = readJsonFile(file);
      if (r.corrupt) onCorrupt?.();
      return r.value === null ? { ...EMPTY_SEEN, seen: {}, retired: [] } : parseSeenState(r.value);
    },
    save(s) { writeJsonAtomic(file, s); },
  };
}

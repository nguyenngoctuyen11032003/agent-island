import { readJsonSafe, writeJsonAtomic } from "../safe-fs";

/**
 * Đọc/ghi an toàn cho hai kho nhỏ trước đây ghi thẳng (`writeFileSync`): khóa API của trợ lý (secrets.json) và lịch hẹn (schedules.json).
 * Định dạng file KHÔNG đổi (secrets: `{"key":"<base64 đã mã hóa>"}` hoặc `{}`; schedules: `{"items":[…]}` gọn một dòng).
 * Ghi tạm → fsync → đổi tên: chết giữa chừng không để lại file cụt; hỏng thì dùng bản trước (`.bak`) hoặc báo "mất" (trang Sức khỏe).
 */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Khóa đã mã hóa bằng kho hệ điều hành (base64) hoặc undefined. KHÔNG tạo `.bak`: xóa khóa rồi thì không được còn bản cũ nằm lại. */
export function readSecretsFile(file: string): { key?: string } {
  const r = readJsonSafe<{ key?: string }>(file, { label: "assistant-secrets", shape: (v) => (isObj(v) && (v.key === undefined || typeof v.key === "string") ? (v as { key?: string }) : undefined) });
  return r.value ?? {};
}
/** `encryptedKey` rỗng/null = xóa khóa (ghi `{}`). Giữ mode 0600; không sao lưu (xem trên). Ném khi không ghi được (người gọi báo lỗi). */
export function writeSecretsFile(file: string, encryptedKey: string | null): void {
  writeJsonAtomic(file, encryptedKey ? { key: encryptedKey } : {}, { mode: 0o600, backup: false });
}

export interface ScheduleItemLike { id: number }
/** Danh sách lịch hẹn; mục không phải đối tượng bị bỏ, file hỏng → bản trước hoặc rỗng. */
export function readScheduleFile<T extends ScheduleItemLike>(file: string): T[] {
  const r = readJsonSafe<{ items: T[] }>(file, {
    label: "schedule",
    shape: (v) => (isObj(v) && (v.items === undefined || Array.isArray(v.items)) ? { items: ((v.items as unknown[] | undefined) ?? []).filter((x): x is T => isObj(x) && Number.isFinite(x.id)) } : undefined),
  });
  return r.value?.items ?? [];
}
/** Không ném (lịch hẹn là phụ trợ): lỗi ghi chỉ trả false. */
export function writeScheduleFile<T>(file: string, items: readonly T[]): boolean {
  try { writeJsonAtomic(file, { items }); return true; } catch { return false; }
}

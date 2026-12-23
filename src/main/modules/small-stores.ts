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

export interface ScheduleItemLike { id: number; kind: "remind" | "ask"; at: number; text: string; repeat: "none" | "daily"; createdAt: number; /** Giờ gốc của lịch lặp (phút trong ngày). */ wall?: number }
/** Kiểm từng mục: thiếu giờ hoặc nội dung thì bỏ (hẹn giờ NaN sẽ chạy liên tục), trường phụ sai thì về mặc định. */
function cleanItem(x: unknown): ScheduleItemLike | undefined {
  if (!isObj(x) || !Number.isInteger(x.id) || typeof x.at !== "number" || !Number.isFinite(x.at) || typeof x.text !== "string" || !x.text.trim() || (x.kind !== "remind" && x.kind !== "ask")) return undefined;
  const wall = typeof x.wall === "number" && Number.isInteger(x.wall) && x.wall >= 0 && x.wall < 1440 ? { wall: x.wall } : {};
  return { id: x.id as number, kind: x.kind, at: x.at, text: x.text, repeat: x.repeat === "daily" ? "daily" : "none", createdAt: typeof x.createdAt === "number" && Number.isFinite(x.createdAt) ? x.createdAt : 0, ...wall };
}
/** Danh sách lịch hẹn; mục sai bị bỏ, file hỏng → bản trước hoặc rỗng. */
export function readScheduleFile(file: string): ScheduleItemLike[] {
  const r = readJsonSafe<{ items: ScheduleItemLike[] }>(file, {
    label: "schedule",
    shape: (v) => (isObj(v) && (v.items === undefined || Array.isArray(v.items)) ? { items: ((v.items as unknown[] | undefined) ?? []).map(cleanItem).filter((x) => x !== undefined) } : undefined),
  });
  return r.value?.items ?? [];
}
/** Không ném (lịch hẹn là phụ trợ): lỗi ghi chỉ trả false. */
export function writeScheduleFile<T>(file: string, items: readonly T[]): boolean {
  try { writeJsonAtomic(file, { items }); return true; } catch { return false; }
}

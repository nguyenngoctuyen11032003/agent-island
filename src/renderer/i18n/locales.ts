/**
 * Ngôn ngữ thêm bằng tệp JSON (Prompt 16.4): người đóng góp dịch một tệp `<mã>.json`, không phải sửa mã.
 * Tệp có dạng { "meta": { "code": "fr", "name": "Français", "tag": "fr-FR" }, "strings": { "<ns>.<khóa>": "…", "<khóa gốc>": "…" } }.
 * Khóa lấy từ `node scripts/i18n-check.mjs --template` (xuất toàn bộ khóa kèm bản en). Kiểm thiếu chuỗi: `node scripts/i18n-check.mjs --locale <tệp>`.
 * Chuỗi thiếu rơi về en rồi vi (không bao giờ hiện khóa trần với người dùng khi có bản en).
 * Lưu ý: bật ngôn ngữ mới trong Cài đặt còn cần mở rộng kiểu `Lang` và mảnh cài đặt `language` (xem NOTES/g12-onb.md, YÊU CẦU).
 */
import { checkLocaleFile, type FlatBase, type LocaleFile, type Problem } from "./check";
import { registerLocaleTag } from "./format";

const OVERLAYS = new Map<string, Readonly<Record<string, string>>>();
const NAMES = new Map<string, string>();

/** Đăng ký một tệp ngôn ngữ đã đọc từ JSON. `base` = bộ gốc phẳng để kiểm (bỏ trống thì chỉ kiểm hình dạng). Lỗi ở mức "error" thì KHÔNG đăng ký. */
export function registerLocale(file: unknown, base: FlatBase = {}): { ok: true; code: string; problems: Problem[] } | { ok: false; problems: Problem[] } {
  const problems = checkLocaleFile(file, base);
  // Thiếu khóa chỉ là cảnh báo khi đăng ký lúc chạy (dịch dở vẫn dùng được nhờ rơi về en); CI mới đòi đủ.
  const fatal = problems.filter((p) => p.sev === "error" && p.kind !== "missing");
  if (fatal.length) return { ok: false, problems };
  const f = file as LocaleFile;
  OVERLAYS.set(f.meta.code, Object.freeze({ ...f.strings }));
  NAMES.set(f.meta.code, f.meta.name);
  if (f.meta.tag) registerLocaleTag(f.meta.code, f.meta.tag);
  return { ok: true, code: f.meta.code, problems };
}

export const unregisterLocale = (code: string): void => { OVERLAYS.delete(code); NAMES.delete(code); };
export const extraLanguages = (): Array<{ code: string; name: string }> => [...NAMES].map(([code, name]) => ({ code, name }));
/** Bản dịch của một khóa phẳng trong ngôn ngữ thêm bằng JSON; undefined nếu không có (gọi tiếp en/vi). */
export const overlayLookup = (lang: string, flatKey: string): string | undefined => OVERLAYS.get(lang)?.[flatKey];

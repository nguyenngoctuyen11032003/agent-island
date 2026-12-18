/**
 * Chuỗi đến từ model (hoặc từ tiêu đề cửa sổ/ứng dụng đang mở) là DỮ LIỆU KHÔNG TIN CẬY: trước khi hiện ra giao diện, ghi nhật ký
 * hoặc đưa lại cho model, phải bỏ ký tự điều khiển, ký tự hai chiều (bidi, đảo chiều chữ để đánh lừa mắt) và ký tự rộng bằng không.
 * THUẦN.
 */

// C0 (trừ tab/xuống dòng, xử lý riêng), DEL, C1, bidi (LRM/RLM/ALM, LRE…RLO, LRI…PDI), zero-width, BOM, dấu phân tách dòng/đoạn, tag chars.
const BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e007f}]/gu;

/** Làm sạch chuỗi một dòng: bỏ ký tự nguy hiểm, gộp khoảng trắng, cắt còn `max` ký tự (thêm "…"). */
export function sanitizeLine(input: unknown, max = 200): string {
  if (typeof input !== "string") return "";
  const s = input.replace(BAD, "").replace(/\s+/g, " ").trim();
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, Math.max(0, max - 1)).join("") + "…" : s;
}

/** Cho văn bản nhiều dòng (giữ xuống dòng và tab, bỏ phần còn lại). */
export function sanitizeBlock(input: unknown, max = 4000): string {
  if (typeof input !== "string") return "";
  const s = input.replace(BAD, "").replace(/\r\n?/g, "\n");
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, Math.max(0, max - 1)).join("") + "…" : s;
}

/** Có ký tự điều khiển/bidi cần bỏ không (để đầu vào bị từ chối thay vì lặng lẽ sửa, ví dụ tên ứng dụng). */
export function hasHiddenChars(input: string): boolean {
  BAD.lastIndex = 0;
  const r = BAD.test(input);
  BAD.lastIndex = 0;
  return r;
}

/**
 * Đóng khung một chuỗi không tin cậy khi đưa cho model: luôn là chuỗi JSON (dấu nháy + thoát), nên không thể "thoát khỏi" khung bằng cách chèn
 * xuống dòng/dấu nháy giả; model được dặn coi nội dung trong khung là dữ liệu.
 */
export function quoteUntrusted(input: unknown, max = 200): string {
  return JSON.stringify(sanitizeLine(input, max));
}

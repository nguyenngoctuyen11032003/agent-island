/**
 * Làm sạch văn bản hiển thị của plugin (Live Activity). Kết quả là VĂN BẢN THUẦN một dòng:
 * không ký tự điều khiển, không ký tự đổi chiều chữ (bidi), không ký tự vô hình nguy hiểm, không surrogate lẻ.
 * Giữ nguyên emoji (kể cả ZWJ, VS16) và dấu tổ hợp (chuẩn hóa NFC, tối đa 3 dấu tổ hợp liên tiếp).
 */

import { redact } from "./redact";

const WS_CONTROLS = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x85, 0x2028, 0x2029]);

function isSpaceLike(cp: number): boolean {
  return cp === 0x20 || cp === 0xa0 || (cp >= 0x2000 && cp <= 0x200a) || cp === 0x202f || cp === 0x205f || cp === 0x3000 || cp === 0x1680;
}

/** Ký tự bị LOẠI hẳn (không thay bằng khoảng trắng). */
function isStripped(cp: number): boolean {
  if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) return true; // điều khiển C0/C1 (ký tự trắng đã xử lý trước)
  if (cp === 0x00ad || cp === 0x034f || cp === 0x061c || cp === 0x115f || cp === 0x1160 || cp === 0x17b4 || cp === 0x17b5) return true;
  if (cp >= 0x180b && cp <= 0x180f) return true;
  if (cp === 0x200b || cp === 0x200e || cp === 0x200f) return true; // zero-width space, LRM, RLM (ZWNJ/ZWJ 200C/200D được giữ)
  if (cp >= 0x202a && cp <= 0x202e) return true; // bidi embedding/override
  if (cp >= 0x2060 && cp <= 0x206f) return true; // word joiner, ký tự vô hình, bidi isolate 2066–2069, deprecated
  if (cp === 0x2800 || cp === 0x3164 || cp === 0xffa0) return true; // braille trống, hangul filler
  if (cp >= 0xfe00 && cp <= 0xfe0d) return true; // variation selector (giữ FE0E/FE0F cho emoji)
  if (cp === 0xfeff) return true;
  if (cp >= 0xfff9 && cp <= 0xfffc) return true;
  if ((cp & 0xfffe) === 0xfffe) return true; // ký tự không dùng U+FFFE/FFFF và cùng mẫu ở các mặt phẳng khác
  if (cp >= 0xfdd0 && cp <= 0xfdef) return true;
  if (cp >= 0x1d173 && cp <= 0x1d17a) return true; // định dạng nhạc
  if (cp >= 0xe0000 && cp <= 0xe0fff) return true; // tag, variation selector bổ sung
  return false;
}

const MARK_RE = /^\p{M}$/u;
const MAX_MARK_RUN = 3;

/**
 * Làm sạch + chuẩn hóa NFC + trim. Không cắt độ dài (người gọi tự kiểm giới hạn). Không ném. LŨY ĐẲNG: cleanText(cleanText(x)) === cleanText(x).
 * Chuẩn hóa NFC có thể ĐỔI số dấu tổ hợp (ví dụ U+0344 → U+0308 U+0301 nở 1 thành 2) nên một lượt chưa chắc giữ trần MAX_MARK_RUN dấu liên tiếp:
 * lặp tới điểm cố định (thường đúng một lượt; tối đa 4 lượt, mỗi lượt không làm chuỗi dài thêm quá mức).
 */
export function cleanText(input: string): string {
  if (typeof input !== "string") return "";
  let cur = cleanOnce(input);
  for (let i = 0; i < 4; i++) {
    const next = cleanOnce(cur);
    if (next === cur) break;
    cur = next;
  }
  return cur;
}

function cleanOnce(input: string): string {
  let out = "";
  let markRun = 0;
  let lastSpace = false;
  for (const ch of input) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0xd800 && cp <= 0xdfff) continue; // surrogate lẻ
    if (WS_CONTROLS.has(cp) || isSpaceLike(cp)) {
      if (!lastSpace) { out += " "; lastSpace = true; }
      markRun = 0;
      continue;
    }
    if (isStripped(cp)) continue;
    if (cp >= 0x300 && MARK_RE.test(ch)) {
      markRun++;
      if (markRun > MAX_MARK_RUN) continue;
    } else markRun = 0;
    lastSpace = false;
    out += ch;
  }
  return out.normalize("NFC").trim();
}

/** Số ký tự theo điểm mã Unicode (emoji tính 1). */
export function codePointLength(s: string): number {
  let n = 0;
  for (const _ of s) { void _; n++; }
  return n;
}

/**
 * Cắt chuỗi hiển thị của tên khóa lạ để đưa vào `field` của lỗi (không chứa điều khiển, ngắn).
 * Tên khóa do người gửi chọn nên có thể chính là một bí mật (khóa API/token dùng làm tên khóa): che trước khi đưa vào lỗi/log.
 */
export function safeFieldName(key: string): string {
  return redact(cleanText(cleanText(String(key).slice(0, 80)).slice(0, 40)));
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

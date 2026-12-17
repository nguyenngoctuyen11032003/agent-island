import { redact } from "./redact";

/**
 * Nhận diện nội dung clipboard "trông giống" mật khẩu / mã OTP / khóa bí mật (Prompt 12.4). Lõi thuần: không điện toán nặng,
 * thời gian tuyến tính theo độ dài. Nguyên tắc: **bỏ nhầm còn hơn lưu nhầm** — mơ hồ thì coi là nhạy cảm; riêng văn bản thường
 * (nhiều chữ, có khoảng trắng, URL, đường dẫn, mã nguồn, ngày giờ, số điện thoại, hash, mã sản phẩm, định danh) phải được giữ.
 */

/** Số loại ký tự trong chuỗi: chữ thường, chữ HOA, chữ số, ký hiệu (mọi ký tự còn lại, không tính khoảng trắng). */
export function charClasses(s: string): number {
  let lo = 0, up = 0, dg = 0, sy = 0;
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c >= 97 && c <= 122) lo = 1;
    else if (c >= 65 && c <= 90) up = 1;
    else if (c >= 48 && c <= 57) dg = 1;
    else if (c <= 32) continue;
    else if (c < 128) sy = 1;
    else if (/\p{Ll}/u.test(ch)) lo = 1;
    else if (/\p{Lu}/u.test(ch)) up = 1;
    else if (/\p{Nd}/u.test(ch)) dg = 1;
    else sy = 1;
  }
  return lo + up + dg + sy;
}

/** Entropy Shannon (bit/ký tự) của chuỗi. */
export function entropyBits(s: string): number {
  if (!s) return 0;
  const freq = new Map<string, number>();
  let n = 0;
  for (const ch of s) { freq.set(ch, (freq.get(ch) ?? 0) + 1); n++; }
  let h = 0;
  for (const c of freq.values()) { const p = c / n; h -= p * Math.log2(p); }
  return h;
}

// ───────────────────────── Cấu trúc "bình thường" của một token liền ─────────────────────────
const URL_RE = /^(?:[a-z][a-z0-9+.-]{1,15}:\/\/|www\.|mailto:|tel:)\S+$/i;
const EMAIL_RE = /^[^\s@/\\]+@[^\s@/\\]+\.[A-Za-z]{2,}$/;
const WIN_PATH_RE = /^(?:[A-Za-z]:[\\/]|\\\\)\S*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T_]\d{2}[:.]?\d{2}(?:[:.]?\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const MAC_RE = /^[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}$/i;
const IPV6_RE = /^[0-9a-f:.]+$/i;
const SEMVER_RE = /^v?\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/;
const NUMBERISH_RE = /^[+\-$€£¥₫]?\d[\d.,]*[A-Za-z%₫$€]{0,4}$/;
const HOST_PORT_RE = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d{1,5})?(?:\/\S*)?$/i;

/** Một đoạn của định danh/tên tệp: chữ, số, chữ+số hoặc số+chữ (không xen kẽ lung tung như "xK9mP"). */
const SEGMENT_RE = /^(?:\p{L}+|\d+|\p{L}+\d+|\d+\p{L}+)$/u;

/** Định danh/tên tệp/slug/mã sản phẩm: các đoạn "sạch" nối bằng - _ . (tối đa một ký tự mở đầu @ # $). */
function isIdentifierLike(raw: string): boolean {
  let t = raw;
  if (/^[@#$]/.test(t)) t = t.slice(1);
  t = t.replace(/^[-_.]+/, "").replace(/[-_.]+$/, "");
  if (!t) return false;
  const segs = t.split(/[-_.]+/);
  if (segs.length > 12 || !/^[\p{L}\p{N}_.-]+$/u.test(t)) return false;
  if (segs.length === 1) {
    const s = segs[0]!;
    // Một đoạn duy nhất: chỉ tha chữ + số cuối kiểu camelCase / tên sản phẩm ("getItem2", "iPhone15").
    // "Welcome123", "Summer2024" (Hoa đầu, thường, rồi số) là dạng mật khẩu phổ biến nhất nên KHÔNG tha.
    if (/^\p{L}+$/u.test(s) || /^\d+$/.test(s)) return true;
    if (/^\p{Lu}\p{Ll}+\d+$/u.test(s)) return false;
    return /^\p{L}+\d+$/u.test(s);
  }
  return segs.every((s) => SEGMENT_RE.test(s));
}

function isPathLike(t: string): boolean {
  if (WIN_PATH_RE.test(t)) return true;
  if (!/[\\/]/.test(t)) return false;
  const parts = t.split(/[\\/]+/);
  return parts.every((p) => p === "" || p === "~" || p === "." || p === ".." || isIdentifierLike(p));
}

/** Token liền trông như dữ liệu có cấu trúc thông thường (không phải bí mật): URL, email, đường dẫn, UUID, ngày giờ, số, định danh… */
export function isStructuredToken(t: string): boolean {
  if (URL_RE.test(t) || EMAIL_RE.test(t) || UUID_RE.test(t) || ISO_DATE_RE.test(t) || MAC_RE.test(t) || SEMVER_RE.test(t) || NUMBERISH_RE.test(t)) return true;
  if (t.includes(":") && IPV6_RE.test(t) && (t.match(/:/g)?.length ?? 0) >= 2) return true;
  if (HOST_PORT_RE.test(t) && !/[A-Z].*[0-9].*[A-Z]/.test(t)) return true;
  if (isPathLike(t)) return true;
  return isIdentifierLike(t);
}

// ───────────────────────── Mật khẩu ─────────────────────────
/**
 * Một token liền (không khoảng trắng) dài 8–64 ký tự, trộn ≥ 3 loại ký tự, entropy cao, không phải URL/đường dẫn/email/số điện thoại/
 * ngày giờ/hash/định danh quen thuộc. Hash git (hex 7–40) chỉ có 2 loại ký tự nên được giữ.
 */
export function looksLikePassword(text: string): boolean {
  const t = text.trim();
  if (t.length < 8 || t.length > 64 || /\s/.test(t)) return false;
  if (/\p{Lo}/u.test(t)) return false; // chữ CJK… không phải mật khẩu kiểu ký tự trộn
  if (charClasses(t) < 3) return false;
  if (isStructuredToken(t)) return false;
  return entropyBits(t) >= 2.5;
}

// ───────────────────────── OTP / mã xác minh ─────────────────────────
const OTP_WORDS = String.raw`(?:verification|verify|security|one[- ]?time|passcode|otp|2fa|mfa|code|pin|xác\s+minh|xác\s+thực|xác\s+nhận|kích\s+hoạt|mã|mật\s+khẩu\s+dùng\s+một\s+lần)`;
const OTP_DIGITS = String.raw`(?:\d{4,8}|\d{3}[ -]\d{3}|\d{2}[ -]\d{2}[ -]\d{2}|\d{4}[ -]\d{4})(?![\d])`;
const FILLER = String.raw`(?:[:：=#\-–]|\bis\b|\bla\b|\blà\b|\bcủa\b|\bbạn\b|\byour\b|\bnày\b|\bsố\b)`;
const OTP_ONLY = new RegExp(String.raw`^(?:${OTP_DIGITS}|[A-Za-z]-\d{4,8}(?!\d)|(?:G|g)-\d{6})$`);
const OTP_NEAR = new RegExp(String.raw`(?<![\p{L}\p{N}])${OTP_WORDS}(?![\p{L}])(?:\s*${FILLER}\s*){0,6}\s*(?<![\d])${OTP_DIGITS}`, "iu");
const OTP_AFTER = new RegExp(String.raw`(?<![\d])${OTP_DIGITS}\s*(?:is|là)\s+(?:your|the|mã)\b`, "iu");
const OTP_KEYWORD = new RegExp(String.raw`(?<![\p{L}\p{N}])${OTP_WORDS}(?![\p{L}])`, "iu");
const OTP_LONGDIGITS = /(?<![\d-])(?:\d{6,8}|\d{3}[ -]\d{3})(?![\d])/;

export function looksLikeOtp(text: string): boolean {
  const t = text.normalize("NFC").trim();
  if (!t) return false;
  if (OTP_ONLY.test(t)) return true;
  if (t.length > 140) return false;
  if (OTP_NEAR.test(t) || OTP_AFTER.test(t)) return true;
  // Tin nhắn ngắn có từ khóa + một dãy 6–8 số đứng riêng ("Mã của bạn để đăng nhập Grab: 482913. Không chia sẻ").
  return OTP_KEYWORD.test(t) && OTP_LONGDIGITS.test(t);
}

// ───────────────────────── Khóa / bí mật ─────────────────────────
/**
 * Khóa riêng PEM, token API của các nhà cung cấp, JWT, "password=…", chuỗi kết nối… (mọi thứ mà `redact()` che đều coi là bí mật).
 * Thêm: một token liền rất dài (> 64) trộn ≥ 3 loại ký tự mà không phải URL/đường dẫn/định danh.
 */
export function looksLikeSecret(text: string): boolean {
  if (redact(text) !== text) return true;
  const t = text.trim();
  if (t.length > 64 && !/\s/.test(t) && !/\p{Lo}/u.test(t) && charClasses(t) >= 3 && !isStructuredToken(t)) return true;
  return false;
}

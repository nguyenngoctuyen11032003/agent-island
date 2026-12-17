/**
 * Mã thông báo (token) của plugin: sinh, băm, so sánh thời gian hằng, che trong log.
 * Chỉ `node:crypto` (không electron). Bộ sinh ngẫu nhiên do người gọi truyền vào (thật: crypto.randomBytes; test: giả).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { LA_TOKEN_PREFIX } from "./m9-types";

const BODY_LEN = 43; // base64url của 32 byte, không đệm
const TOKEN_RE = /^ail_[A-Za-z0-9_-]{43}$/;
const HASH_RE = /^[0-9a-f]{64}$/;

/** `ail_` + base64url(32 byte). Ném nếu bộ sinh trả sai số byte (lỗi lập trình: thà dừng còn hơn sinh token yếu). */
export function generateToken(rand: (n: number) => Uint8Array): string {
  const bytes = rand(32);
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) throw new Error("rand phải trả đúng 32 byte");
  return LA_TOKEN_PREFIX + Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64url");
}

/** SHA-256 hex (64 ký tự) của token. Chấp nhận chuỗi bất kỳ. */
export function hashToken(token: string): string {
  return createHash("sha256").update(String(token), "utf8").digest("hex");
}

export function looksLikeToken(s: string): boolean {
  return typeof s === "string" && s.length === LA_TOKEN_PREFIX.length + BODY_LEN && TOKEN_RE.test(s);
}

/** So sánh thời gian hằng giữa băm của `token` và `hash`. Sai hình dạng → false ngay (không ném). */
export function verifyToken(token: string, hash: string): boolean {
  try {
    if (!looksLikeToken(token)) return false;
    if (typeof hash !== "string" || !HASH_RE.test(hash)) return false;
    const a = Buffer.from(hashToken(token), "hex");
    const b = Buffer.from(hash, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** 8 ký tự đầu sau tiền tố, để nhận diện token trong giao diện (không đủ khôi phục). Không phải token → "". */
export function tokenPrefix(token: string): string {
  if (typeof token !== "string" || !token.startsWith(LA_TOKEN_PREFIX)) return "";
  return token.slice(LA_TOKEN_PREFIX.length, LA_TOKEN_PREFIX.length + 8);
}

const REDACT_TOKEN_RE = /ail_[A-Za-z0-9_-]{8,}/g;
const REDACT_BEARER_RE = /(Bearer[ \t]+)[A-Za-z0-9._~+/=-]{8,}/gi;

/** Che mọi chuỗi giống token (cả token bị cắt cụt) và giá trị sau `Bearer` trong văn bản. Dùng cho log. */
export function redactTokens(text: string): string {
  if (typeof text !== "string") return "";
  return text.replace(REDACT_TOKEN_RE, "ail_***").replace(REDACT_BEARER_RE, "$1***");
}

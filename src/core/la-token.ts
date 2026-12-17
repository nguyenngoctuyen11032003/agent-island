/**
 * Mã thông báo (token) của plugin: sinh, băm, so sánh thời gian hằng, che trong log.
 * Không import node/electron (typecheck được cả ở renderer): SHA-256 và base64url tự cài đặt, được kiểm chéo với `node:crypto`
 * trong tests/la-core. Bộ sinh ngẫu nhiên do người gọi truyền vào (thật: crypto.randomBytes; test: giả).
 */
import { LA_TOKEN_PREFIX } from "./m9-types";

const BODY_LEN = 43; // base64url của 32 byte, không đệm
const TOKEN_RE = /^ail_[A-Za-z0-9_-]{43}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function base64url(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8) | (bytes[i + 2] as number);
    out += B64URL.charAt((n >> 18) & 63) + B64URL.charAt((n >> 12) & 63) + B64URL.charAt((n >> 6) & 63) + B64URL.charAt(n & 63);
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = (bytes[i] as number) << 16;
    out += B64URL.charAt((n >> 18) & 63) + B64URL.charAt((n >> 12) & 63);
  } else if (rest === 2) {
    const n = ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8);
    out += B64URL.charAt((n >> 18) & 63) + B64URL.charAt((n >> 12) & 63) + B64URL.charAt((n >> 6) & 63);
  }
  return out;
}

/** `ail_` + base64url(32 byte). Ném nếu bộ sinh trả sai số byte (lỗi lập trình: thà dừng còn hơn sinh token yếu). */
export function generateToken(rand: (n: number) => Uint8Array): string {
  const bytes = rand(32);
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) throw new Error("rand phải trả đúng 32 byte");
  return LA_TOKEN_PREFIX + base64url(bytes);
}

// ───────────────────────── SHA-256 (FIPS 180-4) ─────────────────────────
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(data: Uint8Array): Uint8Array {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const bitLen = data.length * 8;
  const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[data.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  dv.setUint32(padded.length - 4, bitLen >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15] as number, b = w[i - 2] as number;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]] as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + (K[i] as number) + (w[i] as number)) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = ((h[0] as number) + a) >>> 0; h[1] = ((h[1] as number) + b) >>> 0; h[2] = ((h[2] as number) + c) >>> 0; h[3] = ((h[3] as number) + d) >>> 0;
    h[4] = ((h[4] as number) + e) >>> 0; h[5] = ((h[5] as number) + f) >>> 0; h[6] = ((h[6] as number) + g) >>> 0; h[7] = ((h[7] as number) + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, h[i] as number);
  return out;
}

/** SHA-256 hex (64 ký tự) của token (UTF-8). Chấp nhận chuỗi bất kỳ. */
export function hashToken(token: string): string {
  const d = sha256Bytes(new TextEncoder().encode(String(token)));
  let hex = "";
  for (const b of d) hex += b.toString(16).padStart(2, "0");
  return hex;
}

export function looksLikeToken(s: string): boolean {
  return typeof s === "string" && s.length === LA_TOKEN_PREFIX.length + BODY_LEN && TOKEN_RE.test(s);
}

/** So sánh thời gian hằng giữa băm của `token` và `hash` (cả hai 64 hex). Sai hình dạng → false ngay (không ném). */
export function verifyToken(token: string, hash: string): boolean {
  try {
    if (!looksLikeToken(token)) return false;
    if (typeof hash !== "string" || !HASH_RE.test(hash)) return false;
    const a = hashToken(token);
    let diff = 0;
    for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ hash.charCodeAt(i);
    return diff === 0;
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

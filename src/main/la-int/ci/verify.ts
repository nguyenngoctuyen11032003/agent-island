/**
 * Xác thực webhook CI. Chỉ so sánh thời gian hằng, không bao giờ ném với đầu vào lạ (độ dài khác, thiếu, rỗng).
 * Không ghi bí mật/chữ ký ra log.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** So sánh hai chuỗi trong thời gian không phụ thuộc nội dung/độ dài: băm SHA-256 cả hai (luôn 32 byte) rồi so bằng timingSafeEqual. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

/** Giá trị header `X-Hub-Signature-256` đúng cho thân thô + bí mật: `sha256=` + hex(HMAC-SHA256). */
export function githubSignature(secret: string, rawBody: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
}

/** Kiểm chữ ký GitHub. Thiếu header, sai định dạng, bí mật rỗng → false. */
export function verifyGithubSignature(secret: string, rawBody: string, header: string | undefined): boolean {
  if (!secret || typeof header !== "string") return false;
  const h = header.trim().toLowerCase();
  if (h.length > 100 || !h.startsWith("sha256=")) return false;
  return safeEqual(h, githubSignature(secret, rawBody));
}

/** Kiểm `X-Gitlab-Token`. Thiếu header hoặc token rỗng → false. */
export function verifyGitlabToken(token: string, header: string | undefined): boolean {
  if (!token || typeof header !== "string") return false;
  return safeEqual(header.trim(), token);
}

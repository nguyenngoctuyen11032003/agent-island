import { compare, isPrerelease, parse } from "./semver";

/**
 * Kiểm tra metadata cập nhật (hàm thuần, không gọi mạng/đĩa). Phần mã hóa (SHA-256 thật, Ed25519) nằm ở main/updater.ts,
 * vì core/ còn được renderer biên dịch (không có kiểu Node).
 */

export interface UpdateManifest {
  version: string;
  /** URL trình cài NSIS (.exe). */
  url: string;
  /** SHA-256 của trình cài, 64 ký tự hex chữ thường. */
  sha256: string;
  /** Kích thước byte của trình cài. */
  size: number;
  notes?: string;
  releasedAt?: string;
  /** Chữ ký Ed25519 (base64) của canonicalPayload(manifest). */
  sig?: string;
}

export interface UrlPolicy {
  /** Chỉ dùng khi kiểm thử: cho phép http://127.0.0.1 / localhost / [::1]. */
  allowLoopbackHttp?: boolean;
}

export const MAX_INSTALLER_BYTES = 400 * 1024 * 1024;
export const MAX_NOTES = 20_000;
const MAX_URL = 2048;
const HEX64 = /^[0-9a-f]{64}$/;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** URL chỉ gồm ASCII in được, không khoảng trắng/điều khiển: chuỗi đem ký phải đúng từng byte với chuỗi dùng để tải. */
const URL_CHARS = /^[\x21-\x7e]+$/;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function checkUrl(raw: string, policy: UrlPolicy = {}): boolean {
  if (typeof raw !== "string" || raw.length > MAX_URL) return false;
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  return !!policy.allowLoopbackHttp && u.protocol === "http:" && LOOPBACK.has(u.hostname);
}

export type ManifestResult = { ok: true; manifest: UpdateManifest } | { ok: false; error: string };

export function parseManifest(raw: unknown, policy: UrlPolicy = {}): ManifestResult {
  const bad = (error: string): ManifestResult => ({ ok: false, error });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad("manifest không phải object");
  const r = raw as Record<string, unknown>;
  if (typeof r.version !== "string" || !parse(r.version)) return bad("version không hợp lệ");
  if (typeof r.url !== "string" || !URL_CHARS.test(r.url) || !checkUrl(r.url, policy)) return bad("url không hợp lệ (cần https, chỉ ASCII, không khoảng trắng/xuống dòng)");
  if (!new URL(r.url).pathname.toLowerCase().endsWith(".exe")) return bad("url không trỏ tới trình cài .exe");
  const sha = typeof r.sha256 === "string" ? r.sha256.toLowerCase() : "";
  if (!HEX64.test(sha)) return bad("sha256 không hợp lệ");
  if (typeof r.size !== "number" || !Number.isInteger(r.size) || r.size <= 0 || r.size > MAX_INSTALLER_BYTES) return bad("size không hợp lệ");
  if (r.notes !== undefined && typeof r.notes !== "string") return bad("notes không hợp lệ");
  if (r.releasedAt !== undefined && (typeof r.releasedAt !== "string" || r.releasedAt.length > 40)) return bad("releasedAt không hợp lệ");
  if (r.sig !== undefined && (typeof r.sig !== "string" || r.sig.length > 512 || !B64.test(r.sig))) return bad("sig không hợp lệ");
  const m: UpdateManifest = { version: r.version, url: r.url, sha256: sha, size: r.size };
  if (typeof r.notes === "string") m.notes = r.notes.slice(0, MAX_NOTES);
  if (typeof r.releasedAt === "string") m.releasedAt = r.releasedAt;
  if (typeof r.sig === "string") m.sig = r.sig;
  return { ok: true, manifest: m };
}

export type UpdateDecision =
  | { action: "available"; reason: "newer" }
  | { action: "none"; reason: "same" | "downgrade" | "prerelease" | "invalid-current" };

export function decideUpdate(o: { current: string; manifest: UpdateManifest; allowPrerelease?: boolean }): UpdateDecision {
  if (!parse(o.current)) return { action: "none", reason: "invalid-current" };
  const c = compare(o.manifest.version, o.current);
  if (c === 0) return { action: "none", reason: "same" };
  if (c < 0) return { action: "none", reason: "downgrade" };
  if (isPrerelease(o.manifest.version) && !o.allowPrerelease) return { action: "none", reason: "prerelease" };
  return { action: "available", reason: "newer" };
}

/** So hai SHA-256 hex (không phân biệt hoa thường), duyệt hết chuỗi để không lộ vị trí khác. */
export function hashMatches(expected: string, actual: string): boolean {
  const a = String(expected).toLowerCase(), b = String(actual).toLowerCase();
  if (!HEX64.test(a) || !HEX64.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Đọc tệp .sha256 dạng `sha256sum` ("<hex>  <tên>" hoặc "<hex> *<tên>" hoặc chỉ "<hex>"). */
export function parseSha256File(text: string, expectName?: string): string | null {
  const line = String(text).split(/\r?\n/).find((l) => l.trim()) ?? "";
  const m = /^([0-9a-fA-F]{64})(?:\s+\*?(.+?))?\s*$/.exec(line.trim());
  if (!m) return null;
  if (expectName && m[2] && m[2] !== expectName) return null;
  return (m[1] ?? "").toLowerCase();
}

/**
 * Chuỗi được ký bằng Ed25519 (scripts/make-update-manifest.mjs tạo cùng định dạng).
 * Các trường nối bằng "\n" nên mọi trường PHẢI không chứa "\n"/"\r", nếu không ranh giới trường nhập nhằng: ném lỗi
 * thay vì tạo ra chuỗi có thể trùng với manifest khác. (notes/releasedAt không được ký: chỉ để hiển thị.)
 */
export function canonicalPayload(m: Pick<UpdateManifest, "version" | "url" | "sha256" | "size">): string {
  const fields = [m.version, m.url, m.sha256, String(m.size)];
  for (const f of fields) if (typeof f !== "string" || /[\r\n]/.test(f)) throw new Error("canonicalPayload: trường chứa xuống dòng hoặc không phải chuỗi");
  return `agent-island-update/1\n${fields.join("\n")}`;
}

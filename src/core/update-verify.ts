import { UPDATE_SIG_SCHEMES, type UpdateSigScheme } from "./m10-types";
import { compare, isPrerelease, parse } from "./semver";

/**
 * Kiểm tra metadata cập nhật (hàm thuần, không gọi mạng/đĩa). Phần mã hóa (SHA-256 thật, Ed25519) nằm ở main/updater.ts,
 * vì core/ còn được renderer biên dịch (không có kiểu Node).
 */

export const SCHEME_V1: UpdateSigScheme = "agent-island-update/1";
export const SCHEME_V2: UpdateSigScheme = "agent-island-update/2";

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
  /** Lược đồ ký. Vắng mặt = v1 (bản cũ). v2 ký thêm seq/expiresAt/releasedAt/notes. */
  scheme?: UpdateSigScheme;
  /** Chỉ v2: số thứ tự phát hành tăng dần (số nguyên ≥ 1). */
  seq?: number;
  /** Chỉ v2: hạn hiệu lực (ISO-8601 UTC, đuôi Z). */
  expiresAt?: string;
}

/** 1 hoặc 2 theo trường `scheme` (vắng = 1). Giá trị lạ không bao giờ tới đây: parseManifest đã từ chối. */
export function schemeOf(m: Pick<UpdateManifest, "scheme">): 1 | 2 { return m.scheme === SCHEME_V2 ? 2 : 1; }

const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;
/** Đọc ISO-8601 UTC nghiêm ngặt (đuôi Z, không múi giờ khác, ngày giờ phải có thật). Sai → null. */
export function parseIsoUtc(s: unknown): number | null {
  if (typeof s !== "string") return null;
  const m = ISO_UTC.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  const ms = Date.UTC(y, mo - 1, d, h, mi, se, m[7] ? Number(m[7].padEnd(3, "0")) : 0);
  const t = new Date(ms);
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || t.getUTCHours() !== h || t.getUTCMinutes() !== mi || t.getUTCSeconds() !== se) return null;
  return ms;
}

export interface UrlPolicy {
  /** Chỉ dùng khi kiểm thử: cho phép http://127.0.0.1 / localhost / [::1]. */
  allowLoopbackHttp?: boolean;
  /**
   * Danh sách tên miền https được phép (khớp CHÍNH XÁC, cổng mặc định). Có danh sách → mọi URL https (feed, url trình cài,
   * từng bước chuyển hướng) ngoài danh sách bị từ chối. Vắng = mọi https (chỉ dùng cho bản dev có biến ghi đè).
   */
  allowedHosts?: readonly string[];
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
  if (u.protocol === "https:") {
    if (!policy.allowedHosts) return true;
    return u.port === "" && policy.allowedHosts.includes(u.hostname.toLowerCase());
  }
  return !!policy.allowLoopbackHttp && u.protocol === "http:" && LOOPBACK.has(u.hostname);
}

export type ManifestResult = { ok: true; manifest: UpdateManifest } | { ok: false; error: string; kind?: "unsupported-scheme" };

export function parseManifest(raw: unknown, policy: UrlPolicy = {}): ManifestResult {
  const bad = (error: string, kind?: "unsupported-scheme"): ManifestResult => ({ ok: false, error, ...(kind ? { kind } : {}) });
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

  // Lược đồ: vắng/"…/1" = v1; "…/2" = v2; mọi giá trị khác bị từ chối (không đoán).
  let scheme: UpdateSigScheme = SCHEME_V1;
  if (r.scheme !== undefined) {
    if (typeof r.scheme !== "string") return bad("scheme không hợp lệ");
    if (!(UPDATE_SIG_SCHEMES as readonly string[]).includes(r.scheme)) return bad(`Lược đồ chữ ký không được hỗ trợ ("${r.scheme.slice(0, 40)}"): hãy cài bản app mới hơn từ trang Release`, "unsupported-scheme");
    scheme = r.scheme as UpdateSigScheme;
  }
  const m: UpdateManifest = { version: r.version, url: r.url, sha256: sha, size: r.size };
  if (scheme === SCHEME_V2) {
    // v2: seq/expiresAt/releasedAt BẮT BUỘC và đều nằm trong chuỗi ký; notes cũng được ký nên KHÔNG được cắt bớt.
    if (typeof r.seq !== "number" || !Number.isSafeInteger(r.seq) || r.seq < 1) return bad("seq không hợp lệ (cần số nguyên ≥ 1)");
    if (parseIsoUtc(r.expiresAt) === null) return bad("expiresAt không hợp lệ (cần ISO-8601 UTC có đuôi Z)");
    if (parseIsoUtc(r.releasedAt) === null) return bad("releasedAt không hợp lệ (cần ISO-8601 UTC có đuôi Z)");
    if (typeof r.notes === "string" && r.notes.length > MAX_NOTES) return bad("notes quá dài cho lược đồ v2 (được ký nên không cắt)");
    m.scheme = SCHEME_V2;
    m.seq = r.seq;
    m.expiresAt = r.expiresAt as string;
    m.releasedAt = r.releasedAt as string;
    if (typeof r.notes === "string") m.notes = r.notes;
  } else {
    // v1 mang trường của v2 = nhập nhằng (dấu hiệu hạ cấp lược đồ): từ chối thay vì lẳng lặng bỏ qua.
    if (r.seq !== undefined || r.expiresAt !== undefined) return bad("manifest v1 mang seq/expiresAt: lược đồ nhập nhằng, từ chối");
    if (r.scheme !== undefined) m.scheme = SCHEME_V1;
    if (typeof r.notes === "string") m.notes = r.notes.slice(0, MAX_NOTES);
    if (typeof r.releasedAt === "string") m.releasedAt = r.releasedAt;
  }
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

function assertLine(f: unknown, name: string): asserts f is string {
  if (typeof f !== "string" || /[\r\n]/.test(f)) throw new Error(`canonicalPayload: trường ${name} chứa xuống dòng hoặc không phải chuỗi`);
}

/**
 * Chuỗi được ký bằng Ed25519 (scripts/make-update-manifest.mjs tạo cùng định dạng). Có tiền tố lược đồ nên chữ ký v1 và v2
 * không bao giờ dùng lẫn được cho nhau.
 *  - v1 (`scheme` vắng hoặc "…/1"): 4 trường version, url, sha256, size nối bằng "\n". notes/releasedAt KHÔNG được ký.
 *  - v2 ("…/2"): version, url, sha256, size, seq, expiresAt, releasedAt rồi notes viết dạng chuỗi JSON (xuống dòng trong notes
 *    thành "\n" hai ký tự, nên không thể làm ranh giới trường nhập nhằng), tổng đúng 9 dòng.
 * Mọi trường (trừ notes ở dạng JSON) PHẢI không chứa "\n"/"\r": ném lỗi thay vì tạo chuỗi có thể trùng manifest khác.
 */
export function canonicalPayload(m: Pick<UpdateManifest, "version" | "url" | "sha256" | "size"> & Partial<Pick<UpdateManifest, "scheme" | "seq" | "expiresAt" | "releasedAt" | "notes">>): string {
  if (m.scheme !== undefined && m.scheme !== SCHEME_V1 && m.scheme !== SCHEME_V2) throw new Error("canonicalPayload: lược đồ lạ");
  if (m.scheme !== SCHEME_V2) {
    const fields = [m.version, m.url, m.sha256, String(m.size)];
    for (const f of fields) if (typeof f !== "string" || /[\r\n]/.test(f)) throw new Error("canonicalPayload: trường chứa xuống dòng hoặc không phải chuỗi");
    return `${SCHEME_V1}\n${fields.join("\n")}`;
  }
  if (typeof m.seq !== "number" || !Number.isSafeInteger(m.seq) || m.seq < 1) throw new Error("canonicalPayload: seq không hợp lệ");
  if (m.notes !== undefined && typeof m.notes !== "string") throw new Error("canonicalPayload: notes không phải chuỗi");
  assertLine(m.version, "version"); assertLine(m.url, "url"); assertLine(m.sha256, "sha256");
  assertLine(m.expiresAt, "expiresAt"); assertLine(m.releasedAt, "releasedAt");
  const lines = [SCHEME_V2, m.version, m.url, m.sha256, String(m.size), String(m.seq), m.expiresAt, m.releasedAt, JSON.stringify(m.notes ?? "")];
  assertLine(String(m.size), "size");
  return lines.join("\n");
}

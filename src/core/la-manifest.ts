/**
 * Kiểm `manifest.json` của plugin dữ liệu thuần (13.3). Không ném; thông điệp lỗi không chứa nội dung manifest.
 * Nhận object hoặc chuỗi JSON ≤ 8 KB. Từ chối khóa lạ. Không chạy bất cứ mã nào.
 */
import { LA_API_VERSION, LA_PERMISSIONS, LA_SENSITIVE_PERMISSIONS, type LaError, type LaErrorCode, type LaPermission, type LaResult, type PluginManifest } from "./m9-types";
import { byteLength } from "./la-limits";
import { cleanText, codePointLength, isPlainObject, safeFieldName } from "./la-text";

export const MANIFEST_MAX_BYTES = 8192;
const MAX = { displayName: 48, author: 80, description: 280, version: 32, permissions: 8, network: 8, host: 253 } as const;

const NAME_RE = /^[a-z][a-z0-9-]{1,31}$/;
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z][0-9A-Za-z.-]{0,15})?$/;
const KEYS = new Set(["name", "displayName", "version", "author", "description", "apiVersion", "permissions", "network"]);
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const LOCAL_SUFFIXES = ["localhost", "local", "internal", "localdomain", "lan", "home", "corp", "intranet", "arpa", "test", "invalid", "example"];

const fail = (code: LaErrorCode, message: string, field?: string): { ok: false; error: LaError } => ({ ok: false, error: field === undefined ? { code, message } : { code, message, field } });

/** Tên miền công khai hợp lệ (chữ thường, ≥ 2 nhãn, không IP, không localhost/nội bộ, không wildcard/cổng/đường dẫn). */
export function isPublicHostname(h: string): boolean {
  if (h.length === 0 || h.length > MAX.host) return false;
  const labels = h.split(".");
  if (labels.length < 2) return false; // "localhost", IPv6 "[::1]" (có ký tự lạ) cũng rớt ở dưới
  for (const l of labels) if (!LABEL_RE.test(l)) return false;
  const tld = labels[labels.length - 1] as string;
  if (/^\d+$/.test(tld)) return false; // 127.0.0.1, 10.0.0.1, 192.168.1.1 …
  if (tld.length < 2) return false;
  if (!tld.startsWith("xn--") && !/^[a-z]+$/.test(tld)) return false;
  if (LOCAL_SUFFIXES.includes(tld)) return false;
  return true;
}

function text(v: unknown, field: string, max: number, required: boolean): { ok: true; value: string | undefined } | { ok: false; error: LaError } {
  if (v === undefined || v === null) return required ? fail("bad_schema", "Thiếu trường bắt buộc", field) : { ok: true, value: undefined };
  if (typeof v !== "string") return fail("bad_schema", "Phải là chuỗi", field);
  const t = cleanText(v);
  if (t.length === 0) return required ? fail("bad_schema", "Không được rỗng", field) : { ok: true, value: undefined };
  if (codePointLength(t) > max) return fail("bad_schema", "Quá dài", field);
  return { ok: true, value: t };
}

export function validateManifest(input: unknown): LaResult<PluginManifest> {
  try {
    let raw: unknown = input;
    if (typeof input === "string") {
      if (input.length > MANIFEST_MAX_BYTES || byteLength(input) > MANIFEST_MAX_BYTES) return fail("too_large", "Manifest vượt quá 8 KB");
      try { raw = JSON.parse(input.charCodeAt(0) === 0xfeff ? input.slice(1) : input); } catch { return fail("bad_json", "Manifest không phải JSON hợp lệ"); }
    }
    if (!isPlainObject(raw)) return fail("bad_schema", "Manifest phải là một object JSON");
    // Đo kích thước cho cả trường hợp truyền object (không tin người gọi đã giới hạn).
    let size: number;
    try { size = byteLength(JSON.stringify(raw)); } catch { return fail("bad_schema", "Manifest không tuần tự hóa được"); }
    if (size > MANIFEST_MAX_BYTES) return fail("too_large", "Manifest vượt quá 8 KB");

    for (const k of Object.keys(raw)) if (!KEYS.has(k)) return fail("bad_schema", "Khóa không được hỗ trợ", safeFieldName(k));

    const name = raw["name"];
    if (typeof name !== "string" || !NAME_RE.test(name)) return fail("bad_schema", "name phải là slug chữ thường 2–32 ký tự", "name");

    const displayName = text(raw["displayName"], "displayName", MAX.displayName, false);
    if (!displayName.ok) return displayName;
    const author = text(raw["author"], "author", MAX.author, true);
    if (!author.ok) return author;
    const description = text(raw["description"], "description", MAX.description, true);
    if (!description.ok) return description;

    const version = raw["version"];
    if (typeof version !== "string" || version.length > MAX.version || !VERSION_RE.test(version)) return fail("bad_schema", "version phải dạng semver đơn giản (1.2.3)", "version");

    let apiVersion: number | undefined;
    const av = raw["apiVersion"];
    if (av !== undefined && av !== null) {
      if (typeof av !== "number" || !Number.isInteger(av) || av < 1) return fail("bad_schema", "apiVersion phải là số nguyên dương", "apiVersion");
      if (av > LA_API_VERSION) return fail("unsupported_version", "Manifest yêu cầu phiên bản API mới hơn", "apiVersion");
      apiVersion = av;
    }

    const perms = raw["permissions"];
    if (!Array.isArray(perms)) return fail("bad_schema", "permissions phải là mảng", "permissions");
    if (perms.length > MAX.permissions) return fail("bad_schema", "Quá nhiều quyền", "permissions");
    const permissions: LaPermission[] = [];
    for (const p of perms) {
      if (typeof p !== "string" || !(LA_PERMISSIONS as readonly string[]).includes(p)) return fail("bad_schema", "Quyền không được hỗ trợ", "permissions");
      if (permissions.includes(p as LaPermission)) return fail("bad_schema", "Quyền bị trùng", "permissions");
      permissions.push(p as LaPermission);
    }

    let network: string[] | undefined;
    const nw = raw["network"];
    if (nw !== undefined && nw !== null) {
      if (!Array.isArray(nw)) return fail("bad_schema", "network phải là mảng tên miền", "network");
      if (nw.length > MAX.network) return fail("bad_schema", "Quá nhiều tên miền", "network");
      network = [];
      for (const h of nw) {
        if (typeof h !== "string" || h !== h.trim() || !isPublicHostname(h.toLowerCase())) return fail("bad_schema", "Tên miền không hợp lệ (cần tên miền công khai, không wildcard/IP/localhost)", "network");
        const low = h.toLowerCase();
        if (network.includes(low)) return fail("bad_schema", "Tên miền bị trùng", "network");
        network.push(low);
      }
    }

    const value: PluginManifest = {
      name,
      ...(displayName.value !== undefined ? { displayName: displayName.value } : {}),
      version,
      author: author.value as string,
      description: description.value as string,
      ...(apiVersion !== undefined ? { apiVersion } : {}),
      permissions,
      ...(network !== undefined ? { network } : {}),
    };
    return { ok: true, value };
  } catch {
    return fail("internal", "Lỗi nội bộ khi kiểm manifest");
  }
}

export function permissionLevel(p: LaPermission): "basic" | "sensitive" {
  return LA_SENSITIVE_PERMISSIONS.includes(p) ? "sensitive" : "basic";
}

/** Biến tên bất kỳ thành slug hợp lệ (khớp `^[a-z][a-z0-9-]{1,31}$`) để làm id plugin. Luôn trả slug hợp lệ. */
export function slugToId(name: string): string {
  let s = typeof name === "string" ? name.slice(0, 256) : "";
  try { s = s.normalize("NFKD").replace(/\p{M}/gu, ""); } catch { /* giữ nguyên */ }
  s = s.toLowerCase().replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").replace(/-+$/, "");
  if (s.length === 0) s = "plugin";
  if (!/^[a-z]/.test(s)) s = `p-${s}`;
  if (s.length > 32) s = s.slice(0, 32).replace(/-+$/, "");
  if (s.length < 2) s = `${s}-p`;
  return s;
}

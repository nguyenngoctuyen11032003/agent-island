/**
 * Tiện ích chung của connector CI (GitHub/GitLab) và tải xuống: làm sạch văn bản, dựng id hợp lệ, đọc trường an toàn.
 * Thuần: không import electron/node:* (tsconfig.renderer.json cũng biên dịch src/core).
 * Mọi văn bản đi ra là văn bản thuần: không điều khiển/bidi/độ rộng bằng 0, không `<` `>`, đã cắt độ dài.
 */
import { sha256Hex } from "./inbox-normalize";
import { LA_ID_RE, LA_LIMITS } from "./m9-types";

/** Ký tự không hiển thị hoặc đảo chiều chữ (bidi, zero-width, BOM): bỏ hẳn. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
/** Ký tự điều khiển C0/C1, DEL, dấu ngắt dòng/đoạn Unicode: thành khoảng trắng. */
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g;
/** Mã thay thế (surrogate) đứng lẻ. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Cắt theo điểm mã (không xé đôi cặp surrogate); thêm "…" khi bị cắt. */
export function truncate(s: string, max: number): string {
  if (max <= 0) return "";
  if (s.length <= max) return s; // độ dài UTF-16 đã ≤ max thì số điểm mã cũng ≤ max
  const pts = Array.from(s);
  if (pts.length <= max) return s;
  return pts.slice(0, Math.max(0, max - 1)).join("") + "…";
}

/** Làm sạch văn bản hiển thị. Không phải chuỗi → "". */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  // Chặn sớm chuỗi khổng lồ trước khi chạy regex (giới hạn rộng hơn max nhiều để vẫn còn chỗ cho khoảng trắng dư).
  const head = v.length > max * 8 + 64 ? v.slice(0, max * 8 + 64) : v;
  const s = head.replace(LONE_SURROGATE, "").replace(INVISIBLE, "").replace(CONTROL, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  return truncate(s, max);
}

/** Số nguyên dương an toàn (id chạy/pipeline): nhận số hoặc chuỗi chữ số ≤ 18 ký tự. Khác → undefined. */
export function posInt(v: unknown): string | undefined {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? String(v) : undefined;
  if (typeof v === "string" && /^[0-9]{1,18}$/.test(v) && !/^0+$/.test(v)) return v.replace(/^0+/, "");
  return undefined;
}

/** Đọc thuộc tính RIÊNG của đối tượng (bỏ qua thuộc tính kế thừa như `constructor`, `__proto__`). */
export function own(o: unknown, key: string): unknown {
  if (o === null || typeof o !== "object" || Array.isArray(o)) return undefined;
  return Object.prototype.hasOwnProperty.call(o, key) ? (o as Record<string, unknown>)[key] : undefined;
}
export function ownObj(o: unknown, key: string): Record<string, unknown> | undefined {
  const v = own(o, key);
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}
export function ownStr(o: unknown, key: string): string | undefined {
  const v = own(o, key);
  return typeof v === "string" ? v : undefined;
}

/**
 * Id ổn định `ci:<provider>:<dự án>:<id chạy>`, luôn khớp LA_ID_RE và ≤ idMax.
 * `/` trong tên dự án thành `.`; ký tự lạ thành `_`; quá dài thì cắt và gắn 8 ký tự băm của tên gốc để không đụng nhau.
 */
export function ciActivityId(provider: "github" | "gitlab", project: string, runId: string): string | null {
  if (!project || !/^[0-9]{1,18}$/.test(runId)) return null;
  const head = `ci:${provider}:`;
  const full = project.replace(/\//g, ".").replace(/[^A-Za-z0-9_.-]/g, "_");
  const budget = LA_LIMITS.idMax - head.length - 1 - runId.length;
  const slug = full.length > budget ? `${full.slice(0, Math.max(1, budget - 9))}-${sha256Hex(project).slice(0, 8)}` : full;
  const id = `${head}${slug}:${runId}`;
  return id.length <= LA_LIMITS.idMax && LA_ID_RE.test(id) ? id : null;
}

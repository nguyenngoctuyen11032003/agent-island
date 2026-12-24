// Lõi thuần của Shelf (M8, Prompt 12.4): chọn chế độ, tên bản sao, hết hạn, thống kê, định dạng dung lượng, kiểm đường dẫn.
// KHÔNG import electron/fs/path: dùng được cả ở main lẫn renderer; đường dẫn, đồng hồ, giới hạn đều truyền vào.
// Phần cần node:path (chặn thoát thư mục bản sao) nằm ở src/main/shelf/paths.ts (chỉ main).
import type { ShelfEntry, ShelfMode, ShelfStats } from "./m8-types";

export const SHELF_MAX_ITEMS = 50;
/** Tên thư mục bản sao dưới thư mục dữ liệu. Main từ chối xóa/dọn nếu thư mục gốc bản sao không mang đúng tên này. */
export const SHELF_COPY_DIRNAME = "shelf-copies";
const MB = 1024 * 1024;
/** Tổng bản sao tối đa trên kệ = maxCopyMB × hệ số này (chống đầy ổ khi thả nhiều tệp lớn gần ngưỡng). */
export const SHELF_BUDGET_FACTOR = 10;

/** Lý do một mục "sao chép" bị chuyển sang "giữ đường dẫn". */
export type ShelfNote = "dir" | "too-large" | "budget" | "unc" | "copy-failed";
/** Lý do một đường dẫn không được thêm vào kệ. */
export type ShelfSkip = "invalid" | "missing" | "duplicate" | "link" | "limit" | "disabled" | "too-large" | "budget" | "copy-failed";
export const SHELF_NOTES: readonly ShelfNote[] = ["dir", "too-large", "budget", "unc", "copy-failed"];

// ───────────────────────── Đường dẫn ─────────────────────────
export type PathKind = "drive" | "unc" | "device" | "relative" | "other";

/** Phân loại đường dẫn. Trên Windows chỉ "drive" (C:\…) và "unc" (\\máy\chia-sẻ\…) hợp lệ; "device" (\\?\, \\.\) luôn bị từ chối. */
export function classifyPath(p: string, platform: string = "win32"): PathKind {
  if (typeof p !== "string" || p.length === 0 || p.length > 4096 || p.includes("\0")) return "other";
  if (/^[\\/]{2}[?.][\\/]/.test(p)) return "device";
  if (/^[\\/]{2}[^\\/]/.test(p)) return platform === "win32" ? "unc" : "other";
  if (/^[A-Za-z]:[\\/]/.test(p)) return platform === "win32" ? "drive" : "other";
  if (platform !== "win32" && p.startsWith("/") && !p.startsWith("//")) return "drive";
  return /^[\\/]/.test(p) ? "other" : "relative";
}

export interface SanitizedPaths { paths: string[]; /** Số đường dẫn bị loại (sai kiểu, tương đối, thiết bị, quá giới hạn). */ rejected: number }

/** Kiểm tham số `unknown` từ renderer: mảng, tối đa `max` đường dẫn tuyệt đối (ổ đĩa hoặc UNC), không trùng. */
export function sanitizePaths(raw: unknown, max = SHELF_MAX_ITEMS, platform: string = "win32"): SanitizedPaths {
  if (!Array.isArray(raw)) return { paths: [], rejected: 0 };
  const seen = new Set<string>();
  const paths: string[] = [];
  let rejected = 0;
  for (const p of raw) {
    if (typeof p !== "string") { rejected++; continue; }
    const kind = classifyPath(p, platform);
    if (kind !== "drive" && kind !== "unc") { rejected++; continue; }
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    if (paths.length >= max) { rejected++; continue; }
    seen.add(key);
    paths.push(p);
  }
  return { paths, rejected };
}

// ───────────────────────── Chọn chế độ ─────────────────────────
export interface DecideInput {
  requested: ShelfMode;
  isDir: boolean;
  isUnc: boolean;
  size: number;
  maxCopyMB: number;
  /** Tổng dung lượng bản sao đang có trên kệ. */
  copiedBytes: number;
}
export interface Decision { mode: ShelfMode; note?: ShelfNote }

/**
 * Chọn chế độ thực tế. Chỉ sao chép khi: người dùng muốn "copy", là TỆP (thư mục luôn giữ đường dẫn, không sao chép đệ quy),
 * không nằm trên chia sẻ mạng (UNC), không quá `maxCopyMB`, và tổng bản sao sau khi thêm không vượt ngân sách.
 */
export function decideMode(i: DecideInput): Decision {
  if (i.requested !== "copy") return { mode: "path" };
  if (i.isDir) return { mode: "path", note: "dir" };
  if (i.isUnc) return { mode: "path", note: "unc" };
  const limit = Math.max(1, i.maxCopyMB) * MB;
  if (i.size > limit) return { mode: "path", note: "too-large" };
  if (i.copiedBytes + i.size > limit * SHELF_BUDGET_FACTOR) return { mode: "path", note: "budget" };
  return { mode: "copy" };
}

// ───────────────────────── Tên bản sao ─────────────────────────
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const MAX_NAME = 120;

/** Tên tệp an toàn trên Windows: bỏ ký tự cấm/điều khiển, dấu chấm-cách cuối, tên thiết bị (CON, NUL…), giới hạn độ dài (giữ đuôi). Không bao giờ chứa dấu phân cách thư mục. */
export function safeFileName(name: string): string {
  let s = String(name ?? "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "").replace(/^ +/, "");
  if (s === "" || /^\.+$/.test(s)) s = "file";
  if (RESERVED.test(s)) s = `_${s}`;
  if (s.length > MAX_NAME) {
    const dot = s.lastIndexOf(".");
    const ext = dot > 0 && s.length - dot <= 16 ? s.slice(dot) : "";
    s = s.slice(0, MAX_NAME - ext.length) + ext;
  }
  return s.replace(/[. ]+$/g, "") || "file";
}

// ───────────────────────── Dán vào kệ ─────────────────────────
/** Đuôi tệp ảnh suy từ CHÍNH nội dung (không tin kiểu do renderer khai); null = không phải ảnh nhận được. */
export function sniffImageExt(b: Uint8Array): ".png" | ".jpg" | ".gif" | ".webp" | ".bmp" | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return ".png";
  if (at(0, 0xff, 0xd8, 0xff)) return ".jpg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return ".gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return ".webp";
  if (at(0, 0x42, 0x4d)) return ".bmp";
  return null;
}
/** Tên tệp cho nội dung dán: "Ảnh dán 2026-12-24 14.05.09.png" (giờ địa phương). */
export function pasteFileName(ext: string, at: number, vi: boolean): string {
  const d = new Date(at), p = (n: number) => String(n).padStart(2, "0");
  const kind = ext === ".txt" ? (vi ? "Chữ dán" : "Pasted text") : (vi ? "Ảnh dán" : "Pasted image");
  return `${kind} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}${ext}`;
}

/** id do Shelf tự sinh (UUID); chỉ chấp nhận ký tự an toàn khi dùng làm tên thư mục bản sao. */
export function isValidId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(id);
}

// ───────────────────────── Hết hạn ─────────────────────────
/** Thời điểm hết hạn của một mục: chỉ BẢN SAO có hạn; giữ đường dẫn hoặc autoCleanMinutes = 0 → 0 (không hết hạn). */
export function expiryFor(mode: ShelfMode, addedAt: number, autoCleanMinutes: number): number {
  return mode === "copy" && autoCleanMinutes > 0 ? addedAt + autoCleanMinutes * 60_000 : 0;
}
export function isExpired(e: { mode: ShelfMode; expiresAt: number }, now: number): boolean {
  return e.mode === "copy" && e.expiresAt > 0 && e.expiresAt <= now;
}
/** Mốc hết hạn gần nhất (null = không có bản sao có hạn → không cần timer). */
export function nextExpiry(entries: readonly { mode: ShelfMode; expiresAt: number }[]): number | null {
  let min: number | null = null;
  for (const e of entries) if (e.mode === "copy" && e.expiresAt > 0 && (min === null || e.expiresAt < min)) min = e.expiresAt;
  return min;
}
/** Thời gian chờ cho timer duy nhất: không âm, không quá `cap` (timer dài bị Node cắt ở ~24,8 ngày; hết cap thì đánh giá lại). */
export function timerDelay(at: number, now: number, cap = 12 * 3600_000): number {
  return Math.min(Math.max(at - now, 0), cap);
}
/** Còn bao nhiêu phút (làm tròn lên, tối thiểu 1) hoặc null nếu không hết hạn. */
export function minutesLeft(expiresAt: number, now: number): number | null {
  return expiresAt > 0 ? Math.max(1, Math.ceil((expiresAt - now) / 60_000)) : null;
}

// ───────────────────────── Dạng gửi sang renderer ─────────────────────────
/** ShelfEntry (hợp đồng M8) + vài trường phụ cho giao diện. `path` = đường dẫn thực dùng (bản sao nếu mode copy). */
export interface ShelfView extends ShelfEntry {
  dir: boolean;
  /** Tệp/thư mục gốc người dùng thả vào (không bao giờ bị Shelf xóa). */
  source: string;
  /** Lý do đã chuyển từ "sao chép" sang "giữ đường dẫn". */
  note?: ShelfNote;
}

// ───────────────────────── Thống kê và định dạng ─────────────────────────
export function sumStats(entries: readonly { mode: ShelfMode; size: number }[]): ShelfStats {
  let totalBytes = 0, copiedBytes = 0;
  for (const e of entries) {
    const s = Number.isFinite(e.size) && e.size > 0 ? e.size : 0;
    totalBytes += s;
    if (e.mode === "copy") copiedBytes += s;
  }
  return { count: entries.length, totalBytes, copiedBytes };
}

export function formatBytes(n: number): string {
  const v = Number.isFinite(n) && n > 0 ? n : 0;
  return v < 1024 ? `${Math.round(v)} B` : v < MB ? `${(v / 1024).toFixed(1)} KB` : v < 1024 * MB ? `${(v / MB).toFixed(1)} MB` : `${(v / (1024 * MB)).toFixed(2)} GB`;
}

import { isTrustedSender, type TrustContext } from "./sender-trust";

/**
 * Quyền trình duyệt (M10 / 14.6). Mặc định TỪ CHỐI; chỉ cho đúng quyền app cần, và chỉ từ trang của app trong đúng cửa sổ.
 *
 * Danh sách đã duyệt (renderer thật sự dùng, đã grep):
 *  - `media` micro: cửa sổ island (giọng nói, barge-in, ghi âm) và Cài đặt (nút "Thử mic").
 *  - `media` camera (video): CHỈ island và CHỈ khi module Điều khiển bật (tab Gương).
 *  - `clipboard-sanitized-write`: island và Cài đặt (nút Sao chép: `navigator.clipboard.writeText`).
 *  - KHÔNG cho: `clipboard-read` (không nơi nào đọc clipboard từ renderer; clipboard do main xử lý), `geolocation`, `notifications` (HTML),
 *    `midi`, `usb/hid/serial/bluetooth`, `display-capture`, `fullscreen`, `openExternal`, `top-level-storage-access`, mọi thứ khác.
 */
export type WindowRole = "island" | "settings" | "launcher" | "other";

export interface PermissionQuery {
  permission: string;
  role: WindowRole;
  /** URL của trang yêu cầu (requestingUrl/securityOrigin) — phải là trang của app. */
  requestingUrl: string | undefined;
  /** details.mediaTypes (handler yêu cầu) hoặc [details.mediaType] (handler kiểm tra). */
  mediaTypes?: readonly string[];
  controlsOn: boolean;
  /** Khung gửi yêu cầu là khung chính? (details.isMainFrame). undefined = không rõ → từ chối. */
  isMainFrame?: boolean;
}

/** Quyền ĐƯỢC cấp (kèm điều kiện) — để ghi vào tài liệu/test: danh sách đóng. */
export const ALLOWED_PERMISSIONS = ["media", "clipboard-sanitized-write"] as const;

export function decidePermission(q: PermissionQuery, ctx: TrustContext): boolean {
  if (!(ALLOWED_PERMISSIONS as readonly string[]).includes(q.permission)) return false;
  if (q.role !== "island" && q.role !== "settings") return false;
  if (q.isMainFrame !== true) return false;
  if (!isTrustedSender(q.requestingUrl, ctx)) return false;
  if (q.permission === "clipboard-sanitized-write") return true;
  // media
  const types = q.mediaTypes ?? [];
  if (types.includes("video")) return q.role === "island" && q.controlsOn;
  // Chỉ âm thanh (hoặc không nói rõ loại): micro.
  return true;
}

/** Tải xuống: app không có tính năng tải tệp từ renderer; chỉ cho khi chính main đã bật cờ cho đúng URL (ví dụ webContents.downloadURL của app). */
export function createDownloadGate() {
  const allowed = new Map<string, number>();
  return {
    /** Gọi ngay trước webContents.downloadURL(url). Hết hạn sau 30 s. */
    allow(url: string, now = Date.now()) { allowed.set(url, now + 30_000); if (allowed.size > 32) for (const [k, t] of allowed) if (t < now) allowed.delete(k); },
    /** will-download: true nếu do app khởi tạo (dùng một lần). */
    take(url: string, now = Date.now()): boolean { const t = allowed.get(url); allowed.delete(url); return t !== undefined && t >= now; },
  };
}

/** Vai trò của cửa sổ theo trang đang tải (trang của app đã được xác thực ở nơi khác). */
export function roleFromUrl(url: string | undefined): WindowRole {
  if (!url) return "other";
  let name = "";
  try { name = new URL(url).pathname.split("/").pop()?.toLowerCase() ?? ""; } catch { return "other"; }
  if (name === "index.html" || name === "") return "island";
  if (name === "settings.html") return "settings";
  if (name === "launcher.html") return "launcher";
  return "other";
}

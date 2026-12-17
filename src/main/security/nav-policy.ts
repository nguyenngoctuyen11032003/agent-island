import { isTrustedSender, type TrustContext } from "./sender-trust";

/**
 * Chính sách điều hướng/mở liên kết (M10 / 14.6). Lõi THUẦN, không import electron.
 *
 * - Cửa sổ của app KHÔNG BAO GIỜ rời trang của app: `will-navigate`/`will-redirect`/`will-frame-navigate` chỉ cho phép sang CHÍNH trang đó
 *   (tải lại, đổi `#hash`; vite HMR khi dev) hoặc trang khác của app; mọi thứ khác bị chặn.
 * - `window.open`/`target=_blank`: luôn từ chối (renderer không được mở cửa sổ). Liên kết cần mở ngoài đi qua kênh IPC riêng của feature và
 *   `isSafeExternalUrl` ngay trước `shell.openExternal`.
 * - `<webview>`: luôn từ chối.
 */

/** Lược đồ ĐƯỢC phép mở bằng shell.openExternal từ dữ liệu không tin (văn bản mô hình, liên kết cuộc họp, tìm kiếm…). Không có file:, javascript:, data:, vbscript:, ms-*:, tên lạ. */
export const EXTERNAL_SCHEMES: readonly string[] = ["https:"];
/** Lược đồ mở rộng cho nơi người dùng chủ động và main tự dựng đích (ví dụ mailto: trong hộp thư). Không dùng cho URL từ bên ngoài. */
export const EXTERNAL_SCHEMES_WITH_MAIL: readonly string[] = ["https:", "mailto:"];

export interface ExternalOptions { schemes?: readonly string[]; /** Cho phép http: (không khuyến nghị). */ allowHttp?: boolean; maxLength?: number }

/** URL này có an toàn để mở bằng trình duyệt hệ thống không? Chặt: có lược đồ trong danh sách, không thông tin đăng nhập, không ký tự điều khiển, có máy chủ. */
export function isSafeExternalUrl(url: unknown, opts: ExternalOptions = {}): boolean {
  if (typeof url !== "string" || url.length === 0 || url.length > (opts.maxLength ?? 2048)) return false;
  // Ký tự điều khiển/khoảng trắng đầu-cuối là mánh qua mặt bộ phân tích của hệ điều hành.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(url) || url !== url.trim()) return false;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  const allowed = [...(opts.schemes ?? EXTERNAL_SCHEMES), ...(opts.allowHttp ? ["http:"] : [])];
  if (!allowed.includes(u.protocol)) return false;
  if (u.username !== "" || u.password !== "") return false;
  if (u.protocol !== "mailto:" && u.hostname === "") return false;
  return true;
}

export type NavVerdict = "allow" | "deny";

/** Điều hướng của khung CHÍNH (will-navigate/will-redirect): cho tải lại đúng trang này hoặc trang khác của app; chặn hết còn lại. */
export function decideNavigation(targetUrl: string, currentUrl: string, ctx: TrustContext): NavVerdict {
  if (!isTrustedSender(targetUrl, ctx)) return "deny";
  // Trang hiện tại là trang lạ (ví dụ data: trang lỗi) thì không cho đi tiếp sang đâu ngoài chính nó.
  if (currentUrl && !isTrustedSender(currentUrl, ctx) && targetUrl.split("#")[0] !== currentUrl.split("#")[0]) return "deny";
  return "allow";
}

/** Khung CON (will-frame-navigate với isMainFrame=false): app không dùng iframe, từ chối mọi thứ. */
export function decideSubframeNavigation(): NavVerdict { return "deny"; }

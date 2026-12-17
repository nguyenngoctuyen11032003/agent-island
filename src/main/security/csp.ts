/**
 * Chính sách CSP của các trang giao diện (M10 / 14.6). Thuần chuỗi, KHÔNG import electron/node: `vite.config.ts` cũng dùng file này.
 *
 * Bản đóng gói (build): chỉ nội dung của chính app. KHÔNG `unsafe-inline`/`unsafe-eval` cho script, KHÔNG localhost:5173,
 * không object/embed (`object-src 'none'`), không `<base>` (`base-uri 'none'`), không form (`form-action 'none'`), không khung con (`frame-src 'none'`).
 * Bản dev (`vite` đang chạy, chỉ khi `!app.isPackaged`): thêm đúng máy chủ vite ở localhost:5173 và script nội tuyến của React Fast Refresh.
 *
 * `style-src 'unsafe-inline'`: GIỮ cho cả hai bản. Đã thử `style-src 'self'` trên bản build chạy trong Electron thật: island và Cài đặt khởi động,
 * hiển thị, không vi phạm; nhưng CHƯA duyệt hết mọi tab/chuỗi `style=` (ví dụ SVG mã QR chèn bằng dangerouslySetInnerHTML ở Kệ) và vite dev nhúng CSS bằng
 * thẻ <style>, nên chưa siết. Nới `style-src` chỉ cho phép CSS (không chạy được mã script). Việc còn lại: duyệt từng tab rồi bỏ nó ở bản prod.
 *
 * `frame-ancestors` KHÔNG hợp lệ khi đặt bằng <meta> (trình duyệt bỏ qua, in cảnh báo), nên không nằm ở đây; nó có ở `CSP_HEADER_EXTRA`
 * (gắn vào phản hồi HTTP của máy chủ dev bằng session.webRequest) và trang bản build chặn khung bằng `frame-src 'none'` + `will-frame-navigate`.
 */
export const DEV_ORIGIN = "http://localhost:5173";
export const DEV_WS = "ws://localhost:5173";

export type CspMode = "prod" | "dev";

const COMMON: Record<string, string[]> = {
  "default-src": ["'self'"],
  "img-src": ["'self'", "data:"],
  "object-src": ["'none'"],
  "base-uri": ["'none'"],
  "form-action": ["'none'"],
  "frame-src": ["'none'"],
};

export interface CspOptions {
  /** Trang cần phát/ghi media (mic, camera, âm thanh blob). Launcher thì không. Mặc định true. */
  media?: boolean;
}

export function buildCsp(mode: CspMode, opts: CspOptions = {}): string {
  const d: Record<string, string[]> = { ...COMMON };
  if (opts.media !== false) d["media-src"] = ["'self'", "blob:"];
  d["style-src"] = ["'self'", "'unsafe-inline'"];
  if (mode === "dev") {
    d["script-src"] = ["'self'", "'unsafe-inline'", DEV_ORIGIN];
    d["connect-src"] = ["'self'", DEV_WS, DEV_ORIGIN];
  } else {
    d["script-src"] = ["'self'"];
    d["connect-src"] = ["'self'"];
  }
  return Object.entries(d).map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
}

export const CSP_PROD = buildCsp("prod");
export const CSP_DEV = buildCsp("dev");
/** Chỉ hợp lệ trong tiêu đề HTTP (không dùng được trong <meta>). */
export const CSP_HEADER_EXTRA = "frame-ancestors 'none'";

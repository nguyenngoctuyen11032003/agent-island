/**
 * Kiểm nguồn IPC (M10 / 14.6). Lõi THUẦN: không import electron. Lớp mỏng Electron nằm ở `ipc-guard.ts`.
 *
 * Một lời gọi IPC chỉ được tin khi CẢ BA điều đúng:
 *  1. khung gửi là trang của chính app: `file://` nằm TRONG thư mục renderer đã build (không `..`, không UNC/máy chủ lạ, không ký tự gạch chéo mã hóa),
 *     hoặc `http://localhost:5173` NHƯNG CHỈ khi đang dev (`dev` = chạy từ mã nguồn, không phải bản đóng gói);
 *  2. là khung CHÍNH của cửa sổ (không iframe, kể cả iframe cùng nguồn);
 *  3. cửa sổ gửi nằm trong danh sách cửa sổ của app (không phải DevTools, webview hay cửa sổ con lạ).
 */

export interface TrustContext {
  /** URL (dạng file://…/) của thư mục chứa trang đã build, ví dụ pathToFileURL(dist/renderer).href. */
  appRootUrl: string;
  /** true CHỈ khi chạy từ mã nguồn với vite (không bao giờ khi app.isPackaged). */
  dev: boolean;
  /** Origin của máy chủ vite khi dev. */
  devOrigin?: string;
  /** Windows/macOS không phân biệt hoa thường trong đường dẫn tệp. */
  caseInsensitivePaths: boolean;
}

export const DEFAULT_DEV_ORIGIN = "http://localhost:5173";

/** Đường dẫn của URL file:// dạng posix, hoặc null nếu URL không an toàn để coi là "trong thư mục app". */
function fileUrlPath(u: URL): string | null {
  if (u.protocol !== "file:") return null;
  // Máy chủ khác rỗng/`localhost` = đường dẫn UNC (file://evil/share/x.html): tệp ở máy khác, không tin.
  if (u.host !== "" && u.host.toLowerCase() !== "localhost") return null;
  // Gạch chéo/ngược mã hóa (%2f %5c) là mánh vượt thư mục; URL chuẩn của app không bao giờ có.
  if (/%2f|%5c/i.test(u.pathname)) return null;
  let p: string;
  try { p = decodeURIComponent(u.pathname); } catch { return null; }
  if (p.includes("\0") || p.includes("\\")) return null;
  // Phân đoạn "." / ".." đã được URL chuẩn hóa; còn sót thì từ chối.
  if (p.split("/").some((s) => s === ".." || s === ".")) return null;
  return p;
}

/** Trang này có phải trang của app không (đã loại hash/query khi so thư mục). */
export function isTrustedSender(url: unknown, ctx: TrustContext): boolean {
  if (typeof url !== "string" || url === "" || url.length > 4096) return false;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.username !== "" || u.password !== "") return false;
  if (u.protocol === "http:" || u.protocol === "https:") {
    // Chỉ dev: đúng một origin (cổng vite). Bản đóng gói không tin bất kỳ http(s) nào.
    return ctx.dev && u.origin === (ctx.devOrigin ?? DEFAULT_DEV_ORIGIN);
  }
  if (u.protocol !== "file:") return false;
  const page = fileUrlPath(u);
  let root: URL;
  try { root = new URL(ctx.appRootUrl); } catch { return false; }
  const base = fileUrlPath(root);
  if (page === null || base === null) return false;
  const norm = (s: string) => (ctx.caseInsensitivePaths ? s.toLowerCase() : s);
  const dir = norm(base.endsWith("/") ? base : `${base}/`);
  const p = norm(page);
  // Phải nằm TRONG thư mục (có dấu / phân cách), không chỉ trùng tiền tố ("/dist/renderer-evil/x.html").
  return p.startsWith(dir) && p.length > dir.length;
}

/** Phần của IpcMainEvent/IpcMainInvokeEvent mà ta đọc (cấu trúc, để test bằng đối tượng giả). */
export interface IpcEventLike {
  senderFrame?: { url?: unknown; parent?: unknown; top?: unknown } | null;
  sender?: { id?: unknown; isDestroyed?: () => boolean } | null;
}

export type SenderVerdict = { ok: true } | { ok: false; reason: "no-frame" | "untrusted-url" | "subframe" | "foreign-window" };

/**
 * Quyết định cho một sự kiện IPC. `isAppWindow(senderId)` do lớp Electron cung cấp (cửa sổ có thuộc BrowserWindow của app không).
 * Kiểm rẻ: một lần parse URL (lớp Electron có bộ nhớ đệm theo chuỗi URL), vài so sánh.
 */
export function checkIpcEvent(e: IpcEventLike | null | undefined, ctx: TrustContext, isAppWindow: (id: number) => boolean): SenderVerdict {
  const f = e?.senderFrame;
  if (!f || typeof f !== "object") return { ok: false, reason: "no-frame" };
  // Khung chính: parent === null (WebFrameMain.parent). undefined = đối tượng lạ → coi là khung con.
  if (f.parent !== null) return { ok: false, reason: "subframe" };
  if (!isTrustedSender(f.url, ctx)) return { ok: false, reason: "untrusted-url" };
  const id = e?.sender?.id;
  if (typeof id !== "number" || (e?.sender?.isDestroyed?.() ?? false) || !isAppWindow(id)) return { ok: false, reason: "foreign-window" };
  return { ok: true };
}

/** Mô tả URL cho nhật ký mà không lộ đường dẫn/tham số: chỉ lược đồ và máy chủ (hoặc "file"). */
export function describeOrigin(url: unknown): string {
  if (typeof url !== "string") return "(không có)";
  try {
    const u = new URL(url);
    if (u.protocol === "file:") return u.host ? `file://${u.host.slice(0, 40)}` : "file";
    if (u.protocol === "http:" || u.protocol === "https:") return `${u.protocol}//${u.host.slice(0, 80)}`;
    return u.protocol.slice(0, 20);
  } catch { return "(URL hỏng)"; }
}

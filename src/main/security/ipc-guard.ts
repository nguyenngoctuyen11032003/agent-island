import { checkIpcEvent, describeOrigin, isTrustedSender, type IpcEventLike, type TrustContext } from "./sender-trust";

/**
 * Bọc `ipcMain` để MỌI `handle/handleOnce/on/once` (kể cả ở file rải rác, features/*, phone…) đều kiểm nguồn trước khi chạy handler (M10 / 14.6).
 * Gọi `guardIpcMain(ipcMain, …)` MỘT lần ngay khi khởi động, TRƯỚC mọi lần đăng ký kênh.
 *
 * Từ chối: `handle` ném lỗi (renderer nhận Promise bị reject), `on` bỏ qua (và đặt `returnValue = null` nếu là sendSync), kèm nhật ký đã che
 * (chỉ tên kênh + loại lý do + lược đồ/máy chủ; không đường dẫn, không dữ liệu). Nhật ký tối đa 1 dòng/giây cho mỗi kênh.
 */

/** Phần của ipcMain ta bọc (cấu trúc, để test bằng đối tượng giả). */
export interface GuardableIpc {
  handle(channel: string, listener: (e: any, ...args: any[]) => unknown): unknown;
  handleOnce(channel: string, listener: (e: any, ...args: any[]) => unknown): unknown;
  on(channel: string, listener: (e: any, ...args: any[]) => void): unknown;
  once(channel: string, listener: (e: any, ...args: any[]) => void): unknown;
  off?(channel: string, listener: (...args: any[]) => void): unknown;
  removeListener?(channel: string, listener: (...args: any[]) => void): unknown;
  addListener?(channel: string, listener: (e: any, ...args: any[]) => void): unknown;
}

export interface GuardDeps {
  ctx: TrustContext;
  /** Cửa sổ có id này có thuộc danh sách BrowserWindow của app không (Electron: BrowserWindow.fromWebContents). Phải rẻ. */
  isAppWindow(webContentsId: number): boolean;
  log(msg: string): void;
  now?(): number;
}

export const GUARDED = Symbol.for("agent-island.ipc-guarded");

export function makeSenderCheck(d: GuardDeps): (e: IpcEventLike, channel: string) => boolean {
  const now = d.now ?? Date.now;
  const lastLog = new Map<string, number>();
  // Bộ nhớ đệm kết quả theo (url): kiểm rẻ trên đường nóng (kênh gọi hàng chục lần/giây). Giới hạn kích thước.
  const urlCache = new Map<string, boolean>();
  const trustedUrl = (url: unknown): boolean => {
    if (typeof url !== "string") return false;
    const hit = urlCache.get(url);
    if (hit !== undefined) return hit;
    const v = isTrustedSender(url, d.ctx);
    if (urlCache.size >= 64) urlCache.clear();
    urlCache.set(url, v);
    return v;
  };
  return (e, channel) => {
    const f = e?.senderFrame;
    // Đường nhanh: khung chính + URL đã biết tin + cửa sổ của app.
    if (f && typeof f === "object" && f.parent === null && trustedUrl(f.url) && typeof e.sender?.id === "number" && !(e.sender.isDestroyed?.() ?? false) && d.isAppWindow(e.sender.id)) return true;
    const v = checkIpcEvent(e, d.ctx, d.isAppWindow);
    if (v.ok) return true;
    const t = now();
    const prev = lastLog.get(channel) ?? -Infinity;
    if (t - prev >= 1000) {
      if (lastLog.size >= 128) lastLog.clear();
      lastLog.set(channel, t);
      d.log(`[sec] từ chối IPC "${String(channel).slice(0, 64)}": ${v.reason} (${describeOrigin(f?.url)})`);
    }
    return false;
  };
}

export function guardIpcMain(ipc: GuardableIpc, d: GuardDeps): { check: (e: IpcEventLike, channel: string) => boolean } {
  const marked = ipc as unknown as Record<symbol, unknown>;
  if (marked[GUARDED]) return marked[GUARDED] as { check: (e: IpcEventLike, channel: string) => boolean };
  const check = makeSenderCheck(d);
  const deny = (channel: string) => new Error(`IPC bị từ chối: nguồn không phải trang của app (${channel.slice(0, 64)})`);

  const wrapHandle = (fn: GuardableIpc["handle"]) => function (this: unknown, channel: string, listener: (e: any, ...a: any[]) => unknown) {
    return fn.call(ipc, channel, (e: any, ...args: any[]) => { if (!check(e, channel)) throw deny(channel); return listener(e, ...args); });
  };
  // listener gốc → (kênh → bản bọc), để off/removeListener gỡ đúng bản đã đăng ký.
  const wrappers = new WeakMap<object, Map<string, (e: any, ...a: any[]) => void>>();
  const wrapOn = (fn: NonNullable<GuardableIpc["on"]>) => function (this: unknown, channel: string, listener: (e: any, ...a: any[]) => void) {
    const w = (e: any, ...args: any[]) => {
      if (!check(e, channel)) { try { if (e) e.returnValue = null; } catch { /* bỏ qua */ } return; }
      listener(e, ...args);
    };
    let m = wrappers.get(listener); if (!m) wrappers.set(listener, (m = new Map()));
    m.set(channel, w);
    return fn.call(ipc, channel, w);
  };
  const unwrap = (fn: ((c: string, l: (...a: any[]) => void) => unknown) | undefined) => fn && function (this: unknown, channel: string, listener: (...a: any[]) => void) {
    const w = wrappers.get(listener)?.get(channel);
    return fn.call(ipc, channel, w ?? listener);
  };

  ipc.handle = wrapHandle(ipc.handle.bind(ipc) as GuardableIpc["handle"]).bind(ipc) as GuardableIpc["handle"];
  const origHandleOnce = ipc.handleOnce.bind(ipc) as GuardableIpc["handleOnce"];
  ipc.handleOnce = wrapHandle(origHandleOnce).bind(ipc) as GuardableIpc["handleOnce"];
  ipc.on = wrapOn(ipc.on.bind(ipc) as NonNullable<GuardableIpc["on"]>).bind(ipc) as GuardableIpc["on"];
  ipc.once = wrapOn(ipc.once.bind(ipc) as NonNullable<GuardableIpc["on"]>).bind(ipc) as GuardableIpc["once"];
  if (ipc.addListener) ipc.addListener = wrapOn(ipc.addListener.bind(ipc) as NonNullable<GuardableIpc["on"]>).bind(ipc) as GuardableIpc["addListener"];
  if (ipc.off) ipc.off = unwrap(ipc.off.bind(ipc) as never)!.bind(ipc) as GuardableIpc["off"];
  if (ipc.removeListener) ipc.removeListener = unwrap(ipc.removeListener.bind(ipc) as never)!.bind(ipc) as GuardableIpc["removeListener"];

  const api = { check };
  marked[GUARDED] = api;
  return api;
}

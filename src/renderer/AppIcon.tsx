import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { api } from "./ipc-ns";

/**
 * Icon thật của app gửi thông báo: hỏi main theo `iconKey` (notif:icon), mỗi khóa một lần, dùng chung mọi component.
 * Ba trạng thái: có ảnh (data URL) · null = đang chờ (chừa ô trống cùng cỡ, KHÔNG vẽ biểu tượng khác để khỏi đổi hình) ·
 * undefined = không có ảnh (hoặc chờ quá ICON_WAIT_MS): vẽ biểu tượng cũ.
 */
const RETRY_MS = 10 * 60_000; // bằng thời hạn kết quả rỗng ở main (aumid-icons.ts)
/** Chờ lâu hơn một lượt tra chậm (PowerShell ~1,5 s, các lô xếp hàng) rồi mới coi là không có ảnh. */
export const ICON_WAIT_MS = 3000;
const cache = new Map<string, { url?: string; at: number }>();
const pending = new Set<string>();
/** Khóa đã hỏi nhưng chờ quá lâu; và đồng hồ đang đếm cho từng khóa. */
const late = new Set<string>();
const waits = new Map<string, ReturnType<typeof setTimeout>>();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const notify = () => { for (const f of [...subs]) f(); };
const endWait = (key: string) => { clearTimeout(waits.get(key)); waits.delete(key); late.delete(key); };

export const peekAppIcon = (key: string): string | undefined => cache.get(key)?.url;

/** string: ảnh · null: đang chờ · undefined: không có ảnh. */
export function appIconState(key: string | undefined): string | null | undefined {
  if (!key) return undefined;
  const c = cache.get(key);
  if (c) return c.url;
  return late.has(key) ? undefined : null;
}

export function primeAppIcon(key: string, info: { url?: string } | undefined): void {
  // PNG của app, hoặc ô hình SVG của trang web do main dựng (core/web-sites.ts). Không nhận địa chỉ mạng.
  const url = typeof info?.url === "string" && /^data:image\/(png|svg\+xml);base64,/.test(info.url) ? info.url : undefined;
  endWait(key);
  cache.set(key, { ...(url ? { url } : {}), at: Date.now() });
  notify();
}

export const clearAppIcons = (): void => { for (const k of [...waits.keys()]) endWait(k); late.clear(); cache.clear(); pending.clear(); };

export function loadAppIcon(key: string): void {
  const c = cache.get(key);
  if (pending.has(key) || (c && (c.url || Date.now() - c.at < RETRY_MS))) return;
  pending.add(key);
  if (!c && !late.has(key)) waits.set(key, setTimeout(() => { waits.delete(key); late.add(key); notify(); }, ICON_WAIT_MS));
  void Promise.resolve()
    .then(() => api("notif").icon(key))
    .then((r) => primeAppIcon(key, r), () => primeAppIcon(key, undefined))
    .finally(() => { pending.delete(key); });
}

/** `url ? ảnh : biểu tượng` vẫn dùng được; muốn không nháy biểu tượng sai thì tách null (đang chờ) hoặc dùng AppIconSlot. */
export function useAppIconUrl(key: string | undefined): string | null | undefined {
  const get = () => appIconState(key);
  const url = useSyncExternalStore(subscribe, get, get);
  useEffect(() => { if (key) loadAppIcon(key); }, [key]);
  return url;
}

const cls = (base: string, extra?: string) => (extra ? `${base} ${extra}` : base);

/** Ảnh trang trí: tên app luôn có ở chữ bên cạnh. */
export function AppIconImg({ url, className }: { url: string; /** Cỡ theo nơi vẽ (styles/app-icon.css). */ className?: string }) {
  return <img className={cls("app-icon", className)} src={url} alt="" draggable={false} />;
}

/** Ô trống cùng cỡ với ảnh (cùng `className`) trong lúc chờ: không vẽ gì, không xê dịch khi ảnh tới. */
export function AppIconWait({ className }: { className?: string }) {
  return <span className={cls("app-icon app-icon-wait", className)} aria-hidden="true" />;
}

/** Ảnh app theo `iconKey`: đang chờ → ô trống; không có ảnh / không có khóa → `children` (biểu tượng thay thế). */
export function AppIconSlot({ iconKey, className, children }: { iconKey?: string; className?: string; children?: ReactNode }) {
  const url = useAppIconUrl(iconKey);
  if (url) return <AppIconImg url={url} className={className} />;
  return url === null ? <AppIconWait className={className} /> : <>{children}</>;
}

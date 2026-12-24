import { useEffect, useSyncExternalStore } from "react";
import { api } from "./ipc-ns";

/**
 * Icon thật của app gửi thông báo: hỏi main theo `iconKey` (notif:icon), mỗi khóa một lần, dùng chung mọi component.
 * Trong lúc chờ hoặc khi không có ảnh, nơi dùng vẽ biểu tượng cũ của nó.
 */
const RETRY_MS = 10 * 60_000; // bằng thời hạn kết quả rỗng ở main (aumid-icons.ts)
const cache = new Map<string, { url?: string; at: number }>();
const pending = new Set<string>();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const peekAppIcon = (key: string): string | undefined => cache.get(key)?.url;

export function primeAppIcon(key: string, info: { url?: string } | undefined): void {
  const url = typeof info?.url === "string" && info.url.startsWith("data:image/png;base64,") ? info.url : undefined;
  cache.set(key, { ...(url ? { url } : {}), at: Date.now() });
  for (const f of [...subs]) f();
}

export const clearAppIcons = (): void => { cache.clear(); pending.clear(); };

export function loadAppIcon(key: string): void {
  const c = cache.get(key);
  if (pending.has(key) || (c && (c.url || Date.now() - c.at < RETRY_MS))) return;
  pending.add(key);
  void Promise.resolve()
    .then(() => api("notif").icon(key))
    .then((r) => primeAppIcon(key, r), () => primeAppIcon(key, undefined))
    .finally(() => { pending.delete(key); });
}

export function useAppIconUrl(key: string | undefined): string | undefined {
  const get = () => (key ? peekAppIcon(key) : undefined);
  const url = useSyncExternalStore(subscribe, get, get);
  useEffect(() => { if (key) loadAppIcon(key); }, [key]);
  return url;
}

/** Ảnh trang trí: tên app luôn có ở chữ bên cạnh. */
export function AppIconImg({ url, className }: { url: string; /** Cỡ theo nơi vẽ (styles/app-icon.css). */ className?: string }) {
  return <img className={className ? `app-icon ${className}` : "app-icon"} src={url} alt="" draggable={false} />;
}

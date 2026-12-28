import { useEffect, useSyncExternalStore } from "react";
import type { AgentSource } from "../core/types";
import { builtinIconKey, type BuiltinIcon } from "../core/app-identity";
import { ICON_WAIT_MS, primeAppIcon } from "./AppIcon";
import { api } from "./ipc-ns";

/** Icon thật (data URL) của VS Code / app Claude / terminal / Codex, lấy từ main, dùng chung mọi component. */
type AgentIcons = Partial<Record<AgentSource, string>>;
/** Nguồn có icon ứng dụng; unknown không có, luôn vẽ biểu tượng. */
const PLACES = ["vscode", "desktop", "cli", "codex"] as const satisfies readonly (AgentSource & BuiltinIcon)[];
let icons: AgentIcons = {};
let loaded = 0;
/** Lượt hỏi đầu đã xong (hoặc quá lâu): thiếu icon nghĩa là không có, không còn là "đang chờ". */
let settled = false;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const notify = () => { for (const f of [...subs]) f(); };
const get = () => icons;

function load() {
  loaded = Date.now();
  const late = settled ? undefined : setTimeout(() => { settled = true; notify(); }, ICON_WAIT_MS);
  const done = () => { clearTimeout(late); settled = true; notify(); };
  void Promise.resolve()
    .then(() => window.island.invoke<AgentIcons>("app:icons"))
    .then((r) => {
      icons = r ?? {};
      // Cùng ảnh cho khóa icon của hàng hộp thư / thẻ agent: khỏi hỏi main lần nữa. Chỉ nhớ cái tìm thấy.
      for (const p of PLACES) if (icons[p]) primeAppIcon(builtinIconKey(p), { url: icons[p] });
      done();
    }, () => { loaded = 0; }); // bị từ chối: lần dùng sau hỏi lại; đồng hồ ở trên vẫn kết thúc việc chờ
}

/** Thiếu icon nào thì hỏi lại sau mỗi phút (người dùng có thể vừa mở VS Code / app Claude). */
const loadIfStale = () => { if (!loaded || (Object.keys(icons).length < PLACES.length && Date.now() - loaded > 60_000)) load(); };

/** Cửa sổ island mở TRƯỚC khi main đăng ký IPC: các mốc hỏi lại khi còn bị từ chối (ms). */
const BOOT_RETRY_MS = [300, 500, 1000, 2000, 4000, 8000];

/**
 * Nạp sẵn trước thông báo đầu tiên: logo của app và icon nơi agent chạy. Hỏi qua notif:icon trước (đăng ký sau cùng ở main);
 * thất bại không được nhớ thành "không có ảnh".
 */
export function preloadAppIcons(attempt = 0): void {
  const island = builtinIconKey("island");
  void Promise.resolve()
    .then(() => api("notif").icon(island))
    .then((r) => { if (r?.url) primeAppIcon(island, r); loadIfStale(); }, () => {
      const ms = BOOT_RETRY_MS[attempt];
      if (ms !== undefined) setTimeout(() => preloadAppIcons(attempt + 1), ms);
    });
}

export function useAppIcons(): AgentIcons {
  // useSyncExternalStore: kết quả về giữa lúc vẽ và lúc đăng ký nghe cũng không bị lỡ.
  const all = useSyncExternalStore(subscribe, get, get);
  useEffect(loadIfStale, []);
  return all;
}

/** Icon của một nơi chạy: string = ảnh · null = đang chờ (chừa ô trống: AppIconWait) · undefined = không có (vẽ biểu tượng). */
export function useAgentIcon(source: AgentSource | undefined): string | null | undefined {
  const all = useAppIcons();
  const known = useSyncExternalStore(subscribe, () => settled, () => settled);
  if (!source || !(PLACES as readonly AgentSource[]).includes(source)) return undefined;
  return all[source] ?? (known ? undefined : null);
}

// Cửa sổ nào vẽ icon thì nạp ngay khi mở (ngoài trình duyệt, ví dụ test chạy trong Node: bỏ qua).
if (typeof window !== "undefined" && typeof window.island?.invoke === "function") preloadAppIcons();

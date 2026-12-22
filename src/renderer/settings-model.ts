import type { ReactNode } from "react";
import { SETTINGS_GROUPS, type SettingsGroup, type SettingsSection } from "../core/m7-types";
import { slug, type SearchEntry } from "./settings-ui-search";

/* Mô hình thuần của trang Cài đặt: gom trang vào nhóm, chế độ Nâng cao, chỉ mục tìm kiếm, cỡ chữ/scheme. Không DOM. */

// ---------------------------------------------------------------- Nhóm và thứ tự trang

/** Trang → nhóm (Prompt 16.3). Trang lạ (tab tính năng mới) dùng `group` của chính tab, không có thì rơi vào "general". */
export const GROUP_OF_PAGE: Readonly<Record<string, SettingsGroup>> = {
  general: "general", features: "general", backup: "general", tools: "general", live: "general",
  appearance: "appearance", smart: "appearance",
  notify: "notifications", inbox: "notifications", peeks: "notifications",
  calendar: "calendar",
  profiles: "profiles",
  ent: "media", controls: "media",
  assistant: "agent", agents: "agent", cu: "agent",
  hotkeys: "hotkeys",
  privacy: "privacy",
  advanced: "advanced", health: "advanced", trouble: "advanced",
  about: "about", updates: "about",
};
/** Thứ tự trang trong nhóm (trang không nêu đứng sau, giữ thứ tự đăng ký). */
export const PAGE_ORDER: readonly string[] = ["general", "features", "tools", "live", "backup", "appearance", "smart", "notify", "inbox", "peeks", "calendar", "profiles", "ent", "controls", "assistant", "agents", "hotkeys", "privacy", "advanced", "health", "trouble", "about", "updates"];

/**
 * Trang cũ đã gộp vào trang khác (không còn trong thanh bên) → trang đích + mục (`sec`, xem settings-tabs/sec.tsx) để cuộn tới.
 * Kênh `app:settings` chỉ nhận /^#[a-z]+$/ (ipc-core.ts) nên khóa phải là chữ thường không dấu. Tab đăng ký bằng id cũ (ví dụ "codex")
 * được vẽ ở CUỐI trang đích (xem Settings.tsx) cho tới khi tệp của nó tự gộp vào trang đích và bỏ đăng ký (tab = null).
 */
export const PAGE_ALIAS: Readonly<Record<string, { page: string; sec?: string }>> = {
  voice: { page: "assistant", sec: "voice" },
  codex: { page: "agents", sec: "codex" },
};
/** "#voice" / "voice" → trang thật + mục; trang không biết → null. `pageIds` là id các trang đang có trong thanh bên. */
export function resolveRoute(hash: string, pageIds: Iterable<string>): { page: string; sec?: string } | null {
  const id = hash.startsWith("#") ? hash.slice(1) : hash;
  const ids = new Set(pageIds);
  if (ids.has(id)) return { page: id };
  const a = PAGE_ALIAS[id];
  return a && ids.has(a.page) ? { ...a } : null;
}
/** Trang của một tab đăng ký (id cũ đã gộp thì theo trang đích). */
export const pageOfTab = (tabId: string): string => PAGE_ALIAS[tabId]?.page ?? tabId;

/**
 * Trang → id mục của "Đặt lại mục này" (cfg:sections, core/settings-export.ts; KHÔNG đổi id mục ở đó). Trang không có mục (Giới thiệu,
 * Sao lưu, Cập nhật, Sức khỏe, Công cụ trực tiếp) thì không có nút. Giọng nói đã gộp vào Trợ lý nên cùng mục "assistant".
 */
export const SECTION_OF_PAGE: Readonly<Record<string, string>> = {
  general: "general", features: "modules", tools: "timer", appearance: "appearance", smart: "smart",
  notify: "notifications", inbox: "inbox", peeks: "notifications", calendar: "calendar", profiles: "profiles",
  ent: "media", controls: "controls", assistant: "assistant", agents: "agent", hotkeys: "hotkeys", privacy: "privacy", advanced: "advanced",
};

export function groupOf(pageId: string, explicit?: SettingsGroup): SettingsGroup {
  if (explicit && (SETTINGS_GROUPS as readonly string[]).includes(explicit)) return explicit;
  return GROUP_OF_PAGE[pageId] ?? "general";
}

export interface NavInput { id: string; group?: SettingsGroup }
export interface NavGroup<T extends NavInput> { group: SettingsGroup; pages: T[] }
/** Gom trang theo nhóm theo thứ tự SETTINGS_GROUPS; nhóm rỗng bị bỏ; trong nhóm theo PAGE_ORDER rồi thứ tự đầu vào. */
export function navGroups<T extends NavInput>(pages: readonly T[]): Array<NavGroup<T>> {
  const rank = (id: string) => { const i = PAGE_ORDER.indexOf(id); return i < 0 ? PAGE_ORDER.length : i; };
  return SETTINGS_GROUPS.map((g) => ({
    group: g,
    pages: pages.map((p, i) => ({ p, i })).filter(({ p }) => groupOf(p.id, p.group) === g).sort((a, b) => rank(a.p.id) - rank(b.p.id) || a.i - b.i).map(({ p }) => p),
  })).filter((x) => x.pages.length > 0);
}

// ---------------------------------------------------------------- Chế độ Nâng cao

export const ADVANCED_KEY = "ai.settings.advanced";
export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void }
/** Mặc định TẮT. Lưu ở localStorage (không đồng bộ giữa máy: đây là sở thích hiển thị, không phải cấu hình). */
export function readAdvanced(store?: KV | null): boolean {
  try { return store?.getItem(ADVANCED_KEY) === "1"; } catch { return false; }
}
export function writeAdvanced(store: KV | null | undefined, on: boolean): void {
  try { store?.setItem(ADVANCED_KEY, on ? "1" : "0"); } catch { /* localStorage bị chặn: chỉ mất sở thích */ }
}

// ---------------------------------------------------------------- Cỡ chữ và scheme

export type SchemeSetting = "system" | "dark" | "light";
export function resolveScheme(s: unknown, prefersLight: boolean): "dark" | "light" {
  if (s === "light") return "light";
  if (s === "dark") return "dark";
  return prefersLight ? "light" : "dark";
}
/** Phím tắt phụ thuộc module (main/app/hotkeys.ts chỉ đăng ký khi module bật): trả true nếu module đó đang TẮT (A6-12). */
const HOTKEY_MODULE: Record<string, string> = { assistantHotkey: "assistant", voiceHotkey: "assistant", liveHotkey: "assistant", orbChatHotkey: "assistant" };
export function hotkeyModuleOff(modules: Record<string, boolean> | undefined, key: string): boolean {
  const m = HOTKEY_MODULE[key];
  return !!m && modules?.[m] === false;
}
/** Áp scheme lên <html> NGAY (không chờ lưu + nạp lại cài đặt): bấm là đổi trong một khung hình. */
export function applySchemeNow(root: { dataset: Record<string, string | undefined> }, scheme: unknown, prefersLight: boolean): void {
  root.dataset.scheme = resolveScheme(scheme, prefersLight);
}
/** Cỡ chữ 100–200 (%) → hệ số nhân và cờ "rất lớn" (≥150%: hàng xếp dọc để điều khiển không tràn). */
export function textScaleOf(pct: unknown): { scale: number; big: boolean } {
  const n = typeof pct === "number" && Number.isFinite(pct) ? Math.min(200, Math.max(100, Math.round(pct))) : 100;
  return { scale: n / 100, big: n >= 150 };
}

// ---------------------------------------------------------------- Từ khóa theo trang (vi + en; tìm không phân biệt dấu)

/** Trang tính năng tự vẽ hàng riêng nên chỉ mục chỉ biết trang: từ khóa mô tả những gì có trong trang. */
export const PAGE_KEYWORDS: Readonly<Record<string, string[]>> = {
  live: ["live activity", "hoạt động trực tiếp", "plugin", "api", "token", "tích hợp", "integration", "ci", "obs", "home assistant", "jira", "linear", "tải xuống", "downloads", "webhook"],
  tools: ["công cụ", "tools", "launcher", "tìm nhanh", "tập trung", "focus", "việc cần làm", "tasks", "nhắc", "reminder", "ghi chú", "notes", "clipboard", "shelf", "kệ", "chụp màn hình", "chọn màu"],
  general: ["ngôn ngữ", "language", "màn hình", "display", "khởi động", "startup", "autostart", "pin", "battery", "tiết kiệm", "power saver"],
  features: ["module", "tính năng", "bật tắt", "chức năng", "features", "on off"],
  backup: ["xuất", "nhập", "export", "import", "sao lưu", "backup", "đặt lại", "reset", "chuyển máy", "json"],
  appearance: ["chủ đề", "theme", "màu", "colour", "kính", "glass", "liquid glass", "hover", "rê chuột", "hoạt ảnh", "motion", "tab", "dock", "cỡ chữ", "text size", "sáng", "tối", "light", "dark", "scheme"],
  smart: ["island thông minh", "smart island", "orb", "chụp màn hình", "screenshot", "quay màn hình", "recording", "game", "ẩn khi chụp", "trợ lý bỏ ghim"],
  notify: ["âm báo", "sound", "cpu", "ram", "cảnh báo", "alert", "tập trung", "focus", "pomodoro", "ghi chú", "notes", "thông báo", "notifications", "vip", "otp", "dnd", "không làm phiền"],
  inbox: ["hộp thư", "mail", "tin nhắn", "message", "nguồn", "source", "retention", "lưu trữ", "từ khóa"],
  peeks: ["sạc", "charging", "tai nghe", "headphones", "caps lock", "âm lượng", "volume", "xem nhanh", "peek"],
  calendar: ["lịch", "calendar", "ical", "họp", "meeting", "google", "outlook", "nhắc"],
  profiles: ["hồ sơ", "profile", "ngữ cảnh", "context", "game", "học", "làm việc"],
  ent: ["giải trí", "entertainment", "game", "trò chơi", "phim", "video", "nhạc", "lyrics", "lời bài hát", "media"],
  controls: ["wifi", "wi-fi", "bluetooth", "âm thanh", "audio", "webcam", "soi", "điều khiển nhanh", "quick controls", "mirror"],
  assistant: ["trợ lý", "assistant", "claude", "codex", "api key", "model", "cli", "token", "giọng nói", "voice", "mic", "micro", "whisper", "tts", "đọc to", "speak", "nhận dạng", "gpu", "piper", "nói chen ngang", "lịch sử trò chuyện"],
  cu: ["điều khiển máy", "computer control", "computer use", "điều khiển chuột", "bàn phím", "mouse", "keyboard", "ảnh chụp màn hình", "screenshot", "phím dừng khẩn cấp", "emergency stop", "phiên", "session", "nhật ký", "audit", "trợ lý điều khiển", "tự động hóa"],
  agents: ["agent", "claude code", "codex", "openai", "hook", "allow", "deny", "duyệt", "quyền", "permission", "quy tắc", "rule", "nhật ký", "log", "thông báo agent", "hàng đợi", "phiên", "session", "im lặng", "giới hạn dùng", "điện thoại", "ghép đôi", "từ xa", "wsl", "ssh"],
  hotkeys: ["phím tắt", "hotkey", "shortcut", "bàn phím", "keyboard", "ctrl", "alt", "launcher", "tìm nhanh", "ctrl hai lần", "double ctrl"],
  privacy: ["riêng tư", "privacy", "che", "blur", "ảnh chụp", "screenshot", "quay màn hình", "capture", "kệ", "shelf", "prompt"],
  advanced: ["nâng cao", "advanced", "cổng", "port", "nhật ký", "logs", "dự án", "projects", "ẩn dự án", "kỹ thuật", "technical"],
  trouble: ["khắc phục sự cố", "troubleshooting", "sự cố", "lỗi", "không hoạt động", "kiểm tra tự động", "run check", "thông báo không hiện", "notifications do not show", "hook không chạy", "sai màn hình", "wrong screen", "trùng phím tắt", "shortcut conflict", "game chặn", "toàn màn hình", "full screen", "focus assist", "không làm phiền"],
  health: ["sức khỏe", "health", "chẩn đoán", "diagnostics", "hiệu năng", "performance", "bộ nhớ", "ram", "cpu", "khôi phục", "recovery", "sao lưu", "backup", "báo cáo lỗi", "bug report", "nhật ký", "logs", "xuất", "export", "fps", "module lỗi"],
  about: ["giới thiệu", "about", "phiên bản", "version", "thư mục dữ liệu", "data folder", "hướng dẫn", "tour", "thoát", "quit"],
  updates: ["cập nhật", "update", "phiên bản", "version", "tự khởi động", "autostart", "nhật ký", "logs", "bản mới"],
};

// ---------------------------------------------------------------- Chỉ mục tìm kiếm từ cây React

/** Gộp chữ của một ReactNode (chuỗi/số/phần tử lồng nhau), bỏ qua thành phần hàm (không gọi hook ngoài render). */
export function nodeText(node: ReactNode): string { return rawText(node).replace(/\s+/g, " ").trim(); }
function rawText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(rawText).filter(Boolean).join(" ");
  if (typeof node === "object" && "props" in node) return rawText((node as { props?: { children?: ReactNode } }).props?.children);
  return "";
}

type El = { type: unknown; props: Record<string, unknown> };
const isEl = (n: unknown): n is El => !!n && typeof n === "object" && "type" in (n as object) && "props" in (n as object);

export interface RowTypes { Row: unknown; Group: unknown }
/**
 * Duyệt cây phần tử của một trang, thu mỗi `Row` (nhãn + mô tả + từ khóa `kw` + cờ `adv`) và tên `Group` làm "section".
 * Không gọi thành phần hàm: tab tính năng (tự vẽ) không thu được hàng, chỉ có mục mức trang (xem `PAGE_KEYWORDS`).
 */
export function collectEntries(node: ReactNode, page: string, types: RowTypes, seen: Map<string, number> = new Map(), section?: string): SearchEntry[] {
  const out: SearchEntry[] = [];
  const walk = (n: ReactNode, sec: string | undefined) => {
    if (Array.isArray(n)) { n.forEach((c) => walk(c, sec)); return; }
    if (!isEl(n)) return;
    const p = n.props;
    if (n.type === types.Group) { const t = typeof p.title === "string" ? p.title : sec; walk(p.children as ReactNode, t); return; }
    if (n.type === types.Row) {
      if (p.note || typeof p.title !== "string" || !p.title) return;
      const base = slug(p.title);
      const k = (seen.get(base) ?? 0) + 1;
      seen.set(base, k);
      const anchor = k === 1 ? base : `${base}#${k}`;
      out.push({
        id: `${page}/${anchor}`, page, section: sec, label: p.title, desc: nodeText(p.desc as ReactNode) || undefined, anchor,
        keywords: typeof p.kw === "string" ? p.kw.split("|").map((x) => x.trim()).filter(Boolean) : undefined, advanced: p.adv === true || undefined,
      });
      return;
    }
    if (typeof n.type === "function") return; // thành phần riêng: không mở
    walk(p.children as ReactNode, sec);
  };
  walk(node, section);
  return out;
}

/** Mục tìm kiếm mức trang. */
export function pageEntry(page: string, label: string, groupName: string, extraKeywords: readonly string[] = [], advanced?: boolean): SearchEntry {
  return { id: `page:${page}`, page, label, section: groupName, keywords: [...(PAGE_KEYWORDS[page] ?? []), ...extraKeywords], advanced };
}

/**
 * Từ khóa bổ sung cho từng trang từ `cfg:sections` (ui-cfg): nhãn + từ khóa của mục có id TRÙNG id trang được gộp vào mục trang
 * (không tạo kết quả trùng). Mục không có trang tương ứng bị bỏ qua.
 */
export function sectionKeywords(sections: readonly SettingsSection[], pageIds: ReadonlySet<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const s of sections) {
    if (!pageIds.has(s.id)) continue;
    out.set(s.id, [s.label, ...(Array.isArray(s.keywords) ? s.keywords : [])]);
  }
  return out;
}

/** Tìm hàng theo khóa neo trong một danh sách data-sid theo thứ tự xuất hiện: "x" = lần đầu, "x#2" = lần hai. */
export function parseAnchor(a: string): { sid: string; nth: number } {
  const i = a.lastIndexOf("#");
  if (i > 0 && /^\d+$/.test(a.slice(i + 1))) return { sid: a.slice(0, i), nth: Number(a.slice(i + 1)) };
  return { sid: a, nth: 1 };
}

// ---------------------------------------------------------------- Lưu và đánh dấu

type Rec = Record<string, unknown>;
/** Áp bản vá ngay ở renderer, gộp giống main (ipc-settings): module theo khóa, features nông theo namespace. Lần bấm kế tiếp thấy giá trị mới. */
export function optimisticSettings<T extends object>(s: T, patch: object): T {
  const cur = s as Rec, p = patch as Rec;
  const next: Rec = { ...cur, ...p };
  if (p.modules) next.modules = { ...(cur.modules as Rec), ...(p.modules as Rec) };
  if (p.features) {
    const f: Rec = { ...(cur.features as Rec) };
    for (const [ns, v] of Object.entries(p.features as Rec)) f[ns] = { ...(f[ns] as Rec | undefined), ...(v as Rec) };
    next.features = f;
  }
  return next as T;
}

/** Lưu gọi thẳng (không qua `set` của trang): lỗi thì báo, luôn đọc lại cài đặt thật. */
export async function trySave(save: () => unknown, setMsg: (m: string) => void, failText: string, reload: () => void): Promise<void> {
  try { await save(); } catch (e) { setMsg(`${failText} ${String((e as Error)?.message ?? e)}`); }
  reload();
}

export interface Flashable { classList: { add(c: string): void; remove(c: string): void } }
/** Đánh dấu một hàng trong `ms`. Hẹn giờ sống độc lập với effect gọi nó; chỉ lần đánh dấu mới hoặc `clear` mới gỡ sớm. */
export function createRowFlash(ms: number) {
  let el: Flashable | null = null, t: ReturnType<typeof setTimeout> | undefined;
  const clear = () => { clearTimeout(t); el?.classList.remove("hit"); el = null; };
  return { clear, flash(next: Flashable) { clear(); el = next; next.classList.add("hit"); t = setTimeout(clear, ms); } };
}

import type { ReactNode } from "react";
import type { SettingsSection } from "../core/m7-types";
import { slug, type SearchEntry } from "./settings-ui-search";

/* Mô hình thuần của trang Cài đặt: trang và mục, chỉ mục tìm kiếm, cỡ chữ/scheme. Không DOM. */

// ---------------------------------------------------------------- Trang và mục

/** 8 trang của thanh bên, đúng thứ tự. Không chia nhóm. */
export const PAGES = ["general", "appearance", "features", "notify", "assistant", "hotkeys", "privacy", "about"] as const;
export type PageId = (typeof PAGES)[number];

/**
 * Trang cũ (và id của tab tính năng) → trang mới + mốc cần cuộn tới (`sec`). Mốc nằm trong phần thu gọn thì phần đó tự mở.
 * Kênh `app:settings` chỉ nhận /^#[a-z]+$/ (ipc-core.ts) nên khóa phải là chữ thường không dấu.
 */
export const PAGE_ALIAS: Readonly<Record<string, { page: PageId; sec?: string }>> = {
  backup: { page: "general", sec: "backup" },
  smart: { page: "appearance", sec: "smart" },
  profiles: { page: "appearance", sec: "profiles" },
  clip: { page: "features", sec: "clipboard" }, tools: { page: "features", sec: "tools" },
  ent: { page: "features", sec: "media" },
  controls: { page: "features", sec: "controls" },
  calendar: { page: "features", sec: "calendar" },
  cu: { page: "features", sec: "cu" },
  live: { page: "features" },
  inbox: { page: "notify", sec: "inbox" },
  peeks: { page: "notify", sec: "peeks" },
  voice: { page: "assistant", sec: "voice" },
  agents: { page: "assistant", sec: "chung" },
  codex: { page: "assistant", sec: "codex" },
  updates: { page: "about", sec: "updates" },
  advanced: { page: "about", sec: "advanced" },
  health: { page: "about", sec: "health" },
  trouble: { page: "about", sec: "trouble" },
};
/** "#voice" / "voice" → trang thật + mốc; trang không biết → null. */
export function resolveRoute(hash: string): { page: PageId; sec?: string } | null {
  const id = hash.startsWith("#") ? hash.slice(1) : hash;
  if ((PAGES as readonly string[]).includes(id)) return { page: id as PageId };
  const a = Object.prototype.hasOwnProperty.call(PAGE_ALIAS, id) ? PAGE_ALIAS[id] : undefined;
  return a ? { ...a } : null;
}
/** Trang chứa một tab tính năng (id cũ đã gộp thì theo trang đích). */
export const pageOfTab = (tabId: string): string => PAGE_ALIAS[tabId]?.page ?? tabId;

/** Phần thu gọn phải mở để thấy mốc `sec` (gồm phần cha). "agents": mục Agent hiện dù cả hai công tắc theo dõi đang tắt. */
const OPEN_FOR: Readonly<Record<string, readonly string[]>> = {
  health: ["advanced", "health"], trouble: ["advanced", "trouble"], chung: ["agents"], codex: ["agents"],
};
export const openFor = (sec: string): readonly string[] => OPEN_FOR[sec] ?? [sec];

/**
 * "Đặt lại mục này" (cfg:sections, core/settings-export.ts; KHÔNG đổi id mục ở đó): trang một mục có nút ở đầu trang,
 * trang gộp nhiều mục cũ có nút riêng ở cuối từng khối để không đặt lại thứ người dùng không nhìn thấy.
 */
export const RESET_OF_PAGE: Readonly<Record<string, string>> = { general: "general", features: "modules", hotkeys: "hotkeys", privacy: "privacy" };
export const RESET_OF_BLOCK: Readonly<Record<string, string>> = {
  appearance: "appearance", smart: "smart", profiles: "profiles", pomodoro: "timer", system: "advanced", media: "media", controls: "controls", calendar: "calendar",
  notify: "notifications", inbox: "inbox", assistant: "assistant", agents: "agent",
};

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

/** Theo id trang mới và id mục cũ: phần tự vẽ hàng riêng không vào được chỉ mục hàng nên từ khóa mô tả những gì có trong đó. */
export const PAGE_KEYWORDS: Readonly<Record<string, string[]>> = {
  tools: ["công cụ", "tools", "launcher", "tìm nhanh", "tập trung", "focus", "việc cần làm", "tasks", "nhắc", "reminder", "ghi chú", "notes", "clipboard", "shelf", "kệ", "chụp màn hình", "chọn màu"],
  general: ["ngôn ngữ", "language", "màn hình", "display", "khởi động", "startup", "autostart", "pin", "battery", "tiết kiệm", "power saver"],
  features: ["module", "tính năng", "bật tắt", "chức năng", "features", "on off"],
  backup: ["xuất", "nhập", "export", "import", "sao lưu", "backup", "đặt lại", "reset", "chuyển máy", "json"],
  appearance: ["chủ đề", "theme", "màu", "colour", "kính", "glass", "liquid glass", "hover", "rê chuột", "hoạt ảnh", "motion", "tab", "dock", "cỡ chữ", "text size", "sáng", "tối", "light", "dark", "scheme", "venom", "sợi", "hiệu ứng", "thú cưng", "pet", "mèo", "cat", "con trỏ", "cursor"],
  smart: ["island thông minh", "smart island", "orb", "chụp màn hình", "screenshot", "quay màn hình", "recording", "game", "ẩn khi chụp", "trợ lý bỏ ghim"],
  notify: ["âm báo", "sound", "cpu", "ram", "cảnh báo", "alert", "tập trung", "focus", "pomodoro", "ghi chú", "notes", "thông báo", "notifications", "vip", "otp", "dnd", "không làm phiền"],
  inbox: ["hộp thư", "mail", "tin nhắn", "message", "nguồn", "source", "retention", "lưu trữ", "từ khóa"],
  peeks: ["sạc", "charging", "tai nghe", "headphones", "caps lock", "âm lượng", "volume", "xem nhanh", "peek"],
  calendar: ["lịch", "calendar", "ical", "họp", "meeting", "google", "outlook", "nhắc"],
  profiles: ["hồ sơ", "profile", "ngữ cảnh", "context", "game", "học", "làm việc"],
  ent: ["giải trí", "entertainment", "phim", "video", "nhạc", "lyrics", "lời bài hát", "media"],
  controls: ["wifi", "wi-fi", "bluetooth", "âm thanh", "audio", "điều khiển nhanh", "quick controls"],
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

export interface RowTypes { Row: unknown; Group: unknown; /** Phần thu gọn (`id`): hàng bên trong mang `open` để kết quả tìm kiếm mở đúng phần. */ Fold?: unknown }
/**
 * Duyệt cây phần tử của một trang, thu mỗi `Row` (nhãn + mô tả + từ khóa `kw`) và tên `Group` làm "section".
 * Không gọi thành phần hàm: tab tính năng (tự vẽ) không thu được hàng, chỉ có mục mức trang (xem `PAGE_KEYWORDS`).
 */
export function collectEntries(node: ReactNode, page: string, types: RowTypes, seen: Map<string, number> = new Map(), section?: string, open?: string): SearchEntry[] {
  const out: SearchEntry[] = [];
  const walk = (n: ReactNode, sec: string | undefined, fold: string | undefined) => {
    if (Array.isArray(n)) { n.forEach((c) => walk(c, sec, fold)); return; }
    if (!isEl(n)) return;
    const p = n.props;
    if (n.type === types.Group) { const t = typeof p.title === "string" ? p.title : sec; walk(p.children as ReactNode, t, fold); return; }
    if (types.Fold !== undefined && n.type === types.Fold) { walk(p.children as ReactNode, typeof p.title === "string" ? p.title : sec, typeof p.id === "string" ? p.id : fold); return; }
    if (n.type === types.Row) {
      if (p.note || typeof p.title !== "string" || !p.title) return;
      const base = slug(p.title);
      const k = (seen.get(base) ?? 0) + 1;
      seen.set(base, k);
      const anchor = k === 1 ? base : `${base}#${k}`;
      out.push({
        id: `${page}/${anchor}`, page, section: sec, label: p.title, desc: nodeText(p.desc as ReactNode) || undefined, anchor, open: fold,
        keywords: typeof p.kw === "string" ? p.kw.split("|").map((x) => x.trim()).filter(Boolean) : undefined,
      });
      return;
    }
    if (typeof n.type === "function") return; // thành phần riêng: không mở
    walk(p.children as ReactNode, sec, fold);
  };
  walk(node, section, open);
  return out;
}

/** Mục tìm kiếm mức trang. */
export function pageEntry(page: string, label: string, extraKeywords: readonly string[] = []): SearchEntry {
  return { id: `page:${page}`, page, label, keywords: [...(PAGE_KEYWORDS[page] ?? []), ...extraKeywords] };
}
/** Mục tìm kiếm của một mục cũ: tới đúng trang, cuộn tới mốc và mở phần thu gọn. */
export function secEntry(id: string, page: string, label: string, extraKeywords: readonly string[] = []): SearchEntry {
  return { id: `sec:${id}`, page, label, sec: id, keywords: [...(PAGE_KEYWORDS[id] ?? []), ...extraKeywords] };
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

/**
 * Ô số khi rời ô: `text` để hiện, `save` chỉ có khi người dùng thật sự đổi. Giá trị đang lưu nằm ngoài khoảng của ô (nhập từ tệp, bản cũ)
 * mà chỉ bấm vào rồi rời ra thì giữ nguyên, không tự kẹp rồi ghi đè.
 */
export function commitNumber(text: string, v: number, min = -Infinity, max = Infinity): { text: string; save?: number } {
  const t = text.trim();
  const n = Math.round(Number(t));
  if (t === "" || !Number.isFinite(n) || n === v) return { text: String(v) };
  const c = Math.min(max, Math.max(min, n));
  return c === v ? { text: String(v) } : { text: String(c), save: c };
}

/** Mục đang xem theo vị trí cuộn: mốc cuối cùng đã qua vạch `line` (cùng hệ tọa độ với `top`); cuộn hết trang thì là mốc cuối. */
export function currentSec(marks: readonly { id: string; top: number }[], line: number, atEnd: boolean): string {
  if (atEnd) return marks.at(-1)?.id ?? "";
  let id = "";
  for (const m of marks) { if (m.top > line) break; id = m.id; }
  return id;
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

/**
 * Chặn bản đọc cũ ghi đè thay đổi vừa bấm: mỗi lần lưu gọi `begin()`; kết quả `settings:get` chỉ được dùng khi từ lúc hỏi tới lúc trả lời
 * không có lần lưu nào mới hơn (lần lưu đó tự đọc lại sau khi xong nên trạng thái cuối luôn là thật).
 */
export function createSaveGate() {
  let n = 0;
  return { begin: () => { n++; }, token: () => n, fresh: (t: number) => t === n };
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

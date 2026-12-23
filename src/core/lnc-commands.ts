import { FEATURE_ICON, type FeatureId } from "./feature-icons";
/**
 * Launcher (M8, 12.1): danh sách lệnh island dạng DỮ LIỆU + khớp mờ. Thuần. Việc thi hành do main truyền vào (LauncherDeps.commands.run).
 * Một lệnh có id ổn định ("tab:media", "dnd:toggle"…); renderer không bao giờ gửi id lệnh trực tiếp (chỉ số thứ tự của dòng).
 */
import { fold, score } from "./launcher";

export interface IslandCommandDef {
  id: string;
  vi: string;
  en: string;
  keywords: string[];
  icon: string;
  /** Lệnh nhận một số phút ở cuối câu gõ ("focus 45"). */
  arg?: "minutes";
  /** Điểm khớp tối thiểu ở tìm kiếm thường (mặc định 70): lệnh xóa dữ liệu không được hiện chỉ vì gõ nửa từ khóa ("lich" → "lich su"). */
  minSearch?: number;
  /** Lệnh xóa dữ liệu: phải chạy hai lần; lần đầu chỉ hiện câu này. */
  confirm?: { vi: string; en: string };
}

const TAB_NAMES: Record<string, { vi: string; en: string; kw: string[] }> = {
  home: { vi: "Trang chủ", en: "Home", kw: ["home", "trang chu"] },
  assistant: { vi: "Trợ lý", en: "Assistant", kw: ["assistant", "chat", "tro ly", "ai"] },
  agents: { vi: "Agent", en: "Agents", kw: ["agents", "claude", "codex", "phien"] },
  timer: { vi: "Hẹn giờ", en: "Timer", kw: ["timer", "pomodoro", "hen gio"] },
  notes: { vi: "Ghi chú", en: "Notes", kw: ["notes", "note", "ghi chu"] },
  clip: { vi: "Clipboard", en: "Clipboard", kw: ["clip", "clipboard", "dan"] },
  system: { vi: "Hệ thống", en: "System", kw: ["system", "cpu", "ram", "pin", "battery", "he thong"] },
  shelf: { vi: "Kệ tệp", en: "File shelf", kw: ["shelf", "ke tep", "files", "tep"] },
};

/** Trang có sẵn của island (trùng CORE_VIEWS ở renderer/tabs-registry.ts). */
export const CORE_VIEW_IDS = Object.keys(TAB_NAMES);
/** Trang do tính năng đăng ký (nút chủ ở renderer/tabs/*): chỉ có khi module bật, main lọc bằng LauncherDeps.commandAvailable. */
const FEATURE_TABS: Record<string, { vi: string; en: string; kw: string[] }> = {
  today: { vi: "Lịch", en: "Calendar", kw: ["calendar", "lich", "today", "hom nay", "agenda", "cuoc hop"] },
  inbox: { vi: "Hộp thư", en: "Inbox", kw: ["inbox", "hop thu", "mail", "thu", "notifications", "thong bao"] },
  controls: { vi: "Điều khiển", en: "Controls", kw: ["controls", "dieu khien", "wifi", "bluetooth", "am thanh", "am luong", "volume", "sound"] },
  quick: { vi: "Công cụ nhanh", en: "Quick tools", kw: ["quick", "cong cu", "cong cu nhanh", "tools", "chup man hinh", "chon mau", "color picker", "screenshot"] },
};
export const FEATURE_TAB_IDS = Object.keys(FEATURE_TABS);
const tabCommand = (id: string, n: { vi: string; en: string; kw: string[] }): IslandCommandDef => ({ id: `tab:${id}`, vi: `Mở ${n.vi}`, en: `Open ${n.en}`, keywords: ["tab", "mo", "open", ...n.kw], icon: FEATURE_ICON[id as FeatureId] ?? "grid" });

export const ISLAND_COMMANDS: readonly IslandCommandDef[] = [
  ...CORE_VIEW_IDS.map((id) => tabCommand(id, TAB_NAMES[id]!)),
  ...FEATURE_TAB_IDS.map((id) => tabCommand(id, FEATURE_TABS[id]!)),
  { id: "dnd:on", vi: "Bật Không làm phiền (1 giờ)", en: "Turn on Do Not Disturb (1 hour)", keywords: ["dnd", "do not disturb", "khong lam phien", "yen lang", "mute", "bat"], icon: "moon" },
  { id: "dnd:off", vi: "Tắt Không làm phiền", en: "Turn off Do Not Disturb", keywords: ["dnd", "do not disturb", "khong lam phien", "tat"], icon: "moon" },
  { id: "focus:start", vi: "Bắt đầu tập trung", en: "Start focus session", keywords: ["focus", "tap trung", "pomodoro", "start", "bat dau"], icon: "timer", arg: "minutes" },
  { id: "focus:cancel", vi: "Hủy tập trung", en: "Cancel focus session", keywords: ["focus", "tap trung", "cancel", "stop", "huy", "dung"], icon: "timer" },
  { id: "settings:open", vi: "Mở Cài đặt", en: "Open Settings", keywords: ["settings", "preferences", "cai dat", "tuy chon", "config"], icon: "gear" },
  { id: "island:toggle", vi: "Mở/đóng island", en: "Toggle island", keywords: ["island", "toggle", "dong", "mo", "an", "hien"], icon: "grid" },
  { id: "lnc:reindex", vi: "Dựng lại chỉ mục tệp của Launcher", en: "Rebuild Launcher file index", keywords: ["index", "reindex", "chi muc", "quet", "scan", "launcher"], icon: "history" },
  { id: "lnc:clearUsage", vi: "Xóa lịch sử mở của Launcher", en: "Clear Launcher usage history", keywords: ["history", "usage", "lich su", "xoa", "clear", "launcher", "frecency"], icon: "trash", minSearch: 85, confirm: { vi: "Xóa hết lịch sử mở dùng để xếp hạng? Nhấn Enter lần nữa để xóa.", en: "Clear all usage history used for ranking? Press Enter again to clear it." } },
  { id: "app:quit", vi: "Thoát Agent Island", en: "Quit Agent Island", keywords: ["quit", "exit", "thoat", "close", "tat"], icon: "x" },
];

/** Module phải bật thì trang mới mở được (cùng luật với core/dock-smart.ts). "on" = mặc định bật, "opt" = phải bật rõ ràng. */
const TAB_GATE: Record<string, Array<["on" | "opt", string]>> = {
  assistant: [["on", "assistant"]], agents: [["on", "agents"]], timer: [["on", "pomodoro"]], notes: [["on", "notes"]], clip: [["on", "clipboard"]], system: [["on", "system"]],
  today: [["opt", "calendar"]], inbox: [["on", "inbox"], ["opt", "notifications"]], controls: [["opt", "controls"]],
};
/** Lệnh "tab:…" có mở được gì không? Trang của module đang tắt (hoặc Công cụ nhanh chưa bật công cụ nào) thì không hiện lệnh. */
export function commandAvailable(id: string, modules: Readonly<Record<string, boolean>>, quickEnabled: number): boolean {
  if (!id.startsWith("tab:")) return true;
  const tab = id.slice(4);
  if (tab === "quick") return quickEnabled > 0;
  const gate = TAB_GATE[tab];
  return !gate || gate.some(([kind, m]) => (kind === "on" ? modules[m] !== false : modules[m] === true));
}

export interface CommandMatch { def: IslandCommandDef; score: number; arg?: number }

/** Khớp tên (vi + en) và từ khóa; "focus 45" → lệnh focus:start với arg=45. text rỗng → mọi lệnh (điểm 1). */
export function matchCommands(text: string, minScore = 1, defs: readonly IslandCommandDef[] = ISLAND_COMMANDS): CommandMatch[] {
  const t = text.trim();
  const out: CommandMatch[] = [];
  const argM = /^(.*?)\s+(\d{1,3})$/.exec(t);
  for (const def of defs) {
    let q = t, arg: number | undefined;
    if (def.arg === "minutes" && argM && argM[1]!.trim()) { q = argM[1]!.trim(); arg = Math.max(1, Math.min(240, +argM[2]!)); }
    let s = 0;
    if (!q) s = 1;
    else {
      s = Math.max(score(def.vi, q), score(def.en, q));
      for (const k of def.keywords) { const ks = score(k, q); if (ks >= 85) s = Math.max(s, ks - 15); }
      // Mọi từ của câu gõ nằm đâu đó trong tên + từ khóa (vd "mo cai dat" → "Mở Cài đặt").
      if (s === 0) {
        const hay = fold(`${def.vi} ${def.en} ${def.keywords.join(" ")}`);
        const words = fold(q).split(/\s+/).filter(Boolean);
        if (words.length > 1 && words.every((w) => hay.includes(w))) s = 40;
      }
    }
    if (s >= minScore) out.push({ def, score: s, arg });
  }
  return out.sort((a, b) => b.score - a.score);
}

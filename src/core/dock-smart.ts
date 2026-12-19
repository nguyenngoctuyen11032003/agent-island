/**
 * Quy tắc hiện nút trên dock của island (hàm thuần, có test: tests/dock-smart.test.ts).
 *
 * Nguyên tắc:
 *  - Bộ lõi phổ quát luôn hiện khi module bật: Trợ lý, Hẹn giờ, Ghi chú, Hệ thống (4 nút lúc mới cài).
 *  - Tab NGỮ CẢNH chỉ hiện khi có lý do thật: Agent khi có phiên, Clip khi có mục, Kệ khi có tệp, Hộp thư khi có tin chưa đọc
 *    hoặc thông báo đang giữ, Lời bài hát khi đang phát nhạc, Live Activity khi có hoạt động. Thẻ nhạc luôn tự hiện ở trang chủ.
 *  - Tab theo LĨNH VỰC (Lịch/Hôm nay, Học tập, Điều khiển, Công cụ nhanh) chỉ hiện khi người dùng bật module/tính năng tương ứng
 *    (Cài đặt hoặc nhóm "Bạn làm gì?" ở Onboarding).
 *  - Tab TRÙNG chức năng gộp thành MỘT nút: Hôm nay + Lịch, Hộp thư + Thông báo, Điều khiển + Gương. Nút chủ chứa công tắc
 *    chuyển ngăn; id cũ (calendar/notifications/mirror) vẫn mở được (open-tab, phím tắt) nhưng không có nút riêng.
 */

/** Dữ liệu tối thiểu quy tắc cần; renderer dựng từ Snapshot (src/renderer/dock-visibility.ts). */
export interface DockCtx {
  modules: Readonly<Record<string, boolean>>;
  sessionsVisible: number;
  sessionsLive: number;
  clips: number;
  shelf: number;
  mediaPlaying: boolean;
  inboxUnread: number;
  notifCount: number;
  reminders: number;
  liveActivities: number;
  liveActivityEnabled: boolean;
  quickEnabled: number;
  /** Tab ngữ cảnh người dùng ghim: luôn hiện (khi module của nó bật) dù chưa có dữ liệu. */
  pinned?: readonly string[];
}

export interface DockRule { show: boolean; badge?: number }

/** Nút phụ đã gộp vào nút chủ: không có nút riêng trên dock và không nằm trong danh sách Cài đặt › Tab. */
export const MERGED_INTO: Readonly<Record<string, string>> = { calendar: "today", notifications: "inbox", mirror: "controls" };

/** Nút lõi luôn có mặt khi module bật (lúc mới cài chưa có dữ liệu chỉ có những nút này). */
export const BASE_TABS: readonly string[] = ["assistant", "timer", "notes", "system"];

/** Nút tự hiện theo ngữ cảnh/dữ liệu. Nhóm "Bạn làm gì?" không ẩn các nút này (chúng vốn chỉ hiện khi có lý do). */
export const CONTEXT_TABS: readonly string[] = ["agents", "clip", "shelf", "lyrics", "inbox", "liveact"];

const num = (n: number): number | undefined => (n > 0 ? n : undefined);
/** Module mặc định bật: chỉ tắt khi giá trị là false. */
const on = (m: DockCtx["modules"], id: string) => m[id] !== false;
/** Module mặc định tắt: phải được bật rõ ràng. */
const opt = (m: DockCtx["modules"], id: string) => m[id] === true;

/** Ngăn nào của nút Hộp thư đang có nội dung. */
export function inboxPanes(c: DockCtx): { inbox: boolean; notifications: boolean } {
  return { inbox: on(c.modules, "inbox"), notifications: opt(c.modules, "notifications") };
}

const RULES: Record<string, (c: DockCtx) => DockRule> = {
  // Lõi phổ quát
  assistant: (c) => ({ show: on(c.modules, "assistant") }),
  timer: (c) => ({ show: on(c.modules, "pomodoro") }),
  notes: (c) => ({ show: on(c.modules, "notes") }),
  system: (c) => ({ show: on(c.modules, "system") }),
  // Ngữ cảnh
  agents: (c) => ({ show: on(c.modules, "agents") && c.sessionsVisible > 0, badge: num(c.sessionsLive) }),
  clip: (c) => ({ show: on(c.modules, "clipboard") && c.clips > 0 }),
  shelf: (c) => ({ show: c.shelf > 0, badge: num(c.shelf) }),
  lyrics: (c) => ({ show: opt(c.modules, "lyrics") && c.mediaPlaying }),
  inbox: (c) => {
    const p = inboxPanes(c);
    const mail = p.inbox ? c.inboxUnread : 0;
    const notif = p.notifications ? c.notifCount : 0;
    return { show: mail + notif > 0, badge: num(mail + notif) };
  },
  liveact: (c) => ({ show: c.liveActivityEnabled || c.liveActivities > 0, badge: num(c.liveActivities) }),
  // Theo lĩnh vực (người dùng bật)
  today: (c) => ({ show: opt(c.modules, "calendar"), badge: num(c.reminders) }),
  controls: (c) => ({ show: opt(c.modules, "controls") }),
  study: (c) => ({ show: opt(c.modules, "study") }),
  quick: (c) => ({ show: c.quickEnabled > 0 }),
};

/** Điều kiện để một tab ngữ cảnh được GHIM hiện: module của nó phải đang bật (ghim không bật lại thứ người dùng đã tắt). */
const PIN_GATE: Record<string, (c: DockCtx) => boolean> = {
  agents: (c) => on(c.modules, "agents"),
  clip: (c) => on(c.modules, "clipboard"),
  shelf: () => true,
  lyrics: (c) => opt(c.modules, "lyrics"),
  inbox: (c) => { const p = inboxPanes(c); return p.inbox || p.notifications; },
};
/** Tab ngữ cảnh có thể ghim (Live Activity là tính năng cho nhà phát triển nên không ghim). */
export const PINNABLE_TABS: readonly string[] = Object.keys(PIN_GATE);

/** Quy tắc của một nút; id đã gộp hoặc lạ → ẩn. Tab ngữ cảnh đã ghim hiện cả khi chưa có dữ liệu. */
export function dockRule(id: string, c: DockCtx): DockRule {
  const r = RULES[id];
  if (!r) return { show: false };
  const v = r(c);
  return !v.show && c.pinned?.includes(id) && PIN_GATE[id]?.(c) ? { ...v, show: true } : v;
}

/** Mọi id có quy tắc hiện (bằng các nút còn thấy trên dock + nút chủ). */
export const RULE_IDS: readonly string[] = Object.keys(RULES);

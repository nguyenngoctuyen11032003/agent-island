import type { Lang } from "./lang";

/** Chuỗi menu khay hệ thống (tray) và tooltip dự phòng, đủ vi + en. */
export const TRAY_TEXT = {
  vi: {
    toggle: "Bung / thu island", assistant: "Trò chuyện với trợ lý…", live: "Nói chuyện trực tiếp với AI", settings: "Cài đặt…",
    resume: "Bật lại thông báo", snooze30: "Tạm tắt thông báo 30 phút", snooze60: "Tạm tắt thông báo 1 giờ", quit: "Thoát",
  },
  en: {
    toggle: "Expand / collapse island", assistant: "Chat with the assistant…", live: "Talk to the AI live", settings: "Settings…",
    resume: "Turn notifications back on", snooze30: "Pause notifications for 30 minutes", snooze60: "Pause notifications for 1 hour", quit: "Quit",
  },
} as const satisfies Record<Lang, Record<string, string>>;

export function trayTip(lang: Lang, live: number, waiting: number, dnd: boolean): string {
  const vi = lang === "vi";
  return `Agent Island — ${live} agent${!vi && live !== 1 ? "s" : ""}${waiting ? (vi ? `, ${waiting} đang chờ bạn` : `, ${waiting} waiting for you`) : ""}${dnd ? (vi ? " (không làm phiền)" : " (do not disturb)") : ""}`;
}

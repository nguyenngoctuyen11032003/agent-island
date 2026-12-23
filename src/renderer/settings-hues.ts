import { FEATURE_ICON } from "../core/feature-icons";
/**
 * Màu ô icon theo loại (kiểu Cài đặt iPhone): DỮ LIỆU TRANG TRÍ, mỗi trang/tính năng một cặp gradient để nhận ra bằng màu.
 * Không phải màu giao diện (nền, chữ, viền đều dùng token --ai-*); đặt riêng một file để TSX khác không phải viết hex.
 */
export type Hue = readonly [string, string];

/** Trang có sẵn của Cài đặt. */
export const PAGE_HUES: Readonly<Record<string, Hue>> = {
  general: ["#9aa3b2", "#5f6878"], features: ["#5ab0ff", "#2f6bff"], appearance: ["#ff8bd0", "#b04bff"], assistant: ["#c38bff", "#6b5bff"],
  notify: ["#ff8a65", "#f0452b"], hotkeys: ["#7ee0e0", "#2f9dd0"], privacy: ["#4fe08a", "#1fae5b"],
  about: ["#5ab0ff", "#7b5bff"],
};
/** Công cụ không có công tắc (cuối trang Tính năng) và Điều khiển máy. */
export const TOOL_HUES: Readonly<Record<string, { icon: string; hue: Hue }>> = {
  launcher: { icon: FEATURE_ICON.launcher, hue: ["#5ab0ff", "#2f6bff"] }, tasks: { icon: FEATURE_ICON.tasks, hue: ["#4fe08a", "#1fae5b"] },
  shelf: { icon: FEATURE_ICON.shelf, hue: ["#9c8cff", "#5b4be0"] }, quick: { icon: FEATURE_ICON.quick, hue: ["#ffb347", "#ff7a1a"] },
  cu: { icon: FEATURE_ICON.cu, hue: ["#c38bff", "#6b5bff"] },
};
export const FALLBACK_HUE: Hue = ["#8e9bb0", "#56627a"];

/** Biểu tượng kiểu ứng dụng iOS cho từng tính năng trong trang "Tính năng". */
export const MOD_HUES: Readonly<Record<string, { icon: string; hue: Hue }>> = {
  agents: { icon: FEATURE_ICON.agents, hue: ["#5ab0ff", "#2f6bff"] }, media: { icon: FEATURE_ICON.media, hue: ["#ff6b8b", "#e8325c"] },
  calls: { icon: FEATURE_ICON.calls, hue: ["#4fe08a", "#1fae5b"] }, system: { icon: FEATURE_ICON.system, hue: ["#8e9bb0", "#56627a"] },
  pomodoro: { icon: FEATURE_ICON.pomodoro, hue: ["#ffb347", "#ff7a1a"] }, notes: { icon: FEATURE_ICON.notes, hue: ["#ffd75e", "#f0a91c"] },
  clipboard: { icon: FEATURE_ICON.clipboard, hue: ["#9c8cff", "#5b4be0"] }, assistant: { icon: FEATURE_ICON.assistant, hue: ["#c38bff", "#5b7cff"] },
  calendar: { icon: FEATURE_ICON.calendar, hue: ["#ff7a7a", "#e0433f"] }, controls: { icon: FEATURE_ICON.controls, hue: ["#5ad1ff", "#1f8fe0"] },
  peeks: { icon: FEATURE_ICON.peeks, hue: ["#ffb36b", "#f07a1c"] }, notifications: { icon: FEATURE_ICON.notifications, hue: ["#ff8a65", "#f0452b"] },
  lyrics: { icon: FEATURE_ICON.lyrics, hue: ["#ff7ab8", "#d6338a"] }, updater: { icon: FEATURE_ICON.updater, hue: ["#7ee0a1", "#26a85a"] },
  codex: { icon: FEATURE_ICON.codex, hue: ["#a5b4c8", "#56627a"] },
  inbox: { icon: FEATURE_ICON.inbox, hue: ["#5ab0ff", "#2f6bff"] }, profile: { icon: FEATURE_ICON.profile, hue: ["#9c8cff", "#5b4be0"] },
};

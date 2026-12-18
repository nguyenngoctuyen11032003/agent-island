/**
 * Màu ô icon theo loại (kiểu Cài đặt iPhone): DỮ LIỆU TRANG TRÍ, mỗi trang/tính năng một cặp gradient để nhận ra bằng màu.
 * Không phải màu giao diện (nền, chữ, viền đều dùng token --ai-*); đặt riêng một file để TSX khác không phải viết hex.
 */
export type Hue = readonly [string, string];

/** Trang có sẵn của Cài đặt. */
export const PAGE_HUES: Readonly<Record<string, Hue>> = {
  general: ["#9aa3b2", "#5f6878"], features: ["#5ab0ff", "#2f6bff"], appearance: ["#ff8bd0", "#b04bff"], assistant: ["#c38bff", "#6b5bff"],
  voice: ["#ff6b8b", "#e8325c"], notify: ["#ff8a65", "#f0452b"], hotkeys: ["#7ee0e0", "#2f9dd0"], privacy: ["#4fe08a", "#1fae5b"],
  advanced: ["#8e9bb0", "#4a5468"], backup: ["#7ee0a1", "#26a85a"], about: ["#5ab0ff", "#7b5bff"],
};
export const FALLBACK_HUE: Hue = ["#8e9bb0", "#56627a"];

/** Biểu tượng kiểu ứng dụng iOS cho từng tính năng trong trang "Tính năng". */
export const MOD_HUES: Readonly<Record<string, { icon: string; hue: Hue }>> = {
  agents: { icon: "agent", hue: ["#5ab0ff", "#2f6bff"] }, media: { icon: "music", hue: ["#ff6b8b", "#e8325c"] },
  calls: { icon: "phone", hue: ["#4fe08a", "#1fae5b"] }, system: { icon: "system", hue: ["#8e9bb0", "#56627a"] },
  pomodoro: { icon: "timer", hue: ["#ffb347", "#ff7a1a"] }, notes: { icon: "note", hue: ["#ffd75e", "#f0a91c"] },
  clipboard: { icon: "clip", hue: ["#9c8cff", "#5b4be0"] }, assistant: { icon: "sparkle", hue: ["#c38bff", "#5b7cff"] },
  calendar: { icon: "calendar", hue: ["#ff7a7a", "#e0433f"] }, controls: { icon: "sliders", hue: ["#5ad1ff", "#1f8fe0"] },
  peeks: { icon: "bell", hue: ["#ffb36b", "#f07a1c"] }, notifications: { icon: "bell", hue: ["#ff8a65", "#f0452b"] },
  lyrics: { icon: "music", hue: ["#ff7ab8", "#d6338a"] }, updater: { icon: "download", hue: ["#7ee0a1", "#26a85a"] },
  codex: { icon: "agent", hue: ["#a5b4c8", "#56627a"] },
  inbox: { icon: "bell", hue: ["#5ab0ff", "#2f6bff"] }, profile: { icon: "grid", hue: ["#9c8cff", "#5b4be0"] },
  audio: { icon: "music", hue: ["#7ee0e0", "#2f9dd0"] }, game: { icon: "grid", hue: ["#ffb347", "#ff7a1a"] },
  chips: { icon: "timer", hue: ["#4fe08a", "#1fae5b"] }, study: { icon: "note", hue: ["#ffd75e", "#f0a91c"] },
  liveactivity: { icon: "system", hue: ["#ff7a7a", "#e0433f"] },
};

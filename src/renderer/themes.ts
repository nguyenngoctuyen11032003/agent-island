import type { CSSProperties } from "react";

export interface Theme { id: string; vi: string; en: string; accent: string; accent2: string; bg: string; card: string }

/** Mỗi giao diện: màu nhấn (chính/phụ), nền island và nền thẻ. Nền luôn rất tối để hòa với viền màn hình/tai thỏ. */
export const THEMES: Theme[] = [
  { id: "classic", vi: "Cổ điển", en: "Classic", accent: "#4aa3ff", accent2: "#7b8cff", bg: "#000000", card: "#131318" },
  { id: "aurora", vi: "Cực quang", en: "Aurora", accent: "#5eead4", accent2: "#a78bfa", bg: "#04050c", card: "#10131f" },
  { id: "forest", vi: "Rừng đêm", en: "Forest", accent: "#4ade80", accent2: "#a3e635", bg: "#020703", card: "#0e170f" },
  { id: "sunset", vi: "Hoàng hôn", en: "Sunset", accent: "#ff8a5b", accent2: "#ff4d8d", bg: "#080403", card: "#181210" },
  { id: "rose", vi: "Hoa hồng", en: "Rose", accent: "#ff6fa5", accent2: "#c084fc", bg: "#08030a", card: "#180f18" },
  { id: "mono", vi: "Đơn sắc", en: "Mono", accent: "#e5e7eb", accent2: "#9ca3af", bg: "#000000", card: "#151515" },
];

export const themeOf = (id: string): Theme => THEMES.find((t) => t.id === id) ?? THEMES[0]!;

export function themeVars(id: string): CSSProperties {
  const t = themeOf(id);
  // --ai-accent: các màn hình đã chuyển sang token M7 (hộp thư, lịch, hồ sơ, nhạc…) đổi theo chủ đề như trước.
  return { ["--ai-accent" as string]: t.accent, ["--accent" as string]: t.accent, ["--accent2" as string]: t.accent2, ["--bg" as string]: t.bg, ["--card" as string]: t.card };
}

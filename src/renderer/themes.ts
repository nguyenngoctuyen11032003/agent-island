import type { CSSProperties } from "react";
import { themeOf } from "../core/themes";

export { THEMES, themeOf, type Theme } from "../core/themes";

export function themeVars(id: string): CSSProperties {
  const t = themeOf(id);
  // --ai-accent: các màn hình đã chuyển sang token M7 (hộp thư, lịch, hồ sơ, nhạc…) đổi theo chủ đề như trước.
  return { ["--ai-accent" as string]: t.accent, ["--accent" as string]: t.accent, ["--accent2" as string]: t.accent2, ["--bg" as string]: t.bg, ["--card" as string]: t.card };
}

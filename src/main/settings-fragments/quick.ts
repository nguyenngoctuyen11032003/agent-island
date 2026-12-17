import { DEFAULT_QUICK_SETTINGS, QUICK_TOOLS, type QuickGroup, type QuickToolId } from "../../core/m8-types";
import { CLOCKS_MAX, canonicalZone } from "../../core/quick-clocks";
import { validAbsDir } from "../../core/quick-shot";
import { QUICK_SHOT_DIR_MAX, type QuickSettingsX } from "../../core/quick-types";
import { defineFragment } from "./types";
import { record } from "./validate";

/**
 * Công cụ nhanh theo nhóm (12.5): không hiện mặc định; chỉ bật khi người dùng chọn (hoặc onboarding gợi ý theo hồ sơ).
 * Thêm `shotDir` (thư mục lưu ảnh chụp, tuyệt đối; rỗng = Pictures\AgentIsland) và kiểm tên múi giờ IANA của `clocks`.
 */
const GROUPS = ["dev", "office", "student", "creator", "gamer", "media"] as const satisfies readonly QuickGroup[];
export const DEFAULT_QUICK_X: QuickSettingsX = { ...DEFAULT_QUICK_SETTINGS, shotDir: "" };

const quick = defineFragment<QuickSettingsX>({
  ns: "quick",
  defaults: DEFAULT_QUICK_X,
  validate: (raw, fb) => {
    const r = record(raw);
    const pick = <T extends string>(v: unknown, all: readonly T[], d: T[]): T[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is T => typeof x === "string" && (all as readonly string[]).includes(x)))] : d);
    const zones = (v: unknown, d: string[]): string[] => {
      if (!Array.isArray(v)) return d;
      const out: string[] = [];
      for (const z of v) { const c = canonicalZone(z); if (c && !out.includes(c)) out.push(c); if (out.length >= CLOCKS_MAX) break; }
      return out;
    };
    const dir = typeof r.shotDir === "string" && r.shotDir.length <= QUICK_SHOT_DIR_MAX && validAbsDir(r.shotDir) ? r.shotDir : r.shotDir === "" ? "" : fb.shotDir;
    return { enabled: pick<QuickToolId>(r.enabled, QUICK_TOOLS, fb.enabled), groups: pick<QuickGroup>(r.groups, GROUPS, fb.groups), clocks: zones(r.clocks, fb.clocks), shotDir: dir };
  },
  dataNotice: {
    vi: "Công cụ nhanh: chọn màu và chụp màn hình chỉ chạy khi bạn bấm, ảnh lưu vào thư mục bạn chọn; không gửi đi.",
    en: "Quick tools: color picking and screenshots run only when you press them; images are saved to a folder you choose and never sent anywhere.",
  },
});
export default quick;

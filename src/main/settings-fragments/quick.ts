import { DEFAULT_QUICK_SETTINGS, QUICK_TOOLS, type QuickGroup, type QuickSettings, type QuickToolId } from "../../core/m8-types";
import { defineFragment } from "./types";
import { record, strList } from "./validate";

/** Công cụ nhanh theo nhóm (12.5): không hiện mặc định; chỉ bật khi người dùng chọn (hoặc onboarding gợi ý theo hồ sơ). */
const GROUPS = ["dev", "office", "student", "creator", "gamer", "media"] as const satisfies readonly QuickGroup[];
const quick = defineFragment<QuickSettings>({
  ns: "quick",
  defaults: DEFAULT_QUICK_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    const pick = <T extends string>(v: unknown, all: readonly T[], d: T[]): T[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is T => typeof x === "string" && (all as readonly string[]).includes(x)))] : d);
    return { enabled: pick<QuickToolId>(r.enabled, QUICK_TOOLS, fb.enabled), groups: pick<QuickGroup>(r.groups, GROUPS, fb.groups), clocks: strList(r.clocks, 12, 60, fb.clocks) };
  },
  dataNotice: {
    vi: "Công cụ nhanh: chọn màu và chụp màn hình chỉ chạy khi bạn bấm, ảnh lưu vào thư mục bạn chọn; không gửi đi.",
    en: "Quick tools: color picking and screenshots run only when you press them; images are saved to a folder you choose and never sent anywhere.",
  },
});
export default quick;

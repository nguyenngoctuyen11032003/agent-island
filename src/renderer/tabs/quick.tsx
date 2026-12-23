import { FEATURE_ICON } from "../../core/feature-icons";
import { QuickPanel } from "../quick";
import type { IslandTabDef } from "../tabs-registry";

/**
 * Tab island "quick" (M8, Prompt 12.5): công cụ nhanh theo nhóm người dùng (chọn màu, chụp màn hình, đồng hồ, đổi đơn vị, lối tắt).
 * Chỉ hiện khi người dùng đã bật ít nhất một công cụ (Cài đặt › Công cụ › Công cụ nhanh); mặc định không hiện.
 */
type QuickCfg = { enabled?: string[]; groups?: string[]; clocks?: string[]; shotDir?: string };

export const tabs: IslandTabDef[] = [
  {
    id: "quick",
    icon: FEATURE_ICON.quick,
    label: "quick.title",
    order: 60,
    tall: true,
    show: (s) => ((s.settings.features?.quick as QuickCfg | undefined)?.enabled?.length ?? 0) > 0,
    Component: ({ snap }) => {
      const q = (snap.settings.features?.quick ?? {}) as QuickCfg;
      return (
        <QuickPanel
          settings={{ enabled: (q.enabled ?? []) as never, groups: (q.groups ?? []) as never, clocks: q.clocks ?? [], shotDir: q.shotDir }}
          onSettings={(patch) => { void window.island.invoke("settings:set", { features: { quick: { ...q, ...patch } } }); }}
          onOpenTab={(tab) => { void window.island.invoke("open:tab", tab); }}
        />
      );
    },
  },
];

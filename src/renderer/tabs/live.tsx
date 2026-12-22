import type { Key } from "../i18n";
import { LivePanel } from "../live";
import type { IslandTabDef } from "../tabs-registry";

/**
 * Tab island "liveact" (M9, Prompt 13.1): danh sách Live Activity do công cụ/plugin/connector đẩy lên.
 * Chỉ hiện khi người dùng đã bật cổng Live Activity (Cài đặt › Live Activity) hoặc đang có activity; mặc định không hiện.
 * Nhãn "live.title" cần namespace `live` đăng ký trong i18n.ts (NOTES/la-ui.md); chưa đăng ký thì i18n trả về chính khóa.
 */
type LaCfg = { enabled?: boolean };
const countOf = (data: unknown): number => {
  const a = (data as { activities?: unknown } | undefined)?.activities;
  return Array.isArray(a) ? a.length : 0;
};

export const tabs: IslandTabDef[] = [
  {
    id: "liveact",
    icon: "live",
    label: "live.title" as unknown as Key,
    order: 70,
    tall: true,
    show: (s) => (s.settings.features?.la as LaCfg | undefined)?.enabled === true || countOf(s.data?.liveactivity) > 0,
    badge: (s) => countOf(s.data?.liveactivity) || undefined,
    Component: ({ snap, now }) => <LivePanel snap={snap} now={now} onOpenSettings={() => void window.island.invoke("app:settings", "#live")} />,
  },
];

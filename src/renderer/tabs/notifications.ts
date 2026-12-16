import { LyricsPanel } from "../media-extras/LyricsPanel";
import { NotificationsTab } from "../NotificationsTab";
import type { IslandTabDef } from "../tabs-registry";

/**
 * Tab island của Agent F:
 *  - "notifications": khi module Thông báo bật; chấm số = số thông báo đang giữ.
 *  - "lyrics": khi module Lời bài hát bật và có bài đang phát.
 */
export const tabs: IslandTabDef[] = [
  {
    id: "notifications",
    icon: "bell",
    label: "notifications.title",
    order: 40,
    show: (s) => s.settings.modules.notifications === true,
    badge: (s) => ((s.data.notifications as { items?: unknown[] } | undefined)?.items?.length || undefined),
    Component: NotificationsTab,
  },
  {
    id: "lyrics",
    icon: "music",
    label: "media.lyrics",
    order: 45,
    tall: true,
    show: (s) => s.settings.modules.lyrics === true && !!s.data.media,
    Component: LyricsPanel,
  },
];

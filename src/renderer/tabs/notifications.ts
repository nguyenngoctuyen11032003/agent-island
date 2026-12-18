import { LyricsPanel } from "../media-extras/LyricsPanel";
import { NotificationsTab } from "../NotificationsTab";
import { ruleOf } from "../dock-visibility";
import type { IslandTabDef } from "../tabs-registry";

/**
 * Tab island của Agent F:
 *  - "notifications": ngăn Thông báo của nút chủ "inbox" (tabs/inbox.ts); giữ id để open-tab mở thẳng, không có nút riêng.
 *  - "lyrics": khi module Lời bài hát bật và có bài đang phát (thẻ nhạc ở trang chủ tự hiện, không cần nút).
 */
export const tabs: IslandTabDef[] = [
  { id: "notifications", icon: "bell", label: "notifications.title", order: 40, mergedInto: "inbox", show: () => false, Component: NotificationsTab },
  {
    id: "lyrics",
    icon: "music",
    label: "media.lyrics",
    order: 45,
    tall: true,
    show: (s) => ruleOf("lyrics", s).show,
    Component: LyricsPanel,
  },
];

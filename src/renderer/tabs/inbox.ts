import { InboxTab } from "../InboxTab";
import type { InboxCounts } from "../../core/inbox-ipc";
import { InboxIcon } from "../inbox/icons";
import type { Key } from "../i18n";
import type { IslandTabDef } from "../tabs-registry";

/** Dữ liệu main đẩy vào snap.data.inbox (đề xuất, xem NOTES/inbox-ui.md): số đếm cho huy hiệu dock/viên thuốc. */
export interface InboxSnapData { counts?: InboxCounts; topPriority?: number }

/**
 * Tab island "inbox" (vùng M2-ui): hiện khi module Hộp thư bật; chấm số = số tin chưa đọc (dock tự hiện, App.tsx gắn
 * InboxBadge riêng cho viên thuốc). Nhãn "inbox.title" cần namespace "inbox" trong i18n.ts (yêu cầu người tích hợp).
 */
export const tabs: IslandTabDef[] = [
  {
    id: "inbox",
    icon: InboxIcon,
    label: "inbox.title" as Key,
    order: 35,
    tall: true,
    show: (s) => s.settings.modules.inbox === true,
    badge: (s) => (s.data.inbox as InboxSnapData | undefined)?.counts?.unread || undefined,
    Component: InboxTab,
  },
];

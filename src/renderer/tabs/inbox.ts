import { InboxTab } from "../InboxTab";
import { NotificationsTab } from "../NotificationsTab";
import type { InboxCounts } from "../../core/inbox-ipc";
import { inboxPanes } from "../../core/dock-smart";
import { FEATURE_ICON } from "../../core/feature-icons";
import { dockCtx, ruleOf } from "../dock-visibility";
import type { Key } from "../i18n";
import { mergedTab } from "./merged";
import type { IslandTabDef } from "../tabs-registry";

/** Dữ liệu main đẩy vào snap.data.inbox (đề xuất, xem NOTES/inbox-ui.md): số đếm cho huy hiệu dock/viên thuốc. */
export interface InboxSnapData { counts?: InboxCounts; topPriority?: number; /** Khóa icon (notif:icon) của tin CHƯA ĐỌC mới nhất; thiếu = không có. */ latestIconKey?: string }

/**
 * Nút chủ "Hộp thư" (vùng M2-ui): MỘT nút chứa Hộp thư và Thông báo (công tắc chỉ hiện khi cả hai module bật).
 * Chỉ hiện khi có tin chưa đọc hoặc thông báo đang giữ; chấm số = số chưa đọc của Hộp thư (tắt Hộp thư mới đếm thông báo; core/dock-smart.ts). App.tsx gắn InboxBadge riêng cho viên thuốc.
 * Nhãn "inbox.title" cần namespace "inbox" trong i18n.ts.
 */
export const tabs: IslandTabDef[] = [
  {
    id: "inbox",
    icon: FEATURE_ICON.inbox,
    label: "inbox.title" as Key,
    order: 35,
    tall: true,
    show: (s) => ruleOf("inbox", s).show,
    badge: (s) => ruleOf("inbox", s).badge,
    Component: mergedTab([
      { id: "inbox", label: "inbox.title" as Key, Component: InboxTab, enabled: (p) => inboxPanes(dockCtx(p.snap)).inbox, hasItems: (p) => dockCtx(p.snap).inboxUnread > 0 },
      { id: "notifications", label: "notifications.title", Component: NotificationsTab, enabled: (p) => inboxPanes(dockCtx(p.snap)).notifications, hasItems: (p) => dockCtx(p.snap).notifCount > 0 },
    ]),
  },
];

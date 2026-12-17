import { TodayTab } from "../TodayTab";
import type { CalendarState } from "../../core/calendar-model";
import type { IslandTabDef } from "../tabs-registry";

/**
 * Tab island "today" (vùng M3-ui): dòng thời gian Hôm nay. Hiện khi module Lịch bật; chấm số = số cuộc họp đang được nhắc.
 * Nhãn dùng khóa "calendar.today" (đã có). Người tích hợp đăng ký trong tabs-registry.ts (xem NOTES/calendar-ui.md).
 */
export const tabs: IslandTabDef[] = [
  {
    id: "today",
    icon: "calendar",
    label: "calendar.today",
    order: 29,
    tall: true,
    show: (s) => s.settings.modules.calendar === true,
    badge: (s) => (s.data.calendar as CalendarState | undefined)?.reminders?.length || undefined,
    Component: TodayTab,
  },
];

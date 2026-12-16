import { CalendarTab } from "../CalendarTab";
import type { CalendarState } from "../../core/calendar-model";
import type { IslandTabDef } from "../tabs-registry";

/** Tab island "calendar" (Agent D): hiện khi module Lịch bật; chấm số = số cuộc họp đang được nhắc. */
export const tabs: IslandTabDef[] = [
  {
    id: "calendar",
    icon: "calendar",
    label: "calendar.title",
    order: 30,
    tall: true,
    show: (s) => s.settings.modules.calendar === true,
    badge: (s) => (s.data.calendar as CalendarState | undefined)?.reminders.length || undefined,
    Component: CalendarTab,
  },
];

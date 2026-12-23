import { FEATURE_ICON } from "../../core/feature-icons";
import { CalendarTab } from "../CalendarTab";
import type { IslandTabDef } from "../tabs-registry";

/** Ngăn Lịch của nút chủ "today" (tabs/today.ts). Giữ id "calendar" để open-tab/nhắc họp vẫn mở thẳng được; không có nút riêng. */
export const tabs: IslandTabDef[] = [
  {
    id: "calendar",
    icon: FEATURE_ICON.calendar,
    label: "calendar.title",
    order: 30,
    tall: true,
    mergedInto: "today",
    show: () => false,
    Component: CalendarTab,
  },
];

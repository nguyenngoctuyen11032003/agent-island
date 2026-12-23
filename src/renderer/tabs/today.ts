import { FEATURE_ICON } from "../../core/feature-icons";
import { CalendarTab } from "../CalendarTab";
import { TodayTab } from "../TodayTab";
import { ruleOf } from "../dock-visibility";
import { mergedTab } from "./merged";
import type { IslandTabDef } from "../tabs-registry";

/**
 * Nút chủ "Lịch" (vùng M3-ui): MỘT nút chứa hai ngăn, Hôm nay (mở đầu) và Lịch. Hiện khi module Lịch bật;
 * chấm số = số cuộc họp đang được nhắc. Quy tắc hiện nằm trong core/dock-smart.ts.
 */
export const tabs: IslandTabDef[] = [
  {
    id: "today",
    icon: FEATURE_ICON.today,
    label: "calendar.title",
    order: 29,
    tall: true,
    show: (s) => ruleOf("today", s).show,
    badge: (s) => ruleOf("today", s).badge,
    Component: mergedTab([
      { id: "today", label: "calendar.today", Component: TodayTab },
      { id: "calendar", label: "calendar.title", Component: CalendarTab },
    ]),
  },
];

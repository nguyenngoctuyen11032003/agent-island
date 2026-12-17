import { StudyTab } from "../ent/StudyTab";
import type { IslandTabDef } from "../tabs-registry";

/** Tab Học tập (M5): môn, hạn nộp, thẻ ghi nhớ. Chỉ hiện khi module "study" bật. */
export const tabs: IslandTabDef[] = [
  { id: "study", icon: "history", label: "ent.subjectsTitle" as never, order: 31, tall: true, show: (s) => s.settings.modules.study === true, Component: StudyTab },
];

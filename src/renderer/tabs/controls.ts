import type { IslandTabDef } from "../tabs-registry";

/**
 * Tab island "controls" — thuộc Agent E (xem OWNERSHIP.md). Stub Phase 0: mảng rỗng = không có nút nào trên dock.
 * Ví dụ: { id: "controls", icon: "grid", label: "controls.title", show: (s) => s.settings.modules.controls === true, Component: ... }
 */
export const tabs: IslandTabDef[] = [];

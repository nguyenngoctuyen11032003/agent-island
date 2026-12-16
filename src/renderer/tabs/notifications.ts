import type { IslandTabDef } from "../tabs-registry";

/**
 * Tab island "notifications" — thuộc Agent F (xem OWNERSHIP.md). Stub Phase 0: mảng rỗng = không có nút nào trên dock.
 * Ví dụ: { id: "notifications", icon: "grid", label: "notifications.title", show: (s) => s.settings.modules.notifications === true, Component: ... }
 */
export const tabs: IslandTabDef[] = [];

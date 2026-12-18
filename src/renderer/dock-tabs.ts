import type { Key } from "./i18n";
import { ISLAND_TABS, type IslandTabDef } from "./tabs-registry";

/** Một nút tab trên dock, dùng chung cho island (Expanded.tsx) và Cài đặt › Chung › Tab. */
export interface DockTabInfo { id: string; icon: IslandTabDef["icon"]; label: Key }

/** Các nút có sẵn, theo thứ tự mặc định. Tab của tính năng (tabs-registry.ts) đứng sau. */
export const CORE_DOCK: readonly DockTabInfo[] = [
  { id: "assistant", icon: "chat", label: "ask" },
  { id: "agents", icon: "agent", label: "agents" },
  { id: "timer", icon: "timer", label: "pomodoro" },
  { id: "notes", icon: "note", label: "notes" },
  { id: "clip", icon: "clip", label: "clipboard" },
  { id: "shelf", icon: "shelf", label: "shelf" },
  { id: "system", icon: "system", label: "system" },
];

/** Mọi nút tab theo thứ tự mặc định (có sẵn rồi tới tab tính năng). Tab đã gộp vào nút chủ (mergedInto) không có nút riêng nên không liệt kê. */
export function allDockTabs(): DockTabInfo[] {
  return [...CORE_DOCK, ...ISLAND_TABS.filter((x) => !x.mergedInto).map((x) => ({ id: x.id, icon: x.icon, label: x.label }))];
}

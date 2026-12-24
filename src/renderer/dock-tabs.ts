import { FEATURE_ICON } from "../core/feature-icons";
import { orderTabs } from "../core/prefs";
import type { Key } from "./i18n";
import { ISLAND_TABS, type IslandTabDef } from "./tabs-registry";

/** Một nút tab trên dock, dùng chung cho island (Expanded.tsx) và Cài đặt › Chung › Tab. */
export interface DockTabInfo { id: string; icon: IslandTabDef["icon"]; label: Key }

/** Các nút có sẵn, theo thứ tự mặc định. Tab của tính năng (tabs-registry.ts) đứng sau. */
export const CORE_DOCK: readonly DockTabInfo[] = [
  { id: "assistant", icon: FEATURE_ICON.assistant, label: "ask" },
  { id: "agents", icon: FEATURE_ICON.agents, label: "agents" },
  { id: "timer", icon: FEATURE_ICON.timer, label: "pomodoro" },
  { id: "notes", icon: FEATURE_ICON.notes, label: "notes" },
  { id: "clip", icon: FEATURE_ICON.clip, label: "clipboard" },
  { id: "shelf", icon: FEATURE_ICON.shelf, label: "shelf" },
  { id: "system", icon: FEATURE_ICON.system, label: "system" },
];

/**
 * Thứ tự mặc định trên dock: thứ cần chú ý trước, rồi công cụ; tab phụ thuộc nội dung (clip, shelf, lyrics) đứng cuối để khi chúng
 * hiện/ẩn thì các nút chính không nhảy chỗ.
 */
export const DEFAULT_DOCK_ORDER: readonly string[] = ["agents", "inbox", "assistant", "today", "timer", "notes", "system", "controls", "quick", "clip", "shelf", "lyrics"];

/** Sắp theo thứ tự mặc định trước, rồi `tabOrder` đã lưu đè lên (thứ tự người dùng/nhóm nghề luôn thắng). Dock và Cài đặt dùng chung. */
export function orderDock<T extends { id: string }>(items: readonly T[], saved: readonly string[]): T[] {
  return orderTabs(orderTabs(items, DEFAULT_DOCK_ORDER), saved);
}

/** Mọi nút tab, chưa sắp (có sẵn rồi tới tab tính năng). Tab đã gộp vào nút chủ (mergedInto) không có nút riêng nên không liệt kê. */
export function allDockTabs(): DockTabInfo[] {
  return [...CORE_DOCK, ...ISLAND_TABS.filter((x) => !x.mergedInto).map((x) => ({ id: x.id, icon: x.icon, label: x.label }))];
}

import type { ComponentType } from "react";
import type { Snapshot } from "../core/types";
import type { Key } from "./i18n";
import { tabs as calendar } from "./tabs/calendar";
import { tabs as controls } from "./tabs/controls";
import { tabs as inbox } from "./tabs/inbox";
import { tabs as live } from "./tabs/live";
import { tabs as notifications } from "./tabs/notifications";
import { tabs as quick } from "./tabs/quick";
import { tabs as study } from "./tabs/study";
import { tabs as today } from "./tabs/today";

/** Các trang có sẵn của island (Expanded.tsx). Tab đăng ký thêm không được trùng id này. */
export const CORE_VIEWS = ["home", "assistant", "agents", "timer", "notes", "clip", "system", "shelf"] as const;
export type CoreView = (typeof CORE_VIEWS)[number];

export interface IslandTabProps {
  snap: Snapshot;
  now: number;
  setToast(m: string | null): void;
  /** Tăng mỗi lần tab được mở bằng phím tắt / open-tab (để focus ô nhập). */
  focusSignal: number;
}

export interface IslandTabDef {
  id: string;
  /** Tên icon trong icons.tsx, hoặc component icon riêng của tính năng. */
  icon: string | ComponentType<{ size: number }>;
  label: Key;
  /** Đã gộp vào nút chủ này (dock-smart.ts MERGED_INTO): không có nút riêng nhưng vẫn mở được bằng open-tab/phím tắt. */
  mergedInto?: string;
  /** Thứ tự trên dock (nhỏ đứng trước); mặc định 100. Tab đăng ký luôn đứng sau các nút có sẵn. */
  order?: number;
  /** Cần khung cao như tab Trợ lý. */
  tall?: boolean;
  /** Chỉ hiện nút trên dock khi có lý do (module bật, có dữ liệu). */
  show(snap: Snapshot): boolean;
  badge?(snap: Snapshot): number | undefined;
  Component: ComponentType<IslandTabProps>;
}

/** Bỏ tab trùng id trang có sẵn hoặc trùng tab trước (báo lỗi trên console), sắp theo order. */
export function buildTabs(list: readonly IslandTabDef[], report: (m: string) => void = console.error): IslandTabDef[] {
  const seen = new Set<string>(CORE_VIEWS);
  const out: IslandTabDef[] = [];
  for (const x of list) {
    if (seen.has(x.id)) { report(`Tab island "${x.id}" trùng id trang có sẵn hoặc tab khác: bỏ qua.`); continue; }
    seen.add(x.id);
    out.push(x);
  }
  return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

/** Tab island của các tính năng. File CHUNG: chỉ Phase 0 / người tích hợp sửa. */
export const ISLAND_TABS: readonly IslandTabDef[] = buildTabs([...calendar, ...controls, ...notifications, ...inbox, ...study, ...today, ...quick, ...live]);

export function findTab(id: string): IslandTabDef | undefined {
  return ISLAND_TABS.find((x) => x.id === id);
}

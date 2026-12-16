import type { ComponentType } from "react";
import type { Key, Lang } from "../i18n";

/** Dữ liệu cài đặt renderer nhận từ settings:get (chỉ phần tab tính năng cần). */
export interface SettingsTabProps {
  /** Toàn bộ cài đặt; phần của tính năng nằm ở settings.features[ns]. */
  settings: { language: Lang; features: Record<string, Record<string, unknown>> } & Record<string, unknown>;
  lang: Lang;
  t(k: Key): string;
  /** Lưu phần cài đặt của tính năng: chỉ gửi các trường đổi, main tự kiểm tra bằng validate(). */
  setFeature(ns: string, patch: Record<string, unknown>): Promise<void>;
  /** Hiện một dòng thông báo ở đầu trang. */
  setMsg(m: string): void;
  reload(): void;
}

export interface SettingsTabDef {
  /** Trùng id trang có sẵn ("general", "features", "assistant", "voice", "notify", "privacy", "advanced") → chèn vào CUỐI trang đó; khác → trang mới. */
  id: string;
  label: Key;
  /** Tên icon trong icons.tsx, hoặc component icon riêng của tính năng (dùng cho trang mới). */
  icon: string | ComponentType<{ size: number }>;
  /** Hai màu gradient của ô icon (giống các mục có sẵn). */
  c1: string;
  c2: string;
  Component: ComponentType<SettingsTabProps>;
}

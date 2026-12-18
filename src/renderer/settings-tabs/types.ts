import type { ComponentType, ReactNode } from "react";
import type { SettingsGroup } from "../../core/m7-types";
import type { Key, Lang } from "../i18n";
import type { SettingsCtx } from "./ctx";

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
  /** Ngữ cảnh lõi của khung Cài đặt (xem ctx.ts): tab gọi trực tiếp các khối lõi `AssistantCore(ctx)`, `VoiceCore(ctx)`, `HookClaude(ctx)`. */
  ctx: SettingsCtx;
}

export interface SettingsTabDef {
  /** Trùng id trang có sẵn ("general", "features", "appearance", "assistant", "voice", "notify", "hotkeys", "privacy", "advanced", "backup", "about") → chèn vào CUỐI trang đó; khác → trang mới. */
  id: string;
  label: Key;
  /** Tên icon trong icons.tsx, hoặc component icon riêng của tính năng (dùng cho trang mới). */
  icon: string | ComponentType<{ size: number }>;
  /** Hai màu gradient của ô icon (giống các mục có sẵn). */
  c1: string;
  c2: string;
  Component: ComponentType<SettingsTabProps>;
  /** Nhóm trong thanh bên (Prompt 16.3). Bỏ trống = theo GROUP_OF_PAGE trong settings-model.ts, trang lạ rơi vào "general". Tab trùng id trang có sẵn không dùng trường này. */
  group?: SettingsGroup;
  /**
   * Tùy chọn: hàm THUẦN (không hook) trả cây `Row`/`Group` mô phỏng đúng thứ tự hàng trong `Component`, chỉ để lập chỉ mục tìm kiếm
   * từng hàng (collectEntries không đi vào thành phần hàm). Không có thì trang chỉ tìm được ở mức trang. Neo hàng = slug(tiêu đề) nên
   * tiêu đề trong `index` PHẢI trùng tiêu đề hàng thật, và thứ tự phải khớp thứ tự trên màn hình (neo trùng tên đánh số "x#2" theo thứ tự).
   */
  index?(p: SettingsTabProps): ReactNode;
}

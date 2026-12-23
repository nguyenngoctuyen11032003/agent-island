import type { UiSettings } from "../../core/m7-types";
import type { OnbAction, OnbState } from "./model";
import type { OnbKey } from "./i18n";
import type { OnbApi } from "./onbApi";

/** Phần cài đặt mà onboarding cần đọc (rút từ `d` của Settings). */
export interface OnbSettingsView {
  language: "vi" | "en";
  /** Tiếng báo chung (settings.sound). */
  sound: boolean;
  /** Phím tắt bung/thu island đã đặt ("" = chưa). */
  hotkey: string;
  /** Màn hình island hiện trên đó (settings.display). */
  display: "primary" | "cursor" | number;
  /** Module Thông báo bật VÀ đã đồng ý chép thông báo Windows. */
  notifOn: boolean;
  claudeHookInstalled: boolean;
  ui: UiSettings;
  /** Tự khởi động cùng Windows (mặc định bật). */
  autostart?: boolean;
  /** Module đang bật/tắt (calendar, inbox…): để biết trạng thái thẻ kết nối. */
  modules: Record<string, boolean>;
  /** Phím tắt đã đặt ("" = chưa; phím island là `hotkey`): Launcher, Trợ lý, giọng nói. Hiện ở màn tổng kết. */
  hotkeys: { launcher: string; assistant: string; voice: string };
}

/** Mọi thứ một bước cần để vẽ và hành động. */
export interface StepCtx {
  lang: "vi" | "en";
  t: (key: OnbKey, vars?: Record<string, string | number>) => string;
  state: OnbState;
  dispatch: (a: OnbAction) => void;
  api: OnbApi;
  view: OnbSettingsView;
  /** Ghi cài đặt (settings:set) rồi nạp lại dữ liệu của Cài đặt. Ném lỗi nếu không lưu được. */
  save: (patch: Record<string, unknown>) => Promise<void>;
  /** Nạp lại dữ liệu cài đặt (sau khi cài hook…). */
  reload: () => void;
  /** Thoát hướng dẫn (ghi onboarded) rồi mở một trang Cài đặt (nếu nơi nhúng cho phép); không có thì chỉ hiện chữ hướng dẫn. */
  openSettings?: (page: string) => void;
}

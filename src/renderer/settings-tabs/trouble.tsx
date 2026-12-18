import { TroublePage } from "../trouble";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Cài đặt › Nâng cao › Khắc phục sự cố (Gói 12): mỗi sự cố thường gặp có nút Kiểm tra tự động chạy thật (thông báo không hiện, hook không hoạt động,
 * island sai màn hình, trùng phím tắt, game/toàn màn hình chặn island) kèm cách sửa. Kênh IPC `trouble:*`. Không có cài đặt riêng để lưu/đặt lại.
 */
function TroubleSettings({ lang }: SettingsTabProps) {
  return <TroublePage vi={lang === "vi"} />;
}

export const tab: SettingsTabDef = { id: "trouble", label: "trouble.page", icon: "tools", c1: "var(--ai-warning)", c2: "var(--ai-warning)", Component: TroubleSettings, group: "advanced" };

import { HealthPage } from "../health";
import { StartupCards } from "../startup/StartupCards";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Cài đặt › Nâng cao › Sức khỏe & chẩn đoán (M11): RAM/CPU từng tiến trình, module, nguồn hộp thư, dữ liệu vừa khôi phục
 * và xuất gói chẩn đoán đã che bí mật (người dùng tự chọn nơi lưu, không bao giờ tự gửi). Kênh IPC `health:*`.
 */
function HealthSettings({ lang }: SettingsTabProps) {
  return <><StartupCards vi={lang === "vi"} /><HealthPage vi={lang === "vi"} /></>;
}

export const tab: SettingsTabDef = { id: "health", label: "health.page", icon: "system", c1: "var(--ai-danger)", c2: "var(--ai-danger-strong)", Component: HealthSettings, group: "advanced" };

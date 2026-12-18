import { DEFAULT_SMART_SETTINGS, type SmartSettings as SmartSettingsValue } from "../../core/smart-settings";
import { Icon } from "../icons";
import type { Key } from "../i18n";
import { SmartSettings } from "../smart/SmartSettings";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Cài đặt › Island thông minh (UX-B): ẩn khỏi ảnh chụp/quay, thu thành Orb khi chơi game hoặc khi trợ lý đang trao đổi mà bỏ ghim,
 * ghi đè theo ứng dụng. Lưu qua setFeature("smart", …) (main kiểm lại bằng fragment `smart`).
 */
function SmartPage({ settings, lang, setFeature }: SettingsTabProps) {
  const cur: SmartSettingsValue = { ...DEFAULT_SMART_SETTINGS, ...(settings.features.smart as Partial<SmartSettingsValue> | undefined) };
  return <SmartSettings vi={lang === "vi"} settings={cur} onSettings={(n) => void setFeature("smart", { ...n })} />;
}

export const tab: SettingsTabDef | null = {
  id: "smart",
  label: "smart.title" as Key,
  icon: ({ size }) => <Icon name="sparkle" size={size} />,
  c1: "var(--ai-accent)", c2: "var(--ai-accent-hover)",
  group: "appearance",
  Component: SmartPage,
};

import { useState } from "react";
import type { TasksSettings } from "../../core/m8-types";
import { Banner, Section, SettingRow, Toggle } from "../design";
import { saveSetting } from "./actions";
import { makeTr } from "./i18n";

export interface RemindSettingsProps {
  /** true = tiếng Việt. */
  vi: boolean;
  /** settings.features.tasks (chỉ dùng hai trường dưới đây). */
  settings: Pick<TasksSettings, "remindersEnabled" | "appReminders">;
  /** Lưu một phần: ví dụ setFeature("tasks", patch). Có thể trả Promise; lỗi → báo "không lưu được". */
  onSettings(patch: Partial<Pick<TasksSettings, "remindersEnabled" | "appReminders">>): void | Promise<void>;
}

/**
 * Cài đặt › Công cụ › Lời nhắc: bật nhắc, bật nhắc theo ứng dụng (kèm giải thích "chỉ tên tiến trình, không vị trí").
 * Người tích hợp ráp vào trang "Công cụ": <RemindSettings vi={…} settings={features.tasks} onSettings={(p) => setFeature("tasks", p)} />.
 */
export function RemindSettings({ vi, settings, onSettings }: RemindSettingsProps) {
  const t = makeTr(vi ? "vi" : "en");
  const [failed, setFailed] = useState(false);
  const save = (patch: Partial<Pick<TasksSettings, "remindersEnabled" | "appReminders">>) => {
    setFailed(false);
    void saveSetting(onSettings, patch).then((ok) => { if (!ok) setFailed(true); });
  };
  const on = settings.remindersEnabled !== false;
  const apps = settings.appReminders !== false;
  return (
    <Section title={t("sTitle")} description={t("sIntro")}>
      {failed && <Banner tone="danger">{t("sSaveFail")}</Banner>}
      <SettingRow label={t("sEnable")} description={t("sEnableDesc")}
        control={<Toggle label={t("sEnable")} checked={on} onChange={(v) => save({ remindersEnabled: v })} />} />
      <SettingRow label={t("sApps")} description={t("sAppsDesc")} disabled={!on}
        control={<Toggle label={t("sApps")} checked={apps} disabled={!on} onChange={(v) => save({ appReminders: v })} />}>
        <p className="rmd-settings-note">{t("sAppsNote")}</p>
      </SettingRow>
    </Section>
  );
}

import type { LaDownloadsSettings, LaSettings } from "../../../core/m9-types";
import { Banner, Card, SettingRow, Toggle } from "../../design";
import { makeTl, type Tl } from "./i18n";

export interface DownloadsSettingsProps {
  /** true = tiếng Việt, false = tiếng Anh. */
  vi: boolean;
  /** settings.features.la (đủ cả nhóm). */
  settings: LaSettings;
  /** Lưu TOÀN BỘ nhóm `la` (setFeature("la", next)): gộp nông nên phải giữ đủ các trường khác. */
  onSettings(next: LaSettings): void;
}

/** Đường dẫn đầy đủ kiểu Windows (ổ đĩa hoặc UNC). Rỗng là hợp lệ (dùng Downloads mặc định). */
export const isFullPath = (p: string): boolean => p === "" || /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\]+\\[^\\]+/.test(p);

/** Thuần (test được bằng renderToStaticMarkup). */
export function DownloadsSettingsView({ t, settings, onSettings }: { t: Tl; settings: LaSettings; onSettings(next: LaSettings): void }) {
  const dl = settings.integrations.downloads;
  const set = (patch: Partial<LaDownloadsSettings>) => onSettings({ ...settings, integrations: { ...settings.integrations, downloads: { ...dl, ...patch } } });
  const bad = !isFullPath(dl.dir.trim());
  return (
    <section className="lic-settings" aria-labelledby="lic-dl-title">
      <h3 id="lic-dl-title" className="lic-title">{t("title")}</h3>
      <p className="lic-note">{t("intro")}</p>
      {dl.enabled && !settings.enabled && <Banner tone="warning">{t("portOff")}</Banner>}
      <Card as="section">
        <SettingRow label={t("enabled")} description={t("enabledDesc")} control={<Toggle label={t("enabled")} checked={dl.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("dir")} description={t("dirDesc")} disabled={!dl.enabled} controlId="lic-dl-dir"
          control={<input id="lic-dl-dir" aria-label={t("dir")} className="lic-input lic-url" type="text" value={dl.dir} placeholder={t("dirPlaceholder")} maxLength={400} spellCheck={false} autoComplete="off" disabled={!dl.enabled}
            aria-invalid={bad || undefined} aria-describedby={bad ? "lic-dl-dir-err" : undefined} onChange={(e) => set({ dir: e.target.value })} />}>
          {bad && <span id="lic-dl-dir-err" className="lic-note is-warn" role="alert">{t("dirInvalid")}</span>}
        </SettingRow>
      </Card>
      <ul className="lic-how">
        {(["note1", "note2", "note3"] as const).map((k) => <li key={k} className="lic-note">{t(k)}</li>)}
      </ul>
    </section>
  );
}

/** Cài đặt › Live Activity › Tải xuống. Người tích hợp ráp: <DownloadsSettings vi settings={features.la} onSettings={(n) => setFeature("la", n)} />. */
export function DownloadsSettings({ vi, settings, onSettings }: DownloadsSettingsProps) {
  return <DownloadsSettingsView t={makeTl(vi ? "vi" : "en")} settings={settings} onSettings={onSettings} />;
}

import { useEffect, useMemo, useState } from "react";
import { obsHostOk, obsPortOk } from "../../../core/lai-obs-proto";
import type { LaObsSettings, LaSettings } from "../../../core/m9-types";
import { Card, SettingRow, Toggle } from "../../design";
import { makeTl, type Tl } from "./i18n";
import { withObs } from "./model";
import { SecretField } from "./SecretField";
import { createSecretApi, type SecretApi } from "./secret-api";

export interface ObsSettingsProps {
  /** true = tiếng Việt, false = tiếng Anh. */
  vi: boolean;
  /** settings.features.la (CẢ nhóm la, đã gộp với mặc định). */
  settings: LaSettings;
  /** Lưu CẢ nhóm la (setFeature("la", next)): giữ nguyên các trường khác vì gộp nông. */
  onSettings(next: LaSettings): void;
  /** Tiêm cầu bí mật (mặc định window.island.la). */
  secretApi?: SecretApi;
}

/** Thuần: nhận `t` và cầu bí mật đã dựng (test được bằng renderToStaticMarkup). */
export function ObsSettingsView({ t, settings, onSettings, secretApi }: { t: Tl; settings: LaSettings; onSettings(next: LaSettings): void; secretApi: SecretApi }) {
  const obs = settings.integrations.obs;
  const [hostText, setHostText] = useState(obs.host);
  const [portText, setPortText] = useState(String(obs.port));
  // Đồng bộ khi cài đặt đổi từ nơi khác; không ghi đè khi người dùng đang gõ giá trị chưa hợp lệ.
  useEffect(() => { setHostText((cur) => (obsHostOk(cur) && cur !== obs.host ? obs.host : cur)); setPortText((cur) => (Number(cur) === obs.port ? cur : String(obs.port))); }, [obs.host, obs.port]);

  const set = (patch: Partial<LaObsSettings>) => onSettings(withObs(settings, patch));
  const hostBad = !obsHostOk(hostText);
  const portNum = Number(portText);
  const portBad = portText.trim() === "" || !obsPortOk(portNum);
  const labels = { label: t("password"), hint: t("passwordHint"), save: t("save"), clear: t("clear"), saved: t("saved"), notSaved: t("notSaved"), failed: t("failed") };
  return (
    <section className="lio-settings" aria-labelledby="lio-obs-title">
      <h3 id="lio-obs-title" className="lio-title">{t("title")}</h3>
      <p className="lio-note">{t("intro")}</p>
      <p className="lio-warn" role="note">{t("safety")}</p>
      {!settings.enabled && obs.enabled && <p className="lio-note" role="status">{t("needLa")}</p>}
      <Card as="section">
        <SettingRow label={t("enabled")} description={t("enabledDesc")} control={<Toggle label={t("enabled")} checked={obs.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("host")} description={t("hostDesc")} disabled={!obs.enabled} controlId="lio-obs-host"
          control={<input id="lio-obs-host" aria-label={t("host")} aria-invalid={hostBad || undefined} className="lio-input" type="text" value={hostText} spellCheck={false} autoComplete="off" disabled={!obs.enabled}
            onChange={(e) => { setHostText(e.target.value); if (obsHostOk(e.target.value)) set({ host: e.target.value }); }} />}>
          {hostBad && <span className="lio-err" role="alert">{t("hostInvalid")}</span>}
        </SettingRow>
        <SettingRow label={t("port")} description={t("portDesc")} disabled={!obs.enabled} controlId="lio-obs-port"
          control={<input id="lio-obs-port" aria-label={t("port")} aria-invalid={portBad || undefined} className="lio-input lio-input-num" type="number" inputMode="numeric" min={1} max={65535} value={portText} disabled={!obs.enabled}
            onChange={(e) => { setPortText(e.target.value); const n = Number(e.target.value); if (e.target.value.trim() !== "" && obsPortOk(n)) set({ port: n }); }} />}>
          {portBad && <span className="lio-err" role="alert">{t("portInvalid")}</span>}
        </SettingRow>
        <SettingRow label={t("password")} disabled={!obs.enabled} control={null}>
          <SecretField labels={labels} api={secretApi} disabled={!obs.enabled} />
        </SettingRow>
      </Card>
    </section>
  );
}

/**
 * Cài đặt › Live Activity › OBS. Người tích hợp ráp: `<ObsSettings vi settings={features.la} onSettings={(n) => setFeature("la", n)} />` và nạp la-int-obs.css.
 * Mật khẩu đi qua la:setSecret ({connector:"obs", name:"password"}); không bao giờ hiện lại.
 */
export function ObsSettings({ vi, settings, onSettings, secretApi }: ObsSettingsProps) {
  const api = useMemo(() => secretApi ?? createSecretApi("obs", "password"), [secretApi]);
  return <ObsSettingsView t={makeTl(vi ? "vi" : "en")} settings={settings} onSettings={onSettings} secretApi={api} />;
}

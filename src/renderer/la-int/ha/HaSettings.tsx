import { useEffect, useMemo, useState } from "react";
import { HA_MAX_ENTITIES, haUrlOk, parseEntitiesText } from "../../../core/lai-ha-map";
import type { LaHaSettings, LaSettings } from "../../../core/m9-types";
import { Card, SettingRow, Toggle } from "../../design";
import { SecretField } from "../obs/SecretField";
import { createSecretApi, type SecretApi } from "../obs/secret-api";
import { makeTl, type Tl } from "./i18n";
import { withHa } from "./model";

export interface HaSettingsProps {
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
export function HaSettingsView({ t, settings, onSettings, secretApi }: { t: Tl; settings: LaSettings; onSettings(next: LaSettings): void; secretApi: SecretApi }) {
  const ha = settings.integrations.ha;
  const [urlText, setUrlText] = useState(ha.url);
  const [text, setText] = useState(() => ha.entities.join("\n"));
  // Đồng bộ khi cài đặt đổi từ nơi khác; không ghi đè khi đang gõ giá trị chưa hợp lệ.
  useEffect(() => { setUrlText((cur) => (haUrlOk(cur) && cur !== ha.url ? ha.url : cur)); }, [ha.url]);
  useEffect(() => { setText((cur) => (parseEntitiesText(cur).ids.join("\n") === ha.entities.join("\n") ? cur : ha.entities.join("\n"))); }, [ha.entities]);

  const set = (patch: Partial<LaHaSettings>) => onSettings(withHa(settings, patch));
  const parsed = parseEntitiesText(text);
  const urlBad = urlText !== "" && !haUrlOk(urlText);
  const urlPlain = haUrlOk(urlText) && urlText.toLowerCase().startsWith("ws://");
  const labels = { label: t("token"), hint: t("tokenHint"), save: t("save"), clear: t("clear"), saved: t("saved"), notSaved: t("notSaved"), failed: t("failed") };
  return (
    <section className="lio-settings" aria-labelledby="lio-ha-title">
      <h3 id="lio-ha-title" className="lio-title">{t("title")}</h3>
      <p className="lio-note">{t("intro")}</p>
      <p className="lio-warn" role="note">{t("safety")}</p>
      {!settings.enabled && ha.enabled && <p className="lio-note" role="status">{t("needLa")}</p>}
      <Card as="section">
        <SettingRow label={t("enabled")} description={t("enabledDesc")} control={<Toggle label={t("enabled")} checked={ha.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("url")} description={t("urlDesc")} disabled={!ha.enabled} controlId="lio-ha-url"
          control={<input id="lio-ha-url" aria-label={t("url")} aria-invalid={urlBad || undefined} className="lio-input lio-input-wide" type="text" value={urlText} spellCheck={false} autoComplete="off" disabled={!ha.enabled}
            placeholder="ws://homeassistant.local:8123/api/websocket"
            onChange={(e) => { setUrlText(e.target.value); if (e.target.value === "" || haUrlOk(e.target.value)) set({ url: e.target.value }); }} />}>
          {urlBad && <span className="lio-err" role="alert">{t("urlInvalid")}</span>}
          {urlPlain && <span className="lio-note" role="note">{t("urlPlain")}</span>}
        </SettingRow>
        <SettingRow label={t("token")} disabled={!ha.enabled} control={null}>
          <SecretField labels={labels} api={secretApi} disabled={!ha.enabled} />
        </SettingRow>
        <SettingRow label={t("entities")} description={t("entitiesDesc", { max: HA_MAX_ENTITIES })} disabled={!ha.enabled} controlId="lio-ha-entities"
          control={<span className="lio-note">{t("entitiesCount", { n: parsed.ids.length, max: HA_MAX_ENTITIES })}</span>}>
          <textarea id="lio-ha-entities" aria-label={t("entities")} aria-invalid={parsed.invalid.length > 0 || undefined} className="lio-input lio-textarea" rows={6} value={text} placeholder={t("entitiesPlaceholder")} spellCheck={false} autoComplete="off" disabled={!ha.enabled}
            onChange={(e) => { setText(e.target.value); set({ entities: parseEntitiesText(e.target.value).ids }); }} />
          {parsed.ids.length === 0 && <span className="lio-note" role="status">{t("entitiesEmpty")}</span>}
          {parsed.invalid.length > 0 && <span className="lio-err" role="alert">{t("entitiesInvalid", { list: parsed.invalid.slice(0, 3).join(", ") })}</span>}
          {parsed.tooMany && <span className="lio-err" role="alert">{t("entitiesTooMany", { max: HA_MAX_ENTITIES })}</span>}
        </SettingRow>
      </Card>
      <p className="lio-note">{t("privacy")}</p>
    </section>
  );
}

/**
 * Cài đặt › Live Activity › Home Assistant. Người tích hợp ráp: `<HaSettings vi settings={features.la} onSettings={(n) => setFeature("la", n)} />` và nạp la-int-obs.css.
 * Token đi qua la:setSecret ({connector:"ha", name:"token"}); không bao giờ hiện lại.
 */
export function HaSettings({ vi, settings, onSettings, secretApi }: HaSettingsProps) {
  const api = useMemo(() => secretApi ?? createSecretApi("ha", "token"), [secretApi]);
  return <HaSettingsView t={makeTl(vi ? "vi" : "en")} settings={settings} onSettings={onSettings} secretApi={api} />;
}

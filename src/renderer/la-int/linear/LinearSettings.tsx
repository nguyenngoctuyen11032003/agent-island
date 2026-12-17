import { useMemo } from "react";
import { LA_POLL_MAX, LA_POLL_MIN, type LaLinearSettings, type LaSettings } from "../../../core/m9-types";
import { Card, SettingRow, Toggle } from "../../design";
import { createSecretApi, type SecretApi } from "../jira/api";
import { TokenField, useSecret, type TokenStatus } from "../jira/TokenField";
import { makeTl, type Tl } from "./i18n";

export interface LinearSettingsProps {
  /** true = tiếng Việt, false = tiếng Anh. */
  vi: boolean;
  /** settings.features.la (CẢ nhóm la, đã gộp với mặc định). */
  settings: LaSettings;
  /** Lưu cả nhóm la mới (setFeature("la", next)); gộp nông nên luôn giữ đủ các trường khác. */
  onSettings(next: LaSettings): void;
  secretApi?: SecretApi;
}

/** Ghép patch vào `integrations.linear`, giữ nguyên mọi trường khác của nhóm la. */
export function withLinear(settings: LaSettings, patch: Partial<LaLinearSettings>): LaSettings {
  return { ...settings, integrations: { ...settings.integrations, linear: { ...settings.integrations.linear, ...patch } } };
}

export interface LinearViewProps {
  t: Tl;
  settings: LaSettings;
  onSettings(next: LaSettings): void;
  token: { status: TokenStatus; busy?: boolean; error: "save" | "clear" | null; save(v: string): Promise<boolean>; clear(): void };
}

const clampPoll = (n: number): number => Math.max(LA_POLL_MIN, Math.min(LA_POLL_MAX, Math.round(n)));

/** Thuần (test được bằng renderToStaticMarkup). */
export function LinearSettingsView({ t, settings, onSettings, token }: LinearViewProps) {
  const l = settings.integrations.linear;
  const set = (patch: Partial<LaLinearSettings>) => onSettings(withLinear(settings, patch));
  const tokenErr = token.error === "save" ? t("tokenSaveFail") : token.error === "clear" ? t("tokenClearFail") : null;
  return (
    <section className="lij-settings" aria-labelledby="lij-l-title">
      <h3 id="lij-l-title" className="lij-title">{t("title")}</h3>
      <p className="lij-note">{t("intro")}</p>
      <Card as="section">
        <SettingRow label={t("enabled")} description={t("enabledDesc")} control={<Toggle label={t("enabled")} checked={l.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("poll")} description={t("pollDesc", { min: LA_POLL_MIN, max: LA_POLL_MAX })} disabled={!l.enabled} controlId="lij-lpoll"
          control={<span className="lij-inline"><input id="lij-lpoll" aria-label={t("poll")} className="lij-input lij-input-num" type="number" inputMode="numeric" min={LA_POLL_MIN} max={LA_POLL_MAX} step={1} value={l.pollMin} disabled={!l.enabled}
            onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && e.target.value !== "") set({ pollMin: clampPoll(n) }); }} /><span className="lij-unit">{t("pollUnit", { n: l.pollMin })}</span></span>} />
        <div className="lij-token-wrap">
          <TokenField status={token.status} busy={token.busy} disabled={!l.enabled} onSave={token.save} onClear={token.clear}
            labels={{ label: t("token"), description: t("tokenDesc"), placeholder: t("tokenPh"), save: t("tokenSave"), clear: t("tokenClear"), saved: t("tokenSaved"), none: t("tokenNone"), checking: t("tokenChecking"), error: tokenErr }} />
        </div>
      </Card>
      <p className="lij-note">{t("safety")}</p>
    </section>
  );
}

/** Cài đặt › Tích hợp › Linear. Người tích hợp ráp: <LinearSettings vi settings={features.la} onSettings={(n) => setFeature("la", n)} />. */
export function LinearSettings({ vi, settings, onSettings, secretApi }: LinearSettingsProps) {
  const t = useMemo(() => makeTl(vi ? "vi" : "en"), [vi]);
  const api = useMemo(() => secretApi ?? createSecretApi("linear"), [secretApi]);
  const sec = useSecret(api);
  return <LinearSettingsView t={t} settings={settings} onSettings={onSettings} token={sec} />;
}

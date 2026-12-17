import { useEffect, useMemo, useState } from "react";
import { LA_POLL_MAX, LA_POLL_MIN, type LaJiraSettings, type LaSettings } from "../../../core/m9-types";
import { parseJiraBaseUrl } from "../../../core/lai-jira-url";
import { Card, SettingRow, Toggle } from "../../design";
import { createSecretApi, type SecretApi } from "./api";
import { makeTl, type Tl } from "./i18n";
import { TokenField, useSecret, type TokenStatus } from "./TokenField";

export interface JiraSettingsProps {
  /** true = tiếng Việt, false = tiếng Anh. */
  vi: boolean;
  /** settings.features.la (CẢ nhóm la, đã gộp với mặc định). */
  settings: LaSettings;
  /** Lưu cả nhóm la mới (setFeature("la", next)); gộp nông nên luôn giữ đủ các trường khác. */
  onSettings(next: LaSettings): void;
  /** Tiêm cầu bí mật (mặc định window.island.la). */
  secretApi?: SecretApi;
}

/** Ghép patch vào `integrations.jira`, giữ nguyên mọi trường khác của nhóm la. */
export function withJira(settings: LaSettings, patch: Partial<LaJiraSettings>): LaSettings {
  return { ...settings, integrations: { ...settings.integrations, jira: { ...settings.integrations.jira, ...patch } } };
}

export interface JiraViewProps {
  t: Tl;
  settings: LaSettings;
  onSettings(next: LaSettings): void;
  token: { status: TokenStatus; busy?: boolean; error: "save" | "clear" | null; save(v: string): Promise<boolean>; clear(): void };
}

const clampPoll = (n: number): number => Math.max(LA_POLL_MIN, Math.min(LA_POLL_MAX, Math.round(n)));

/** Thuần (test được bằng renderToStaticMarkup): nhận `t` đã dựng. */
export function JiraSettingsView({ t, settings, onSettings, token }: JiraViewProps) {
  const j = settings.integrations.jira;
  const [url, setUrl] = useState(j.baseUrl);
  useEffect(() => { setUrl((cur) => (cur.trim() === j.baseUrl ? cur : j.baseUrl)); }, [j.baseUrl]);
  const urlBad = url.trim() !== "" && !parseJiraBaseUrl(url).ok;
  const set = (patch: Partial<LaJiraSettings>) => onSettings(withJira(settings, patch));
  const tokenErr = token.error === "save" ? t("tokenSaveFail") : token.error === "clear" ? t("tokenClearFail") : null;
  return (
    <section className="lij-settings" aria-labelledby="lij-s-title">
      <h3 id="lij-s-title" className="lij-title">{t("title")}</h3>
      <p className="lij-note">{t("intro")}</p>
      <Card as="section">
        <SettingRow label={t("enabled")} description={t("enabledDesc")} control={<Toggle label={t("enabled")} checked={j.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("baseUrl")} description={t("baseUrlDesc")} disabled={!j.enabled} controlId="lij-url" control={null}>
          <input id="lij-url" aria-label={t("baseUrl")} aria-invalid={urlBad || undefined} aria-describedby={urlBad ? "lij-url-err" : undefined} className="lij-input" type="text" inputMode="url" autoComplete="off" spellCheck={false}
            value={url} placeholder={t("baseUrlPh")} disabled={!j.enabled}
            onChange={(e) => { const v = e.target.value; setUrl(v); const p = parseJiraBaseUrl(v); if (v.trim() === "") set({ baseUrl: "" }); else if (p.ok) set({ baseUrl: v.trim() }); }} />
          {urlBad && <span id="lij-url-err" className="lij-err" role="alert">{t("baseUrlErr")}</span>}
        </SettingRow>
        <SettingRow label={t("email")} description={t("emailDesc")} disabled={!j.enabled} controlId="lij-email" control={null}>
          <input id="lij-email" aria-label={t("email")} className="lij-input" type="text" inputMode="email" autoComplete="off" spellCheck={false} maxLength={200}
            value={j.email} placeholder={t("emailPh")} disabled={!j.enabled} onChange={(e) => set({ email: e.target.value })} />
        </SettingRow>
        <SettingRow label={t("jql")} description={t("jqlDesc")} disabled={!j.enabled} controlId="lij-jql" control={null}>
          <textarea id="lij-jql" aria-label={t("jql")} className="lij-input lij-textarea" rows={3} maxLength={500} spellCheck={false} autoComplete="off" value={j.jql} disabled={!j.enabled}
            onChange={(e) => set({ jql: e.target.value })} />
          <span className="lij-note">{t("jqlWarn")}</span>
        </SettingRow>
        <SettingRow label={t("poll")} description={t("pollDesc", { min: LA_POLL_MIN, max: LA_POLL_MAX })} disabled={!j.enabled} controlId="lij-poll"
          control={<span className="lij-inline"><input id="lij-poll" aria-label={t("poll")} className="lij-input lij-input-num" type="number" inputMode="numeric" min={LA_POLL_MIN} max={LA_POLL_MAX} step={1} value={j.pollMin} disabled={!j.enabled}
            onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && e.target.value !== "") set({ pollMin: clampPoll(n) }); }} /><span className="lij-unit">{t("pollUnit", { n: j.pollMin })}</span></span>} />
        <div className="lij-token-wrap">
          <TokenField status={token.status} busy={token.busy} disabled={!j.enabled} onSave={token.save} onClear={token.clear}
            labels={{ label: t("token"), description: t("tokenDesc"), placeholder: t("tokenPh"), save: t("tokenSave"), clear: t("tokenClear"), saved: t("tokenSaved"), none: t("tokenNone"), checking: t("tokenChecking"), error: tokenErr }} />
        </div>
      </Card>
      <p className="lij-note">{t("safety")}</p>
    </section>
  );
}

/** Cài đặt › Tích hợp › Jira. Người tích hợp ráp: <JiraSettings vi settings={features.la} onSettings={(n) => setFeature("la", n)} /> và nạp la-int-jira.css (tự nạp từ styles/). */
export function JiraSettings({ vi, settings, onSettings, secretApi }: JiraSettingsProps) {
  const t = useMemo(() => makeTl(vi ? "vi" : "en"), [vi]);
  const api = useMemo(() => secretApi ?? createSecretApi("jira"), [secretApi]);
  const sec = useSecret(api);
  return <JiraSettingsView t={t} settings={settings} onSettings={onSettings} token={sec} />;
}

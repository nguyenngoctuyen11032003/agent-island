import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LA_HOST, type LaCiSettings, type LaSettings } from "../../../core/m9-types";
import { Banner, Button, Card, SettingRow, Toggle } from "../../design";
import { CI_SECRET_NAMES, SECRET_MAX, createLaSecretApi, removeSecret, saveSecret, type LaSecretApi } from "./api";
import { makeTl, type Tl } from "./i18n";
import { isRealKey } from "../../i18n/ime";

export interface CiSettingsProps {
  /** true = tiếng Việt, false = tiếng Anh. */
  vi: boolean;
  /** settings.features.la (đủ cả nhóm: cổng + tích hợp). */
  settings: LaSettings;
  /** Lưu TOÀN BỘ nhóm `la` (setFeature("la", next)): gộp nông nên phải giữ đủ các trường khác. */
  onSettings(next: LaSettings): void;
  /** Tiêm cầu bí mật (mặc định window.island.la). */
  api?: LaSecretApi;
}

type Msg = "saveMsg" | "clearMsg" | "errorMsg" | "emptyMsg";

/** Ô nhập bí mật webhook. Giá trị chỉ đi một chiều; sau khi lưu ô được xóa, chỉ hiện trạng thái "đã lưu". */
export function SecretField({ t, api, name, label, id, disabled }: { t: Tl; api: LaSecretApi; name: string; label: string; id: string; disabled?: boolean }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { api.has("ci", name).then((v) => { if (alive.current) setSaved(v); }).catch(() => { if (alive.current) setSaved(false); }); }, [api, name]);

  const save = useCallback(async () => {
    setBusy(true);
    const r = await saveSecret(api, "ci", name, value);
    if (!alive.current) return;
    setBusy(false);
    if (r === "saved") { setValue(""); setSaved(true); setMsg("saveMsg"); } else setMsg(r === "empty" ? "emptyMsg" : "errorMsg");
  }, [api, name, value]);
  const clear = useCallback(async () => {
    setBusy(true);
    const r = await removeSecret(api, "ci", name);
    if (!alive.current) return;
    setBusy(false);
    if (r === "cleared") { setSaved(false); setValue(""); setMsg("clearMsg"); } else setMsg("errorMsg");
  }, [api, name]);

  const status = saved === null ? t("secretChecking") : saved ? t("secretSaved") : t("secretMissing");
  return (
    <SettingRow label={label} description={t("secretDesc")} controlId={id} disabled={disabled}
      control={<span className="lic-secret">
        <input id={id} aria-label={label} className="lic-input" type="password" autoComplete="off" spellCheck={false} maxLength={SECRET_MAX} value={value} placeholder={t("secretPlaceholder")} disabled={disabled || busy}
          onChange={(e) => { setValue(e.target.value); setMsg(null); }} onKeyDown={(e) => { if (isRealKey(e) && value.trim() !== "") void save(); }} />
        <Button size="sm" variant="primary" disabled={disabled || busy || value.trim() === ""} onClick={() => void save()}>{t("save")}</Button>
        <Button size="sm" variant="ghost" disabled={disabled || busy || saved !== true} onClick={() => void clear()}>{t("clear")}</Button>
      </span>}>
      <span className={`lic-status${saved === false ? " is-warn" : ""}`}>{status}</span>
      <span className="lic-sr" role="status" aria-live="polite">{msg ? t(msg) : ""}</span>
      {msg && <span className="lic-note">{t(msg)}</span>}
    </SettingRow>
  );
}

function ProviderBlock({ t, provider, enabled, port, api }: { t: Tl; provider: "github" | "gitlab"; enabled: boolean; port: number; api: LaSecretApi }) {
  const url = `http://${LA_HOST}:${port}/v1/webhook/${provider}`;
  const gh = provider === "github";
  return (
    <>
      <SettingRow label={t("webhookUrl")} controlId={`lic-url-${provider}`} disabled={!enabled}
        control={<input id={`lic-url-${provider}`} aria-label={`${t("webhookUrl")}: ${gh ? t("github") : t("gitlab")}`} className="lic-input lic-url" type="text" readOnly value={url} spellCheck={false} onFocus={(e) => e.currentTarget.select()} />} />
      <SecretField t={t} api={api} name={gh ? CI_SECRET_NAMES.github : CI_SECRET_NAMES.gitlab} label={gh ? t("secretGithub") : t("secretGitlab")} id={`lic-secret-${provider}`} disabled={!enabled} />
    </>
  );
}

/** Thuần (test được bằng renderToStaticMarkup): nhận `t` và `api` đã dựng. */
export function CiSettingsView({ t, settings, onSettings, api }: { t: Tl; settings: LaSettings; onSettings(next: LaSettings): void; api: LaSecretApi }) {
  const ci = settings.integrations.ci;
  const set = (patch: Partial<LaCiSettings>) => onSettings({ ...settings, integrations: { ...settings.integrations, ci: { ...ci, ...patch } } });
  return (
    <section className="lic-settings" aria-labelledby="lic-ci-title">
      <h3 id="lic-ci-title" className="lic-title">{t("title")}</h3>
      <p className="lic-note">{t("intro")}</p>
      {ci.enabled && !settings.enabled && <Banner tone="warning">{t("portOff")}</Banner>}
      <Card as="section">
        <SettingRow label={t("enabled")} description={t("enabledDesc")} control={<Toggle label={t("enabled")} checked={ci.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("github")} description={t("githubDesc")} disabled={!ci.enabled} control={<Toggle label={t("github")} checked={ci.github} disabled={!ci.enabled} onChange={(v) => set({ github: v })} />} />
        {ci.github && <ProviderBlock t={t} provider="github" enabled={ci.enabled} port={settings.port} api={api} />}
        <SettingRow label={t("gitlab")} description={t("gitlabDesc")} disabled={!ci.enabled} control={<Toggle label={t("gitlab")} checked={ci.gitlab} disabled={!ci.enabled} onChange={(v) => set({ gitlab: v })} />} />
        {ci.gitlab && <ProviderBlock t={t} provider="gitlab" enabled={ci.enabled} port={settings.port} api={api} />}
      </Card>
      <h4 className="lic-subtitle">{t("howTitle")}</h4>
      <ol className="lic-how">
        {(["how1", "how2", "how3", "how4"] as const).map((k) => <li key={k} className="lic-note">{t(k)}</li>)}
      </ol>
    </section>
  );
}

/** Cài đặt › Live Activity › CI. Người tích hợp ráp: <CiSettings vi settings={features.la} onSettings={(n) => setFeature("la", n)} /> và nạp la-int-ci.css (tự nạp từ styles/). */
export function CiSettings({ vi, settings, onSettings, api }: CiSettingsProps) {
  const a = useMemo(() => api ?? createLaSecretApi(), [api]);
  return <CiSettingsView t={makeTl(vi ? "vi" : "en")} settings={settings} onSettings={onSettings} api={a} />;
}

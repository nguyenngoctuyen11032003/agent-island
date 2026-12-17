import { useState } from "react";
import type { CalendarAccountSummary, CalendarM3Settings } from "../../../core/calendar-types";
import { ConfirmButton, Group, Row, Toggle } from "../../settings-ui";
import type { ConnectOpts, ConnectProvider, ConnectResult } from "../client";
import { tcMaybe, type CalKey, type Tc } from "../i18n";
import { accountTone, checkConnect, scopeKeys } from "../settings-model";

type Provider = ConnectProvider;
const PROVIDERS: Provider[] = ["google", "graph", "caldav"];

export interface AccountsProps {
  t: Tc;
  lang?: "vi" | "en";
  accounts: readonly CalendarAccountSummary[] | null;
  loaded: boolean;
  m3: CalendarM3Settings;
  onSaveCreds(patch: Partial<Pick<CalendarM3Settings, "googleClientId" | "googleClientSecret" | "msClientId">>): void;
  onConnect(provider: Provider, opts: ConnectOpts): Promise<ConnectResult>;
  onDisconnect(accountId: string): Promise<boolean>;
  onToggle(accountId: string, calendarId: string, enabled: boolean): Promise<boolean>;
  onMessage?(m: string): void;
}

const time = (ms: number, lang: "vi" | "en") => new Date(ms).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit" });

/**
 * Cài đặt › Lịch › Tài khoản (Google, Microsoft, CalDAV). Quyền mặc định CHỈ ĐỌC. Client ID/secret là của CHÍNH người dùng
 * (không có giá trị đóng gói sẵn): nhập ở đây, lưu vào cài đặt, và gửi cho main khi kết nối. Secret đã lưu không bao giờ được vẽ lại ra DOM.
 */
export function AccountsSection(p: AccountsProps) {
  const { t, lang = "vi" } = p;
  const accounts = p.accounts ?? [];
  return (
    <Group title={t("accountsTitle")}>
      <Row title={t("accountsReadOnlyTitle")} desc={t("accountsReadOnlyDesc")} note />
      {!p.loaded && <Row title={t("accLoading")} />}
      {p.loaded && accounts.length === 0 && <Row title={t("accountsNone")} desc={t("accountsNoneDesc")} />}
      {accounts.map((a) => <AccountRow key={a.id} a={a} t={t} lang={lang} p={p} />)}
      {PROVIDERS.map((pr) => <ConnectForm key={pr} provider={pr} p={p} />)}
    </Group>
  );
}

function AccountRow({ a, t, lang, p }: { a: CalendarAccountSummary; t: Tc; lang: "vi" | "en"; p: AccountsProps }) {
  const st = accountTone(a.status);
  const reconnect = a.status === "needs-auth";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const relogin = async () => {
    setBusy(true); setErr("");
    try {
      const opts: ConnectOpts = a.provider === "google" ? { clientId: p.m3.googleClientId, clientSecret: p.m3.googleClientSecret } : a.provider === "graph" ? { clientId: p.m3.msClientId } : {};
      const r = await p.onConnect(a.provider, opts);
      if (!r.ok) setErr(connErr(t, r.error));
    } finally { setBusy(false); }
  };
  return (
    <div className="srow cal-s-acc" role="group" aria-label={a.label}>
      <div className="stx">
        <div className="cal-s-acc-top">
          <b className="cal-s-acc-name">{a.label}</b>
          <span className="cal-s-prov">{provName(t, a.provider)}</span>
          <span className={`cal-s-chip ${st.tone}`}>{t(st.key)}</span>
        </div>
        <div className="sd">
          {scopeKeys(a.scopes).map((k) => t(k)).join(" · ")}
          {a.lastSyncAt !== undefined && ` · ${t("accSyncedAt", { time: time(a.lastSyncAt, lang) })}`}
        </div>
        {err && <div className="cal-s-err" role="alert">{err}</div>}
        <ul className="cal-s-cals" aria-label={t("accountCalendars")}>
          {a.calendars.map((c) => (
            <li key={c.id} className={c.enabled ? "" : "off"}>
              <span className="cal-s-dot sm" style={{ background: c.color }} aria-hidden="true" />
              <span className="cal-s-calname">{c.name}</span>
              <Toggle on={c.enabled} onChange={(v) => void p.onToggle(a.id, c.id, v)} label={t("toggleCal", { name: c.name })} />
            </li>
          ))}
        </ul>
      </div>
      <div className="sc">
        {reconnect && <button type="button" className="pri" disabled={busy} onClick={() => void relogin()}>{t("relogin")}</button>}
        <ConfirmButton label={t("revoke")} confirm={t("revokeConfirm")} onConfirm={() => p.onDisconnect(a.id)} />
      </div>
    </div>
  );
}

const provName = (t: Tc, pr: string) => t(`prov_${pr}` as CalKey);
export const connErr = (t: Tc, code: string): string => (tcMaybe("vi", `conn_err_${code.replace(/-/g, "_")}`) !== null ? t(`conn_err_${code.replace(/-/g, "_")}` as CalKey) : t("conn_err_unknown"));

function ConnectForm({ provider, p }: { provider: Provider; p: AccountsProps }) {
  const { t } = p;
  const [id, setId] = useState(provider === "google" ? p.m3.googleClientId : provider === "graph" ? p.m3.msClientId : "");
  const [secret, setSecret] = useState("");
  const [url, setUrl] = useState("");
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(provider === "google" && (p.accounts ?? []).length === 0);
  const secretSaved = provider === "google" && p.m3.googleClientSecret !== "";
  const base = `cal-s-${provider}`;

  const submit = async () => {
    const effSecret = secret || (secretSaved ? p.m3.googleClientSecret : "");
    const bad = checkConnect(provider, { clientId: id, clientSecret: effSecret, serverUrl: url, username: user, password: pass });
    if (bad) { setErr(t(bad)); return; }
    setBusy(true); setErr("");
    try {
      if (provider === "google") p.onSaveCreds({ googleClientId: id.trim(), googleClientSecret: effSecret.trim() });
      if (provider === "graph") p.onSaveCreds({ msClientId: id.trim() });
      const opts: ConnectOpts = provider === "google" ? { clientId: id.trim(), clientSecret: effSecret.trim() } : provider === "graph" ? { clientId: id.trim() } : { serverUrl: url.trim(), username: user.trim(), password: pass };
      const r = await p.onConnect(provider, opts);
      if (r.ok) { setSecret(""); setPass(""); setOpen(false); p.onMessage?.(t("connected")); }
      else setErr(connErr(t, r.error));
    } catch { setErr(t("conn_err_unavailable")); }
    finally { setBusy(false); }
  };
  const field = (label: string, value: string, set: (v: string) => void, extra: { type?: string; ph?: string; auto?: string } = {}) => (
    <label className="cal-s-field">
      <span>{label}</span>
      <input type={extra.type ?? "text"} value={value} placeholder={extra.ph} aria-label={label} autoComplete={extra.auto ?? "off"} spellCheck={false} disabled={busy} onChange={(e) => { set(e.target.value); setErr(""); }} />
    </label>
  );
  return (
    <div className={`srow cal-s-conn ${base}`}>
      <div className="stx">
        <button type="button" className="cal-s-disc" aria-expanded={open} aria-controls={`${base}-form`} onClick={() => setOpen((o) => !o)}>
          <b>{t("connectProv", { name: provName(t, provider) })}</b>
          <span className="sd">{t(`connectDesc_${provider}` as CalKey)}</span>
        </button>
        {open && (
          <form id={`${base}-form`} className="cal-s-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            {provider === "google" && (
              <>
                <ol className="cal-s-steps">
                  <li>{t("gSteps1")}</li><li>{t("gSteps2")}</li><li>{t("gSteps3")}</li><li>{t("gSteps4")}</li>
                </ol>
                {field(t("googleClientId"), id, setId, { ph: t("clientIdPh") })}
                {field(t("googleClientSecret"), secret, setSecret, { type: "password", ph: secretSaved ? t("secretKeepPh") : t("clientSecretPh") })}
                {secretSaved && <div className="sd">{t("clientSecretSaved")}</div>}
              </>
            )}
            {provider === "graph" && (
              <>
                <ol className="cal-s-steps"><li>{t("mSteps1")}</li><li>{t("mSteps2")}</li><li>{t("mSteps3")}</li></ol>
                {field(t("msClientIdLabel"), id, setId, { ph: t("clientIdPh") })}
              </>
            )}
            {provider === "caldav" && (
              <>
                <div className="sd">{t("caldavNote")}</div>
                {field(t("caldavUrl"), url, setUrl, { type: "url", ph: "https://…" })}
                {field(t("caldavUser"), user, setUser, { auto: "username" })}
                {field(t("caldavPass"), pass, setPass, { type: "password", auto: "new-password" })}
              </>
            )}
            <div className="sd">{t("noDefaultClient")}</div>
            <div className="cal-s-err" role="alert">{err}</div>
            <div className="cal-s-formacts">
              <button type="submit" className="pri" disabled={busy}>{busy ? t("connecting") : t("connectBtn", { name: provName(t, provider) })}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_CLIP_SETTINGS, type ClipSettings as ClipSettingsValue } from "../../core/m8-types";
import { Banner, Button, IconButton, Section, SettingRow, Slider, Toggle } from "../design";
import { createClipApi, type ClipApi, type ClipStatusView } from "./api";
import { makeTs, type ClpSetKey } from "./i18n";
import { addExcludedApp, defaultExcludedApps, ITEMS_LIMITS, nearestTtl, removeExcludedApp, TTL_OPTIONS } from "./model";

export interface ClipSettingsProps {
  /** true = tiếng Việt (cùng quy ước với HotkeyInput). */
  vi: boolean;
  /** settings.features.clip (đã gộp với mặc định). */
  settings: ClipSettingsValue;
  /** Lưu CẢ mảnh cài đặt mới (setFeature("clip", next)). */
  onSettings(next: ClipSettingsValue): void;
  /** Tiêm cầu IPC (mặc định window.island.clip). */
  api?: ClipApi;
}

const TTL_KEY: Record<number, ClpSetKey> = { 10: "ttl10", 60: "ttl60", 360: "ttl360", 1440: "ttl1440", 4320: "ttl4320", 10080: "ttl10080" };

/**
 * Cài đặt › Công cụ › Clipboard. Mặc định TẮT. Mỗi thay đổi lưu ngay qua onSettings (cả mảnh).
 * Công tắc "lưu đĩa" cảnh báo khi máy chưa mã hóa được (khi đó island không ghi gì ra đĩa).
 */
export function ClipSettings({ vi, settings, onSettings, api }: ClipSettingsProps) {
  const t = useMemo(() => makeTs(vi ? "vi" : "en"), [vi]);
  const a = useMemo(() => api ?? createClipApi(), [api]);
  const s = { ...DEFAULT_CLIP_SETTINGS, ...settings };
  const set = (patch: Partial<ClipSettingsValue>) => onSettings({ ...s, ...patch });
  const [status, setStatus] = useState<ClipStatusView | null>(null);
  const [draft, setDraft] = useState("");
  const [appMsg, setAppMsg] = useState<ClpSetKey | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<ClpSetKey | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { a.status().then((st) => { if (alive.current) setStatus(st); }).catch(() => {}); return a.onChanged(() => { a.status().then((st) => { if (alive.current) setStatus(st); }).catch(() => {}); }); }, [a, s.persist, s.enabled]);
  useEffect(() => { if (!confirm) return; const h = setTimeout(() => setConfirm(false), 4000); return () => clearTimeout(h); }, [confirm]);

  const addApp = () => {
    const r = addExcludedApp(s.excludedApps, draft);
    if (!r.ok) { setAppMsg(r.reason === "bad" ? "appsBad" : r.reason === "dup" ? "appsDup" : "appsFull"); return; }
    setAppMsg(null); setDraft(""); set({ excludedApps: r.list });
  };
  const ttl = nearestTtl(s.ttlMinutes);
  const cannotEncrypt = s.persist && status !== null && !status.encrypted;

  return (
    <section className="clp-set" aria-label={t("title")}>
      <p className="clp-set-intro">{t("intro")}</p>
      <Section title={t("title")}>
        <SettingRow label={t("enabled")} description={t("enabledDesc")} control={<Toggle label={t("enabled")} checked={s.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("maxItems")} description={t("maxItemsDesc")} disabled={!s.enabled}
          control={<Slider label={t("maxItems")} min={ITEMS_LIMITS.min} max={ITEMS_LIMITS.max} step={ITEMS_LIMITS.step} value={s.maxItems} format={(n) => t("items", { n })} disabled={!s.enabled} onChange={(n) => set({ maxItems: n })} />} />
        <SettingRow label={t("ttl")} description={t("ttlDesc")} disabled={!s.enabled} controlId="clp-ttl"
          control={
            <select id="clp-ttl" className="clp-select" aria-label={t("ttl")} value={ttl} disabled={!s.enabled} onChange={(e) => set({ ttlMinutes: Number(e.currentTarget.value) })}>
              {TTL_OPTIONS.map((m) => <option key={m} value={m}>{t(TTL_KEY[m]!)}</option>)}
            </select>
          } />
        <SettingRow label={t("persist")} description={t("persistDesc")} disabled={!s.enabled}
          control={<Toggle label={t("persist")} checked={s.persist} disabled={!s.enabled} onChange={(v) => set({ persist: v })} />}>
          {cannotEncrypt && <Banner tone="warning">{t("persistWarn")}</Banner>}
        </SettingRow>
      </Section>

      <Section title={t("skipHead")}>
        <SettingRow label={t("skipPassword")} description={t("skipPasswordDesc")} disabled={!s.enabled} control={<Toggle label={t("skipPassword")} checked={s.skipPasswordLike} disabled={!s.enabled} onChange={(v) => set({ skipPasswordLike: v })} />} />
        <SettingRow label={t("skipOtp")} description={t("skipOtpDesc")} disabled={!s.enabled} control={<Toggle label={t("skipOtp")} checked={s.skipOtp} disabled={!s.enabled} onChange={(v) => set({ skipOtp: v })} />} />
        <SettingRow label={t("skipSecret")} description={t("skipSecretDesc")} disabled={!s.enabled} control={<Toggle label={t("skipSecret")} checked={s.skipSecretLike} disabled={!s.enabled} onChange={(v) => set({ skipSecretLike: v })} />} />
        <p className="clp-set-note">{t("alwaysNote")}</p>
        <p className="clp-set-note">{t("imeNote")}</p>
      </Section>

      <Section title={t("apps")} description={t("appsDesc")}>
        {s.excludedApps.length === 0 ? <p className="clp-set-note">{t("appsEmpty")}</p> : (
          <ul className="clp-apps" role="list" aria-label={t("appsList")}>
            {s.excludedApps.map((app) => (
              <li key={app} className="clp-app">
                <span className="clp-app-name">{app}</span>
                <IconButton icon="x" size={12} label={t("appsRemove", { app })} onClick={() => set({ excludedApps: removeExcludedApp(s.excludedApps, app) })} />
              </li>
            ))}
          </ul>
        )}
        <form className="clp-add" onSubmit={(e) => { e.preventDefault(); addApp(); }}>
          <input className="clp-input" type="text" value={draft} aria-label={t("appsAdd")} placeholder={t("appsAddPh")} maxLength={80} autoComplete="off" spellCheck={false}
            aria-invalid={appMsg ? true : undefined} aria-describedby={appMsg ? "clp-app-msg" : undefined}
            onChange={(e) => { setDraft(e.currentTarget.value); setAppMsg(null); }} />
          <Button type="submit" size="sm" variant="secondary" icon="plus">{t("appsAddBtn")}</Button>
          <Button size="sm" variant="ghost" onClick={() => { setAppMsg(null); set({ excludedApps: defaultExcludedApps() }); }}>{t("appsReset")}</Button>
        </form>
        {appMsg && <p id="clp-app-msg" className="clp-set-err" role="alert">{t(appMsg)}</p>}
      </Section>

      <Section title={t("danger")}>
        <SettingRow label={t("clearAll")} description={t("clearAllDesc")}
          control={<Button size="sm" variant={confirm ? "danger" : "secondary"} icon="trash" onClick={() => {
            if (!confirm) { setConfirm(true); return; }
            setConfirm(false);
            a.clear().then(() => { if (alive.current) setDone("cleared"); }, () => { if (alive.current) setDone("clearFail"); });
          }}>{confirm ? t("clearConfirm") : t("clearAll")}</Button>} />
        <div className="ai-sr" role="status" aria-live="polite" aria-atomic="true">{done ? t(done) : ""}</div>
      </Section>
    </section>
  );
}

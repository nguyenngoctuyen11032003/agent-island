import { useEffect, useId, useState } from "react";
import { applyOverride, MAX_OVERRIDES, normalizeSmartApp, type SmartCaptureAction, type SmartOverrideMode, type SmartSettings as SmartSettingsValue } from "../../core/smart-settings";
import { isRealKey } from "../i18n/ime";
import { Button, Card, IconButton, SettingRow, Segmented, Toggle } from "../design";
import { makeTl, type Tl } from "./i18n";

export interface SmartStatus { state: { captureProtected: boolean; mode: string }; sources: Array<{ id: string; label: string }>; recent: string[]; keys: boolean }

/** Mảnh `peeks` liên quan toàn màn hình (đọc settings.features.peeks). */
export interface FullscreenPrefs { avoidFullscreen: boolean; fullscreenIncludeMedia: boolean; fullscreenExceptions: string[] }
export const FULLSCREEN_DEFAULTS: FullscreenPrefs = { avoidFullscreen: false, fullscreenIncludeMedia: false, fullscreenExceptions: [] };
/** "vlc.exe, OBS64 ,  " → ["vlc.exe", "obs64"] (main kiểm lại). */
export const parseApps = (s: string): string[] => s.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

export interface SmartSettingsProps {
  /** true = tiếng Việt, false = tiếng Anh. */
  vi: boolean;
  /** settings.features.smart (đã gộp với mặc định). */
  settings: SmartSettingsValue;
  /** Lưu toàn bộ mảnh cài đặt mới (setFeature("smart", next)). */
  onSettings(next: SmartSettingsValue): void;
  /** Công tắc "ẩn khi ứng dụng khác toàn màn hình" (lưu ở features.peeks). Không truyền = không hiện nhóm này. */
  fullscreen?: FullscreenPrefs;
  onFullscreen?(patch: Partial<FullscreenPrefs>): void;
}

type Bridge = { invoke?: (name: string, ...a: unknown[]) => Promise<unknown>; on?: (ev: string, cb: (d: unknown) => void) => () => void };
const bridge = (): Bridge | null => {
  const b = (globalThis as unknown as { window?: { island?: { smart?: Bridge } } }).window?.island?.smart;
  return b && typeof b.invoke === "function" ? b : null;
};

/** Đọc trạng thái (nguồn chụp, ứng dụng gần đây) khi trang mở và mỗi khi `smart:state` đổi; không thăm dò định kỳ. */
function useStatus(enabled: boolean): SmartStatus | null {
  const [st, setSt] = useState<SmartStatus | null>(null);
  useEffect(() => {
    const b = bridge();
    if (!b || !enabled) { setSt(null); return; }
    let live = true;
    const load = () => { void b.invoke!("status").then((v) => { if (live && v && typeof v === "object") setSt(v as SmartStatus); }).catch(() => {}); };
    load();
    const off = b.on?.("state", load);
    return () => { live = false; off?.(); };
  }, [enabled]);
  return st;
}

const MODES: SmartOverrideMode[] = ["normal", "orb", "hidden"];

/** Thuần (test được bằng renderToStaticMarkup). */
export function SmartSettingsView({ t, settings, onSettings, status, fullscreen, onFullscreen }: { t: Tl; settings: SmartSettingsValue; onSettings(next: SmartSettingsValue): void; status: SmartStatus | null; fullscreen?: FullscreenPrefs; onFullscreen?(patch: Partial<FullscreenPrefs>): void }) {
  const baseId = useId();
  const [draft, setDraft] = useState("");
  const [fsDraft, setFsDraft] = useState<string | null>(null);
  const set = (patch: Partial<SmartSettingsValue>) => onSettings({ ...settings, ...patch });
  const off = !settings.enabled;
  const draftApp = normalizeSmartApp(draft);
  const full = settings.overrides.length >= MAX_OVERRIDES;
  const setOverride = (app: string, mode: SmartOverrideMode) => { const next = applyOverride(settings.overrides, app, mode); if (next) set({ overrides: next }); };
  const add = () => { if (!draftApp || full) return; if (!settings.overrides.some((o) => o.app === draftApp)) setOverride(draftApp, "normal"); setDraft(""); };
  const listId = `${baseId}-recent`;
  const recent = (status?.recent ?? []).filter((r) => !settings.overrides.some((o) => o.app === r));
  const modeLabel = (m: SmartOverrideMode) => (m === "orb" ? t("modeOrb") : m === "hidden" ? t("modeHidden") : t("modeNormal"));
  return (
    <section className="smt-settings" aria-labelledby={`${baseId}-title`}>
      <h3 id={`${baseId}-title`} className="smt-title ai-sr">{t("title")}</h3>
      <p className="smt-note">{t("intro")}</p>
      <Card as="section">
        <SettingRow label={t("enabled")} description={t("enabledDesc")} control={<Toggle label={t("enabled")} checked={settings.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("capture")} description={t("captureDesc")} disabled={off} control={<Toggle label={t("capture")} checked={settings.hideOnCapture} disabled={off} onChange={(v) => set({ hideOnCapture: v })} />} />
        {settings.hideOnCapture && !off && (
          <>
            <SettingRow label={t("captureKeys")} description={t("captureKeysDesc")} control={<Toggle label={t("captureKeys")} checked={settings.captureKeys} onChange={(v) => set({ captureKeys: v })} />} />
            <SettingRow label={t("captureAction")} control={<Segmented<SmartCaptureAction> label={t("captureActionAria")} value={settings.captureAction} onChange={(v) => set({ captureAction: v })} options={[{ value: "protect", label: t("actionProtect") }, { value: "hide", label: t("actionHide") }]} />} />
            <p className="smt-status" role="status" aria-live="polite">
              {status?.state.captureProtected && status.sources.length > 0 ? t("statusActive", { list: status.sources.map((s) => s.label).join(", ") }) : status?.state.captureProtected ? t("statusActive", { list: "Print Screen" }) : t("statusIdle")}
              {status?.keys ? ` ${t("statusKeys")}.` : ""}
            </p>
          </>
        )}
        <SettingRow label={t("game")} description={t("gameDesc")} disabled={off} control={<Toggle label={t("game")} checked={settings.orbOnGame} disabled={off} onChange={(v) => set({ orbOnGame: v })} />} />
        <SettingRow label={t("assistant")} description={t("assistantDesc")} disabled={off} control={<Toggle label={t("assistant")} checked={settings.orbOnAssistantUnpinned} disabled={off} onChange={(v) => set({ orbOnAssistantUnpinned: v })} />} />
      </Card>

      {fullscreen && onFullscreen && (
        <>
          <h4 className="smt-h">{t("fsTitle")}</h4>
          <p className="smt-note">{t("fsDesc")}</p>
          <Card as="section">
            <SettingRow label={t("fsAvoid")} description={t("fsAvoidDesc")} control={<Toggle label={t("fsAvoid")} checked={fullscreen.avoidFullscreen} onChange={(v) => onFullscreen({ avoidFullscreen: v })} />} />
            <SettingRow label={t("fsMedia")} description={t("fsMediaDesc")} disabled={!fullscreen.avoidFullscreen} control={<Toggle label={t("fsMedia")} checked={fullscreen.fullscreenIncludeMedia} disabled={!fullscreen.avoidFullscreen} onChange={(v) => onFullscreen({ fullscreenIncludeMedia: v })} />} />
            <div className="smt-add">
              <label className="smt-add-label" htmlFor={`${baseId}-fsx`}>{t("fsExceptions")}</label>
              <div className="smt-add-row">
                <input id={`${baseId}-fsx`} className="smt-input" type="text" spellCheck={false} autoComplete="off" maxLength={600} placeholder="obs64, hades" aria-label={t("fsExceptionsAria")}
                  disabled={!fullscreen.avoidFullscreen} value={fsDraft ?? fullscreen.fullscreenExceptions.join(", ")}
                  onChange={(e) => setFsDraft(e.target.value)}
                  onBlur={() => { if (fsDraft !== null) { onFullscreen({ fullscreenExceptions: parseApps(fsDraft) }); setFsDraft(null); } }}
                  onKeyDown={(e) => { if (isRealKey(e)) (e.target as HTMLInputElement).blur(); }} />
              </div>
              <p className="smt-note">{t("fsExceptionsDesc")}</p>
            </div>
          </Card>
        </>
      )}

      <h4 className="smt-h">{t("overridesTitle")}</h4>
      <p className="smt-note">{t("overridesDesc")}</p>
      <Card as="section">
        {settings.overrides.length === 0 && <p className="smt-empty">{t("overridesEmpty")}</p>}
        {settings.overrides.map((o) => (
          <div key={o.app} className="smt-ov-row">
            <span className="smt-ov-app" title={o.app}>{o.app}</span>
            <Segmented<SmartOverrideMode> size="sm" label={t("modeAria", { app: o.app })} value={o.mode} disabled={off} onChange={(m) => setOverride(o.app, m)} options={MODES.map((m) => ({ value: m, label: modeLabel(m) }))} />
            <IconButton icon="trash" label={t("remove", { app: o.app })} onClick={() => setOverride(o.app, "auto")} />
          </div>
        ))}
        <form className="smt-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <label className="smt-add-label" htmlFor={`${baseId}-add`}>{t("addLabel")}</label>
          <div className="smt-add-row">
            <input id={`${baseId}-add`} className="smt-input" type="text" value={draft} maxLength={64} spellCheck={false} autoComplete="off" list={recent.length ? listId : undefined}
              placeholder={t("addPlaceholder")} aria-label={t("addAria")} disabled={off || full} onChange={(e) => setDraft(e.target.value)} />
            <Button variant="secondary" size="md" icon="plus" type="submit" disabled={off || full || !draftApp}>{t("addButton")}</Button>
          </div>
          {recent.length > 0 && <datalist id={listId}>{recent.map((r) => <option key={r} value={r} />)}</datalist>}
          {recent.length > 0 && (
            <div className="smt-recent" role="group" aria-label={t("recentLabel")}>
              <span className="smt-note">{t("recentLabel")}</span>
              {recent.slice(0, 6).map((r) => <Button key={r} variant="ghost" size="sm" disabled={off || full} onClick={() => setOverride(r, "normal")}>{r}</Button>)}
            </div>
          )}
        </form>
        <p className="smt-note">{t("overridesHint")}</p>
      </Card>
      <p className="smt-note">{t("privacy")}</p>
    </section>
  );
}

/** Cài đặt › Island thông minh. Người tích hợp ráp: <SmartSettings vi settings={features.smart} onSettings={(n) => setFeature("smart", n)} /> (CSS: styles/smart.css tự nạp). */
export function SmartSettings({ vi, settings, onSettings, fullscreen, onFullscreen }: SmartSettingsProps) {
  const status = useStatus(settings.enabled);
  return <SmartSettingsView t={makeTl(vi ? "vi" : "en")} settings={settings} onSettings={onSettings} status={status} fullscreen={fullscreen} onFullscreen={onFullscreen} />;
}

// Cài đặt › Công cụ › Launcher (M8 12.1). Nhận `{ vi, settings, onSettings }` như PlacementSettings; settings = snapshot.settings.features.lnc.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LAUNCHER_GROUPS, type LauncherSettings as LncSettings } from "../../core/m8-types";
import { Banner, Button, IconButton, Section, SettingRow, Toggle } from "../design";
import { HotkeyInput } from "../HotkeyInput";
import { GROUP_KEY, makeLt } from "./i18n";
import { addFolder, hotkeyConflict, MAX_FOLDERS, removeFolder, setSource } from "./settings-model";
import { isRealKey } from "../i18n/ime";
import { acceptConfirm } from "../settings-ui";

export interface LncSettingsApi { invoke<T = unknown>(name: string, ...args: unknown[]): Promise<T> }

export interface LauncherSettingsProps {
  /** Ngôn ngữ giao diện (true = tiếng Việt). */
  vi: boolean;
  /** settings.features.lnc (đã gộp với mặc định). */
  settings: LncSettings;
  /** Lưu: setFeature("lnc", next) (gửi cả đối tượng đã cập nhật). */
  onSettings(next: LncSettings): void;
  /** Phím tắt mở Launcher hiện tại: settings.launcherHotkey (cài đặt cấp cao). Không truyền thì ẩn dòng phím tắt. */
  launcherHotkey?: string;
  /** Các phím tắt khác để phát hiện trùng (như Settings.tsx: hotkeyOthers). */
  otherHotkeys?: Array<{ label: string; v: string }>;
  /** Lưu cài đặt cấp cao: set({ launcherHotkey }) của Settings.tsx. */
  onTopSetting?(patch: { launcherHotkey: string }): void;
  /** Tiêm cầu IPC (mặc định window.island.lnc). */
  api?: LncSettingsApi;
}

type Say = { kind: "ok" | "err"; text: string } | null;

export function LauncherSettings({ vi, settings, onSettings, launcherHotkey, otherHotkeys = [], onTopSetting, api }: LauncherSettingsProps) {
  const t = useMemo(() => makeLt(vi ? "vi" : "en"), [vi]);
  const a = useMemo<LncSettingsApi | undefined>(() => api ?? (typeof window !== "undefined" ? window.island?.lnc : undefined), [api]);
  const [path, setPath] = useState("");
  const [pathErr, setPathErr] = useState("");
  const [arm, setArm] = useState(false);
  const [busy, setBusy] = useState<"" | "clear" | "reindex">("");
  const [say, setSay] = useState<Say>(null);
  const [hkFailed, setHkFailed] = useState<string[]>([]);
  const alive = useRef(true);
  const armedAt = useRef(0);
  const armTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(armTimer.current); }; }, []);

  const save = (patch: Partial<LncSettings>): void => onSettings({ ...settings, ...patch });

  const onAdd = (): void => {
    const r = addFolder(settings.folders, path);
    if (!r.ok) { setPathErr(r.reason === "invalid" ? t("sFolderInvalid") : r.reason === "dup" ? t("sFolderDup") : t("sFolderMax", { n: MAX_FOLDERS })); return; }
    setPathErr(""); setPath(""); setSay({ kind: "ok", text: t("sFolderAdded") });
    save({ folders: r.folders });
  };

  const call = useCallback(async (name: string, ...args: unknown[]): Promise<unknown> => {
    if (!a) throw new Error("lnc bridge missing");
    return a.invoke(name, ...args);
  }, [a]);

  const clearUsage = async (detail?: number): Promise<void> => {
    if (!arm) { armedAt.current = Date.now(); setArm(true); clearTimeout(armTimer.current); armTimer.current = setTimeout(() => setArm(false), 4000); return; }
    if (!acceptConfirm(armedAt.current, Date.now(), detail)) return;
    setArm(false); setBusy("clear"); setSay(null);
    try { await call("clearUsage"); if (alive.current) setSay({ kind: "ok", text: t("sClearUsageDone") }); }
    catch { if (alive.current) setSay({ kind: "err", text: t("sFail") }); }
    finally { if (alive.current) setBusy(""); }
  };
  const reindex = async (): Promise<void> => {
    setBusy("reindex"); setSay(null);
    try { await call("reindex"); if (alive.current) setSay({ kind: "ok", text: t("sReindexDone") }); }
    catch { if (alive.current) setSay({ kind: "err", text: t("sFail") }); }
    finally { if (alive.current) setBusy(""); }
  };
  // Kiểm xung đột TRƯỚC khi lưu (sau khi lưu, chính app đã giữ phím nên kiểm sẽ luôn báo "đang bị giữ").
  const changeHotkey = async (v: string): Promise<void> => {
    setSay(null);
    if (v) {
      try { if (hotkeyConflict(await call("checkHotkey", v))) { if (alive.current) { setHkFailed([v]); setSay({ kind: "err", text: t("sHotkeyConflict") }); } return; } }
      catch { /* chưa có backend kiểm: vẫn lưu, main sẽ báo qua hotkeyFailed của Cài đặt */ }
    }
    if (!alive.current) return;
    setHkFailed([]);
    onTopSetting?.({ launcherHotkey: v });
    setSay({ kind: "ok", text: t("sHotkeySaved") });
  };

  const off = !settings.enabled;
  return (
    <div className="lnc-set">
      <p className="lnc-set-intro">{t("sIntro")}</p>
      {!a && <Banner tone="info">{t("sUnavailable")}</Banner>}

      <Section title={t("sTitle")}>
        <SettingRow label={t("sEnabled")} description={t("sEnabledDesc")} control={<Toggle checked={settings.enabled} label={t("sEnabled")} onChange={(v) => save({ enabled: v })} />} />
        {onTopSetting && launcherHotkey !== undefined && (
          <SettingRow label={t("sHotkey")} description={t("sHotkeyDesc")} disabled={off} control={<HotkeyInput v={launcherHotkey} vi={vi} failed={hkFailed} others={otherHotkeys.filter((o) => o.v)} onChange={(v) => void changeHotkey(v)} />} />
        )}
      </Section>

      <Section title={t("sFolders")} description={t("sFoldersDesc")}>
        <SettingRow label={t("sIndexFiles")} description={t("sIndexFilesDesc")} disabled={off} control={<Toggle checked={settings.indexFiles} disabled={off} label={t("sIndexFiles")} onChange={(v) => save({ indexFiles: v })} />} />
        {settings.folders.length === 0
          ? <p className="lnc-set-note">{t("sFoldersDefault")}</p>
          : (
            <ul className="lnc-folders" aria-label={t("sFolders")}>
              {settings.folders.map((f) => (
                <li key={f} className="lnc-folder"><span className="lnc-folder-path">{f}</span><IconButton icon="x" size={14} label={t("sFolderRemove", { p: f })} onClick={() => save({ folders: removeFolder(settings.folders, f) })} /></li>
              ))}
            </ul>
          )}
        <div className="lnc-folder-add">
          <input className="lnc-folder-in" value={path} placeholder={t("sFolderPlaceholder")} aria-label={t("sFolderInput")} aria-invalid={pathErr ? true : undefined} aria-describedby={pathErr ? "lnc-folder-err" : undefined} spellCheck={false} autoComplete="off" maxLength={420}
            onChange={(e) => { setPath(e.target.value); if (pathErr) setPathErr(""); }} onKeyDown={(e) => { if (isRealKey(e)) { e.preventDefault(); onAdd(); } }} />
          <Button icon="plus" disabled={!path.trim()} onClick={onAdd}>{t("sFolderAdd")}</Button>
        </div>
        {pathErr && <p id="lnc-folder-err" className="lnc-set-err" role="alert">{pathErr}</p>}
        <SettingRow label={t("sScanDrives")} description={t("sScanDrivesDesc")} disabled={off} control={<Toggle checked={settings.scanDrives} disabled={off} label={t("sScanDrives")} onChange={(v) => save({ scanDrives: v })} />} />
        {settings.scanDrives && <Banner tone="warning">{t("sScanDrivesWarn")}</Banner>}
      </Section>

      <Section title={t("sSources")} description={t("sSourcesDesc")}>
        <div className="lnc-sources" role="group" aria-label={t("sSources")}>
          {LAUNCHER_GROUPS.map((g) => (
            <div key={g} className="lnc-source">
              <span className="lnc-source-name">{t(GROUP_KEY[g]!)}</span>
              <Toggle checked={settings.sources[g] !== false} disabled={off} label={t(GROUP_KEY[g]!)} onChange={(v) => onSettings(setSource(settings, g, v))} />
            </div>
          ))}
        </div>
      </Section>

      <Section title={t("sFrecency")}>
        <SettingRow label={t("sFrecency")} description={t("sFrecencyDesc")} disabled={off} control={<Toggle checked={settings.frecency} disabled={off} label={t("sFrecency")} onChange={(v) => save({ frecency: v })} />} />
        <div className="lnc-set-actions">
          <Button variant={arm ? "danger" : "secondary"} icon="trash" loading={busy === "clear"} disabled={!a} onClick={(e?: { detail?: number }) => void clearUsage(e?.detail)}>{arm ? t("sClearUsageConfirm") : t("sClearUsage")}</Button>
        </div>
        <SettingRow label={t("sReindex")} description={t("sReindexDesc")} disabled={off || !settings.indexFiles} control={<Button icon="history" loading={busy === "reindex"} disabled={!a || off || !settings.indexFiles} onClick={() => void reindex()}>{busy === "reindex" ? t("sReindexBusy") : t("sReindex")}</Button>} />
      </Section>

      <div aria-live="polite">{say && <p className={say.kind === "ok" ? "lnc-set-ok" : "lnc-set-err"} role={say.kind === "ok" ? "status" : "alert"}>{say.text}</p>}</div>
    </div>
  );
}

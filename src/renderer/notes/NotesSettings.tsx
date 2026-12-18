import { useEffect, useMemo, useRef, useState } from "react";
import type { NotesSettings as NotesSettingsData } from "../../core/m8-types";
import { Banner, Section, SettingRow, Toggle } from "../design";
import { HotkeyInput } from "../HotkeyInput";
import { createNoteApi, type NoteApi } from "./api";
import { hotkeyReasonKey, isFullPath } from "./model";
import { useNotesT } from "./use-notes-t";
import { isRealKey } from "../i18n/ime";

export interface NotesSettingsProps {
  /** Tiếng Việt? (như PlacementSettings của các vùng khác). */
  vi: boolean;
  /** settings.features.notes (đã gộp với mặc định). */
  settings: NotesSettingsData;
  /** Lưu một phần: setFeature("notes", patch). Trả Promise thì lỗi được báo; không thì coi như đồng bộ. */
  onSettings(patch: Partial<NotesSettingsData>): void | Promise<void>;
  /** Tiêm cầu IPC (mặc định window.island.note). */
  api?: NoteApi;
}

/** Ô nhập đường dẫn: lưu khi rời ô hoặc nhấn Enter; sai định dạng thì báo và KHÔNG lưu. */
function PathField({ id, value, label, describedBy, invalidText, onCommit }: { id: string; value: string; label: string; describedBy?: string; invalidText: string; onCommit(v: string): void }) {
  const [draft, setDraft] = useState(value);
  const [bad, setBad] = useState(false);
  useEffect(() => { setDraft(value); setBad(false); }, [value]);
  const commit = () => {
    const v = draft.trim();
    if (!isFullPath(v)) { setBad(true); return; }
    setBad(false);
    if (v !== value) onCommit(v);
  };
  return (
    <div className="nte-pathfield">
      <input id={id} className="nte-input" type="text" spellCheck={false} autoComplete="off" value={draft} aria-label={label} aria-describedby={describedBy} aria-invalid={bad || undefined}
        placeholder={"C:\\"} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (isRealKey(e)) { e.preventDefault(); commit(); } }} />
      {bad && <p className="nte-err" role="alert">{invalidText}</p>}
    </div>
  );
}

/**
 * Cài đặt › Công cụ › Ghi chú: bật/tắt, thư mục ghi chú, thư mục xuất, thẻ theo ứng dụng, phím tắt ghi nhanh (kiểm xung đột qua note:checkHotkey), ghi âm.
 * Ghi chú không đồng bộ đám mây dưới mọi hình thức (nêu rõ ở đầu mục).
 */
export function NotesSettings({ vi, settings, onSettings, api: apiProp }: NotesSettingsProps) {
  const t = useNotesT(vi);
  const api = useMemo(() => apiProp ?? createNoteApi(), [apiProp]);
  const [err, setErr] = useState("");
  const [hk, setHk] = useState<{ ok: boolean; text: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const save = (patch: Partial<NotesSettingsData>) => {
    setErr("");
    try { void Promise.resolve(onSettings(patch)).catch(() => { if (alive.current) setErr(t("setSaveFail")); }); } catch { setErr(t("setSaveFail")); }
  };

  const setHotkey = async (acc: string) => {
    const r = await api.checkHotkey(acc);
    if (!alive.current) return;
    if (r.ok === true && "reason" in r) { setHk(acc === "" ? null : { ok: true, text: t("setHotkeyOk") }); save({ quickHotkey: acc }); return; }
    const reason = "reason" in r ? r.reason : "invalid";
    setHk({ ok: false, text: t(hotkeyReasonKey(reason)) });
  };

  const off = !settings.enabled;
  return (
    <div className="nte-settings">
      <Section title={t("setTitle")} description={t("setLocal")}>
        <SettingRow label={t("setEnabled")} description={t("setEnabledDesc")} control={({ labelId }) => <Toggle label={t("setEnabled")} checked={settings.enabled} onChange={(v) => save({ enabled: v })} id={`${labelId}-t`} />} />
        <SettingRow label={t("setDir")} description={t("setDirDesc")} controlId="nte-dir" disabled={off}
          control={({ descId }) => <PathField id="nte-dir" value={settings.dir} label={t("setDir")} describedBy={descId} invalidText={t("setDirInvalid")} onCommit={(v) => save({ dir: v })} />} />
        <SettingRow label={t("setExportDir")} description={t("setExportDirDesc")} controlId="nte-exportdir" disabled={off}
          control={({ descId }) => <PathField id="nte-exportdir" value={settings.exportDir} label={t("setExportDir")} describedBy={descId} invalidText={t("setDirInvalid")} onCommit={(v) => save({ exportDir: v })} />} />
        <SettingRow label={t("setAutoTag")} description={t("setAutoTagDesc")} disabled={off}
          control={<Toggle label={t("setAutoTag")} checked={settings.autoTagApp} disabled={off} onChange={(v) => save({ autoTagApp: v })} />} />
        <SettingRow label={t("setHotkey")} description={t("setHotkeyDesc")} disabled={off}
          control={<HotkeyInput v={settings.quickHotkey} vi={vi} others={[]} onChange={(v) => void setHotkey(v)} />}>
          {hk && <p className={hk.ok ? "nte-muted" : "nte-err"} role={hk.ok ? "status" : "alert"}>{hk.text}</p>}
        </SettingRow>
        <SettingRow label={t("setVoice")} description={t("setVoiceDesc")} disabled={off}
          control={<Toggle label={t("setVoice")} checked={settings.voice} disabled={off} onChange={(v) => save({ voice: v })} />} />
      </Section>
      {err && <Banner tone="danger">{err}</Banner>}
    </div>
  );
}

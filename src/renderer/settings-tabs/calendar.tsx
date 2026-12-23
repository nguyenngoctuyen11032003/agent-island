import { useCallback, useEffect, useMemo, useState } from "react";
import type { CalendarSummary } from "../../core/calendar-model";
import type { CalendarAccountSummary } from "../../core/calendar-types";
import { createActions } from "../calendar/actions";
import { calendarClient } from "../calendar/client";
import { makeTc } from "../calendar/i18n";
import { AccountsSection } from "../calendar/settings/AccountsSection";
import { MeetingSection, RemindersSection, WorkHoursSection } from "../calendar/settings/Sections";
import { useCalendar } from "../calendar/useCalendar";
import { addErrorKey, CAL_PALETTE, mergeM3, nextColor, statusLine } from "../calendar/settings-model";
import { api } from "../ipc-ns";
import type { Key } from "../i18n";
import { Group, Num, Row, TextIn, Toggle } from "../settings-ui";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Trang Cài đặt "Lịch" (Agent D): thêm link iCal bí mật, đặt tên/màu, bật/tắt, tải lại, xoá từng lịch; tuỳ chọn nhắc họp.
 * Link chỉ đi một chiều renderer → main lúc thêm; sau đó renderer chỉ thấy bản đã che (CalendarSummary.masked).
 * M3: mốc nhắc, giờ làm việc, thẻ Chuẩn bị/gợi ý sau họp và mục Tài khoản (Google, Microsoft, CalDAV; quyền mặc định chỉ đọc).
 */

interface CalFeature { refreshMin: number; hideTitlesPrivate: boolean; dndInMeeting: boolean }
const DEFAULTS: CalFeature = { refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false };

function CalendarSettings({ settings, lang, t: tk, setFeature, setMsg }: SettingsTabProps) {
  const t = (k: string) => tk(k as Key);
  const { state, failed, reload } = useCalendar();
  const f: CalFeature = { ...DEFAULTS, ...(settings.features.calendar as Partial<CalFeature> | undefined) };
  const moduleOn = (settings.modules as Record<string, boolean> | undefined)?.calendar === true;
  const cals = state?.calendars ?? [];
  const time = (ms: number) => new Date(ms).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit" });
  const tc = useMemo(() => makeTc(lang), [lang]);
  const m3 = useMemo(() => mergeM3(settings.features.calendar), [settings.features.calendar]);
  const save = (patch: Record<string, unknown>) => { void setFeature("calendar", patch); };
  const { accounts, loaded, reload: reloadAccounts } = useAccounts(state?.accounts);
  const actions = useMemo(() => createActions(calendarClient, { toast: () => setMsg(tc("actionFailed")), reload: () => { reload(); reloadAccounts(); } }), [setMsg, tc, reload, reloadAccounts]);

  return (
    <>
      {!moduleOn && <div className="cal-s-banner" role="status">{t("calendar.s_moduleOff")}</div>}
      {failed && <div className="cal-s-banner err" role="alert">{t("calendar.errorLoad")} <button onClick={reload}>{t("calendar.retry")}</button></div>}

      <Group title={t("calendar.s_cals")}>
        {state && cals.length === 0 && <Row title={t("calendar.s_noCal")} desc={t("calendar.emptyNoCalHint")} />}
        {!state && !failed && <Row title={t("calendar.s_loading")} />}
        {cals.map((c, i) => <CalRow key={c.id} c={c} index={i} t={t} lang={lang} time={time} setMsg={setMsg} />)}
      </Group>

      <AddCalendar t={t} used={cals.map((c) => c.color)} encryption={state?.encryption !== false} setMsg={setMsg} full={cals.length >= 20} />

      <Group title={t("calendar.s_options")}>
        <Row title={t("calendar.s_refreshMin")} desc={t("calendar.s_refreshDesc")}>
          <Num v={f.refreshMin} min={5} max={120} unit={t("calendar.s_minutes")} set={(n) => void setFeature("calendar", { refreshMin: n })} />
        </Row>
        <Row title={t("calendar.s_hidePriv")} desc={t("calendar.s_hidePrivDesc")}>
          <Toggle on={f.hideTitlesPrivate} onChange={(v) => void setFeature("calendar", { hideTitlesPrivate: v })} label={t("calendar.s_hidePriv")} />
        </Row>
        <Row title={t("calendar.s_dnd")} desc={t("calendar.s_dndDesc")}>
          <Toggle on={f.dndInMeeting} onChange={(v) => void setFeature("calendar", { dndInMeeting: v })} label={t("calendar.s_dnd")} />
        </Row>
      </Group>

      <RemindersSection t={tc} value={m3.reminders} onChange={(patch) => save({ reminders: { ...m3.reminders, ...patch } })} />
      <WorkHoursSection t={tc} value={m3.workHours} onChange={(workHours) => save({ workHours })} />
      <MeetingSection t={tc} prepareCard={m3.prepareCard} afterMeetingHints={m3.afterMeetingHints} onChange={save} />
      <AccountsSection t={tc} lang={lang} accounts={accounts} loaded={loaded} m3={m3} onSaveCreds={save} onMessage={setMsg}
        onConnect={actions.connect} onDisconnect={async (id) => { const ok = await actions.disconnect(id); if (ok) setMsg(tc("revoked")); return ok; }} onToggle={actions.toggleCalendar} />
    </>
  );
}

/** Tài khoản: ưu tiên state.accounts (main đẩy kèm), thiếu thì hỏi kênh accounts(). */
function useAccounts(fromState: CalendarAccountSummary[] | undefined) {
  const [fetched, setFetched] = useState<CalendarAccountSummary[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (fromState !== undefined) return;
    let live = true;
    calendarClient.accounts().then((a) => { if (live) setFetched(a); }, () => { if (live) setFetched([]); });
    return () => { live = false; };
  }, [fromState, tick]);
  const reload = useCallback(() => setTick((x) => x + 1), []);
  return { accounts: fromState ?? fetched, loaded: fromState !== undefined || fetched !== null, reload };
}

/** Một lịch đã thêm: màu, tên (sửa tại chỗ), link đã che, trạng thái tải, bật/tắt, tải lại, xoá (bấm hai lần). */
function CalRow({ c, index, t, lang, time, setMsg }: { c: CalendarSummary; index: number; t: (k: string) => string; lang: SettingsTabProps["lang"]; time(ms: number): string; setMsg(m: string): void }) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { if (!confirm) return; const id = setTimeout(() => setConfirm(false), 4000); return () => clearTimeout(id); }, [confirm]);
  const name = c.name || `${t("calendar.title")} ${index + 1}`;
  const st = statusLine(c, t, time);
  const cal = api("calendar");
  const remove = async () => {
    if (!confirm) { setConfirm(true); return; }
    await act(cal.remove(c.id), t("calendar.s_removed"));
  };
  /** Lệnh lỗi hoặc bị main từ chối thì báo, không im lặng (trạng thái thật vẫn đọc lại từ main). */
  const act = async (p: Promise<boolean>, done?: string) => {
    const ok = await p.catch(() => false);
    if (!ok) setMsg(makeTc(lang)("actionFailed")); else if (done) setMsg(done);
  };
  return (
    <div className={`srow cal-s-row ${c.enabled ? "" : "off"}`}>
      <ColorPick value={c.color} label={`${t("calendar.s_color")}: ${name}`} onPick={(color) => void act(cal.update(c.id, { color }))} />
      <div className="stx">
        <TextIn className="cal-s-name" v={c.name} placeholder={name} onCommit={(s) => void act(cal.update(c.id, { name: s }))} />
        <div className="sd cal-s-url" title={c.masked}>{c.masked}</div>
        <div className={`sd cal-s-st ${st.tone}`} role="status">{st.text}</div>
      </div>
      <div className="sc">
        <button onClick={() => void act(cal.refresh(c.id))} disabled={c.status === "loading" || !c.enabled}>{t("calendar.s_refresh")}</button>
        <button className="danger" onClick={() => void remove()} aria-label={`${t("calendar.s_remove")}: ${name}`}>{confirm ? t("calendar.s_removeConfirm") : t("calendar.s_remove")}</button>
        <Toggle on={c.enabled} onChange={(v) => void act(cal.update(c.id, { enabled: v }))} label={`${t("calendar.s_enable")}: ${name}`} />
      </div>
    </div>
  );
}

/** Ô màu tròn; bấm mở hàng màu gợi ý. */
function ColorPick({ value, label, onPick }: { value: string; label: string; onPick(c: string): void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="cal-s-color">
      <button className="cal-s-dot" style={{ background: value }} aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)} />
      {open && (
        <span className="cal-s-palette" role="listbox" aria-label={label} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
          {CAL_PALETTE.map((p) => (
            <button key={p} role="option" aria-selected={p.toLowerCase() === value.toLowerCase()} aria-label={p} className="cal-s-dot sm" style={{ background: p }} onClick={() => { onPick(p); setOpen(false); }} />
          ))}
        </span>
      )}
    </span>
  );
}

/** Thêm lịch: link (bí mật) + tên + màu. Lỗi hiện ngay dưới ô; thành công thì xoá ô nhập. */
function AddCalendar({ t, used, encryption, full, setMsg }: { t: (k: string) => string; used: string[]; encryption: boolean; full: boolean; setMsg(m: string): void }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const pick = color ?? nextColor(used);
  const disabled = !encryption || full || busy;
  const add = async () => {
    if (!url.trim()) { setErr(t("calendar.e_empty")); return; }
    setBusy(true); setErr("");
    try {
      const r = await api("calendar").add({ url: url.trim(), name: name.trim() || undefined, color: pick });
      if (r.ok) { setUrl(""); setName(""); setColor(null); setMsg(t("calendar.s_added")); }
      else setErr(t(addErrorKey(r.error)));
    } catch { setErr(t("calendar.e_invalid")); }
    finally { setBusy(false); }
  };
  return (
    <Group title={t("calendar.s_add")}>
      <Row title={t("calendar.s_urlLabel")} desc={t("calendar.s_addDesc")} stack>
        <form className="cal-s-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input className="cal-s-urlin" type="password" value={url} placeholder={t("calendar.s_urlPh")} aria-label={t("calendar.s_urlLabel")} autoComplete="off" spellCheck={false}
            disabled={disabled} aria-invalid={!!err} aria-describedby="cal-s-err" onChange={(e) => { setUrl(e.target.value); setErr(""); }} />
          <div className="cal-s-addrow">
            <ColorPick value={pick} label={t("calendar.s_color")} onPick={setColor} />
            <input value={name} placeholder={t("calendar.s_namePh")} aria-label={t("calendar.s_nameLabel")} maxLength={60} disabled={disabled} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="pri" disabled={disabled}>{busy ? t("calendar.s_adding") : t("calendar.s_addBtn")}</button>
          </div>
          <div id="cal-s-err" className="cal-s-err" role="alert">{err || (!encryption ? t("calendar.s_noEncryption") : full ? t("calendar.e_limit") : "")}</div>
          <div className="sd">{t("calendar.s_secretNote")}</div>
        </form>
      </Row>
    </Group>
  );
}

export const tab: SettingsTabDef | null = { id: "calendar", label: "calendar.title", icon: "calendar", c1: "#ff7a7a", c2: "#e0433f", Component: CalendarSettings };

import { useEffect, useRef, useState } from "react";
import type { Snapshot } from "../core/types";
import { Countdown } from "./Chips";
import { ConfirmIcon } from "./ConfirmIcon";
import { Button, EmptyState, IconButton } from "./design";
import { useTe } from "./ent/i18n";
import { useT } from "./i18n";
import { Icon } from "./icons";
import { useKeyboardGrab } from "./keyboard";
import { ClipPanel } from "./clip";
import { FocusPanel } from "./focus";
import { NotesPanel } from "./notes";
import { RemindersPanel } from "./remind";
import { TasksPanel } from "./tasks/TasksPanel";
import { DEFAULT_FOCUS_SETTINGS, type FocusSettings } from "../core/m8-types";
import { isRealKey } from "./i18n/ime";

interface Pomo { mode: "idle" | "focus" | "break" | "timer"; endsAt: number; label?: string; sessionsToday: number }
interface Clip { id: number; text: string; ts: number }

/** Việc chưa xong làm gợi ý tên việc cho phiên tập trung (nạp khi mở tab, làm mới khi việc đổi). */
function useTaskSuggestions(enabled: boolean): Array<{ id: string; title: string }> {
  const [list, setList] = useState<Array<{ id: string; title: string }>>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () => { void window.island.task.invoke<Array<{ id: string; title: string; done: boolean }>>("list").then((r) => { if (live && Array.isArray(r)) setList(r.filter((t) => !t.done).slice(0, 6).map((t) => ({ id: t.id, title: t.title }))); }).catch(() => undefined); };
    load();
    const off = window.island.task.on("changed", load);
    return () => { live = false; off(); };
  }, [enabled]);
  return list;
}

export function ToolsTab({ snap, now, only }: { snap: Snapshot; now: number; only: "timer" | "notes" | "clip" }) {
  const t = useT();
  const { t: te } = useTe();
  const real = snap.data.pomodoro as Pomo | undefined;
  // Đổi giao diện ngay khi bấm (không chờ main trả trạng thái ~50 ms); snapshot mới sẽ thay thế.
  const [opt, setOpt] = useState<{ p: Pomo; base?: Pomo } | null>(null);
  const key = (p?: Pomo) => `${p?.mode ?? "idle"}:${p?.endsAt ?? 0}`;
  useEffect(() => { if (opt && key(real) !== key(opt.base)) setOpt(null); }, [key(real)]);
  useEffect(() => { if (!opt) return; const t = setTimeout(() => setOpt(null), 3000); return () => clearTimeout(t); }, [opt]);
  const pomo = opt?.p ?? real;
  const clips = (snap.data.clipboard as { items: Clip[] } | undefined)?.items ?? [];
  const mods = snap.settings.modules;
  const focusCfg: FocusSettings = { ...DEFAULT_FOCUS_SETTINGS, ...(snap.settings.features?.focus as Partial<FocusSettings> | undefined) };
  const tasksOn = (snap.settings.features?.tasks as { enabled?: boolean } | undefined)?.enabled !== false;
  const notesOn = (snap.settings.features?.notes as { enabled?: boolean } | undefined)?.enabled !== false;
  const suggestions = useTaskSuggestions(only === "timer" && focusCfg.enabled && focusCfg.askTask && tasksOn);
  const sched = (snap.data.schedule as { items: Array<{ id: number; kind: string; at: number; text: string; repeat: string }> } | undefined)?.items ?? [];
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const grab = useKeyboardGrab(ref);
  const msgTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(msgTimer.current), []);

  const saveNote = async () => {
    if (!note.trim()) return;
    clearTimeout(msgTimer.current);
    try {
      const r = await window.island.invoke<{ ok: boolean; message?: string }>("notes:save", note);
      setMsg(r?.ok ? t("saved") : r?.message ?? te("noteSaveFail"));
      if (r?.ok) setNote("");
    } catch { setMsg(te("noteSaveFail")); }
    msgTimer.current = setTimeout(() => setMsg(""), 2500);
  };
  const begin = (mode: string, min: number, label?: string) => () => {
    setOpt({ base: real, p: { mode: mode as Pomo["mode"], endsAt: Date.now() + min * 60_000, label, sessionsToday: real?.sessionsToday ?? 0 } });
    void window.island.invoke("pomodoro:begin", mode, min, label);
  };
  const cancelPomo = () => { setOpt({ base: real, p: { mode: "idle", endsAt: 0, sessionsToday: real?.sessionsToday ?? 0 } }); void window.island.invoke("pomodoro:cancel"); };

  return (
    <div className="tools" key={only}>{/* key: đổi Hẹn giờ/Ghi chú/Clipboard có hiệu ứng vào trang như mọi tab khác (trạng thái nằm ở ToolsTab nên không mất) */}
      {only === "timer" && mods.pomodoro !== false && focusCfg.enabled && (
        <section className="card tool-card fcs-in-tab"><FocusPanel settings={focusCfg} minutes={snap.settings.focusMinutes} suggestions={suggestions} />
          {!(pomo && pomo.mode !== "idle") && (
            <div className="focus-quick">
              <button className="chip-btn" onClick={begin("break", snap.settings.breakMinutes)}><Icon name="coffee" size={13} />{t("startBreak")} {snap.settings.breakMinutes}′</button>
              {[5, 10, 15].map((m) => <button key={m} className="chip-btn" onClick={begin("timer", m, `${m}′`)}><Icon name="timer" size={13} />{m}′</button>)}
            </div>
          )}
        </section>
      )}
      {only === "timer" && mods.pomodoro !== false && !focusCfg.enabled && (
        <section className={`card tool-card focus-hero ${pomo && pomo.mode !== "idle" ? `on ${pomo.mode}` : ""}`}>
          {/* Trang đã có tiêu đề "Tập trung": thẻ không lặp lại tiêu đề, đồng hồ lớn là trọng tâm. */}
          <div className="fh-main">
            <div className="fh-time">
              <span className="big-time">{pomo && pomo.mode !== "idle" ? <Countdown to={pomo.endsAt} now={now} /> : `${String(snap.settings.focusMinutes).padStart(2, "0")}:00`}</span>
              <span className="fh-label">{pomo && pomo.mode !== "idle" ? (pomo.mode === "focus" ? t("pomodoro") : pomo.mode === "break" ? t("startBreak") : pomo.label ?? t("timer")) : `${pomo?.sessionsToday ?? 0} ${t("sessionsToday")}`}</span>
            </div>
            {pomo && pomo.mode !== "idle"
              ? <button className="fh-go stop" aria-label={t("cancel")} title={t("cancel")} onClick={cancelPomo}><Icon name="stop" size={18} /></button>
              : <button className="fh-go" aria-label={t("startFocus")} title={`${t("startFocus")} ${snap.settings.focusMinutes}′`} onClick={begin("focus", snap.settings.focusMinutes)}><Icon name="play" size={20} /></button>}
          </div>
          {!(pomo && pomo.mode !== "idle") && (
            <div className="fh-chips">
              <button className="chip-btn" onClick={begin("break", snap.settings.breakMinutes)}><Icon name="coffee" size={13} />{t("startBreak")} {snap.settings.breakMinutes}′</button>
              {[5, 10, 15].map((m) => <button key={m} className="chip-btn" onClick={begin("timer", m, `${m}′`)}><Icon name="timer" size={13} />{m}′</button>)}
            </div>
          )}
        </section>
      )}
      {only === "timer" && tasksOn && (
        <section className="card tool-card"><TasksPanel onFocus={(task) => window.island.focus.invoke("start", { task: task.title, taskId: task.id })} /></section>
      )}
      {only === "timer" && (snap.settings.features?.tasks as { remindersEnabled?: boolean } | undefined)?.remindersEnabled !== false && (
        <section className="card tool-card"><RemindersPanel /></section>
      )}
      {/* Chưa hẹn gì thì không chiếm chỗ một thẻ trống (hẹn bằng cách nhờ trợ lý). */}
      {only === "timer" && sched.length > 0 && (
        <section className="card tool-card">
          <div className="sec"><Icon name="calendar" size={13} /> {t("schedules")}</div>
          {(
            <ul className="clips">
              {sched.map((i) => (
                <li key={i.id}><Icon name={i.kind === "ask" ? "sparkle" : "bell"} size={13} /><span className="grow">{new Date(i.at).toLocaleString(snap.settings.language === "vi" ? "vi-VN" : "en-US", { weekday: "short", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })} · {i.text}{i.repeat === "daily" ? " ↻" : ""}</span>
                  <ConfirmIcon icon="x" label={t("clear")} confirm={te("removeConfirm")} onConfirm={() => window.island.invoke("schedule:remove", i.id)} /></li>
              ))}
            </ul>
          )}
        </section>
      )}
      {only === "notes" && mods.notes !== false && notesOn && <section className="card tool-card"><NotesPanel /></section>}
      {only === "notes" && mods.notes !== false && !notesOn && (
        <section className="card tool-card note-card">
          <textarea ref={ref} className="input sens" rows={3} value={note} placeholder={t("notePh")} onPointerDown={grab} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (isRealKey(e) && (e.ctrlKey || e.metaKey)) void saveNote(); }} />
          <div className="row-btns">
            <Button variant="primary" onClick={saveNote}>{t("save")} <kbd>{te("toolsSaveKey")}</kbd></Button>
            <Button variant="ghost" onClick={() => window.island.invoke("notes:open-dir")}>{t("openFolder")}</Button>
            {msg && <span className="sub">{msg}</span>}
          </div>
        </section>
      )}
      {/* Trang đã có tiêu đề "Clipboard": ClipPanel tự giải thích khi đang tắt (mặc định tắt, riêng tư). */}
      {only === "clip" && <section className="card tool-card"><ClipPanel /></section>}
    </div>
  );
}

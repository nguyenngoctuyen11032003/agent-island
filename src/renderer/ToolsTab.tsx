import { useEffect, useRef, useState } from "react";
import type { Snapshot } from "../core/types";
import { Countdown } from "./Chips";
import { Button, EmptyState, IconButton } from "./design";
import { useTe } from "./ent/i18n";
import { useT } from "./i18n";
import { Icon } from "./icons";
import { useKeyboardGrab } from "./keyboard";

interface Pomo { mode: "idle" | "focus" | "break" | "timer"; endsAt: number; label?: string; sessionsToday: number }
interface Clip { id: number; text: string; ts: number }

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
  const sched = (snap.data.schedule as { items: Array<{ id: number; kind: string; at: number; text: string; repeat: string }> } | undefined)?.items ?? [];
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const grab = useKeyboardGrab(ref);

  const saveNote = async () => {
    if (!note.trim()) return;
    const r = await window.island.invoke<{ ok: boolean; message?: string }>("notes:save", note);
    setMsg(r.ok ? t("saved") : r.message ?? "!");
    if (r.ok) setNote("");
    setTimeout(() => setMsg(""), 2500);
  };
  const begin = (mode: string, min: number, label?: string) => () => {
    setOpt({ base: real, p: { mode: mode as Pomo["mode"], endsAt: Date.now() + min * 60_000, label, sessionsToday: real?.sessionsToday ?? 0 } });
    void window.island.invoke("pomodoro:begin", mode, min, label);
  };
  const cancelPomo = () => { setOpt({ base: real, p: { mode: "idle", endsAt: 0, sessionsToday: real?.sessionsToday ?? 0 } }); void window.island.invoke("pomodoro:cancel"); };

  return (
    <div className="tools">
      {only === "timer" && mods.pomodoro !== false && (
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
      {only === "timer" && (
        <section className="card tool-card">
          <div className="sec"><Icon name="calendar" size={13} /> {t("schedules")}</div>
          {sched.length === 0 ? <div className="sub wrap">{t("noSchedules")}</div> : (
            <ul className="clips">
              {sched.map((i) => (
                <li key={i.id}><Icon name={i.kind === "ask" ? "sparkle" : "bell"} size={13} /><span className="grow">{new Date(i.at).toLocaleString(snap.settings.language === "vi" ? "vi-VN" : "en-US", { weekday: "short", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })} · {i.text}{i.repeat === "daily" ? " ↻" : ""}</span>
                  <IconButton icon="x" size={14} label={t("clear")} onClick={() => window.island.invoke("schedule:remove", i.id)} /></li>
              ))}
            </ul>
          )}
        </section>
      )}
      {only === "notes" && mods.notes !== false && (
        <section className="card tool-card note-card">
          <textarea ref={ref} className="input sens" rows={3} value={note} placeholder={t("notePh")} onPointerDown={grab} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void saveNote(); }} />
          <div className="row-btns">
            <Button variant="primary" onClick={saveNote}>{t("save")} <kbd>{te("toolsSaveKey")}</kbd></Button>
            <Button variant="ghost" onClick={() => window.island.invoke("notes:open-dir")}>{t("openFolder")}</Button>
            {msg && <span className="sub">{msg}</span>}
          </div>
        </section>
      )}
      {/* Trang đã có tiêu đề "Clipboard": thẻ không lặp lại tiêu đề. */}
      {only === "clip" && <section className="card tool-card">
        {mods.clipboard ? (
          <>
            <ul className="clips">
              {clips.slice(0, 6).map((c) => (
                <li key={c.id}><span className="grow sens" title={c.text}>{c.text.replace(/\s+/g, " ").slice(0, 70)}</span><Button size="sm" variant="ghost" onClick={() => window.island.invoke("clip:copy", c.id)}>{t("copy")}</Button></li>
              ))}
            </ul>
            {clips.length > 0 ? <Button size="sm" variant="ghost" onClick={() => window.island.invoke("clip:clear")}>{t("clear")}</Button>
              : <EmptyState icon="clip" title={te("toolsClipEmpty")} hint={te("toolsClipEmptyHint")} />}
          </>
        ) : <div className="sub">{t("clipOff")}</div>}
      </section>}
    </div>
  );
}

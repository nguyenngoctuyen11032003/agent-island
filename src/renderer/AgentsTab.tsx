import { useRef, useState } from "react";
import { useKeyboardGrab } from "./keyboard";
import type { Snapshot, SessionView } from "../core/types";
import { PermCard } from "./Notice";
import { UsageRings } from "./UsageRings";
import { Timeline } from "./Timeline";
import { actionText, elapsed, SOURCE_LABEL, ACTIVE_ORDER } from "./format";
import { useT } from "./i18n";
import { AgentAvatar, FocusIcon, HideIcon, Icon } from "./icons";

/** Khởi chạy agent trên một tác vụ trong terminal mới (thư mục của phiên gần nhất). */
function LaunchBar({ setToast }: { setToast(m: string): void }) {
  const t = useT();
  const [agent, setAgent] = useState<"claude" | "codex">("claude");
  const [task, setTask] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const grab = useKeyboardGrab(ref);
  const go = async () => {
    if (!task.trim()) return;
    const r = await window.island.invoke<{ ok: boolean; message: string }>("agent:launch", agent, task);
    setToast(r.message);
    if (r.ok) setTask("");
  };
  return (
    <div className="launch glow-field" onClick={(e) => e.stopPropagation()}>
      <div className="seg" role="radiogroup" aria-label="agent">
        {(["claude", "codex"] as const).map((a) => <button key={a} role="radio" aria-checked={agent === a} className={agent === a ? "on" : ""} onClick={() => setAgent(a)}>{a === "claude" ? "Claude" : "Codex"}</button>)}
      </div>
      <input ref={ref} value={task} maxLength={4000} placeholder={t("launchPlaceholder")} onMouseDown={grab} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void go(); }} onBlur={() => void window.island.invoke("island:keyboard", false)} />
      <button className="send-btn" disabled={!task.trim()} onClick={go} aria-label={t("start")} title={t("start")}><Icon name="send" size={17} /></button>
    </div>
  );
}

export function AgentsTab({ snap, now, setToast, detailId, setDetailId }: { snap: Snapshot; now: number; setToast(m: string): void; detailId: string | null; setDetailId(id: string | null): void }) {
  const t = useT();
  const [showEnded, setShowEnded] = useState(false);
  const visible = snap.sessions.filter((s) => !s.hidden);
  const live = visible.filter((s) => s.state !== "ended").sort((a, b) => ACTIVE_ORDER.indexOf(a.state) - ACTIVE_ORDER.indexOf(b.state) || b.startedAt - a.startedAt);
  const ended = visible.filter((s) => s.state === "ended").sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
  const detail = detailId ? snap.sessions.find((s) => s.id === detailId) : undefined;

  const focus = async (s: SessionView, e: React.MouseEvent) => {
    e.stopPropagation();
    const r = await window.island.invoke<{ ok: boolean; message: string }>("session:focus", s.id);
    if (r.message) setToast(r.message);
  };
  const hide = (s: SessionView, e: React.MouseEvent) => { e.stopPropagation(); void window.island.invoke("session:hide", s.id); };

  if (detail) return <Timeline s={detail} now={now} onFocus={(e) => focus(detail, e)} />;
  return (
    <>
      {snap.permissions.map((p) => {
        const owner = snap.sessions.find((x) => x.id === p.sessionId);
        return (
          <div key={p.id} className="perm-block">
            <div className="title">{owner?.displayName ?? "?"}: {p.tool}</div>
            <PermCard perm={p} />
          </div>
        );
      })}
      <UsageRings usage={snap.usage} now={now} />
      <LaunchBar setToast={setToast} />
      {live.length === 0 && <div className="empty">{t("noAgents")}<small>{t("noAgentsHint")}</small></div>}
      <ul className="rows">
        {live.map((s) => (
          <li key={s.id} className={`row agent-row ${s.state}`} onClick={() => setDetailId(s.id)}>
            <AgentAvatar state={s.state} label={t(s.state)} source={s.source} />
            <div className="grow">
              <div className="title"><span className="nm">{s.displayName}</span>{(s.source === "codex" || s.source === "unknown") && <span className="src">{SOURCE_LABEL[s.source]}</span>}</div>
              <div className="sub sens" title={actionText(s, now, t)}>{actionText(s, now, t)}</div>
            </div>
            <div className="meta"><span className="time">{elapsed(s, now)}</span>{s.context !== undefined && <span className={`ctx ${s.context >= 85 ? "hot" : ""}`} title={t("contextFull")}>{Math.round(s.context)}%</span>}</div>
            <div className="row-acts">
              <button className="icon-btn round hide-btn" onClick={(e) => hide(s, e)} aria-label={t("hide")} title={t("hide")}><HideIcon /></button>
              <button className="icon-btn round" onClick={(e) => focus(s, e)} aria-label={t("focus")} title={t("focus")}><FocusIcon size={15} /></button>
            </div>
          </li>
        ))}
      </ul>
      {ended.length > 0 && (
        <div className="history">
          <button className={`hist-toggle ${showEnded ? "open" : ""}`} onClick={() => setShowEnded((v) => !v)} aria-expanded={showEnded}><span>{t("history")}</span><span className="count">{ended.length}</span><Icon name="chev" size={13} /></button>
          {showEnded && (
            <>
              <button className="link right" onClick={() => window.island.invoke("history:clear")}>{t("clearHistory")}</button>
              <ul className="rows">
                {ended.map((s) => (
                  <li key={s.id} className="row agent-row ended" onClick={() => setDetailId(s.id)}>
                    <AgentAvatar state="ended" label={t("ended")} source={s.source} />
                    <div className="grow"><div className="title"><span className="nm">{s.displayName}</span>{(s.source === "codex" || s.source === "unknown") && <span className="src">{SOURCE_LABEL[s.source]}</span>}</div><div className="sub sens">{s.taskTitle ?? s.title ?? "—"}</div></div>
                    <span className="time">{elapsed(s, now)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </>
  );
}

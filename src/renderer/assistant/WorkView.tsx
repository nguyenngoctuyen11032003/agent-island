import { useEffect, useRef, useState } from "react";
import type { AgentAvailability, AgentItem, AgentLevel, AgentRunView } from "../../core/agent-mode";
import { Icon } from "../icons";
import { copyText } from "./copy";
import { fmtW, useWt, type Wt } from "./work-i18n";
import { errorKey, formatElapsed, isActiveState, isEndedState, logText, noteKey, providerLine, spokenSummary, startFailKey, stateKey } from "./work-model";
import { useWork, workApi } from "./work-hooks";

// Bản nháp sống qua việc đóng khung / thu island (trạng thái cục bộ mất khi gỡ).
let taskDraft = "";
let followDraft = "";

/**
 * Khung "Chế độ làm việc" trong Trợ lý (h-agent): ô giao việc, luồng tiến độ trực tiếp, thẻ duyệt quyền, nút Dừng, tóm tắt.
 * Chỉ được dựng khi chế độ đã bật VÀ có Claude/Codex dùng được (AssistantView ẩn nút vào nếu không): không nút giả.
 * Mọi chuỗi từ model/công cụ đã được làm sạch ở main (cleanAgentText); ở đây chỉ hiển thị dạng văn bản (không HTML).
 */
export function WorkView({ onBack, speak, voicePermId }: { onBack(): void; speak?(text: string): void; voicePermId?: number }) {
  const { t } = useWt();
  const { status, run, refresh, failed } = useWork();
  const [task, setTask] = useState(taskDraft);
  useEffect(() => { taskDraft = task; }, [task]);
  const starting = useRef(false);
  const [cwd, setCwd] = useState("");
  const [level, setLevel] = useState<AgentLevel>("ask");
  const [cu, setCu] = useState(false);
  const [api, setApi] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const seeded = useRef(false);

  useEffect(() => {
    if (!status || seeded.current) return;
    seeded.current = true;
    setCwd(status.settings.cwd);
    setLevel(status.settings.level);
  }, [status]);

  const av = status?.availability;
  const showRun = !!run && run.id !== dismissed;

  const pick = async () => {
    const d = await workApi.pickDir().catch(() => null);
    if (!d) return;
    setCwd(d);
    void window.island.invoke("settings:set", { features: { work: { cwd: d } } }).catch(() => undefined);
  };
  const start = async () => {
    if (starting.current) return;
    setErr(null);
    if (!task.trim()) return setErr(t("needTask"));
    if (!cwd) return setErr(t("needFolder"));
    starting.current = true;
    setBusy(true);
    try {
      const r = await workApi.start(task, { cwd, level, cu: cu && !!av?.cu.available, route: api && av?.apiReady ? "api" : "cli" });
      if (!r.ok) setErr(t(startFailKey(r.code)));
      else { taskDraft = ""; setTask(""); setApi(false); setDismissed(null); }
    } catch { setErr(t("startFail_generic")); }
    finally { starting.current = false; setBusy(false); void refresh(); }
  };

  return (
    <div className="wk">
      <div className="wk-head">
        <button type="button" className="ai-ib" onClick={onBack} aria-label={t("back")} title={t("back")}><Icon name="x" size={16} /></button>
        <h2 className="wk-title">{t("title")}</h2>
        {showRun && run && <StateBadge run={run} t={t} />}
        <span className="grow" />
        {showRun && run && isActiveState(run.state) && (
          <button type="button" className="wk-stop" onClick={() => void workApi.stop()} title={t("stopTip")}><Icon name="stop" size={14} /><span>{t("stop")}</span></button>
        )}
      </div>

      {showRun && run ? (
        <RunPanel run={run} t={t} speak={speak} voicePermId={voicePermId} onNew={() => { if (isActiveState(run.state)) void workApi.stop(); setErr(null); if (run.computer || run.chat) onBack(); else setDismissed(run.id); }} />
      ) : (
        <div className="wk-body">
          {failed && !status && <div className="wk-note warn" role="alert">{t("startFail_generic")}</div>}
          <p className="wk-intro">{t("intro")}</p>
          {av && !av.available ? <NoProvider t={t} av={av} /> : av && (
            <TaskForm t={t} av={av} task={task} setTask={setTask} cwd={cwd} pick={() => void pick()} level={level} setLevel={setLevel} cu={cu} setCu={setCu} api={api} setApi={setApi} busy={busy} err={err} start={() => void start()} />
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ biểu mẫu giao việc */

const LEVELS: ReadonlyArray<{ id: AgentLevel; name: "lvAsk" | "lvEdits" | "lvFull"; desc: "lvAskD" | "lvEditsD" | "lvFullD" }> = [
  { id: "ask", name: "lvAsk", desc: "lvAskD" }, { id: "edits", name: "lvEdits", desc: "lvEditsD" }, { id: "full", name: "lvFull", desc: "lvFullD" },
];

export function TaskForm(p: { t: Wt; av: AgentAvailability; task: string; setTask(v: string): void; cwd: string; pick(): void; level: AgentLevel; setLevel(l: AgentLevel): void; cu: boolean; setCu(v: boolean): void; api: boolean; setApi(v: boolean): void; busy: boolean; err: string | null; start(): void }) {
  const { t, av } = p;
  const pickLine = av.pick.provider ? providerLine({ provider: av.pick.provider, providerReason: av.pick.reason }) : null;
  const curDesc = LEVELS.find((l) => l.id === p.level)!.desc;
  return (
    <form className="wk-form" onSubmit={(e) => { e.preventDefault(); p.start(); }}>
      {pickLine && <div className="wk-prov"><Icon name="agent" size={14} /><span>{fmtW(t("provider"), { name: t(pickLine.name) })} <span className="wk-mut">({t(pickLine.reason)})</span></span></div>}
      <label className="wk-label" htmlFor="wk-task">{t("task")}</label>
      <textarea id="wk-task" className="wk-task" rows={3} value={p.task} onChange={(e) => p.setTask(e.target.value)} placeholder={t("taskPh")} maxLength={8000}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); p.start(); } }} />

      <div className="wk-label" id="wk-folder-l">{t("folder")}</div>
      <div className="wk-folder">
        <span className={`wk-path ${p.cwd ? "" : "wk-mut"}`} title={p.cwd || undefined} aria-labelledby="wk-folder-l">{p.cwd || t("folderNone")}</span>
        <button type="button" className="aix-mini" onClick={p.pick}>{p.cwd ? t("folderChange") : t("folderPick")}</button>
      </div>
      <div className="wk-hint">{t("folderHint")}</div>

      <div className="wk-label" id="wk-level-l">{t("level")}</div>
      <div className="wk-seg" role="radiogroup" aria-labelledby="wk-level-l">
        {LEVELS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={p.level === l.id} className={p.level === l.id ? "on" : ""} onClick={() => p.setLevel(l.id)}>{t(l.name)}</button>
        ))}
      </div>
      <div className="wk-hint" role="note">{t(curDesc)}</div>

      {av.cu.available && (
        <label className="wk-check">
          <input type="checkbox" checked={p.cu} onChange={(e) => p.setCu(e.target.checked)} />
          <span><span className="wk-check-t">{t("cu")}</span><span className="wk-hint">{av.cu.active ? t("cuLegacy") : t("cuD")}</span></span>
        </label>
      )}
      {av.apiReady && p.cu && (
        <label className="wk-check wk-warn">
          <input type="checkbox" checked={p.api} onChange={(e) => p.setApi(e.target.checked)} />
          <span><span className="wk-check-t">{t("api")}</span><span className="wk-hint">{t("apiD")}</span></span>
        </label>
      )}

      {p.err && <div className="wk-note warn" role="alert">{p.err}</div>}
      <div className="wk-row">
        <button type="submit" className="aix-mini pri wk-go" disabled={p.busy}><Icon name="play" size={14} /><span>{p.busy ? t("starting") : t("start")}</span></button>
      </div>
    </form>
  );
}

export function NoProvider({ t, av }: { t: Wt; av: AgentAvailability }) {
  return (
    <div className="wk-note warn" role="status">
      <strong>{t("noProvider")}</strong>
      <span>{t("noProviderD")}</span>
      {!av.claude?.installed || av.claude.loggedIn === false ? <code className="wk-code">{t("installClaude")}</code> : null}
      {!av.codex?.installed || av.codex.loggedIn === false ? <code className="wk-code">{t("installCodex")}</code> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ phiên đang chạy / đã xong */

function StateBadge({ run, t }: { run: AgentRunView; t: Wt }) {
  return <span className={`wk-state wk-st-${run.state}`} role="status">{t(stateKey(run.state))}</span>;
}

function Meter({ run, t }: { run: AgentRunView; t: Wt }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!isActiveState(run.state)) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [run.state]);
  const elapsed = isActiveState(run.state) ? Math.max(run.usage.elapsedMs, now - run.startedAt) : run.usage.elapsedMs;
  const { name, reason } = providerLine(run);
  const u = run.usage;
  const parts = [fmtW(t("uSteps"), { n: u.steps }), ...(run.cu || u.screenshots ? [fmtW(t("uShots"), { n: u.screenshots })] : []), formatElapsed(elapsed), ...(u.tokens ? [fmtW(t("uTokens"), { n: u.tokens.toLocaleString() })] : []), ...(u.costUsd !== undefined && run.provider === "api" ? [fmtW(t("uCost"), { c: u.costUsd.toFixed(2) })] : [])];
  return (
    <div className="wk-meter" title={fmtW(t(run.cu ? "limitsTipCu" : "limitsTip"), { steps: run.limits.maxSteps, shots: run.limits.maxScreenshots, min: run.limits.maxMinutes })}>
      <span className="wk-chip">{t(name)} <span className="wk-mut">· {t(reason)}</span></span>
      <span className="wk-chip">{t(run.level === "ask" ? "lvAsk" : run.level === "edits" ? "lvEdits" : "lvFull")}</span>
      <span className="wk-usage">{parts.join(" · ")}</span>
    </div>
  );
}

export function RunPanel({ run, t, speak, onNew, voicePermId }: { run: AgentRunView; t: Wt; speak?(s: string): void; onNew(): void; /** Thẻ quyền đang trả lời được bằng giọng nói. */ voicePermId?: number }) {
  const [follow, setFollow] = useState(followDraft);
  useEffect(() => { followDraft = follow; }, [follow]);
  const sending = useRef(false);
  // Chỉ xóa ô khi main nhận; thất bại thì chữ còn nguyên.
  const sendFollow = async () => {
    const sent = follow;
    if (!sent.trim() || sending.current) return;
    sending.current = true;
    try { if ((await workApi.send(sent)).ok) { followDraft = ""; setFollow((cur) => (cur === sent ? "" : cur)); } }
    catch { /* giữ chữ để gửi lại */ }
    finally { sending.current = false; }
  };
  const [copied, setCopied] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => { const el = body.current; if (stick.current && el) el.scrollTop = el.scrollHeight; }, [run.items.length, run.items.at(-1)?.k === "text" ? (run.items.at(-1) as { text: string }).text.length : 0]);
  const ended = isEndedState(run.state);
  return (
    <>
      <Meter run={run} t={t} />
      <div className="wk-body" ref={body} role="log" aria-live="off" tabIndex={0} aria-label={t("title")}
        onScroll={() => { const el = body.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
        {run.items.map((it) => <Item key={it.id} it={it} t={t} voice={it.k === "perm" && it.permId === voicePermId} />)}
        {run.error && <ErrorBox run={run} t={t} />}
        {(ended || run.state === "followup") && run.summary && (
          <div className="wk-sum" role="status">
            <div className="wk-sum-h">{t("summary")}</div>
            <div className="wk-sum-b">{run.summary}</div>
            {speak && <div className="wk-row"><button type="button" className="aix-mini" onClick={() => speak(spokenSummary(run))}>{t("speak")}</button></div>}
          </div>
        )}
      </div>
      {run.state === "followup" && (
        <form className="wk-follow" onSubmit={(e) => { e.preventDefault(); void sendFollow(); }}>
          <input value={follow} onChange={(e) => setFollow(e.target.value)} placeholder={t("followup")} aria-label={t("followup")} maxLength={8000}
            onKeyDown={(e) => { if (e.nativeEvent.isComposing) e.stopPropagation(); }} />
          <button type="submit" className="aix-mini pri" disabled={!follow.trim()}><Icon name="send" size={14} /><span>{t("followupSend")}</span></button>
        </form>
      )}
      {run.state === "done" && run.provider === "codex" && <div className="wk-hint wk-pad">{t("codexNoFollow")}</div>}
      {(ended || run.state === "followup") && (
        <div className="wk-row wk-actions">
          <button type="button" className="aix-mini" onClick={() => { void copyText(logText(run)).then((ok) => { if (!ok) return; setCopied(true); setTimeout(() => setCopied(false), 1800); }); }}>{copied ? t("copied") : t("copyLog")}</button>
          <button type="button" className="aix-mini pri" onClick={onNew}>{t("newTask")}</button>
        </div>
      )}
    </>
  );
}

function Item({ it, t, voice }: { it: AgentItem; t: Wt; voice?: boolean }) {
  switch (it.k) {
    case "user": return <div className="wk-msg wk-user"><div className="wk-who">{t("you")}</div><div className="wk-txt">{it.text}</div></div>;
    case "text": return <div className="wk-msg"><div className="wk-who">{t("assistant")}</div><div className="wk-txt">{it.text}</div></div>;
    case "note": { const k = noteKey(it.code); return <div className="wk-note" role="status">{k ? t(k) : it.text}</div>; }
    case "tool":
      return (
        <div className={`wk-tool wk-t-${it.status}`}>
          <div className="wk-tool-h"><Icon name={it.thumb ? "camera" : "tools"} size={14} /><span className="wk-tool-n">{it.tool}</span><span className="wk-tool-s">{it.summary}</span>
            <span className="wk-tool-st">{t(it.status === "run" ? "toolRun" : it.status === "ok" ? "toolOk" : it.status === "denied" ? "toolDenied" : "toolErr")}</span></div>
          {it.result && it.status !== "run" && <div className="wk-tool-r">{it.result}</div>}
          {it.thumb && <img className="wk-shot" src={it.thumb} alt={t("shot")} loading="lazy" />}
        </div>
      );
    case "perm": return <PermCard it={it} t={t} voice={voice} />;
  }
}

export function PermCard({ it, t, voice }: { it: Extract<AgentItem, { k: "perm" }>; t: Wt; voice?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  const pending = it.state === "pending";
  useEffect(() => { if (!pending) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [pending]);
  const left = it.expiresAt ? Math.max(0, Math.ceil((it.expiresAt - now) / 1000)) : null;
  const decide = (d: "allow" | "deny") => { void workApi.decide(it.permId, d); };
  return (
    <div className={`wk-perm ${it.danger ? "wk-danger" : ""} wk-p-${it.state}`} role={pending ? "alertdialog" : "group"} aria-label={t("permAsk")}>
      <div className="wk-perm-h"><Icon name={it.danger ? "warn" : "shield"} size={14} /><strong>{it.danger ? t("permDanger") : t("permAsk")}</strong><span className="wk-mut">{it.tool}</span></div>
      <div className="wk-perm-c">{it.summary}</div>
      {pending && it.permId > 0 ? (
        <>
          <div className="wk-row">
            <button type="button" className="aix-mini pri" onClick={() => decide("allow")}>{t("permAllow")}</button>
            <button type="button" className="aix-mini" onClick={() => decide("deny")}>{t("permDeny")}</button>
            {left !== null && <span className="wk-mut">{fmtW(t("permLeft"), { s: left })}</span>}
          </div>
          {it.danger ? <div className="wk-hint">{t("permVoiceNo")}</div> : voice && <div className="wk-hint">{t("permVoiceSay")}</div>}
        </>
      ) : (
        <div className="wk-mut">{t(it.state === "allowed" ? "permAllowed" : it.state === "auto" ? "permAuto" : it.state === "expired" ? "permExpired" : "permDenied")}</div>
      )}
    </div>
  );
}

function ErrorBox({ run, t }: { run: AgentRunView; t: Wt }) {
  const e = run.error!;
  return (
    <div className="wk-note warn" role="alert">
      <strong>{t(errorKey(e.code))}</strong>
      <span>{e.message}</span>
      {e.hint && <><span>{t("errRun")}</span><code className="wk-code">{e.hint}</code></>}
    </div>
  );
}

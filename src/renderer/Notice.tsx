import { useEffect, useRef, useState } from "react";
import type { Activity } from "../core/activity";
import type { PermissionView, SessionView } from "../core/types";
import { actionText, elapsed, SOURCE_LABEL } from "./format";
import { Countdown } from "./Chips";
import { useT, type Key } from "./i18n";
import { Icon, StateIcon } from "./icons";
import { api } from "./ipc-ns";

const HOLD_MS = 900;

/** Giữ nút để cho phép lệnh nguy hiểm: không bao giờ cho phép vì lỡ tay. */
function HoldButton({ label, onDone }: { label: string; onDone(): void }) {
  const [holding, setHolding] = useState(false);
  const t = useRef<number | undefined>(undefined);
  const stop = () => { clearTimeout(t.current); setHolding(false); };
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <button className={`btn danger ${holding ? "holding" : ""}`} style={{ ["--hold" as string]: `${HOLD_MS}ms` }}
      onPointerDown={(e) => { e.stopPropagation(); setHolding(true); t.current = window.setTimeout(() => { setHolding(false); onDone(); }, HOLD_MS); }}
      onPointerUp={stop} onPointerLeave={stop} onClick={(e) => e.stopPropagation()}>
      <span className="hold-fill" /><span className="hold-label">{label}</span>
    </button>
  );
}

type Pick = number[] | string;

/** Diff gọn kiểu editor: dòng xóa đỏ, dòng thêm xanh. */
function DiffView({ perm }: { perm: PermissionView }) {
  if (!perm.diff) return null;
  return (
    <pre className="diff sens">
      {perm.diff.map((l, i) => <div key={i} className={`dl ${l.kind === "+" ? "add" : l.kind === "-" ? "del" : "ctx"}`}>{l.kind} {l.text}</div>)}
    </pre>
  );
}

/** Trả lời AskUserQuestion bằng cách chọn lựa chọn hoặc gõ câu trả lời khác. */
function QuestionForm({ perm, onSubmit, onDeny }: { perm: PermissionView; onSubmit(p: Pick[]): void; onDeny(): void }) {
  const t = useT();
  const qs = perm.questions ?? [];
  const [sel, setSel] = useState<number[][]>(() => qs.map(() => []));
  const [typed, setTyped] = useState<string[]>(() => qs.map(() => ""));
  const toggle = (qi: number, oi: number) => setSel((cur) => cur.map((s, i) => {
    if (i !== qi) return s;
    if (!qs[qi]!.multiSelect) return [oi];
    return s.includes(oi) ? s.filter((x) => x !== oi) : [...s, oi];
  }));
  const picks: (Pick | null)[] = qs.map((_, i) => (typed[i]!.trim() ? typed[i]! : sel[i]!.length ? [...sel[i]!].sort((a, b) => a - b) : null));
  const ready = picks.every((p) => p !== null);
  return (
    <div className="qform" onClick={(e) => e.stopPropagation()}>
      {qs.map((q, qi) => (
        <div key={qi} className="q">
          {q.header && <span className="qh">{q.header}</span>}
          <div className="qt sens">{q.question}</div>
          <div className="qopts">
            {q.options.map((o, oi) => (
              <button key={oi} className={`qopt ${sel[qi]!.includes(oi) && !typed[qi] ? "on" : ""}`} title={o.description}
                onClick={() => { setTyped((c) => c.map((x, i) => (i === qi ? "" : x))); toggle(qi, oi); }}>{o.label}</button>
            ))}
          </div>
          <input className="qtype" placeholder={t("otherAnswer")} value={typed[qi]} maxLength={2000}
            onChange={(e) => setTyped((c) => c.map((x, i) => (i === qi ? e.target.value : x)))}
            onMouseDown={(e) => { const el = e.currentTarget; void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => el.focus(), 40)); }} onBlur={() => void window.island.invoke("island:keyboard", false)} />
        </div>
      ))}
      <div className="actions">
        <button className="btn allow" disabled={!ready} onClick={() => onSubmit(picks as Pick[])}>{t("answer")}</button>
        <button className="btn deny" onClick={onDeny}>{t("dontAnswer")}</button>
      </div>
    </div>
  );
}

/** Lệnh/thay đổi/kế hoạch/câu hỏi đang xin quyền và các nút trả lời. */
export function PermCard({ perm }: { perm: PermissionView }) {
  const t = useT();
  // Chỉ gửi một lần: bấm đúp không gửi hai quyết định.
  const [sent, setSent] = useState(false);
  const send = (d: "allow" | "deny" | "terminal", opts?: { picked?: Pick[]; always?: boolean }) => (e?: React.MouseEvent) => { e?.stopPropagation(); if (sent) return; setSent(true); void window.island.invoke("perm:decide", perm.id, d, opts).finally(() => setTimeout(() => setSent(false), 1500)); };
  const isPlan = perm.tool === "ExitPlanMode";
  if (perm.questions) return <div className="perm"><QuestionForm perm={perm} onSubmit={(picked) => send("allow", { picked })()} onDeny={send("deny")} /></div>;
  return (
    <div className="perm">
      {perm.diff ? (
        <>
          <div className="diff-head sens">
            <span className="grow" title={perm.detail}>{perm.target}</span>
            {perm.added !== undefined && <span className="plus">+{perm.added}</span>}
            {perm.removed !== undefined && perm.removed > 0 && <span className="minus">−{perm.removed}</span>}
          </div>
          <DiffView perm={perm} />
        </>
      ) : (
        <pre className={`cmd sens ${perm.danger ? "danger" : ""} ${isPlan ? "plan" : ""}`}>{perm.danger ? `⚠ ${t("dangerous")}\n` : ""}{isPlan ? `${t("plan")}\n` : ""}{perm.detail}{perm.truncated ? " …" : ""}</pre>
      )}
      <div className="actions">
        {perm.truncated ? <span className="trunc-note">{t("truncatedCmd")}</span>
          : perm.danger ? <HoldButton label={t("holdAllow")} onDone={send("allow")} /> : <button className="btn allow" onClick={send("allow")}>{isPlan ? t("approvePlan") : t("allow")}</button>}
        {perm.always && !perm.danger && !perm.truncated && <button className="btn" title={t("alwaysHint")} onClick={send("allow", { always: true })}>{t("always")}</button>}
        <button className="btn deny" onClick={send("deny")}>{t("deny")}</button>
        <button className="btn" onClick={send("terminal")}>{t("toTerminal")}</button>
        {perm.link && <button className="btn" title={perm.link} onClick={(e) => { e.stopPropagation(); void window.island.invoke("open:link", perm.link); }}>{t("open")}</button>}
      </div>
    </div>
  );
}

export function AgentNotice({ session, now, perms, onOpen }: { session: SessionView; now: number; perms: PermissionView[]; onOpen(): void }) {
  const t = useT();
  const perm = perms[0];
  return (
    <div className={`notice ${session.state === "waiting" ? "waiting" : "done"}`} onClick={onOpen}>
      <div className="notice-row">
        <StateIcon state={session.state} size={18} />
        <div className="grow">
          <div className="title">{session.displayName} <span className="src">{SOURCE_LABEL[session.source]}</span></div>
          <div className="sub">{perm ? `${perm.tool}: ${perm.target}` : actionText(session, now, t)}</div>
        </div>
        <span className="time">{elapsed(session, now)}</span>
      </div>
      {perm && <PermCard perm={perm} />}
    </div>
  );
}

/** Thông báo có mã OTP (module "notifications"): nút "Chép mã" ngay trên island; mã chép ở main, không qua renderer. */
function CopyCode({ a }: { a: Activity }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const d = a.moduleId === "notifications" ? (a.data as { id?: unknown; hasCode?: unknown } | undefined) : undefined;
  if (!d || d.hasCode !== true || typeof d.id !== "string") return null;
  const id = d.id;
  return (
    <button className="btn small primary" onClick={(e) => { e.stopPropagation(); void api("notif")["copy-code"](id).then(setDone); }}>
      <Icon name={done ? "tick" : "clip"} size={12} />{t("notifications.copyCode" as Key)}
    </button>
  );
}

/** Thông báo chung cho mọi module (cảnh báo hệ thống, hết giờ...). */
export function GenericNotice({ a, now, onOpen }: { a: Activity; now: number; onOpen(): void }) {
  return (
    <div className="notice" onClick={onOpen}>
      <div className="notice-row">
        <span className={`gicon ${a.summary.tone ?? ""}`}><Icon name={a.summary.icon} size={18} /></span>
        <div className="grow">
          <div className="title">{a.summary.text}</div>
          {a.summary.sub && <div className="sub">{a.summary.sub}</div>}
        </div>
        {a.summary.countdownTo && <span className="time"><Countdown to={a.summary.countdownTo} now={now} /></span>}
        <CopyCode a={a} />
      </div>
    </div>
  );
}

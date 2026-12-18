import { useEffect, useRef, useState } from "react";
import type { Activity } from "../core/activity";
import type { PermissionView, SessionView } from "../core/types";
import { actionText, elapsed, SOURCE_LABEL } from "./format";
import { Countdown } from "./Chips";
import { useT, type Key } from "./i18n";
import { Icon, StateIcon } from "./icons";
import { api } from "./ipc-ns";
import type { AlwaysChoice } from "../core/agent-types";
import { decideVia, windowActions, type Invoke } from "./permq/actions";
import { useTq } from "./permq/i18n";
import { canAlways, isPermExpired, type DecideOpts, type OnDecide } from "./permq/model";
import { AlwaysPicker, DangerReasons, GoneNote, PermMeta } from "./permq/PermParts";
import { PermQueue, Countdown as PermCountdown } from "./permq/PermQueue";
import { isRealKey } from "./i18n/ime";

const HOLD_MS = 900;

/**
 * Giữ nút để cho phép lệnh nguy hiểm: không bao giờ cho phép vì lỡ tay. Giữ chuột/ngón tay HOẶC giữ phím Space/Enter (bàn phím);
 * nhả sớm thì hủy.
 */
function HoldButton({ label, hint, onDone, disabled }: { label: string; hint: string; onDone(): void; disabled?: boolean }) {
  const [holding, setHolding] = useState(false);
  const t = useRef<number | undefined>(undefined);
  const stop = () => { clearTimeout(t.current); setHolding(false); };
  const start = () => { if (disabled) return; clearTimeout(t.current); setHolding(true); t.current = window.setTimeout(() => { setHolding(false); onDone(); }, HOLD_MS); };
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <button className={`btn danger ${holding ? "holding" : ""}`} style={{ ["--hold" as string]: `${HOLD_MS}ms` }} title={hint} aria-label={`${label}. ${hint}`} disabled={disabled}
      onPointerDown={(e) => { e.stopPropagation(); start(); }}
      onPointerUp={stop} onPointerLeave={stop} onBlur={stop} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if ((e.key === " " || isRealKey(e)) && !e.repeat) { e.preventDefault(); e.stopPropagation(); start(); } }}
      onKeyUp={(e) => { if (e.key === " " || isRealKey(e)) { e.preventDefault(); stop(); } }}>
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
function QuestionForm({ perm, onSubmit, onDeny, disabled }: { perm: PermissionView; onSubmit(p: Pick[]): void; onDeny(): void; disabled?: boolean }) {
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
          <input className="qtype" placeholder={t("otherAnswer")} aria-label={t("otherAnswer")} value={typed[qi]} maxLength={2000}
            onChange={(e) => setTyped((c) => c.map((x, i) => (i === qi ? e.target.value : x)))}
            onMouseDown={(e) => { const el = e.currentTarget; void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => el.focus(), 40)); }} onBlur={() => void window.island.invoke("island:keyboard", false)} />
        </div>
      ))}
      <div className="actions">
        <button className="btn allow" disabled={!ready || disabled} onClick={() => onSubmit(picks as Pick[])}>{t("answer")}</button>
        <button className="btn deny" disabled={disabled} onClick={onDeny}>{t("dontAnswer")}</button>
      </div>
    </div>
  );
}

const windowInvoke: Invoke = (c, ...a) => window.island.invoke(c, ...a);

export interface PermCardProps {
  perm: PermissionView;
  /** Mặc định của bộ chọn "Luôn cho phép" (phạm vi + hạn). */
  defaults?: Partial<AlwaysChoice>;
  /** Đồng hồ hiện tại (ms): có thì quá hạn sẽ vô hiệu nút Cho phép/Từ chối. */
  now?: number;
  /** Thay cho `window.island.invoke("perm:decide")`: hàng đợi và test truyền vào. Trả `false` = yêu cầu đã không còn. */
  onDecide?: OnDecide;
}

/** Lệnh/thay đổi/kế hoạch/câu hỏi đang xin quyền và các nút trả lời. */
export function PermCard({ perm, defaults, onDecide, now }: PermCardProps) {
  const t = useT();
  const { t: tq } = useTq();
  // Chỉ gửi một lần: bấm đúp không gửi hai quyết định.
  const [sent, setSent] = useState(false);
  // "gone" = decide trả false (đã trả lời ở terminal/điện thoại hoặc hết hạn): khóa thẻ và nói rõ; "fail" = lỗi gửi, cho thử lại.
  const [note, setNote] = useState<null | "gone" | "fail">(null);
  const run: OnDecide = onDecide ?? decideVia(windowInvoke);
  const decide = (d: "allow" | "deny" | "terminal", opts?: DecideOpts) => {
    if (sent || note === "gone") return;
    setSent(true); setNote(null);
    let gone = false;
    void Promise.resolve().then(() => run(perm.id, d, opts))
      .then((r) => { if (r === false) { gone = true; setNote("gone"); } })
      .catch(() => setNote("fail"))
      .finally(() => { if (!gone) setTimeout(() => setSent(false), 1500); });
  };
  const send = (d: "allow" | "deny" | "terminal", opts?: DecideOpts) => (e?: React.MouseEvent) => { e?.stopPropagation(); decide(d, opts); };
  const isPlan = perm.tool === "ExitPlanMode";
  const expired = now !== undefined && isPermExpired(perm, now);
  const locked = (sent && note === "gone") || expired;
  if (perm.questions) return <div className="perm"><PermMeta perm={perm} />{note && <GoneNote t={tq} kind={note} />}<QuestionForm perm={perm} onSubmit={(picked) => decide("allow", { picked })} onDeny={send("deny")} disabled={locked} /></div>;
  return (
    <div className="perm">
      <PermMeta perm={perm} />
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
        <pre className={`cmd sens ${perm.danger ? "danger" : ""} ${isPlan ? "plan" : ""}`}>{isPlan ? `${t("plan")}\n` : ""}{perm.detail}{perm.truncated ? " …" : ""}</pre>
      )}
      {perm.danger && <DangerReasons perm={perm} />}
      {note && <GoneNote t={tq} kind={note} />}
      <div className="actions pq-actions">
        {perm.truncated ? <span className="trunc-note">{t("truncatedCmd")}</span>
          : perm.danger ? <HoldButton label={t("holdAllow")} hint={tq("holdHint")} onDone={send("allow")} disabled={locked} /> : <button className="btn allow" disabled={locked} onClick={send("allow")}>{isPlan ? t("approvePlan") : t("allow")}</button>}
        {canAlways(perm) && <AlwaysPicker tool={perm.tool} defaults={defaults} disabled={sent || expired} onConfirm={(alwaysChoice) => decide("allow", { alwaysChoice })} />}
        <button className="btn deny" disabled={locked} onClick={send("deny")}>{t("deny")}</button>
        <button className="btn" disabled={locked} onClick={send("terminal")}>{t("toTerminal")}</button>
        {perm.link && <button className="btn" title={perm.link} onClick={(e) => { e.stopPropagation(); void window.island.invoke("open:link", perm.link); }}>{t("open")}</button>}
      </div>
    </div>
  );
}

export function AgentNotice({ session, now, perms, onOpen, sessions, defaults }: { session: SessionView; now: number; perms: PermissionView[]; onOpen(): void; sessions?: SessionView[]; defaults?: Partial<AlwaysChoice> }) {
  const t = useT();
  const { t: tq } = useTq();
  const perm = perms[0];
  // Tiêu đề đi theo yêu cầu đầu hàng đợi (cũ nhất), cùng thẻ hàng đợi bên dưới; không phải phiên vừa có động tĩnh mới nhất.
  const head = (perm && sessions?.find((x) => x.id === perm.sessionId)) || session;
  return (
    <div className={`notice ${head.state === "waiting" ? "waiting" : "done"}`} onClick={onOpen}>
      <div className="notice-row">
        <StateIcon state={head.state} size={18} />
        <div className="grow">
          <div className="title">{head.displayName} <span className="src">{SOURCE_LABEL[head.source]}</span></div>
          <div className="sub">{perm ? `${perm.tool}: ${perm.target}` : actionText(head, now, t)}</div>
        </div>
        <span className="time">{elapsed(head, now)}</span>
      </div>
      {/* Từ 2 yêu cầu: hàng đợi có "1/3", điều hướng, duyệt hàng loạt có xác nhận; yêu cầu cũ nhất không bị chôn. */}
      {perms.length >= 2 ? <PermQueue perms={perms} sessions={sessions ?? [session]} defaults={defaults ?? {}} now={now} {...windowActions()} /> : perm && <><PermCard perm={perm} defaults={defaults} now={now} /><PermCountdown perm={perm} now={now} t={tq} /></>}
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

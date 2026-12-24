import { focusSession } from "./agents/focus";
import { AppIconImg, AppIconSlot, AppIconWait } from "./AppIcon";
import { useAgentIcon } from "./appIcons";
import { useArrival } from "./arrival";
import { useEffect, useRef, useState } from "react";
import type { Activity } from "../core/activity";
import type { PermissionView, SessionView } from "../core/types";
import { actionText, elapsed, SOURCE_LABEL } from "./format";
import { Countdown } from "./Chips";
import { useT, type Key } from "./i18n";
import { Icon, StateIcon } from "./icons";
import { api } from "./ipc-ns";
import type { AckPayload, AlwaysChoice } from "../core/agent-types";
import { ackKey } from "../core/notify-class";
import { agentxApi } from "./agents/client";
import { useAgentx } from "./agents/hooks";
import { useTe } from "./agents/i18n";
import { useSessionDetail } from "./agents/session-detail";
import { TurnSummaryLineView } from "./agents/TurnSummaryLine";
import { decideVia, windowActions, type Invoke } from "./permq/actions";
import { armWait, lockPerms, noticeSettled, noticeSubject, permArmed } from "./permq/arm";
import { useHeld, useHover } from "./hold";
import { isBackgroundSession } from "../core/agent-identity";
import { useTq } from "./permq/i18n";
import { canAlways, isPermExpired, type DecideOpts, type OnDecide } from "./permq/model";
import { AlwaysPicker, DangerReasons, GoneNote, PermMeta } from "./permq/PermParts";
import { PermQueue, useQueueLatch, Countdown as PermCountdown } from "./permq/PermQueue";
import { ScrollBox } from "./permq/ScrollBox";
import { isRealKey } from "./i18n/ime";

const HOLD_MS = 900;

/**
 * Giữ nút để cho phép lệnh nguy hiểm: không bao giờ cho phép vì lỡ tay. Giữ chuột/ngón tay HOẶC giữ phím Space/Enter (bàn phím);
 * nhả sớm thì hủy.
 */
function HoldButton({ label, hint, onDone, disabled, canStart }: { label: string; hint: string; onDone(): void; disabled?: boolean; /** false = chưa nhận thao tác (thẻ vừa hiện/vừa trượt tới). */ canStart?(): boolean }) {
  const [holding, setHolding] = useState(false);
  const t = useRef<number | undefined>(undefined);
  const stop = () => { clearTimeout(t.current); setHolding(false); };
  const start = () => { if (disabled || canStart?.() === false) return; clearTimeout(t.current); setHolding(true); t.current = window.setTimeout(() => { setHolding(false); onDone(); }, HOLD_MS); };
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <button className={`btn danger ${holding ? "holding" : ""}`} style={{ ["--hold" as string]: `${HOLD_MS}ms` }} title={hint} aria-label={`${label}. ${hint}`} disabled={disabled}
      onPointerDown={(e) => { e.stopPropagation(); if (e.button === 0) start(); }}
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
  const { t: tq } = useTq();
  if (!perm.diff) return null;
  return (
    <ScrollBox className="diff sens" label={perm.target} moreLabel={tq("moreBelow")}>
      {perm.diff.map((l, i) => <div key={i} className={`dl ${l.kind === "+" ? "add" : l.kind === "-" ? "del" : "ctx"}`}>{l.kind} {l.text}</div>)}
    </ScrollBox>
  );
}

/** Trả lời AskUserQuestion bằng cách chọn lựa chọn hoặc gõ câu trả lời khác. */
function QuestionForm({ perm, onSubmit, onDeny, disabled, arming = "" }: { perm: PermissionView; onSubmit(p: Pick[]): void; onDeny(e?: React.MouseEvent): void; disabled?: boolean; arming?: string }) {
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
              <button key={oi} className={`qopt ${sel[qi]!.includes(oi) && !typed[qi] ? "on" : ""}`} title={o.description} aria-pressed={sel[qi]!.includes(oi) && !typed[qi]}
                onClick={() => { setTyped((c) => c.map((x, i) => (i === qi ? "" : x))); toggle(qi, oi); }}>{o.label}</button>
            ))}
          </div>
          <input className="qtype" placeholder={t("otherAnswer")} aria-label={t("otherAnswer")} value={typed[qi]} maxLength={2000}
            onChange={(e) => setTyped((c) => c.map((x, i) => (i === qi ? e.target.value : x)))}
            onMouseDown={(e) => { const el = e.currentTarget; void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => el.focus(), 40)); }} onBlur={() => void window.island.invoke("island:keyboard", false)} />
        </div>
      ))}
      <div className={`actions pq-armable${arming}`}>
        <button className="btn allow" disabled={!ready || disabled} onClick={(e) => { if (e.detail <= 1) onSubmit(picks as Pick[]); }}>{t("answer")}</button>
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
  // AG-02/MOT-5: yêu cầu vừa hiện hoặc thẻ vừa trượt tới chỗ con trỏ thì chưa nhận bấm (nút mờ đi trong chốc lát, không đổi bố cục).
  const wait = armWait(perm.id);
  const [, rearm] = useState(0);
  useEffect(() => { if (wait <= 0) return; const tm = setTimeout(() => rearm((n) => n + 1), wait); return () => clearTimeout(tm); });
  const arming = wait > 0 ? " pq-arming" : "";
  const decide = (d: "allow" | "deny" | "terminal", opts?: DecideOpts) => {
    if (sent || note === "gone" || !permArmed(perm.id)) return;
    lockPerms();
    setSent(true); setNote(null);
    let gone = false;
    void Promise.resolve().then(() => run(perm.id, d, opts))
      .then((r) => { if (r === false) { gone = true; setNote("gone"); } })
      .catch(() => setNote("fail"))
      .finally(() => { if (!gone) setTimeout(() => setSent(false), 1500); });
  };
  // detail > 1 = cú thứ hai của bấm đúp: không bao giờ là một quyết định mới.
  const send = (d: "allow" | "deny" | "terminal", opts?: DecideOpts) => (e?: React.MouseEvent) => { e?.stopPropagation(); if ((e?.detail ?? 0) > 1) return; decide(d, opts); };
  const isPlan = perm.tool === "ExitPlanMode";
  const expired = now !== undefined && isPermExpired(perm, now);
  const locked = sent || note === "gone" || expired;
  if (perm.questions) return <div className="perm"><PermMeta perm={perm} />{note && <GoneNote t={tq} kind={note} />}<QuestionForm perm={perm} onSubmit={(picked) => decide("allow", { picked })} onDeny={send("deny")} disabled={locked} arming={arming} /></div>;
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
        <ScrollBox className={`cmd sens ${perm.danger ? "danger" : ""} ${isPlan ? "plan" : ""}`} label={`${perm.tool}: ${perm.target}`} moreLabel={tq("moreBelow")}>{isPlan ? `${t("plan")}\n` : ""}{perm.detail}{perm.truncated ? " …" : ""}</ScrollBox>
      )}
      {perm.danger && <DangerReasons perm={perm} />}
      {note && <GoneNote t={tq} kind={note} />}
      <div className={`actions pq-actions pq-armable${arming}`}>
        {perm.truncated ? <span className="trunc-note">{t("truncatedCmd")}</span>
          : perm.danger ? <HoldButton label={t("holdAllow")} hint={tq("holdHint")} onDone={send("allow")} disabled={locked} canStart={() => permArmed(perm.id)} /> : <button className="btn allow" disabled={locked} onClick={send("allow")}>{isPlan ? t("approvePlan") : t("allow")}</button>}
        {canAlways(perm) && <AlwaysPicker tool={perm.tool} defaults={defaults} disabled={sent || expired} onConfirm={(alwaysChoice) => decide("allow", { alwaysChoice })} />}
        <button className="btn deny" disabled={locked} onClick={send("deny")}>{t("deny")}</button>
        <button className="btn" disabled={locked} onClick={send("terminal")}>{t("toTerminal")}</button>
        {perm.link && <button className="btn" title={perm.link} onClick={(e) => { e.stopPropagation(); void window.island.invoke("open:link", perm.link); }}>{t("open")}</button>}
      </div>
    </div>
  );
}

/** Gửi "đã đọc" cho main (hộp thư đánh dấu đã đọc, popup đóng). Lỗi/thiếu cầu → bỏ qua: nhấp vẫn mở island như cũ. */
export function sendAck(p: AckPayload): void {
  void Promise.resolve().then(() => agentxApi.ack(p)).catch(() => { /* không có cầu: bỏ qua */ });
}

/**
 * Nhấp một hoạt động trên viên thuốc/chip/bong bóng = đã đọc: agent → các phiên liên quan; module khác → chính hoạt động đó (chỉ loại thoáng qua mới bị ẩn).
 * Hoạt động chạy nền ("N agent đang chạy") không phải thông báo nên không đánh dấu gì.
 */
/** Thẻ gộp N phiên cùng xong/hỏi (core/notice-merge.ts): khóa `ask:multi` / `done:multi`, mang mọi khóa "đã xem" của nhóm. */
export const isMergedNotice = (a?: Activity): boolean => !!a && a.moduleId === "agents" && /^(ask|done):multi$/.test(a.key) && Array.isArray((a.data as { ackKeys?: unknown } | undefined)?.ackKeys);

/** Đánh dấu đã xem MỌI phiên trong thẻ gộp (khóa có dạng `loại:phiên:mốc`; khóa lạ bị bỏ qua, phía main cũng kiểm lại). */
function ackMerged(a: Activity): void {
  for (const k of ((a.data as { ackKeys?: unknown[] }).ackKeys ?? []).slice(0, 50)) {
    const m = typeof k === "string" ? /^(?:wait|ask|done):(.+):\d+$/.exec(k) : null;
    if (m) sendAck({ kind: "agent", sessionId: m[1]!, ackKey: k as string });
  }
}

export function ackActivity(a?: Activity): void {
  if (!a) return;
  const d = (a.data ?? {}) as { sessionId?: unknown; ackKey?: unknown; needs?: unknown; id?: unknown };
  if (isMergedNotice(a)) { ackMerged(a); return; }
  if (a.moduleId === "agents") {
    if (typeof d.sessionId === "string") sendAck({ kind: "agent", sessionId: d.sessionId, ...(typeof d.ackKey === "string" ? { ackKey: d.ackKey } : {}) });
    else if (Array.isArray(d.needs)) for (const n of d.needs.slice(0, 10)) { const sid = (n as { sessionId?: unknown } | null)?.sessionId; if (typeof sid === "string") sendAck({ kind: "agent", sessionId: sid }); }
    return;
  }
  if (a.persistent) return;
  sendAck({ kind: "activity", moduleId: a.moduleId, key: a.key, createdAt: a.createdAt, ...(typeof d.id === "string" ? { id: d.id } : {}) });
}

/** Khóa "đã xem" của thông báo phiên đang hiện (khớp snapshot.ts): chờ bạn / cần làm tiếp / xong. */
export function noticeAckKey(s: SessionView): string | undefined {
  if (s.state === "waiting") return ackKey("wait", s.id, s.waitingSince ?? s.lastEventAt);
  if (s.state === "done" && s.doneAt) return ackKey(s.followUp || s.failure ? "ask" : "done", s.id, s.doneAt);
  return undefined;
}

/** Agent đang hỏi ở terminal (không có thẻ để trả lời trên island) hoặc dừng để hỏi bạn làm tiếp: nút THẬT mở cửa sổ của phiên, không nút giả. */
function TerminalRow({ session, note }: { session: SessionView; note: string }) {
  const { t: tq } = useTq();
  const [fail, setFail] = useState(false);
  const [busy, setBusy] = useState(false);
  const open = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (e.detail > 1 || !noticeSettled()) return; // thẻ vừa đổi sang phiên khác dưới con trỏ
    setFail(false);
    sendAck({ kind: "agent", sessionId: session.id, ...(noticeAckKey(session) ? { ackKey: noticeAckKey(session)! } : {}) });
    setBusy(true);
    void focusSession(session.id).then((r) => { setBusy(false); if (!r.ok) setFail(true); });
  };
  return (
    <div className="pq-term">
      <span className="pq-term-note">{fail ? tq("focusFail") : note}</span>
      <button type="button" className="btn small" title={tq("openTerminalHint")} disabled={busy} aria-busy={busy} onClick={open}>{tq("openTerminal")}</button>
    </div>
  );
}

/** Rê chuột lên thông báo agent: việc đã giao, kết quả thật, số liệu và các bước cuối, ngay trong thẻ. Nhấp thẻ mở đúng phiên. */
function AgentDetail({ session }: { session: SessionView }) {
  const { t: tq } = useTq();
  const { te } = useTe();
  const ax = useAgentx();
  const s = useSessionDetail(session) ?? session;
  const sum = s.state === "done" ? ax.state.summaries.find((x) => x.sessionId === s.id) : undefined;
  const task = s.taskTitle ?? s.title;
  const result = s.followUp?.excerpt ?? s.failure?.message ?? (s.state === "waiting" ? s.waitingMessage : undefined) ?? sum?.line;
  const steps = s.timeline.filter((i) => i.label && i.kind !== "prompt" && i.kind !== "stop").slice(-3);
  return (
    <div className="nd">
      {task && <div className="nd-task"><span className="nd-k">{tq("ndTask")}</span><span className="nd-text sens">{task}</span></div>}
      {result && <div className="nd-result sens">{result}</div>}
      {sum && <TurnSummaryLineView summary={{ ...sum, line: undefined }} te={te} />}
      {steps.length > 0 && <ul className="nd-steps" aria-label={tq("ndSteps")}>{steps.map((i) => <li key={i.id} className={i.ok === false ? "fail" : ""}><span className="nd-dot" /><span className="nd-step sens">{i.label}</span></li>)}</ul>}
    </div>
  );
}

/** Enter/Space trên CHÍNH thẻ thông báo = bấm vào thẻ; phím trong nút con giữ nguyên tác dụng của nút. */
const openByKey = (run: () => void) => (e: React.KeyboardEvent) => {
  if (e.target !== e.currentTarget || (e.key !== " " && !isRealKey(e))) return;
  e.preventDefault(); run();
};

export function AgentNotice({ session, now, perms: live, onOpen, onOpenList, sessions, defaults, detail }: { /** Chuột đang trên thông báo: hiện chi tiết tại chỗ. */ detail?: boolean; session: SessionView; now: number; perms: PermissionView[]; /** Mở ĐÚNG phiên đang hiện trên thẻ (AG-01). */ onOpen(sessionId: string): void; /** Mở danh sách agent (chip "+N"). */ onOpenList?(): void; sessions?: SessionView[]; defaults?: Partial<AlwaysChoice> }) {
  const t = useT();
  const { t: tq } = useTq();
  // Đang trỏ vào thẻ thì hàng đợi không lớn thêm dưới con trỏ (yêu cầu sau hiện ở "+N"); yêu cầu ĐẦU TIÊN vẫn hiện ngay.
  const [over, hover] = useHover();
  const perms = useHeld(live, false, over) as PermissionView[];
  const perm = perms[0];
  const queued = useQueueLatch(perms.length);
  // Tiêu đề đi theo yêu cầu đầu hàng đợi (cũ nhất), cùng thẻ hàng đợi bên dưới; không phải phiên vừa có động tĩnh mới nhất.
  const head = (perm && sessions?.find((x) => x.id === perm.sessionId)) || session;
  noticeSubject(head.id);
  const place = useAgentIcon(head.source);
  const fresh = useArrival(`agent:${head.id}:${noticeAckKey(head) ?? head.state}`);
  const waiting = head.state === "waiting";
  const hasCard = perms.some((p) => p.sessionId === head.id);
  const askNext = head.state === "done" && (!!head.followUp || !!head.failure);
  // AG-05: còn phiên KHÁC đang chờ mà thẻ này chưa có nút cho chúng.
  const carded = new Set(perms.map((p) => p.sessionId));
  const others = (sessions ?? []).filter((s) => s.id !== head.id && !carded.has(s.id) && s.state === "waiting" && !s.hidden && s.snoozedUntil === undefined && !isBackgroundSession(s)).length;
  // Nhấp = đã đọc: hộp thư đánh dấu đã đọc, huy hiệu giảm. Thẻ quyền/câu hỏi chưa quyết chỉ chuyển "đã xem, chưa quyết" (vẫn chờ; không tự cho phép/từ chối).
  const [seenLocal, setSeenLocal] = useState<string | null>(null);
  const k = noticeAckKey(head);
  const seen = waiting && (head.noticeSeen === true || (!!k && seenLocal === k));
  const click = (e?: { detail: number }) => {
    if ((e?.detail ?? 0) > 1 || !noticeSettled()) return; // cú thứ hai của bấm đúp, hoặc thẻ vừa đổi sang phiên khác dưới con trỏ
    if (waiting && k) setSeenLocal(k);
    sendAck({ kind: "agent", sessionId: head.id, ...(k ? { ackKey: k } : {}) });
    onOpen(head.id);
  };
  const more = !!detail && !perm;
  const subText = more ? head.cwd : perm ? `${perm.tool}: ${perm.target}` : askNext ? (head.followUp?.excerpt ?? head.failure?.message ?? tq("askFailed")) : actionText(head, now, t);
  return (
    <div className={`notice ${waiting ? "waiting" : "done"}${askNext ? " ask" : ""}${seen ? " pq-seen-root" : ""}${fresh ? " is-new" : ""}`} onClick={click} tabIndex={0} onKeyDown={openByKey(click)} role="group" aria-label={`${head.displayName}: ${subText}`} {...hover}>
      <div className="notice-row">
        {place ? <AppIconImg url={place} className={waiting ? "ic-wait" : undefined} /> : place === null ? <AppIconWait /> : <StateIcon state={head.state} size={18} />}
        <div className="grow">
          <div className="title">{head.displayName} <span className="src">{SOURCE_LABEL[head.source]}</span></div>
          <div className="sub">{subText}</div>
        </div>
        <span className="time">{elapsed(head, now)}</span>
        {others > 0 && <button type="button" className="notice-count" title={tq("moreWaiting", { n: others })} aria-label={tq("moreWaiting", { n: others })} onClick={(e) => { e.stopPropagation(); onOpenList?.(); }}>+{others}</button>}
      </div>
      {seen && <span className={hasCard ? "pq-seen" : "ax-sr"} role="status" title={tq("seenUndecidedHint")}>{tq("seenUndecided")}</span>}
      {more && <AgentDetail session={head} />}
      {more && !waiting && !askNext && <TerminalRow key={head.id} session={head} note={tq("ndClick")} />}
      {waiting && !hasCard && <TerminalRow key={head.id} session={head} note={tq("answerAtTerminal")} />}
      {askNext && <TerminalRow key={head.id} session={head} note={head.followUp ? tq("askNext") : tq("askFailed")} />}
      {/* Từ 2 yêu cầu: hàng đợi có "1/3", điều hướng, duyệt hàng loạt có xác nhận; yêu cầu cũ nhất không bị chôn. */}
      {queued ? <PermQueue perms={perms} sessions={sessions ?? [session]} defaults={defaults ?? {}} now={now} {...windowActions()} /> : perm && <><PermCard key={perm.id} perm={perm} defaults={defaults} now={now} /><PermCountdown perm={perm} now={now} t={tq} /></>}
    </div>
  );
}

/** Một thẻ cho N phiên cùng xong/hỏi bạn: số đếm + vài tên đầu; nhấp = đã xem cả nhóm và mở tab Agent. */
export function MergedNotice({ a, onOpen }: { a: Activity; onOpen(): void }) {
  const { t: tq } = useTq();
  const d = a.data as { count?: number; ask?: boolean };
  const fresh = useArrival(arrivalKey(a));
  return (
    <div className={`notice done${d.ask ? " ask" : ""}${fresh ? " is-new" : ""}`} onClick={() => { ackMerged(a); onOpen(); }} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (isRealKey(e) || e.key === " ")) { e.preventDefault(); ackMerged(a); onOpen(); } }}>
      <div className="notice-row">
        <span className={`gicon ${a.summary.tone ?? ""}`} data-ic={a.summary.icon}><Icon name={a.summary.icon} size={18} /></span>
        <div className="grow">
          <div className="title">{a.summary.text}</div>
          {a.summary.sub && <div className="sub">{a.summary.sub}</div>}
        </div>
        <span className="notice-count" title={tq("mergedOpenHint")}>{d.count ?? 0}</span>
      </div>
    </div>
  );
}

/** Một "lần tới" của một hoạt động: cùng khóa và mốc tạo thì không phải thông báo mới. */
export const arrivalKey = (a: Activity): string => `${a.moduleId}:${a.key}:${a.createdAt}`;

/** Thông báo có mã OTP (module "notifications"): nút "Chép mã" ngay trên island; mã chép ở main, không qua renderer. */
function CopyCode({ a }: { a: Activity }) {
  const t = useT();
  const [done, setDone] = useState<boolean | null>(null);
  const { t: tq } = useTq();
  const d = a.moduleId === "notifications" ? (a.data as { id?: unknown; hasCode?: unknown } | undefined) : undefined;
  if (!d || d.hasCode !== true || typeof d.id !== "string") return null;
  const id = d.id;
  const idle = t("notifications.copyCode" as Key);
  return (
    <button className={`btn small primary${done ? " cc-done" : ""}`} onClick={(e) => { e.stopPropagation(); void api("notif")["copy-code"](id).then(setDone, () => setDone(false)); }}>
      <Icon name={done ? "tick" : done === false ? "warn" : "clip"} size={12} />
      {/* data-idle giữ sẵn bề rộng của nhãn ban đầu (island.css): đổi sang "Đã chép" thì thẻ không xê dịch. */}
      <span className="cc-lbl" data-idle={idle}><span aria-live="polite">{done === false ? tq("copyFail") : done ? t("notifications.copiedShort" as Key) : idle}</span></span>
    </button>
  );
}

/** Thông báo chung cho mọi module (cảnh báo hệ thống, hết giờ...). */
export function GenericNotice({ a, now, onOpen, detail }: { /** Chuột đang trên thông báo: hiện đủ chữ thay vì cắt một dòng. */ detail?: boolean; a: Activity; now: number; onOpen(): void }) {
  // Nhấp = đã đọc: thông báo thoáng qua tự đóng, mục hộp thư tương ứng (Windows toast, nhắc việc) đánh dấu đã đọc.
  const id = (a.data as { id?: unknown } | undefined)?.id;
  const click = () => { sendAck({ kind: "activity", moduleId: a.moduleId, key: a.key, createdAt: a.createdAt, ...(typeof id === "string" ? { id } : {}) }); onOpen(); };
  const { t: tq } = useTq();
  const { text, sub, source, iconKey } = a.summary;
  const title = <div className="title" title={source ? text : undefined}>{text}</div>;
  const fresh = useArrival(arrivalKey(a));
  return (
    <div className={`notice${detail ? " nd-open" : ""}${fresh ? " is-new" : ""}`} onClick={click} tabIndex={0} onKeyDown={openByKey(click)} role="group" aria-label={source ? `${text}, ${source}` : text}>
      <div className="notice-row">
        <AppIconSlot iconKey={iconKey}><span className={`gicon ${a.summary.tone ?? ""}`} data-ic={a.summary.icon}><Icon name={a.summary.icon} size={18} /></span></AppIconSlot>
        <div className="grow">
          {source ? <div className="notice-head">{title}<span className="notice-app">{source}</span></div> : title}
          {sub && <div className="sub">{sub}</div>}
        </div>
        {a.summary.countdownTo && <span className="time"><Countdown to={a.summary.countdownTo} now={now} /></span>}
        <CopyCode a={a} />
      </div>
      {detail && (
        <div className="nd"><div className="nd-hint">{tq("ndClickGeneric")}</div></div>
      )}
    </div>
  );
}

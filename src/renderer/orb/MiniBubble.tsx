import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import { bubblePhase, typedDecision, type BubblePhaseName } from "../../core/bubble";
import { reviewable } from "../../core/cu/control";
import type { CuPromptView } from "../../core/cu/types";
import type { PermissionView } from "../../core/types";
import { scheduleHitRetest } from "../../core/hit-retest";
import { ORB_DRAG_SLOP, type OrbAnchor } from "../../core/orb-geometry";
import { CuApproval } from "../cu/ApprovalCard";
import { cuClient } from "../cu/client";
import { bubbleDismiss, requestMic, useBubble } from "../bubbleBus";
import { requestInterrupt } from "../liveBus";
import { HIT_RETEST_EVENT } from "../island/useHitRetest";
import { Icon } from "../icons";
import type { Proposal } from "./activity";
import type { ProposalDecision } from "./proposals";
import { orbDragStart, orbDrop, type OrbSpot } from "./bridge";
import { orbDragState } from "./drag-state";
import { useOrbChatLabels, type OrbChatCtl } from "./useOrbChat";
import "./orbchat.css";
import "./minibubble.css";

export interface MiniBubbleProps {
  oc: OrbChatCtl;
  spot: OrbSpot;
  perms: PermissionView[];
  onDecide(id: number, decision: "allow" | "deny"): void;
  ask?: CuPromptView | null;
  proposals: Proposal[];
  onProposal(decision: ProposalDecision): void;
  /** Toast hoặc thông báo của island (nhắc việc, agent xong/chờ) khi viên thuốc không còn. */
  note: { text: string; onOpen?(): void } | null;
  /** Đang ghi màn hình / âm thanh. */
  recording?: boolean;
  /** Mở island đầy đủ. */
  onExpand(): void;
  onReview(): void;
  onAnchor(a: OrbAnchor): void;
  hitRef: MutableRefObject<HTMLElement | null>;
}

/** Giữ nút mic lâu hơn mức này = mic liên tục. */
const HOLD_MS = 450;
/** Thẻ vừa hiện: bỏ qua cú bấm/câu gõ trong bấy lâu. */
const GUARD_MS = 400;
const SAY_MS = 60_000, ERROR_MS = 8000;

const clip = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

/**
 * Bóng nói nhỏ luôn hiện: một viên (chấm mở island · trạng thái, bấm để gõ · nút mic · nút dừng) và tối đa một thẻ bên dưới
 * (thẻ chờ duyệt, hoặc câu trợ lý vừa nói có nút ✕). Lời của người dùng không hiện. Không vòng lặp hoạt ảnh nào: nghỉ thì không tốn CPU.
 */
export function MiniBubble({ oc, spot, perms, onDecide, ask, proposals, onProposal, note, recording, onExpand, onReview, onAnchor, hitRef }: MiniBubbleProps) {
  const L = useOrbChatLabels();
  const b = useBubble();
  const controlling = oc.control !== "idle";
  const phase: BubblePhaseName = bubblePhase({ control: oc.control, mic: b.mic, live: b.live, busy: b.busy, speaking: b.speaking, task: b.task, failed: !!b.say?.error && !b.busy });
  const label: Record<BubblePhaseName, string> = { idle: L.miniIdle, opening: L.miniOpening, listening: L.listening, open: L.miniOpen, thinking: L.thinking, speaking: L.speaking, working: L.miniWorking, controlling: L.working, paused: L.paused, error: L.error };

  const perm = ask ? undefined : perms[0];
  const simple = !!perm && !perm.truncated && !perm.questions?.length && !perm.danger;
  const prop = ask || perm || !b.freshAsk ? undefined : proposals[0];

  /* ---- ô nhập ---- */
  const [typing, setTyping] = useState(false);
  const [val, setVal] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const keyboard = (take: boolean) => { void window.island.invoke("island:keyboard", take).catch(() => undefined); };
  const openInput = () => { if (controlling) return; setTyping(true); keyboard(true); setTimeout(() => input.current?.focus(), 60); };
  const closeInput = () => { setTyping(false); setVal(""); keyboard(false); };
  useEffect(() => { if (controlling && typing) closeInput(); }, [controlling]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bóng trò chuyện mở bằng phím tắt ở chế độ gõ: mở sẵn ô nhập.
  useEffect(() => { if (oc.open && oc.mode === "text") openInput(); }, [oc.open, oc.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const askId = perm ? `p${perm.id}` : prop ? `a${prop.text}` : "", asked = useRef({ id: "", at: 0 });
  if (asked.current.id !== askId) asked.current = { id: askId, at: performance.now() };
  const readable = () => performance.now() - asked.current.at >= GUARD_MS;

  const submit = () => {
    const sent = val.trim();
    if (!sent) return;
    // Gõ "đồng ý" / "bỏ qua" khi đang có thẻ quyền: trả lời thẻ, không gửi cho mô hình.
    const d = perm && readable() ? typedDecision(sent, perm) : null;
    setVal("");
    if (d && perm) { onDecide(perm.id, d); return; }
    void oc.submit(sent).then((ok) => { if (!ok) setVal((cur) => cur || sent); });
  };

  /* ---- câu trợ lý / thông báo ---- */
  const talking = b.busy || b.speaking;
  useEffect(() => {
    if (!b.say || talking) return;
    const t = setTimeout(bubbleDismiss, b.say.error ? ERROR_MS : SAY_MS);
    return () => clearTimeout(t);
  }, [b.say?.id, b.say?.text, talking]); // eslint-disable-line react-hooks/exhaustive-deps
  const [noteOff, setNoteOff] = useState("");
  const waiting = !!ask || !!perm || !!prop;
  useEffect(() => { if (!note) setNoteOff(""); }, [!note]); // eslint-disable-line react-hooks/exhaustive-deps
  const noteShown = !waiting && !controlling && note && note.text !== noteOff ? note : null;
  const say = !waiting && !controlling && !noteShown ? b.say : null;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight; }, [say?.text]);

  /* ---- mic ---- */
  const press = useRef<{ t?: ReturnType<typeof setTimeout>; held: boolean }>({ held: false });
  const micOn = b.live || b.mic === "listening" || b.mic === "opening";
  const micDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || micOn) return;
    press.current = { held: false, t: setTimeout(() => { press.current.held = true; requestMic("live"); }, HOLD_MS) };
  };
  const micCancel = () => { clearTimeout(press.current.t); };
  const micClick = () => {
    clearTimeout(press.current.t);
    if (press.current.held) { press.current.held = false; return; }
    if (b.live) requestMic("off");
    else if (b.mic === "listening") requestMic("done");
    else requestMic("once");
  };
  useEffect(() => () => clearTimeout(press.current.t), []);

  const stoppable = controlling || phase === "thinking" || phase === "speaking" || (phase === "listening" && !b.live);
  const stop = () => { if (controlling) void cuClient.stopAll(); else if (b.mic === "listening" && !b.live) requestMic("off"); else requestInterrupt(); };

  /* ---- chấm tròn: bấm mở island, kéo để đổi chỗ ---- */
  const drag = useRef<{ x: number; y: number; id: number; active: boolean } | null>(null);
  const dragged = useRef(false);
  const dotDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    dragged.current = false;
    drag.current = { x: e.screenX, y: e.screenY, id: e.pointerId, active: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* vẫn bấm được */ }
  };
  const dotMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.active || d.id !== e.pointerId || Math.hypot(e.screenX - d.x, e.screenY - d.y) < ORB_DRAG_SLOP) return;
    d.active = true; dragged.current = true; orbDragState.active = true;
    void orbDragStart().then((ok) => { if (!ok) { orbDragState.active = false; drag.current = null; } });
  };
  const dotUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.active) return;
    void orbDrop().then((a) => { orbDragState.active = false; if (a) onAnchor(a); });
  };
  useEffect(() => () => { if (drag.current?.active) { orbDragState.active = false; void orbDrop(); } }, []);

  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { hitRef.current = root.current; return () => { hitRef.current = null; }; }, [hitRef]);
  // Nút hiện/mất dưới con trỏ đứng yên: xét lại vùng bấm.
  useEffect(() => scheduleHitRetest(() => window.dispatchEvent(new Event(HIT_RETEST_EVENT)), [0, 60, 160, 320]),
    [stoppable, typing, waiting, !!say, !!noteShown, spot]);

  const vars = { "--ocb-l": `${spot.room.left}px`, "--ocb-r": `${spot.room.right}px` } as CSSProperties;
  return (
    <div className="mb" ref={root} style={vars} data-side={spot.side} data-shown="true" data-phase={phase}>
      <div className="mb-pill" data-hit="">
        <button type="button" className="mb-dot" aria-label={L.miniOpenIsland} title={L.miniOpenIsland}
          onPointerDown={dotDown} onPointerMove={dotMove} onPointerUp={dotUp} onPointerCancel={dotUp}
          onClick={() => { if (dragged.current) { dragged.current = false; return; } if (!controlling) onExpand(); }}>
          <span aria-hidden="true" />{recording && <i className="mb-rec" aria-hidden="true" />}
        </button>
        {typing ? (
          <input ref={input} className="mb-input" type="text" value={val} placeholder={L.placeholder} aria-label={L.placeholder} maxLength={2000} autoComplete="off" spellCheck={false}
            onChange={(e) => setVal(e.target.value)}
            onPointerDown={() => keyboard(true)}
            onBlur={() => { if (!val.trim()) closeInput(); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeInput(); }
              else if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); }
            }} />
        ) : (
          <button type="button" className="mb-label" onClick={openInput} title={controlling ? label[phase] : L.miniType}>
            <span role="status" aria-live="polite">{waiting ? L.propWait : label[phase]}</span>
          </button>
        )}
        {typing && <button type="button" className="mb-btn" disabled={!val.trim()} aria-label={L.send} title={L.send} onMouseDown={(e) => e.preventDefault()} onClick={submit}><Icon name="send" size={14} /></button>}
        {!typing && (
          <button type="button" className="mb-btn mb-mic" data-on={micOn ? "true" : "false"} data-live={b.live ? "true" : "false"} aria-pressed={micOn}
            aria-label={b.live ? L.miniMicOff : L.miniMic} title={b.live ? L.miniMicOff : L.miniMic}
            onPointerDown={micDown} onPointerLeave={micCancel} onPointerCancel={micCancel} onClick={micClick}><Icon name="mic" size={14} /></button>
        )}
        {stoppable && <button type="button" className="mb-btn mb-stop" aria-label={L.stop} title={L.stop} onMouseDown={(e) => e.preventDefault()} onClick={stop}><Icon name="stop" size={12} /></button>}
      </div>

      {ask && <div className="mb-card" data-hit=""><CuApproval key={ask.id} prompt={ask} /></div>}
      {perm && (
        <div className="mb-card" data-hit="" role="group" aria-label={L.permTitle}>
          <p className="mb-card-t sens"><b>{perm.tool}</b>{perm.target ? ` ${clip(perm.target, 80)}` : ""}{perms.length > 1 ? ` (+${perms.length - 1})` : ""}</p>
          <div className="ocb-perm-b">
            {simple ? (<>
              <button type="button" className="ocb-btn on" onClick={() => { if (readable()) onDecide(perm.id, "allow"); }}>{L.allow}</button>
              <button type="button" className="ocb-btn" onClick={() => { if (readable()) onDecide(perm.id, "deny"); }}>{L.deny}</button>
            </>) : controlling && !reviewable(perm) ? (
              <button type="button" className="ocb-btn" onClick={() => { if (readable()) onDecide(perm.id, "deny"); }}>{L.deny}</button>
            ) : (
              <button type="button" className="ocb-btn on" onClick={onReview}>{L.review}</button>
            )}
          </div>
        </div>
      )}
      {prop && (
        <div className="mb-card" data-hit="" role="group" aria-label={L.propTitle}>
          <p className="mb-card-t sens" title={prop.detail ? `${prop.text}\n${prop.detail}` : prop.text}>{clip(prop.text, 140)}</p>
          <div className="ocb-perm-b">
            <button type="button" className="ocb-btn on" onClick={() => { if (readable()) onProposal("confirm"); }}>{L.confirm}</button>
            <button type="button" className="ocb-btn" onClick={() => { if (readable()) onProposal("dismiss"); }}>{L.skip}</button>
            <button type="button" className="ocb-btn ocb-icon" onClick={onReview} aria-label={L.review} title={L.review}><Icon name="link" size={14} /></button>
          </div>
        </div>
      )}
      {(say || noteShown) && (
        <div className="mb-say" data-hit="" data-error={say?.error ? "true" : "false"}>
          {noteShown?.onOpen
            ? <button type="button" className="mb-say-body mb-say-open sens" onClick={noteShown.onOpen}>{noteShown.text}</button>
            : <div className="mb-say-body sens" ref={body}>{noteShown ? noteShown.text : say!.text}</div>}
          <button type="button" className="mb-x" aria-label={L.hide} title={L.hide} onMouseDown={(e) => e.preventDefault()}
            onClick={() => { if (noteShown) setNoteOff(noteShown.text); else { bubbleDismiss(); if (b.speaking) requestInterrupt(); } }}><Icon name="x" size={11} /></button>
        </div>
      )}
    </div>
  );
}

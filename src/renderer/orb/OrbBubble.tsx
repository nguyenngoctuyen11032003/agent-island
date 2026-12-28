import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MutableRefObject } from "react";
import { shouldFollow, type Caption } from "../../core/orb-chat";
import { reviewable } from "../../core/cu/control";
import type { CuPromptView } from "../../core/cu/types";
import { CuApproval } from "../cu/ApprovalCard";
import type { PermissionView } from "../../core/types";
import type { Proposal } from "./activity";
import type { ProposalDecision } from "./proposals";
import type { OrbSpot } from "./bridge";
import type { OrbChatCtl } from "./useOrbChat";
import { useOrbChatLabels } from "./useOrbChat";
import { Icon } from "../icons";
import { Markdown } from "../Markdown";
import { scheduleHitRetest } from "../../core/hit-retest";
import { HIT_RETEST_EVENT } from "../island/useHitRetest";
import "./orbchat.css";

export interface OrbBubbleProps {
  oc: OrbChatCtl;
  /** Khung chữ ở dưới hay trên Orb, và khoảng nhìn thấy được hai bên. */
  spot: OrbSpot;
  /** Yêu cầu quyền đang chờ (ra lệnh cho trợ lý xong cần xác nhận): duyệt ngay trên bong bóng, khỏi bấm Orb. */
  perms?: PermissionView[];
  onDecide?(id: number, decision: "allow" | "deny"): void;
  /** Việc rủi ro cao của Điều khiển máy đang chờ duyệt: thẻ hiện ngay trong khung, đứng trước mọi thứ khác. */
  ask?: CuPromptView | null;
  /** Đề xuất hành động đang chờ xác nhận (việc giao cho agent, nhắc việc…): hiện nội dung ngay trên bong bóng + nút Xác nhận/Bỏ qua. */
  proposals?: Proposal[];
  onProposal?(decision: ProposalDecision): void;
  /** Đang nghe bằng micro: gợi ý "hoặc nói “xác nhận”". */
  voice?: boolean;
  /** Mở island để xem đầy đủ (yêu cầu có câu hỏi/kế hoạch/bị cắt không duyệt gọn được). */
  onOpen?(): void;
  /** Gốc của cụm: App dò các phần bấm được bên trong (`overBubble`) để cửa sổ orb (xuyên chuột) nhận click. */
  hitRef?: MutableRefObject<HTMLElement | null>;
}

const clip = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

/** Yêu cầu chờ duyệt vừa hiện: bỏ qua cú bấm trong bấy lâu (ms). */
const ASK_GUARD_MS = 400;

/** Con trỏ có trên một phần bấm được của cụm không. Chữ thì xuyên chuột: vẫn bấm được cửa sổ bên dưới. */
export function overBubble(root: HTMLElement | null, x: number, y: number): boolean {
  if (root?.dataset.shown !== "true") return false;
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-hit]"))) {
    const b = el.getBoundingClientRect(), pad = Number(el.dataset?.hit) || 0; // nút tròn nhỏ: vùng bấm rộng hơn hình (khớp ::after trong CSS)
    if (b.width > 0 && x >= b.left - pad && x <= b.right + pad && y >= b.top - pad && y <= b.bottom + pad) return true;
  }
  return false;
}

/**
 * Chữ thường (không phải markdown) ôm sát dòng dài nhất (fit-content để lại khoảng trống bên phải ngay khi chữ xuống dòng). Trong cùng một lượt chỉ rộng ra,
 * không co lại: chữ đang chảy tới không làm khung co giãn qua lại.
 */
function useHug(who: string, body: string) {
  const ref = useRef<HTMLDivElement>(null);
  const kept = useRef({ who: "", w: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !body) { kept.current = { who: "", w: 0 }; return; }
    el.style.width = "";
    const plain = el.querySelector(".ocb-plain");
    if (!plain) return;
    const range = document.createRange();
    range.selectNodeContents(plain);
    let l = Infinity, r = -Infinity;
    for (const b of Array.from(range.getClientRects())) { l = Math.min(l, b.left); r = Math.max(r, b.right); }
    if (r <= l) return;
    // Đang phóng/thu (transform) thì số đo bị nhân tỉ lệ: quy về cỡ thật.
    const scale = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
    const w = Math.max(Math.ceil((r - l) / (scale || 1)) + 1, kept.current.who === who ? kept.current.w : 0);
    kept.current = { who, w };
    el.style.width = `${w}px`;
  }, [who, body]);
  return ref;
}

/**
 * Khung chữ cuộn được: lượt mới đọc từ đầu, chữ đang chảy tới thì bám cuối (người dùng cuộn lên thì để yên).
 * `hold`: đang rê chuột trên khung hay đã tự cuộn thì bong bóng chưa tự mờ.
 */
function useScroll(who: string, body: string, card: boolean, spot: OrbSpot, hold: (on: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const st = useRef({ prev: "", stick: true, set: -1, over: false, moved: false });
  const [scrollable, setScrollable] = useState(false);
  const sync = () => hold(st.current.over || st.current.moved);
  useLayoutEffect(() => {
    const el = ref.current, s = st.current;
    if (!el || !body) { s.prev = ""; setScrollable(false); return; }
    const next = `${who}\n${body}`, go = shouldFollow(s.prev, next, s.stick);
    s.prev = next;
    if (go === "top") { s.stick = true; s.moved = false; el.scrollTop = 0; s.set = el.scrollTop; sync(); }
    else if (go === "bottom") { el.scrollTop = el.scrollHeight; s.set = el.scrollTop; }
    setScrollable(el.scrollHeight > el.clientHeight + 1);
  }, [who, body, spot]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!card) { st.current.over = st.current.moved = false; hold(false); } }, [card]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => hold(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    const el = ref.current, s = st.current;
    if (!el || Math.abs(el.scrollTop - s.set) < 1) return; // cú cuộn của chính app
    s.set = -1; s.moved = true;
    s.stick = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    sync();
  };
  const over = (on: boolean) => { st.current.over = on; sync(); };
  return { ref, onScroll, over, scrollable };
}

/**
 * Cụm trò chuyện quanh Orb: thanh ngay dưới quả cầu (chấm trạng thái · nhãn đang nghe / nghĩ / nói / "Hỏi hoặc gõ…", bấm để gõ ngay tại chỗ · nút mic · nút dừng khi đang trả lời; đang điều khiển máy thì CẢ viên
 * là một nút dừng mọi thứ), dấu ✕ kết thúc cạnh quả cầu (đang điều khiển máy thì ẩn, chỉ còn viên và thẻ chờ duyệt), và khung chữ riêng (lời bạn hoặc câu AI đang nói) tự mờ sau khi chữ đứng yên; bóng mở ở chế độ gõ (không có giọng, tắt nghe ngay): ô nhập trên thanh mở sẵn (tự nhận bàn phím, Enter gửi, Esc đóng), nút mic đổi thành nút gửi khi đã có chữ.
 * Quả cầu ở gần đáy màn hình thì cả cụm lật lên trên. Chỉ chuyển tiếp opacity/transform, không vòng lặp nào ⇒ ẩn thì không tốn CPU.
 * Chữ có lớp `sens` (chế độ riêng tư làm mờ).
 */
export function OrbBubble({ oc, spot, perms = [], ask, proposals = [], onProposal, voice, onDecide, onOpen, hitRef }: OrbBubbleProps) {
  const L = useOrbChatLabels();
  const [val, setVal] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // Đang điều khiển máy: không khung chữ, không ô nhập, không nút phụ; chỉ viên trạng thái và thẻ đang chờ duyệt.
  const controlling = oc.control !== "idle";
  // Ô nhập nằm ngay trên thanh: mở khi bấm nhãn, mở sẵn khi bóng bật ở chế độ gõ.
  const [typing, setTyping] = useState(() => oc.open && oc.mode === "text");
  const text = typing && !controlling;
  const perm = ask ? undefined : perms[0];
  const simple = !!perm && !perm.truncated && !perm.questions?.length && !perm.danger;
  const prop = ask || perm ? undefined : proposals[0];
  const waiting = !!ask || !!perm || !!prop;
  // Lỗi bộ nhận dạng nhường chỗ cho việc đang chờ duyệt.
  const fix = controlling || waiting ? null : oc.fix ?? null;
  const cap = oc.captionShown && !controlling ? oc.caption : null;
  const visible = oc.on && (controlling || (!oc.closing && (oc.open || text || cap !== null || oc.status !== "idle" || waiting || !!fix)));
  const busy = oc.status === "thinking";
  const stateText = oc.status === "error" ? L.error : ask || perm ? L.propWait : prop ? (voice ? L.propVoice : L.propWait) : L[oc.status];

  const keyboard = (take: boolean) => { void window.island.invoke("island:keyboard", take).catch(() => undefined); };
  const closeInput = () => { setTyping(false); setVal(""); };
  // Bóng mở ở chế độ gõ (tắt "nghe ngay" hoặc không có giọng): ô nhập mở sẵn để bấm phím tắt là gõ được. Đang đóng hay đã rời bóng: đóng ô.
  useEffect(() => {
    const on = oc.open && !oc.closing;
    setTyping(on && oc.mode === "text");
    if (!on) setVal("");
  }, [oc.open, oc.closing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (controlling && typing) closeInput(); }, [controlling]); // eslint-disable-line react-hooks/exhaustive-deps
  // Cửa sổ orb vốn không nhận focus: xin bàn phím trước rồi mới focus ô. Bàn phím được trả ở MỘT chỗ khi ô mất (đóng, thu, bung island, gỡ cụm).
  useEffect(() => {
    if (!text) return;
    keyboard(true);
    const t = setTimeout(() => input.current?.focus(), 180);
    return () => { clearTimeout(t); keyboard(false); };
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { if (hitRef) hitRef.current = root.current; return () => { if (hitRef) hitRef.current = null; }; }, [hitRef]);

  // Gửi không được (offline, trợ lý đang bận…): trả chữ về ô, trừ khi người dùng đã gõ tiếp.
  const submit = () => {
    const sent = val;
    if (!sent.trim() || busy) return;
    setVal("");
    void Promise.resolve(oc.submit(sent)).then((ok) => { if (ok === false) setVal((cur) => cur || sent); });
  };

  // Tắt mic là chuyển sang gõ: mở ô nhập (có bàn phím thì Esc mới đóng được bóng). Bật mic: đóng ô, trả bàn phím.
  const toggleMic = () => {
    if (oc.live) setTyping(true); else closeInput();
    oc.mic();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    // Đang nói chuyện bằng giọng: Esc chỉ đóng ô nhập. Bóng mở ở chế độ gõ (hay chưa mở): để gốc xử lý (đóng bóng).
    if (e.key === "Escape" && !(oc.open && oc.mode === "text")) { e.preventDefault(); e.stopPropagation(); closeInput(); return; }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      submit();
    }
  };

  // Chữ vừa hết hạn: giữ lại trong lúc khung mờ đi (gỡ ngay thì khung xẹp trước khi mờ xong).
  const lastCap = useRef<Caption | null>(null);
  if (cap) lastCap.current = cap; else if (!visible || controlling) lastCap.current = null;
  const said = waiting ? null : cap ?? lastCap.current;
  const body = said ? (said.who === "error" && !said.text ? L.micFailed : said.text) : "";
  const who = said?.who ?? "none";
  const card = !!cap || waiting || !!fix;
  const textRef = useHug(who, body);
  const scroll = useScroll(who, body, card, spot, oc.hold);
  // Khung rộng cố định khi có nút duyệt hoặc câu trả lời dài (đang chảy tới không co giãn), ôm sát chữ khi ngắn.
  const wide = waiting || !!fix || (who === "ai" && (body.length > 70 || body.includes("\n")));
  const grab = card && scroll.scrollable; // chỉ bắt chuột khi có gì để cuộn
  const stoppable = controlling || oc.status === "thinking" || oc.status === "speaking";
  // Nút hiện/mất dưới con trỏ ĐỨNG YÊN (không có mousemove): xét lại vùng bấm, kẻo cửa sổ trong suốt nuốt cú bấm tiếp theo hoặc để lọt cú bấm đầu.
  const canHide = !waiting && card && (who === "ai" || who === "you");
  useEffect(() => scheduleHitRetest(() => window.dispatchEvent(new Event(HIT_RETEST_EVENT)), [0, 60, 160, 320, 480]),
    [visible, stoppable, canHide, grab, text, oc.live, oc.canEnd, ask?.id, perm?.id, prop?.text, fix?.text, fix?.busy, spot]);
  // Yêu cầu vừa hiện (hoặc vừa thay yêu cầu khác) thì bỏ qua cú bấm trong chốc lát: bấm đúp không được duyệt luôn cái chưa kịp đọc.
  const askId = perm ? `p${perm.id}` : prop ? `a${prop.text}` : "", asked = useRef({ id: "", at: 0 });
  if (asked.current.id !== askId) asked.current = { id: askId, at: performance.now() };
  const readable = () => performance.now() - asked.current.at >= ASK_GUARD_MS;
  // Bấm chuột vào nút tròn không lấy mất bàn phím của ô nhập; dừng xong thì gõ tiếp được ngay.
  const keep = (e: { preventDefault(): void }) => e.preventDefault();
  const vars = { "--ocb-l": `${spot.room.left}px`, "--ocb-r": `${spot.room.right}px` } as CSSProperties;
  // Nghỉ và không có gì chờ: mời hỏi thay vì "Sẵn sàng".
  const barText = oc.status === "idle" && !waiting ? L.ask : stateText;
  // Đang thao tác: nói đang làm bước nào; nhường bạn / nghe / đọc thì giữ nhãn trạng thái.
  const doing = oc.status === "working" && !waiting && oc.step ? oc.step : stateText;
  const head = (
    <span className="ocb-head" role="status" aria-live="polite">
      <span className="ocb-state">{doing}</span>
    </span>
  );
  return (
    <div className="ocb" ref={root} style={vars} data-side={spot.side} data-shown={visible ? "true" : "false"} data-status={oc.status} data-who={who} data-mode={oc.mode} data-ask={ask ? "true" : "false"} data-perm={perm ? "true" : "false"} data-prop={prop ? "true" : "false"} aria-hidden={visible ? undefined : "true"}
      onKeyDown={(e) => { if (e.key === "Escape" && oc.open) { e.preventDefault(); e.stopPropagation(); oc.close(); } }}>
      {oc.canEnd && !controlling && <button type="button" className="ocb-x ocb-end" data-hit="6" onMouseDown={keep} onClick={oc.end} aria-label={L.end} title={L.end}><Icon name="x" size={12} /></button>}
      {controlling ? (
        <button type="button" className="ocb-pill" data-hit="" onMouseDown={keep} onClick={() => oc.interrupt()} aria-label={`${doing} ${L.stop}`} title={L.stop}>
          {head}
          <span className="ocb-stop" aria-hidden="true"><Icon name="stop" size={14} /></span>
        </button>
      ) : (
        <div className="ocb-pill ocb-bar" data-hit="">
          <span className="ocb-dot" aria-hidden="true" />
          {/* Ô nhập trống thì trạng thái hiện ngay trong ô (chữ gợi ý), không chen thêm nhãn làm cả hai bị cắt cụt; đang gõ dở mới hiện nhãn riêng. */}
          <span className={text && val && barText !== L.ask ? "ocb-state" : "ocb-who"} role="status" aria-live="polite">{barText}</span>
          {text ? (
            <input ref={input} className="ocb-input" type="text" value={val} placeholder={barText === L.ask ? L.placeholder : barText} aria-label={L.placeholder} maxLength={2000} autoComplete="off" spellCheck={false}
              onChange={(e) => setVal(e.target.value)} onKeyDown={onKey}
              onFocus={() => keyboard(true)}
              onBlur={() => { if (val.trim()) keyboard(false); else closeInput(); }}
              onPointerDown={() => keyboard(true)} />
          ) : (
            <button type="button" className="ocb-label" onClick={() => setTyping(true)} aria-label={`${barText} ${L.type}`} title={L.type}>{barText}</button>
          )}
          {text && val.trim() ? (
            <button type="button" className="ocb-bar-btn ocb-send" disabled={busy} aria-label={L.send} title={L.send}
              onMouseDown={keep} onClick={() => { submit(); input.current?.focus(); }}><Icon name="send" size={14} /></button>
          ) : (
            <button type="button" className="ocb-bar-btn ocb-mic" aria-pressed={oc.live} aria-label={oc.live ? L.micOff : L.micOn} title={oc.live ? L.micOff : L.micOn}
              onMouseDown={keep} onClick={toggleMic}><Icon name="mic" size={14} /></button>
          )}
          {stoppable && <button type="button" className="ocb-bar-btn ocb-stop" onMouseDown={keep} onClick={() => { oc.interrupt(); if (text) input.current?.focus(); }} aria-label={L.stop} title={L.stop}><Icon name="stop" size={12} /></button>}
        </div>
      )}
      <div className="ocb-slot" data-card={card ? "true" : "false"}>
        <div className="ocb-card" data-wide={wide ? "true" : "false"} data-hit={grab ? "" : undefined} onPointerEnter={() => scroll.over(true)} onPointerLeave={() => scroll.over(false)}>
          {body && (
            <div ref={scroll.ref} className="ocb-scroll" onScroll={scroll.onScroll}>
              <div ref={textRef} className="ocb-text sens">
                {(who === "you" || who === "ai") && <span className="ocb-who">{`${who === "you" ? L.you : L.ai}: `}</span>}
                {who === "ai" ? <Markdown text={body} copyLabel="" copiedLabel="" /> : <span className="ocb-plain">{body}</span>}
              </div>
            </div>
          )}
          {fix && (
            <div className="ocb-fix" data-hit="" role="alert">
              <p className="ocb-fix-t">{fix.text}</p>
              {fix.busy
                ? <p className="ocb-fix-t ocb-fix-busy" role="status">{fix.busy}</p>
                : <div className="ocb-perm-b"><button type="button" className="ocb-btn on" onMouseDown={keep} onClick={() => void window.island.invoke("voice:repair")}>{fix.button}</button></div>}
            </div>
          )}
          {ask && <CuApproval key={ask.id} prompt={ask} />}
          {perm && (
            <div className="ocb-perm" data-hit="" role="group" aria-label={L.permTitle}>
              <p className="ocb-perm-t sens"><b>{perm.tool}</b>{perm.target ? ` ${clip(perm.target, 80)}` : ""}{perms.length > 1 ? ` (+${perms.length - 1})` : ""}</p>
              <div className="ocb-perm-b">
                {simple ? (
                  <>
                    <button type="button" className="ocb-btn on" onClick={() => { if (readable()) onDecide?.(perm.id, "allow"); }}>{L.allow}</button>
                    <button type="button" className="ocb-btn" onClick={() => { if (readable()) onDecide?.(perm.id, "deny"); }}>{L.deny}</button>
                  </>
                ) : controlling && !reviewable(perm) ? (
                  // Thẻ của phiên khác: bung island ra xem sẽ gỡ mất viên bấm để dừng trong lúc trợ lý vẫn đang thao tác.
                  <button type="button" className="ocb-btn" onClick={() => { if (readable()) onDecide?.(perm.id, "deny"); }}>{L.deny}</button>
                ) : (
                  <button type="button" className="ocb-btn on" onClick={() => onOpen?.()}>{L.review}</button>
                )}
              </div>
            </div>
          )}
          {prop && (
            <div className="ocb-prop" data-hit="" role="group" aria-label={L.propTitle}>
              <p className="ocb-prop-t sens" title={prop.detail ? `${prop.text}\n${prop.detail}` : prop.text}>{clip(prop.text, 140)}{proposals.length > 1 ? <em className="ocb-more-n">{` +${proposals.length - 1}`}</em> : null}</p>
              <div className="ocb-perm-b">
                <button type="button" className="ocb-btn on" onClick={() => { if (readable()) onProposal?.("confirm"); }}>{L.confirm}</button>
                <button type="button" className="ocb-btn" onClick={() => { if (readable()) onProposal?.("dismiss"); }}>{L.skip}</button>
                <button type="button" className="ocb-btn ocb-icon" onClick={() => onOpen?.()} aria-label={L.review} title={L.review}><Icon name="link" size={14} /></button>
              </div>
            </div>
          )}
          {canHide && <button type="button" className="ocb-x ocb-hide" data-hit="6" onMouseDown={keep} onClick={oc.dismiss} aria-label={L.hide} title={L.hide}><Icon name="x" size={12} /></button>}
        </div>
      </div>
    </div>
  );
}

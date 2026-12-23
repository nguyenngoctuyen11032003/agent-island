import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MutableRefObject } from "react";
import { captionLines, type Caption } from "../../core/orb-chat";
import type { PermissionView } from "../../core/types";
import type { Proposal } from "./activity";
import type { ProposalDecision } from "./proposals";
import type { OrbSpot } from "./bridge";
import type { OrbChatCtl } from "./useOrbChat";
import { useOrbChatLabels } from "./useOrbChat";
import { Icon } from "../icons";
import "./orbchat.css";

export interface OrbBubbleProps {
  oc: OrbChatCtl;
  /** Khung chữ ở dưới hay trên Orb, và khoảng nhìn thấy được hai bên. */
  spot: OrbSpot;
  /** Yêu cầu quyền đang chờ (ra lệnh cho trợ lý xong cần xác nhận): duyệt ngay trên bong bóng, khỏi bấm Orb. */
  perms?: PermissionView[];
  onDecide?(id: number, decision: "allow" | "deny"): void;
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

/** Con trỏ có trên một phần bấm được của cụm không. Chữ thì xuyên chuột: vẫn bấm được cửa sổ bên dưới. */
export function overBubble(root: HTMLElement | null, x: number, y: number): boolean {
  if (root?.dataset.shown !== "true") return false;
  for (const el of Array.from(root.querySelectorAll("[data-hit]"))) {
    const b = el.getBoundingClientRect();
    if (b.width > 0 && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return true;
  }
  return false;
}

/**
 * Khung chữ ôm sát dòng dài nhất (fit-content để lại khoảng trống bên phải ngay khi chữ xuống dòng). Trong cùng một lượt chỉ rộng ra, không co lại:
 * chữ đang chảy tới không làm khung co giãn qua lại.
 */
function useHug(who: string, body: string) {
  const ref = useRef<HTMLParagraphElement>(null);
  const kept = useRef({ who: "", w: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !body) { kept.current = { who: "", w: 0 }; return; }
    el.style.width = "";
    const range = document.createRange();
    let l = Infinity, r = -Infinity;
    // Đo CHỮ trong từng dòng, không đo hộp của dòng (hộp khối luôn rộng hết khung).
    for (const line of Array.from(el.querySelectorAll(".ocb-line"))) {
      range.selectNodeContents(line);
      for (const b of Array.from(range.getClientRects())) { l = Math.min(l, b.left); r = Math.max(r, b.right); }
    }
    if (r <= l) return;
    // Đang phóng/thu (transform) thì số đo bị nhân tỉ lệ: quy về cỡ thật.
    const scale = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
    const w = Math.max(Math.ceil((r - l) / (scale || 1)) + 1, kept.current.who === who ? kept.current.w : 0);
    kept.current = { who, w };
    el.style.width = `${w}px`;
  }, [who, body]);
  return ref;
}

/** Chữ đã đứng yên (hết chảy tới). */
function useStill(body: string): boolean {
  const [done, setDone] = useState("");
  useEffect(() => { const t = setTimeout(() => setDone(body), 500); return () => clearTimeout(t); }, [body]);
  return done === body;
}

/**
 * Cụm trò chuyện quanh Orb: viên trạng thái ngay dưới quả cầu (đang nghe / nghĩ / nói / lỗi, kèm nút dừng khi AI đang trả lời), dấu ✕ kết thúc cạnh quả cầu,
 * và khung chữ riêng (lời bạn hoặc câu AI đang nói) tự mờ sau khi chữ đứng yên; không có giọng: khung có thêm ô nhập gọn (tự nhận bàn phím, Enter gửi, Esc đóng).
 * Quả cầu ở gần đáy màn hình thì cả cụm lật lên trên. Chỉ chuyển tiếp opacity/transform, không vòng lặp nào ⇒ ẩn thì không tốn CPU.
 * Chữ có lớp `sens` (chế độ riêng tư làm mờ).
 */
export function OrbBubble({ oc, spot, perms = [], proposals = [], onProposal, voice, onDecide, onOpen, hitRef }: OrbBubbleProps) {
  const L = useOrbChatLabels();
  const [val, setVal] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const text = oc.open && oc.mode === "text";
  const perm = perms[0];
  const simple = !!perm && !perm.truncated && !perm.questions?.length && !perm.danger;
  const prop = perm ? undefined : proposals[0];
  const cap = oc.captionShown ? oc.caption : null;
  const visible = oc.on && !oc.closing && (text || cap !== null || oc.status !== "idle" || !!perm || !!prop);
  const busy = oc.status === "thinking";
  const stateText = oc.status === "error" ? L.error : perm ? L.propWait : prop ? (voice ? L.propVoice : L.propWait) : L[oc.status];

  // Ô nhập: nhận bàn phím ngay khi bóng mở (main đã cho cửa sổ nhận focus); trả lại không-focus khi rời ô.
  useEffect(() => {
    if (!oc.open || !text) return;
    const t = setTimeout(() => input.current?.focus(), 180);
    return () => clearTimeout(t);
  }, [oc.open, text]);
  useEffect(() => { if (!oc.open) setVal(""); }, [oc.open]);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { if (hitRef) hitRef.current = root.current; return () => { if (hitRef) hitRef.current = null; }; }, [hitRef]);

  // Gửi không được (offline, trợ lý đang bận…): trả chữ về ô, trừ khi người dùng đã gõ tiếp.
  const submit = () => {
    const sent = val;
    if (!sent.trim() || busy) return;
    setVal("");
    void Promise.resolve(oc.submit(sent)).then((ok) => { if (ok === false) setVal((cur) => cur || sent); });
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); oc.close(); return; }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      submit();
    }
  };

  // Chữ vừa hết hạn: giữ lại trong lúc khung mờ đi (gỡ ngay thì khung xẹp trước khi mờ xong).
  const lastCap = useRef<Caption | null>(null);
  if (cap) lastCap.current = cap; else if (!visible) lastCap.current = null;
  const said = perm || prop ? null : cap ?? (text ? null : lastCap.current);
  const body = said ? (said.who === "error" && !said.text ? L.micFailed : said.text) : "";
  const who = said?.who ?? "none";
  const card = !!cap || text || !!perm || !!prop;
  const textRef = useHug(who, body);
  const still = useStill(body);
  // Khung rộng cố định khi có nút/ô nhập, ôm sát chữ khi chỉ có chữ.
  const wide = text || !!perm || !!prop;
  const answering = !perm && !prop && (oc.status === "thinking" || oc.status === "speaking");
  const vars = { "--ocb-l": `${spot.room.left}px`, "--ocb-r": `${spot.room.right}px` } as CSSProperties;
  return (
    <div className="ocb" ref={root} style={vars} data-side={spot.side} data-shown={visible ? "true" : "false"} data-status={oc.status} data-who={who} data-mode={oc.mode} data-perm={perm ? "true" : "false"} data-prop={prop ? "true" : "false"} aria-hidden={visible ? undefined : "true"}>
      {oc.canEnd && <button type="button" className="ocb-x ocb-end" data-hit="" onClick={oc.end} aria-label={L.end} title={L.end}><Icon name="x" size={12} /></button>}
      <div className="ocb-pill">
        <div className="ocb-head" role="status" aria-live="polite">
          {!answering && <span className="ocb-dot" aria-hidden="true" />}
          <span className="ocb-state">{stateText}</span>
        </div>
        {answering && <button type="button" className="ocb-stop" data-hit="" onClick={oc.interrupt} aria-label={L.stop} title={L.stop}><Icon name="stop" size={14} /></button>}
      </div>
      <div className="ocb-slot" data-card={card ? "true" : "false"}>
        <div className="ocb-card" data-wide={wide ? "true" : "false"}>
          {body && (
            <div className="ocb-scroll"><p ref={textRef} className="ocb-text sens" data-still={still ? "true" : "false"}>
              {(who === "you" || who === "ai") && <span className="ocb-who">{`${who === "you" ? L.you : L.ai}: `}</span>}
              {(who === "ai" ? captionLines(body) : [body]).map((line, i) => <span key={i} className="ocb-line">{line} </span>)}
            </p></div>
          )}
          {perm && (
            <div className="ocb-perm" data-hit="" role="group" aria-label={L.permTitle}>
              <p className="ocb-perm-t sens"><b>{perm.tool}</b>{perm.target ? ` ${clip(perm.target, 80)}` : ""}{perms.length > 1 ? ` (+${perms.length - 1})` : ""}</p>
              <div className="ocb-perm-b">
                {simple ? (
                  <>
                    <button type="button" className="ocb-btn on" onClick={() => onDecide?.(perm.id, "allow")}>{L.allow}</button>
                    <button type="button" className="ocb-btn" onClick={() => onDecide?.(perm.id, "deny")}>{L.deny}</button>
                  </>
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
                <button type="button" className="ocb-btn on" onClick={() => onProposal?.("confirm")}>{L.confirm}</button>
                <button type="button" className="ocb-btn" onClick={() => onProposal?.("dismiss")}>{L.skip}</button>
                <button type="button" className="ocb-btn ocb-icon" onClick={() => onOpen?.()} aria-label={L.review} title={L.review}><Icon name="link" size={14} /></button>
              </div>
            </div>
          )}
          {text && (
            <div className="ocb-form" data-hit="">
              <input ref={input} className="ocb-input" type="text" value={val} placeholder={L.placeholder} aria-label={L.placeholder} maxLength={2000} autoComplete="off" spellCheck={false}
                onChange={(e) => setVal(e.target.value)} onKeyDown={onKey}
                onFocus={() => { void window.island.invoke("island:keyboard", true).catch(() => undefined); }}
                onBlur={() => { void window.island.invoke("island:keyboard", false).catch(() => undefined); }} />
              <button type="button" className="ocb-send" disabled={!val.trim() || busy} aria-label={L.send} title={L.send}
                onMouseDown={(e) => e.preventDefault()} onClick={() => { submit(); input.current?.focus(); }}><Icon name="send" size={14} /></button>
            </div>
          )}
          {!wide && card && (who === "ai" || who === "you") && <button type="button" className="ocb-x ocb-hide" data-hit="" onClick={oc.dismiss} aria-label={L.hide} title={L.hide}><Icon name="x" size={12} /></button>}
        </div>
      </div>
    </div>
  );
}

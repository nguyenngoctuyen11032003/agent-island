import { useEffect, useRef, useState, type KeyboardEvent, type MutableRefObject } from "react";
import type { PermissionView } from "../../core/types";
import type { Proposal } from "./activity";
import type { ProposalDecision } from "./proposals";
import type { OrbChatCtl } from "./useOrbChat";
import { useOrbChatLabels } from "./useOrbChat";
import { Icon } from "../icons";
import "./orbchat.css";

export interface OrbBubbleProps {
  oc: OrbChatCtl;
  /** Phía có bong bóng (đối diện chỗ Orb đứng trong cửa sổ rộng). */
  side: "left" | "right";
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
  /** Phần tử có nút bấm: App dò chuột vào đây để cửa sổ orb (xuyên chuột) nhận click. */
  hitRef?: MutableRefObject<HTMLElement | null>;
}

const clip = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

/**
 * Bong bóng cạnh Orb của bóng trò chuyện: chip trạng thái (đang nghe / nghĩ / nói / lỗi) + phụ đề ngắn (lời bạn hoặc câu AI đang nói, vài câu cuối)
 * tự mờ sau khi chữ đứng yên; chế độ không có giọng: thêm ô nhập gọn (tự nhận bàn phím, Enter gửi, Esc đóng).
 * Chỉ chuyển tiếp opacity/transform (200 ms; giảm chuyển động: chỉ opacity 120 ms), không vòng lặp nào ⇒ ẩn thì không tốn CPU. Chữ có lớp `sens` (chế độ riêng tư làm mờ).
 */
export function OrbBubble({ oc, side, perms = [], proposals = [], onProposal, voice, onDecide, onOpen, hitRef }: OrbBubbleProps) {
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
  const stateText = prop && oc.status !== "error" ? (voice ? L.propVoice : L.propWait) : oc.status === "error" ? L.error : L[oc.status];

  // Ô nhập: nhận bàn phím ngay khi bóng mở (main đã cho cửa sổ nhận focus); trả lại không-focus khi rời ô.
  useEffect(() => {
    if (!oc.open || !text) return;
    const t = setTimeout(() => input.current?.focus(), 180);
    return () => clearTimeout(t);
  }, [oc.open, text]);
  useEffect(() => { if (!oc.open) setVal(""); }, [oc.open]);
  useEffect(() => () => { if (hitRef) hitRef.current = null; }, [hitRef]);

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

  const who = cap ? (cap.who === "you" ? L.you : cap.who === "ai" ? L.ai : "") : "";
  const body = cap ? (cap.who === "error" && !cap.text ? L.micFailed : cap.text) : "";
  return (
    <div className="ocb" data-side={side} data-shown={visible ? "true" : "false"} data-status={oc.status} data-who={cap?.who ?? "none"} data-mode={oc.mode} data-perm={perm ? "true" : "false"} data-prop={prop ? "true" : "false"} aria-hidden={visible ? undefined : "true"}>
      <div className="ocb-card">
        <div className="ocb-head" role="status" aria-live="polite">
          <span className="ocb-dot" aria-hidden="true" />
          <span className="ocb-state">{stateText}</span>
        </div>
        {body && <p className="ocb-text sens">{who && <b className="ocb-who">{who}</b>}{body}</p>}
        {perm && (
          <div className="ocb-perm" ref={(el) => { if (hitRef) hitRef.current = el; }} role="group" aria-label={L.permTitle}>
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
          <div className="ocb-prop" ref={(el) => { if (hitRef) hitRef.current = el; }} role="group" aria-label={L.propTitle}>
            <p className="ocb-prop-t sens" title={prop.detail ? `${prop.text}\n${prop.detail}` : prop.text}>{clip(prop.text, 140)}{proposals.length > 1 ? <em className="ocb-more-n">{` +${proposals.length - 1}`}</em> : null}</p>
            <div className="ocb-perm-b">
              <button type="button" className="ocb-btn on" onClick={() => onProposal?.("confirm")}>{L.confirm}</button>
              <button type="button" className="ocb-btn" onClick={() => onProposal?.("dismiss")}>{L.skip}</button>
              <button type="button" className="ocb-btn ocb-icon" onClick={() => onOpen?.()} aria-label={L.review} title={L.review}><Icon name="link" size={13} /></button>
            </div>
          </div>
        )}
        {text && (
          <div className="ocb-form">
            <input ref={input} className="ocb-input" type="text" value={val} placeholder={L.placeholder} aria-label={L.placeholder} maxLength={2000} autoComplete="off" spellCheck={false}
              onChange={(e) => setVal(e.target.value)} onKeyDown={onKey}
              onFocus={() => { void window.island.invoke("island:keyboard", true).catch(() => undefined); }}
              onBlur={() => { void window.island.invoke("island:keyboard", false).catch(() => undefined); }} />
            <button type="button" className="ocb-send" disabled={!val.trim() || busy} aria-label={L.send} title={L.send}
              onMouseDown={(e) => e.preventDefault()} onClick={() => { submit(); input.current?.focus(); }}><Icon name="send" size={14} /></button>
          </div>
        )}
      </div>
    </div>
  );
}

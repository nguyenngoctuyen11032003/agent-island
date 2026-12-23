import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { useT } from "../i18n";
import { Icon } from "../icons";
import { Wave } from "../Wave";
import { VoiceOrb } from "./VoiceOrb";
import { MAX_CHAT_CHARS } from "../../core/chat-types";
import { fmt } from "./hooks";
import { fitHeight, shouldSubmit, widthChanged } from "./compose-keys";

export interface ComposerHandle { focus(toEnd: boolean): void }

/** Ô nhập tự giãn: Enter gửi, Shift+Enter xuống dòng, không gửi khi bộ gõ đang ghép dấu; nút mic / nói trực tiếp / gửi / dừng. */
export const Composer = forwardRef<ComposerHandle, {
  text: string; setText(s: string): void; onSubmit(): void; onStop(): void;
  busy: boolean; stopping: boolean; dictating: boolean; preparing?: boolean; micState: string; micLevel: number;
  onDictate(): void; onLive(): void; grab(): void; maxH: number;
  /** Gợi ý phím tắt của bóng trò chuyện, nối vào tooltip nút Live ("… · Bóng trò chuyện (Ctrl + Alt + Shift + O)"). */
  liveHint?: string;
  /** Đang đọc to ở khung chat: ô trống thì nút Gửi thành Dừng (ngắt giọng). */
  speaking?: boolean;
}>(function Composer({ text, setText, onSubmit, onStop, busy, stopping, dictating, preparing, micState, micLevel, onDictate, onLive, grab, maxH, liveHint, speaking }, ref) {
  const t = useT();
  const len = text.trim().length;
  const over = len > MAX_CHAT_CHARS;
  const showStop = busy || (!!speaking && !len);
  const ta = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: (toEnd) => { const el = ta.current; if (!el) return; el.focus({ preventScroll: true }); if (toEnd) el.setSelectionRange(el.value.length, el.value.length); } }), []);
  // Tự giãn theo nội dung (cả khi chữ được điền từ ngoài: đọc chính tả, sửa tin cuối).
  const fit = useCallback(() => {
    const el = ta.current; if (!el) return;
    // Ô trống: một dòng theo CSS (rows=1), khỏi đo. Đo ở đây ép trình duyệt xếp lại CẢ cuộc trò chuyện ngay lúc mở tab.
    if (!el.value) { el.style.height = ""; return; }
    el.style.height = "auto";
    el.style.height = `${fitHeight(el.scrollHeight, 22, maxH)}px`;
  }, [maxH]);
  useLayoutEffect(fit, [text, fit]);
  // Chiều rộng đổi (island đang mở ra, bật/tắt khung rộng): số dòng đổi theo nên phải đo lại. Lúc dựng lần đầu ô còn rất hẹp,
  // chữ gợi ý bị xuống dòng → scrollHeight lớn → ô nhập kẹt ở chiều cao tối đa cho tới khi người dùng gõ chữ.
  useEffect(() => {
    const el = ta.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => { if (widthChanged(w, el.clientWidth)) { w = el.clientWidth; fit(); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);
  return (
    <div className={`ai-compose aix-compose ${busy ? "busy" : ""} ${dictating ? "rec" : ""}`}>
      <textarea ref={ta} className="ai-input" rows={1} value={text} placeholder={dictating ? t("assistant.listeningPh") : t("assistant.ph")} onPointerDown={grab} aria-label={t("assistant.ph")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (shouldSubmit({ key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) { e.preventDefault(); onSubmit(); } }} />
      {over && <div className="aix-limit" role="alert">{fmt(t("assistant.tooLong"), { n: len, max: MAX_CHAT_CHARS })}</div>}
      <div className="ai-tools">
        {/* Mic = ĐỌC CHÍNH TẢ: chữ vào ô nhập, không tự gửi, không đọc to. */}
        <button type="button" className={`ai-tool dictate ${dictating ? "on" : ""}`} onClick={onDictate} title={dictating ? t("assistant.dictateStop") : t("assistant.dictateTip")} aria-label={dictating ? t("assistant.dictateStop") : t("assistant.dictate")} aria-pressed={dictating} aria-busy={!!preparing} style={{ ["--lvl" as string]: micLevel }}>
          {dictating && micState === "listening" ? <Wave active bars={4} size={16} /> : (dictating && micState === "transcribing") || preparing ? <span className="dots"><i /><i /><i /></span> : <Icon name="mic" size={18} />}
        </button>
        {/* Sóng âm = TRÒ CHUYỆN TRỰC TIẾP: hội thoại giọng hai chiều người và AI. */}
        <button type="button" className="ai-tool live" onClick={onLive} title={liveHint ? `${t("assistant.liveTip")} · ${liveHint}` : t("assistant.liveTip")} aria-label={t("assistant.live")}><VoiceOrb state="idle" /></button>
        {showStop
          ? <button type="button" className={`ai-send stop ${stopping ? "wait" : ""}`} onClick={onStop} disabled={stopping} aria-label={stopping ? t("assistant.stopping") : t("assistant.stop")} title={stopping ? t("assistant.stopping") : t("assistant.stop")}><Icon name="stop" size={13} /></button>
          : <button type="button" className="ai-send" onClick={onSubmit} disabled={!len || over} aria-label={t("assistant.send")} title={t("assistant.send")}><Icon name="send" size={15} /></button>}
      </div>
    </div>
  );
});

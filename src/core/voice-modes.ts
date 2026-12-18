/**
 * Hai chức năng giọng nói TÁCH BẠCH (xem NOTES/voice-better.md):
 *  - "dictate" (nút mic): đọc chính tả. Nói → chữ hiện vào ô nhập, KHÔNG tự gửi, KHÔNG đọc to phản hồi.
 *  - "live" (nút sóng âm): hội thoại giọng hai chiều người ↔ AI: nghe → hiểu → trả lời bằng giọng, nói chen ngang được.
 * Tại một thời điểm chỉ chạy MỘT chế độ; chuyển qua lại phải dọn sạch chế độ cũ (mic, hàng đọc).
 */
export type VoiceMode = "idle" | "dictate" | "live";
export type VoiceEvent = "dictate-toggle" | "live-start" | "live-end" | "dictate-done";
export type VoiceEffect = "start-dictation" | "stop-dictation" | "cancel-dictation" | "start-live" | "end-live";

export function nextVoiceMode(cur: VoiceMode, ev: VoiceEvent): { mode: VoiceMode; effects: VoiceEffect[] } {
  switch (ev) {
    case "dictate-toggle":
      // Đang trò chuyện trực tiếp thì ô nhập không hiện, phím tắt dictation bị bỏ qua (không lẫn hai luồng).
      if (cur === "live") return { mode: cur, effects: [] };
      return cur === "dictate" ? { mode: "dictate", effects: ["stop-dictation"] } : { mode: "dictate", effects: ["start-dictation"] };
    case "live-start":
      if (cur === "live") return { mode: cur, effects: [] };
      return { mode: "live", effects: cur === "dictate" ? ["cancel-dictation", "start-live"] : ["start-live"] };
    case "live-end":
      return cur === "live" ? { mode: "idle", effects: ["end-live"] } : { mode: cur, effects: [] };
    case "dictate-done":
      return cur === "dictate" ? { mode: "idle", effects: [] } : { mode: cur, effects: [] };
  }
}

/** Chỉ trò chuyện trực tiếp (và lượt nói một lần bằng phím tắt) mới đọc to phản hồi; đọc chính tả không bao giờ đọc. */
export function repliesAreSpoken(mode: "dictate" | "oneshot" | "live" | null): boolean { return mode === "live" || mode === "oneshot"; }

/** Trạng thái của biểu tượng trò chuyện (nghỉ / nghe / nghĩ / nói). */
export type OrbState = "idle" | "listening" | "thinking" | "speaking";
export function orbStateOf(phase: "listening" | "transcribing" | "thinking" | "speaking" | "waiting"): OrbState {
  if (phase === "listening") return "listening";
  if (phase === "speaking") return "speaking";
  if (phase === "thinking" || phase === "transcribing") return "thinking";
  return "idle";
}

/** Trạng thái nút đọc chính tả: dùng cho aria-label/giao diện. */
export type DictateUi = "idle" | "preparing" | "listening" | "transcribing";
export function dictateUi(dictating: boolean, mic: "idle" | "listening" | "transcribing", engineBusy: boolean): DictateUi {
  if (!dictating) return "idle";
  if (mic === "transcribing") return "transcribing";
  if (mic === "listening") return "listening";
  return engineBusy ? "preparing" : "listening";
}

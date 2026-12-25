/**
 * Kênh giữa màn Trợ lý (đang giữ mic/giọng đọc, ẩn dưới bóng nhỏ) và bóng nói nhỏ (orb/MiniBubble.tsx).
 * Trạng thái lấy từ state của AssistantView chứ không đọc DOM: DOM đổi theo màn (khung việc, màn Live) và không cho biết lượt nghe một lần.
 */
import { useSyncExternalStore } from "react";

export interface BubbleSay { id: string; text: string; error?: boolean }
export interface BubbleState {
  mic: "idle" | "opening" | "listening" | "transcribing";
  live: boolean; busy: boolean; speaking: boolean; task: boolean;
  /** Câu trợ lý vừa nói (chỉ tin của LẦN CHẠY NÀY, không lấy lịch sử nạp lại). */
  say: BubbleSay | null;
  /** Id tin đang có đề xuất chờ duyệt thuộc lần chạy này: thẻ cũ trong lịch sử không được hiện hay duyệt từ bóng. */
  freshAsk: boolean;
}
const EMPTY: BubbleState = { mic: "idle", live: false, busy: false, speaking: false, task: false, say: null, freshAsk: false };

let state = EMPTY;
const subs = new Set<() => void>();
export function publishBubble(patch: Partial<BubbleState>) {
  if (!(Object.keys(patch) as (keyof BubbleState)[]).some((k) => state[k] !== patch[k])) return;
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}
/** Tin đã tắt (bấm ✕, hết giờ, hay đã xem trong island): chữ còn chảy tới cũng không hiện lại. */
let dismissed = "";
export function bubbleDismiss() { if (state.say) { dismissed = state.say.id; publishBubble({ say: null }); } }
export function bubbleSay(id: string, text: string, error = false) {
  if (!text || id === dismissed || (state.say?.id === id && state.say.text === text)) return;
  publishBubble({ say: { id, text, ...(error ? { error } : {}) } });
}
export const bubbleNow = (): BubbleState => state;
export function useBubble(): BubbleState {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, bubbleNow, () => EMPTY);
}

/** once: nghe một câu; live: mic mở liên tục; done: nói xong rồi, gửi; off: tắt mic. */
export type MicCommand = "once" | "live" | "done" | "off";
const micSubs = new Set<(c: MicCommand) => void>();
export function requestMic(c: MicCommand) { micSubs.forEach((f) => f(c)); }
export function onMicRequest(f: (c: MicCommand) => void) { micSubs.add(f); return () => { micSubs.delete(f); }; }

/** App ghi lúc vẽ (trước mọi effect của cây con): bóng nhỏ đang thay viên thuốc. */
let mode = false;
export const setBubbleMode = (v: boolean) => { mode = v; };
export const bubbleModeNow = (): boolean => mode;

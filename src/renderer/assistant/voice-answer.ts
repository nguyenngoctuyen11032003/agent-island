/**
 * Nối TRẢ LỜI THẺ BẰNG GIỌNG NÓI vào khung trợ lý: thẻ nào đang chờ, lượt nghe nào gắn với thẻ nào, tự mở một lượt nghe,
 * đọc lời nhắc và dòng gợi ý trên thẻ điều khiển máy. Mọi quyết định nằm ở core/voice-approval.ts; ở đây chỉ có đồng hồ, mic và IPC.
 *
 * Chỉ chạy khi cây trợ lý còn được dựng (island đang mở ở tab trợ lý, hoặc được giữ vì đang Live/đang đọc). Island thu về viên
 * và không Live thì không có mic: thẻ chỉ trả lời bằng nút (thẻ quyền hay thẻ điều khiển máy trong bong bóng chat).
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { CuPromptView, CuStatusView } from "../../core/cu/types";
import {
  captureFloor, clampPreMs, judgeApproval, needsNewTurn, noticeKey, pickAsk, planAnswerTurn, voiceRecently,
  type HeardTurn, type Judgement, type PermItem, type VoiceAsk,
} from "../../core/voice-approval";
import { cueEndsAt } from "../audio-busy";
import { cuClient } from "../cu/client";
import { promptOf } from "../cu/model";
import type { MicMode } from "./live-mic";

/** Nhớ qua các lần dựng lại island: lần gần nhất yêu cầu bằng giọng, số lượt đã tự mở / được phép cho mỗi thẻ, thẻ đã đọc lời nhắc. */
const memory = { lastVoiceAt: 0, tries: new Map<string, number>(), allowed: new Map<string, number>(), said: new Set<string>() };
export const noteVoiceRequest = (): void => { memory.lastVoiceAt = performance.now(); };
export const noteTypedRequest = (): void => { memory.lastVoiceAt = 0; };

/** Thẻ điều khiển máy đang chờ trả lời (null = không có). Chỉ đổi khi sang thẻ khác. */
export function useCuPrompt(): CuPromptView | null {
  const [prompt, setPrompt] = useState<CuPromptView | null>(null);
  useEffect(() => {
    let alive = true, pushed = false;
    const take = (s: CuStatusView | null) => { const n = promptOf(s); setPrompt((prev) => (prev && n && prev.id === n.id ? prev : n)); };
    const off = cuClient.onState((s) => { pushed = true; take(s); });
    void cuClient.status().then((s) => { if (alive && !pushed) take(s); });
    return () => { alive = false; off(); };
  }, []);
  return prompt;
}

export interface Cards {
  cu: CuPromptView | null;
  /** Thẻ quyền của chế độ làm việc ĐANG HIỆN trên màn trợ lý. */
  perms: PermItem[];
  /** Đề xuất đang chờ ở tin cuối của cuộc trò chuyện. */
  chat: { msgId: string; indices: number[]; types?: string[] } | null;
  /** Lúc hỏi "Mở X nhé?" (0 = không hỏi). */
  appAskedAt: number;
}

export type Turn = HeardTurn & { /** Lượt do app tự mở để nghe câu trả lời. */ auto: boolean };

export function useVoiceAsk(cards: Cards, speaking: boolean, o: { ttsBusy(): boolean; capturing(): boolean }) {
  const ask: VoiceAsk | null = pickAsk(cards);
  const shown = useRef({ id: "", at: 0 });
  if ((ask?.id ?? "") !== shown.current.id) shown.current = { id: ask?.id ?? "", at: performance.now() };
  const state = useRef({ ...cards, ask, shownAt: shown.current.at });
  state.current = { ...cards, ask, shownAt: shown.current.at };
  const turn = useRef<Turn | null>(null);
  const spokeAt = useRef(-Infinity);
  const wasSpeaking = useRef(false);
  const opts = useRef(o);
  opts.current = o;
  useEffect(() => {
    if (speaking) {
      wasSpeaking.current = true;
      if (turn.current && opts.current.capturing()) turn.current.overlapTts = true; // trợ lý đọc đè lên lúc mic đang thu
    } else if (wasSpeaking.current) { wasSpeaking.current = false; spokeAt.current = performance.now(); }
  }, [speaking]);

  /** Mở một lượt nghe: ghi lại thẻ đang hiện và mốc âm thanh sớm nhất; trả đoạn lấy lại phía trước (đã cắt). */
  const begin = useCallback((preMs: number, bargeAt: number | null): number => {
    const now = performance.now(), { ask: a, shownAt } = state.current;
    const bargeIn = bargeAt !== null && now - bargeAt <= 3000;
    const ttsEndedAt = opts.current.ttsBusy() ? Infinity : spokeAt.current;
    const pre = bargeIn ? preMs : clampPreMs(preMs, now, a, shownAt, ttsEndedAt);
    turn.current = { askId: a?.id ?? null, startedAt: now - pre, bargeIn, overlapTts: false, ttsEndedAt, auto: false };
    return pre;
  }, []);
  /** Còn phải chờ bao lâu thì âm thanh mới tính được là câu trả lời cho thẻ đang hiện. */
  const waitMs = useCallback((): number => {
    const { ask: a, shownAt } = state.current;
    return a ? Math.max(0, captureFloor(a, shownAt, spokeAt.current) - performance.now()) : 0;
  }, []);
  const judge = useCallback((text: string, heard: Turn | null, lowTrust: boolean): Judgement => {
    const { ask: a, shownAt } = state.current;
    return a && heard ? judgeApproval(text, a, heard, { shownAt, lowTrust }) : { kind: "none" };
  }, []);
  return { ask, state, turn, begin, waitMs, judge, ttsBusy: () => opts.current.ttsBusy() };
}

export function useAnswerTurns(v: ReturnType<typeof useVoiceAsk>, o: {
  mic: { state: string; heard(): boolean; cancel(): void };
  micMode: MutableRefObject<MicMode>;
  listen(mode: "oneshot"): boolean;
  live: boolean; voiceReady: boolean; speaking: boolean; busy: boolean; dictating: boolean;
  /** Đọc to / hiện lời nhắc về thẻ vừa hiện. */
  notice(key: NonNullable<ReturnType<typeof noticeKey>>): void;
}) {
  const id = v.ask?.id ?? null;
  /** Đổi giá trị để vòng nghe chạy lại sau khi hủy một lượt chưa kịp ghi (trạng thái mic không đổi). */
  const [seq, setSeq] = useState(0);
  const [answering, setAnswering] = useState(false);
  const ref = useRef(o);
  ref.current = o;

  // Thẻ đổi: lượt Live / lượt tự mở đang nghe mà chưa ra tiếng nói thì mở lại cho đúng thẻ.
  useEffect(() => {
    const { mic, micMode } = ref.current, turn = v.turn.current, mode = micMode.current;
    if (!turn || (mode !== "live" && mode !== "oneshot") || (mode === "oneshot" && !turn.auto)) return;
    if (mic.state === "transcribing" || mic.heard()) return;
    const { ask, shownAt } = v.state.current;
    if (ask ? !needsNewTurn(turn, ask, shownAt) : !turn.auto) return;
    micMode.current = null; v.turn.current = null; mic.cancel(); setAnswering(false); setSeq((n) => n + 1);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lời nhắc: mỗi thẻ chặn việc đọc một lần, chỉ khi đang Live hoặc người dùng vừa nói bằng giọng.
  useEffect(() => {
    const { ask } = v.state.current;
    const key = ask ? noticeKey(ask) : null;
    if (!ask || !key || memory.said.has(ask.id)) return;
    if (!ref.current.live && !voiceRecently(memory.lastVoiceAt, performance.now())) return;
    memory.said.add(ask.id);
    ref.current.notice(key);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Thẻ hiện lúc mic rảnh và yêu cầu gần nhất là bằng giọng: tự mở một lượt nghe câu trả lời.
  useEffect(() => {
    const { ask } = v.state.current;
    if (!ask) return;
    const plan = () => planAnswerTurn({
      ask, live: ref.current.live, voiceReady: ref.current.voiceReady, lastVoiceAt: memory.lastVoiceAt, now: performance.now(), tries: memory.tries.get(ask.id) ?? 0, allowed: memory.allowed.get(ask.id) ?? 1,
      micIdle: ref.current.mic.state === "idle" && ref.current.micMode.current === null, speaking: ref.current.speaking || v.ttsBusy(), busy: ref.current.busy, dictating: ref.current.dictating,
    });
    if (plan() !== "listen") return;
    let timer: ReturnType<typeof setTimeout>;
    const open = () => {
      const cue = cueEndsAt() - performance.now();
      if (cue > 0) { timer = setTimeout(open, cue + 50); return; } // âm báo đang kêu: không mở mic cắt ngang nó
      if (v.state.current.ask?.id !== ask.id || plan() !== "listen") return;
      memory.tries.set(ask.id, (memory.tries.get(ask.id) ?? 0) + 1);
      if (!ref.current.listen("oneshot")) return;
      if (v.turn.current) v.turn.current.auto = true;
      setAnswering(true);
    };
    timer = setTimeout(open, Math.max(50, v.waitMs()));
    return () => clearTimeout(timer);
  }, [id, o.live, o.voiceReady, o.mic.state, o.speaking, o.busy, o.dictating, seq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (answering && o.mic.state === "idle" && o.micMode.current === null) setAnswering(false); }, [o.mic.state]); // eslint-disable-line react-hooks/exhaustive-deps

  // Gợi ý "nói đồng ý hoặc thôi": chỉ khi lúc này nói được thật.
  const hint = !!v.ask && v.ask.tier !== "button" && o.voiceReady && !o.dictating && (o.live || o.mic.state === "listening");
  const cuHint = hint && v.ask?.source === "cu" ? v.ask.id.slice("cu:".length) : null;
  useEffect(() => {
    if (!cuHint) return;
    void cuClient.voiceHint(cuHint, true);
    return () => { void cuClient.voiceHint(cuHint, false); };
  }, [cuHint]);

  /** Câu vừa rồi không tính được: cho tự mở thêm đúng một lượt cho thẻ này. */
  const again = useCallback((askId: string) => { memory.allowed.set(askId, 2); setSeq((n) => n + 1); }, []);
  return { seq, answering, hint, again };
}

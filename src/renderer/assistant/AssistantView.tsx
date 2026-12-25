import { AnimatePresence } from "motion/react";
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { visibleText } from "../../core/actions";
import { MAX_CHAT_CHARS, type ConversationSummary } from "../../core/chat-types";
import { PROVIDER_IDS, type ChatSendOptions, type ProviderId } from "../../core/provider-types";
import { FIRST_CHUNK_MIN, plainForSpeech, SentenceChunker } from "../../core/speech";
import { ECHO_TAIL_MS, liveListenDelay } from "../../core/live-timing";
import { cueEndsAt } from "../audio-busy";
import type { Snapshot } from "../../core/types";
import { cardReply, voiceTargets, voiceVerdict, type VoiceVerdict } from "../../core/voice-intent";
import type { Judgement } from "../../core/voice-approval";
import { doubtful } from "../../core/stt-trust";
import { cuClient } from "../cu/client";
import { noteTypedRequest, noteVoiceRequest, useAnswerTurns, useCuPrompt, useVoiceAsk } from "./voice-answer";

/** Hỏi "Mở X nhé?" bằng giọng: quá thời gian này mà chưa trả lời thì coi như bỏ. */
const OPEN_APP_TTL_MS = 20_000;
import { appendDictation } from "../../core/voice-engine";
import { liveIdle } from "../../core/activity-holds";
import { END_ASK_WINDOW_MS, endReplies, endStep } from "../../core/voice-end-intent";
import { liveErrorPolicy } from "../../core/voice-live-policy";
import { announceActivityEnd, getAssistantDraft, getAssistantEdit, setAssistantDraft, setAssistantEdit, setHold, touchHold, type AssistantEdit } from "../holds";
import { mergeDraft, pickSpeechId } from "./input-rules";
import { PermQueue } from "../permq/PermQueue";
import { windowActions } from "../permq/actions";
import { permDefaults } from "../permq/defaults";
import { useNow } from "../useSnapshot";
import { useT, type Lang } from "../i18n";
import { AppLogo, Icon } from "../icons";
import { isWide, onEndLiveRequest, onInterruptRequest, onLiveRequest, onOrbText, onWide, pinIsland, setWide } from "../liveBus";
import { bubbleModeNow, bubbleSay, onMicRequest, publishBubble, type MicCommand } from "../bubbleBus";
import { setDoneSilence } from "../../core/stt-turn";
import { Speaker } from "../speaker";
import { flushTrace, initTrace, traceBegin, traceBind, traceMark } from "./voice-trace";
import { useBargeIn } from "../useBargeIn";
import { isFiller, parseTaskCommand } from "../../core/task-talk";
import { parseWebIntent } from "../../core/web-intent";
import { MicLevel, MicSession, type MicPrefs, useVoice } from "../voiceClient";
import { prerollMs } from "../../core/preroll";
import { pickAuto, type AutoPick } from "./auto-model";
import { StreamAnnouncer } from "./announce";
import { chatReducer, initialChat, lastUser, modelChangeIds, type ChatAct, type UiMessage } from "./chat-state";
import { Composer, type ComposerHandle } from "./Composer";
import { Drawer } from "./Drawer";
import { Outgoing } from "./OutgoingRow";
import { toChoice } from "./outgoing-model";
import { LOGIN_CMD, type ErrorAction } from "./errors";
import { fmt, useFrameBatch, useOnline, usePrefs, useProviders } from "./hooks";
import { orbAction, routeProblem, routeTranscript, type MicMode } from "./live-mic";
import { LiveView, type LivePhase, type VoiceStatus } from "./LiveView";
import { failureText, hintText, type SttPlan } from "./voice-problems";
import { useWinDictation } from "./useWinDictation";
import { MessageItem, type MessageHandlers } from "./MessageItem";
import { ModelPicker } from "./ModelPicker";
import { findModel, providerState, shortName, usable, type ModelChoice } from "./models";
import { nearBottom, stickAfterScroll, stickEnd } from "./scroll";
import { parseOrbChatSettings, withHotkey } from "../../core/orb-chat";
import { orbChatLabels } from "../orb/useOrbChat";
import * as io from "./transport";
import { WorkView } from "./WorkView";
import { useWork, workApi } from "./work-hooks";
import { useWt } from "./work-i18n";

let handledListen = 0;
/** Số tin dựng khi mở (đủ hơn một màn, để tab mở trong một khung hình) và số tin thêm mỗi lần cuộn lên gần đầu. */
const RENDER_WINDOW = 14;
const OLDER_STEP = 30;
/** Đang trò chuyện mà tin nhiều lên: giữ các tin đã dựng tới mức này rồi mới bỏ bớt từ đầu. */
const RENDER_MAX = 60;
const SWITCH_CODES = new Set(["not_installed", "not_logged_in", "rate_limited"]);

export function AssistantView({ snap, focusSignal, autoListen, setToast }: { snap: Snapshot; focusSignal: number; autoListen: number; setToast(m: string): void }) {
  const t = useT();
  const lang: Lang = snap.settings.language === "en" ? "en" : "vi";
  const settings = snap.settings as Snapshot["settings"] & { bargeIn?: boolean; voiceLang?: Lang; speak?: boolean };
  const [prefs, updatePrefs] = usePrefs();
  const prov = useProviders(prefs);
  const online = useOnline();

  const [st, dispatch] = useReducer(chatReducer, initialChat);
  const push = useFrameBatch<ChatAct>((acts) => dispatch(acts.length === 1 ? acts[0]! : { type: "batch", acts }));
  const [list, setList] = useState<ConversationSummary[]>([]);
  const [listStatus, setListStatus] = useState<"loading" | "ready" | "error">("loading");
  const [drawer, setDrawer] = useState(false);
  // Cuộc trò chuyện dài: chỉ dựng phần cuối (RENDER_WINDOW tin), tin cũ hơn tự nối thêm khi cuộn lên gần đầu (hoặc bấm nút).
  const [shown, setShown] = useState(RENDER_WINDOW);
  const first = useRef<{ conv: string | null; at: number }>({ conv: null, at: 0 });
  const olderAnchor = useRef<{ h: number; top: number } | null>(null);
  const [picker, setPicker] = useState(false);
  // Bản nháp sống sót qua việc thu gọn island (cây trợ lý bị gỡ khỏi trang): đọc lại từ kho nhớ trong bộ nhớ.
  const [text, setText] = useState(getAssistantDraft);
  useEffect(() => { setAssistantDraft(text); }, [text]);
  const [edit, setEdit] = useState<AssistantEdit | null>(getAssistantEdit);
  useEffect(() => { setAssistantEdit(edit); }, [edit]);
  /** Chỉ là "đang sửa" khi đúng cuộc đã bấm Sửa (dựng lại island: chờ cuộc đó nạp xong). */
  const editing = !!edit && edit.convId === st.convId;
  /** Gửi thất bại: trả chữ về ô (ghi cả kho nháp, phòng khi cây đã bị gỡ lúc chờ). */
  const restore = useCallback((q: string) => { setAssistantDraft(mergeDraft(getAssistantDraft(), q)); setText((cur) => mergeDraft(cur, q)); }, []);
  /** Cuộc đang được main trả lời (có thể KHÁC cuộc đang xem). */
  const [running, setRunning] = useState<string | null>(null);
  /** Tin trợ lý vừa tới qua luồng (chưa đọc to). */
  const fresh = useRef(new Set<string>());
  /** Tin báo "đã dừng" (chat:stream `silent`): hiện chữ, không đọc to. */
  const quiet = useRef(new Set<string>());
  const [draft, setDraft] = useState<ModelChoice>(prefs.model);
  const [confirm, setConfirm] = useState<{ q: string; opts: ChatSendOptions; from: ProviderId; to: ProviderId } | null>(null);
  const [failed, setFailed] = useState<ProviderId | undefined>();
  // "Sẽ gửi": mục hộp thư được chọn CHO LƯỢT NÀY (không nhớ lại; mặc định không có mục nào).
  const [inboxPick, setInboxPick] = useState<string[]>([]);
  const choiceRef = useRef(toChoice(prefs.ctx, inboxPick));
  choiceRef.current = toChoice(prefs.ctx, inboxPick);
  const [cli, setCli] = useState<{ found: boolean } | null>(null);
  const [jump, setJump] = useState(false);
  // giọng nói
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  const [tts, setTts] = useState<{ installing: boolean; progress?: { pct: number } }>({ installing: false });
  const [live, setLive] = useState(false);
  const [work, setWork] = useState(false);
  const wk = useWork();
  const { t: tw } = useWt();
  const workOn = !!wk.status?.settings.enabled && !!wk.status.availability.available;
  // Việc giao từ chat (thao tác máy / làm việc thật): vẫn phải thấy tiến độ + nút Dừng dù Chế độ làm việc đang tắt.
  const chatRun = wk.run && (wk.run.computer || wk.run.chat) ? wk.run : null;
  const workOk = workOn || !!chatRun;
  const computerRunId = chatRun?.computer ? chatRun.id : undefined;
  useEffect(() => { if (computerRunId && !bubbleModeNow()) setWork(true); }, [computerRunId]);
  // Làm việc thật: mở khung tiến độ khi agent đang làm (trừ lúc nói chuyện trực tiếp: Live giữ nguyên, thẻ duyệt hiện trên Live);
  // xong lượt thì về lại chat, nơi báo cáo vừa được thêm thành tin trả lời.
  const chatWorkBusy = !!chatRun?.chat && (chatRun.state === "starting" || chatRun.state === "running" || chatRun.state === "waiting");
  const chatWorkId = chatRun?.chat ? chatRun.id : undefined;
  const wasChatWork = useRef(false);
  useEffect(() => {
    if (chatWorkBusy && !live && !bubbleModeNow()) { wasChatWork.current = true; setWork(true); }
    else if (!chatWorkBusy && wasChatWork.current) { wasChatWork.current = false; setWork(false); }
  }, [chatWorkBusy, chatWorkId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void wk.refresh(); }, [focusSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  const [speaking, setSpeaking] = useState(false);
  const [caption, setCaption] = useState({ you: "", ai: "" });
  /** Lệnh "mở <ứng dụng>" bằng giọng đang chờ người dùng đồng ý (nói "đồng ý"/"thôi"); hết hạn sau OPEN_APP_TTL_MS. */
  const pendingApp = useRef<{ label: string; at: number } | null>(null);
  /** Cùng mốc với pendingApp.at, giữ trong state để câu hỏi này cũng được tự mở một lượt nghe (0 = không hỏi). */
  const [appAskedAt, setAppAskedAt] = useState(0);
  useEffect(() => { if (!appAskedAt) return; const id = setTimeout(() => setAppAskedAt(0), OPEN_APP_TTL_MS); return () => clearTimeout(id); }, [appAskedAt]);
  const [dictating, setDictating] = useState(false);
  const barge = settings.bargeIn !== false;

  const composerRef = useRef<ComposerHandle>(null);
  const histBtn = useRef<HTMLButtonElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  // Island không nhận bàn phím mặc định: bấm vào ô nhập thì xin bàn phím rồi focus lại (giữ nguyên vị trí con trỏ).
  const grab = useCallback(() => { void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => composerRef.current?.focus(false), 40), () => undefined); }, []);
  const stick = useRef(true);
  // Mở rộng / thu nhỏ khung (liveBus, từ main #5): đổi cỡ ngay, nội dung vẫn hiện. FLIP của khung island giữ chữ không nhảy dòng theo từng khung hình;
  // đang bám đáy thì ResizeObserver của khung tin nhắn (bên dưới) bám tiếp.
  const [wide, setWideState] = useState(isWide);
  useEffect(() => onWide(setWideState), []);
  const toggleWide = () => {
    if (!wide) pinIsland();
    setWide(!wide);
  };
  const busy = st.status !== "idle";
  const elsewhere = !busy && !!running && running !== st.convId;
  // Việc trợ lý đang làm trên máy: "dừng vẽ", "dừng lại" lúc này là nói về việc đó, không phải kết thúc cuộc trò chuyện.
  const task = chatRun && (chatRun.state === "starting" || chatRun.state === "running" || chatRun.state === "waiting") ? { task: chatRun.task, state: "running" as const, steers: [] } : null;
  const live$ = useRef({ convId: st.convId, activeId: st.activeId, busy, elsewhere, live, msgs: st.msgs, speaking, task });
  live$.current = { convId: st.convId, activeId: st.activeId, busy, elsewhere, live, msgs: st.msgs, speaking, task };
  /** Người dùng nói chen khi trợ lý còn đang trả lời: vẫn mở lượt nghe (không chờ trả lời xong). */
  const [over, setOver] = useState(false);
  /** Câu trả lời tới trong lúc bạn đang nói: giữ lại chưa đọc; bạn chỉ ậm ừ thì đọc tiếp, nói câu mới thì bỏ. */
  const held = useRef<string[] | null>(null);
  /** Tin trả lời đã bị câu nói mới thay thế: không đọc to nữa. */
  const muted = useRef<string | null>(null);
  const speakRef = useRef(false);
  const wasLive = useRef(false);
  /** Lần cuối bạn còn "đang trò chuyện" (nói, nghe thấy tiếng, trợ lý đang nghĩ/nói, chạm quả cầu): gốc của hạn im lặng. */
  const engaged = useRef(performance.now());
  /** Số lỗi trợ lý liên tiếp trong lúc nói trực tiếp (liveErrorPolicy). */
  const liveErrs = useRef(0);
  const micMode = useRef<MicMode>(null);
  const noSpeech = useRef(0);
  /** i-live: người dùng nói ý kết thúc ("kết thúc đi", "tạm biệt"...): trợ lý chào ngắn rồi tự dừng sạch. `endAsk` = lúc trợ lý hỏi lại "bạn muốn dừng chứ?" (0 = không chờ). */
  const [ending, setEnding] = useState(false);
  const endAsk = useRef(0);
  Speaker.piperReady = !!snap.settings.ttsReady;
  Speaker.rawText = !!snap.settings.ttsRaw;
  const voiceLang: Lang = settings.voiceLang === "en" ? "en" : "vi";
  const voiceLangRef = useRef(voiceLang);
  voiceLangRef.current = voiceLang;
  const speaker = useRef<Speaker>(null!);
  speaker.current ??= new Speaker(voiceLang);
  const talk = parseOrbChatSettings(snap.settings.features?.orbchat);
  speaker.current.rate = talk.rate / 100;
  setDoneSilence(talk.quickEnd);
  /** Tin trả lời nhận được trong LẦN CHẠY NÀY (không phải lịch sử nạp lại): bóng nhỏ chỉ hiện và cho duyệt những tin này. */
  const seenSay = useRef(new Set<string>());
  /** Mic liên tục đã im quá lâu: câu kế tiếp coi là chưa chắc của bạn (tivi, người khác), hiện thẻ thay vì tự làm. */
  const longQuiet = useRef(false);
  // Đổi ngôn ngữ giọng trong Cài đặt: dừng giọng cũ, dùng giọng mới ngay (trước đây phải mở lại app).
  const [, voicesLoaded] = useReducer((n: number) => n + 1, 0);
  const spLang = useRef(voiceLang);
  useEffect(() => {
    if (spLang.current === voiceLang) return;
    spLang.current = voiceLang;
    speaker.current.cancel(); setSpeaking(false);
    speaker.current = new Speaker(voiceLang);
    voicesLoaded(); // giọng thay SAU khi vẽ: vẽ lại để dòng "chưa có giọng đọc" theo giọng mới
  }, [voiceLang]);
  // Giọng của hệ điều hành nạp muộn (getVoices() rỗng lúc đầu): vẽ lại khi có, để không báo nhầm "chưa có giọng đọc".
  useEffect(() => {
    const ss = window.speechSynthesis;
    if (!ss) return;
    ss.addEventListener("voiceschanged", voicesLoaded);
    return () => ss.removeEventListener("voiceschanged", voicesLoaded);
  }, []);

  /* ---------- trả lời thẻ bằng giọng nói (voice-answer.ts) ---------- */
  const cuPrompt = useCuPrompt();
  // Thẻ quyền chỉ tính khi khung tiến độ đang hiện: không duyệt bằng giọng thứ người dùng không nhìn thấy.
  // Bóng nhỏ: chỉ khi đúng MỘT thẻ đang hiện trên bóng, và chỉ thẻ đó.
  const bubblePerm = bubbleModeNow() && snap.permissions.length === 1 ? snap.permissions[0]!.id : 0;
  const permItems = (work && workOk) || bubblePerm ? (wk.run?.items ?? []).flatMap((i) => (i.k === "perm" && i.state === "pending" && i.permId > 0 && ((work && workOk) || i.permId === bubblePerm) ? [{ permId: i.permId, tool: i.tool, summary: i.summary, danger: i.danger }] : [])) : [];
  const tailMsg = st.msgs.at(-1) as UiMessage | undefined;
  const chatPending = (tailMsg?.actions ?? []).flatMap((a, i) => (a.state === "pending" ? [i] : []));
  const va = useVoiceAsk(
    { cu: cuPrompt, perms: permItems, chat: tailMsg && chatPending.length && (!bubbleModeNow() || seenSay.current.has(tailMsg.id)) ? { msgId: tailMsg.id, indices: chatPending, types: chatPending.map((i) => tailMsg.actions![i]!.action.type) } : null, appAskedAt },
    speaking,
    { ttsBusy: () => speaker.current.busy, capturing: () => micMode.current !== null && micRef.current?.state !== "transcribing" },
  );

  /* ---------- model đang dùng ---------- */
  const stored = st.convId ? prefs.conv[st.convId] : undefined;
  const choice: ModelChoice = stored ?? (st.convId ? prefs.model : draft);
  const autoOn = prefs.auto;
  const stateOf = useCallback((p: ProviderId) => (prov.providers ? providerState(prov.providers.find((s) => s.id === p)) : "unknown"), [prov.providers]);
  const choose = useCallback((c: ModelChoice) => {
    setDraft(c);
    const id = live$.current.convId;
    updatePrefs((p) => {
      const conv = { ...p.conv };
      if (id) { if (c === "auto") delete conv[id]; else conv[id] = c; }
      return { ...p, model: c, conv };
    });
    if (id && c !== "auto") void io.setConvModel(id, c.id, c.provider);
  }, [updatePrefs]);
  const withEffort = (m: { efforts?: unknown[] } | undefined, o: ChatSendOptions): ChatSendOptions => (m?.efforts?.length && prefs.effort ? { ...o, effort: prefs.effort } : o);
  const resolve = useCallback((q: string, prefer?: ProviderId): { opts: ChatSendOptions; pick?: AutoPick } => {
    if (choice === "auto" || prefer) {
      if (!prov.models.length) return { opts: {} };
      const pick = pickAuto({ text: q, models: prov.models, providers: prov.providers ?? undefined, prefer: prefer ?? "claude", failed: prefer ? undefined : failed });
      return { opts: pick.model ? withEffort(pick.model, { model: pick.model.id, provider: pick.model.provider, auto: true }) : {}, pick };
    }
    return { opts: withEffort(findModel(prov.models, choice), { model: choice.id, provider: choice.provider }) };
  }, [choice, prov.models, prov.providers, failed, prefs.effort]); // eslint-disable-line react-hooks/exhaustive-deps
  const deferredText = useDeferredValue(text);
  const autoHint = useMemo(() => (choice === "auto" && autoOn && deferredText.trim() ? resolve(deferredText).pick : undefined), [choice, autoOn, deferredText, resolve]);
  const curProvider: ProviderId = choice !== "auto" ? choice.provider : autoHint?.model?.provider ?? "claude";
  const otherOf = useCallback((p: ProviderId): ProviderId | null => PROVIDER_IDS.find((x) => x !== p && prov.models.some((m) => m.provider === x) && usable(stateOf(x))) ?? null, [prov.models, stateOf]);

  /* ---------- tải ban đầu + sự kiện ---------- */
  const refresh = useCallback(async () => {
    const l = await io.listChecked();
    if (l === null) setListStatus("error"); else { setList(l); setListStatus("ready"); }
  }, []);
  const refreshSoon = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scheduleRefresh = useCallback(() => { clearTimeout(refreshSoon.current); refreshSoon.current = setTimeout(() => void refresh(), 150); }, [refresh]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const checked = await io.listChecked();
      if (!alive) return;
      const l = checked ?? [];
      setList(l); setListStatus(checked === null ? "error" : "ready");
      const s = await io.status();
      if (alive && s.busy) setRunning((r) => r ?? s.convId);
      if (freshRef.current) return; // bóng trò chuyện đã mở phiên MỚI: không nạp lại hội thoại gần nhất (không kéo ngữ cảnh cũ)
      const id = s.busy && s.convId ? s.convId : !live$.current.convId && l[0] && Date.now() - l[0].updatedAt < 6 * 3600_000 ? l[0].id : null;
      if (!id || !alive) return;
      const c = await io.get(id);
      // Qua cùng hàng đợi khung hình với sự kiện stream: chữ tới TRƯỚC bản chụp không bị cộng hai lần.
      if (c && alive && !freshRef.current && (s.busy || !live$.current.convId)) push({ type: "load", conv: c, busy: s.busy && s.convId === c.id });
    })();
    void window.island.invoke<VoiceStatus>("voice:status").then((v) => alive && setVoice(v), () => undefined);
    const offVoice = window.island.onVoice((ev) => { if (ev?.type === "voice") setVoice((v) => ({ ...(v ?? { ready: false, installing: false }), ...ev.status })); else if (ev?.type === "tts") setTts(ev.status); });
    void window.island.invoke<{ installing: boolean; progress?: { pct: number } }>("tts:status").then((s) => alive && setTts(s), () => undefined);
    const offLegacy = io.onLegacy((ev) => {
      // Chữ chỉ lấy từ chat:stream (đã gộp theo nhịp): delta từng token của kênh cũ làm vẽ lại + phân tích markdown mỗi token.
      if (ev.type === "delta") return;
      push({ type: "legacy", ev });
      if (ev.type === "start") setRunning(ev.convId);
      else if (ev.type === "done" || ev.type === "error") setRunning((r) => (r === ev.convId ? null : r));
      if (ev.type === "start" || ev.type === "done" || ev.type === "error") scheduleRefresh();
    });
    const offStream = io.onStream((p) => {
      if (p.silent) {
        quiet.current.add(p.msgId);
        // Màn nói trực tiếp chỉ hiện phụ đề: đưa chữ lên đó (đường đọc to, nơi thường đặt phụ đề, bỏ qua tin này).
        if (p.t === "done" && p.convId === live$.current.convId && live$.current.live) setCaption({ you: lastUser(live$.current.msgs)?.content ?? "", ai: plainForSpeech(visibleText(p.text), voiceLangRef.current) });
      } else if (p.t === "start" && p.convId === live$.current.convId) fresh.current.add(p.msgId);
      seenSay.current.add(p.msgId);
      push({ type: "stream", p });
      if (p.t === "done" || p.t === "error") scheduleRefresh();
    });
    return () => { alive = false; offVoice(); offLegacy(); offStream(); clearTimeout(refreshSoon.current); speaker.current.cancel(); };
  }, [push, scheduleRefresh]);
  useEffect(() => { if (snap.settings.assistantProvider === "cli" && prov.providers === null) void window.island.invoke<{ found: boolean }>("assistant:cli-status").then(setCli, () => undefined); }, [snap.settings.assistantProvider, prov.providers]);
  useEffect(() => { if (focusSignal && !live$.current.live) setTimeout(() => composerRef.current?.focus(true), 120); }, [focusSignal]);
  // Bóng trò chuyện với AI (phím tắt): phiên MỚI (`fresh`), có/không bật mic (`live`), dừng Live theo đường chuẩn, và ô nhập gọn gửi chữ vào đúng cuộc hội thoại này.
  const freshRef = useRef(false);
  const resetChatRef = useRef<() => void>(() => undefined);
  const sendRef = useRef<(q: string, mode: "text" | "voice") => false | "confirm" | Promise<boolean>>(() => false);
  useEffect(() => onLiveRequest((r) => { setDrawer(false); if (r.fresh) { freshRef.current = true; resetChatRef.current(); } if (r.live !== false) setLive(true); }), []);
  useEffect(() => onOrbText((q) => {
    const r = decideByTextRef.current(q);
    if (r) { setToast(r); return true; }
    noteTypedRequest();
    // Đang trả lời mà gõ thêm: đi đường "lời nói" (main để câu dở xong hoặc ngắt nó); đường gõ thường từ chối lúc bận.
    const s = sendRef.current(q, bubbleModeNow() && live$.current.busy ? "voice" : "text");
    if (s === "confirm") { bubbleSay(`c:${q}`, "Mở island (bấm chấm tròn) để chọn nhà cung cấp AI."); return false; }
    return s;
  }), [setToast]);

  // Hội thoại mới vừa có id: nhớ model đã chọn cho nó.
  const prevConv = useRef({ id: st.convId, status: st.status });
  useEffect(() => {
    const was = prevConv.current;
    prevConv.current = { id: st.convId, status: st.status };
    // Chỉ id do chính lượt đang chờ tạo ra; MỞ một cuộc cũ từ màn trống không được ghi đè model nó đã nhớ.
    if (was.id === null && was.status === "waiting" && st.convId && draft !== "auto") {
      const d = draft;
      updatePrefs((p) => ({ ...p, conv: { ...p.conv, [st.convId!]: d } }));
      void io.setConvModel(st.convId, d.id, d.provider);
    }
  }, [st.convId, st.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nhà cung cấp vừa lỗi (chưa cài / chưa đăng nhập / giới hạn) → "Tự động" tránh nó cho tới khi Kiểm tra lại.
  const lastMsg = st.msgs.at(-1) as UiMessage | undefined;
  useEffect(() => {
    if (lastMsg?.role === "assistant" && lastMsg.error && lastMsg.errorCode && SWITCH_CODES.has(lastMsg.errorCode)) setFailed(lastMsg.provider ?? curProvider);
  }, [lastMsg?.id, lastMsg?.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const recheck = useCallback(() => { setFailed(undefined); prov.recheck(); }, [prov]);

  /* ---------- đọc to theo stream ---------- */
  const say = useCallback((chunks: string[]) => {
    const sp = speaker.current;
    if (!sp.available()) return;
    if (held.current) { held.current.push(...chunks); return; }
    for (const c of chunks) { sp.say(c); setSpeaking(true); sp.whenIdle(() => setSpeaking(false)); }
  }, []);
  const hush = useCallback(() => { speaker.current.cancel(); setSpeaking(false); }, []);
  /** Người dùng ngắt: dừng giọng VÀ không đọc tiếp chữ còn stream về trước `done`. */
  const silence = useCallback(() => { speakRef.current = false; hush(); }, [hush]);
  useEffect(() => onEndLiveRequest(() => { setLive(false); hush(); }), [hush]);
  const speech = useRef<{ id: string | null; len: number; chunker: SentenceChunker }>({ id: null, len: 0, chunker: new SentenceChunker(24, 120, FIRST_CHUNK_MIN, voiceLang) });
  useEffect(() => {
    const sp = speech.current;
    const picked = pickSpeechId(st.activeId, st.msgs.at(-1), fresh.current, quiet.current);
    const next = picked === muted.current ? null : picked;
    if (sp.id && sp.id === muted.current) sp.id = null;
    if (next && next !== sp.id) {
      sp.id = next; sp.len = 0; sp.chunker = new SentenceChunker(24, 120, FIRST_CHUNK_MIN, voiceLang);
      fresh.current.delete(next);
      // Báo cáo việc giao tới giữa lúc đang nói chuyện: luôn đọc.
      if (!st.activeId && live) speakRef.current = true;
      traceBind(next);
      if (live) setCaption({ you: lastUser(st.msgs)?.content ?? "", ai: "" });
    }
    if (!sp.id) return;
    const m = st.msgs.find((x) => x.id === sp.id) as UiMessage | undefined;
    if (!m) return;
    if (m.error) {
      sp.id = null;
      if (live) {
        // Lỗi thật: lỗi cần bạn xử lý (chưa cài/đăng nhập/hết hạn mức) hoặc lặp lại nhiều lần ⇒ kết thúc kèm lý do (thẻ lỗi có nút xử lý);
        // lỗi thoáng qua (mạng, hết giờ) ⇒ GIỮ Live, báo ngay trên màn Live, bạn nói lại là thử lại.
        liveErrs.current++;
        if (liveErrorPolicy(m.errorCode, liveErrs.current) === "end") { setLive(false); setToast(m.content); announceActivityEnd(m.content); }
        else { setCaption((c) => ({ ...c, ai: t("assistant.liveErrKeep") })); setToast(m.content); }
      }
      return;
    }
    if (!speakRef.current) { if (!m.streaming) sp.id = null; return; }
    const vis = visibleText(m.content);
    if (m.stopped) { sp.id = null; return; }
    if (vis && sp.len === 0) traceMark("streamIn");
    const chunks = sp.chunker.push(vis.slice(sp.len)); sp.len = vis.length;
    if (chunks.length) traceMark("chunk1");
    say(chunks);
    if (live) setCaption((c) => ({ ...c, ai: plainForSpeech(vis, voiceLang) }));
    if (!m.streaming) { say(sp.chunker.flush()); sp.id = null; liveErrs.current = 0; }
  }, [st.msgs, st.activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = st.msgs.at(-1) as UiMessage | undefined;
    const fresh = !!m && m.role === "assistant" && seenSay.current.has(m.id);
    if (fresh) { const text = plainForSpeech(visibleText(m.content), voiceLang).trim(); bubbleSay(m.id, text, !!m.error); }
    publishBubble({ freshAsk: fresh && !!m.actions?.some((a) => a.state === "pending") });
  }, [st.msgs]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- thông báo cho trình đọc màn hình: theo câu/đoạn (không đọc từng ký tự), lỗi thì khẩn ---------- */
  const announcer = useRef(new StreamAnnouncer());
  const [saidPolite, setSaidPolite] = useState("");
  const [saidAssertive, setSaidAssertive] = useState("");
  useEffect(() => {
    const r = announcer.current.update(st.msgs.at(-1)?.role === "assistant" ? (st.msgs.at(-1) as UiMessage) : undefined);
    if (r.polite.length) setSaidPolite((p) => (p ? p + " " : "") + r.polite.join(" "));
    if (r.error) {
      const code = r.error.errorCode ?? "failed", p = t(`models.${r.error.provider ?? curProvider}`);
      setSaidAssertive(`${fmt(t(`assistant.err_${code}`), { p })} ${fmt(t(`assistant.hint_${code}`), { p, cmd: r.error.hint ?? LOGIN_CMD[r.error.provider ?? curProvider] })}`);
    }
  }, [st.msgs]);
  useEffect(() => { if (st.status === "waiting") { setSaidPolite(""); setSaidAssertive(""); } }, [st.status]);

  /* ---------- cuộn ---------- */
  useEffect(() => { setShown(RENDER_WINDOW); }, [st.convId]);
  const lastTop = useRef(0);
  // Mở thêm tin cũ ở đầu danh sách: giữ nguyên vị trí đang đọc (bù chiều cao mới thêm).
  useLayoutEffect(() => {
    const a = olderAnchor.current, el = threadRef.current;
    if (a && el) { el.scrollTop = a.top + (el.scrollHeight - a.h); lastTop.current = el.scrollTop; }
    olderAnchor.current = null;
  }, [shown]);
  const showOlder = () => { if (olderAnchor.current) return; const el = threadRef.current; if (el) olderAnchor.current = { h: el.scrollHeight, top: el.scrollTop }; stick.current = false; setShown((n) => n + OLDER_STEP); };
  useLayoutEffect(() => { const el = threadRef.current; if (el && stick.current) { stickEnd(el); lastTop.current = el.scrollTop; } }, [st.msgs, drawer, live, work]);
  // Khung tin nhắn đổi kích thước (ô nhập giãn nhiều dòng, ghi chú phía trên ô nhập hiện/ẩn, bật khung rộng, island đang mở ra):
  // nếu đang bám đáy thì bám tiếp, không thì tin mới nhất bị ô nhập che mất mà không có sự kiện cuộn nào để sửa.
  useEffect(() => {
    const el = threadRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stick.current) { stickEnd(el); lastTop.current = el.scrollTop; }
      else setJump(!nearBottom(el.scrollHeight, el.scrollTop, el.clientHeight));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [live, work]);
  // Đang cuộn mượt xuống cuối: các sự kiện cuộn dọc đường không được tính là "người dùng đã rời đáy" (nút Xuống cuối nháy lại, tin đang stream thôi bám đáy).
  const gliding = useRef(0);
  const onScroll = () => {
    const el = threadRef.current; if (!el) return;
    const near = nearBottom(el.scrollHeight, el.scrollTop, el.clientHeight);
    // Vị trí do chính mình vừa đặt (bám đáy, dừng ở đầu thẻ lỗi, bù tin cũ): không phải người dùng cuộn, giữ nguyên trạng thái bám.
    if (el.scrollTop === lastTop.current) { setJump(!near); return; }
    const up = el.scrollTop < lastTop.current;
    const next = stickAfterScroll(stick.current, lastTop.current, el);
    lastTop.current = el.scrollTop;
    if (up && !next && el.scrollTop < 320 && first.current.at > 0) showOlder();
    if (near || up) gliding.current = 0;
    else if (performance.now() < gliding.current) return;
    stick.current = next;
    setJump(!near);
  };
  const toBottom = () => {
    const el = threadRef.current; if (!el) return;
    stick.current = true; setJump(false);
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches && !el.closest(".stage.rm");
    gliding.current = smooth ? performance.now() + 700 : 0;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };

  /* ---------- gửi / dừng / tạo lại ---------- */
  const doSend = useCallback(async (q: string, mode: "text" | "voice", opts: io.SendOpts) => {
    stick.current = true; setJump(false);
    hush();
    speakRef.current = mode === "voice" || !!settings.speak;
    if (speakRef.current) traceBegin(); // t0: chữ đã sẵn sàng (chỉ ghi khi bật AGENT_ISLAND_VOICE_TRACE)
    dispatch({ type: "waiting" });
    const r = await io.send(live$.current.convId, q, mode, { ...opts, context: choiceRef.current });
    setInboxPick([]);
    if (!r.ok) { dispatch({ type: "sendFailed" }); setToast(r.message || t("assistant.sendFailed")); }
    return r.ok;
  }, [settings.speak, setToast, t, hush]);

  /** false = không gửi; "confirm" = đang hỏi chuyển nhà cung cấp; Promise = main có nhận không. */
  const send = useCallback((raw: string, mode: "text" | "voice", o?: { lowTrust?: boolean }): false | "confirm" | Promise<boolean> => {
    const q = raw.trim();
    if (mode === "text") noteTypedRequest();
    // Lời nói thì luôn nhận: main để câu trả lời dở xong hoặc ngắt nó rồi trả lời câu mới (chat-controller submit). Việc đang chạy không bị ảnh hưởng.
    if (!q || (mode !== "voice" && (live$.current.busy || live$.current.elsewhere))) return false;
    if (live$.current.busy) muted.current = live$.current.activeId;
    if (!online) { setToast(t("assistant.offline")); return false; }
    const { opts, pick } = resolve(q);
    // "Tự động" phải rời nhà cung cấp ưu tiên: hỏi trước (lời nói trực tiếp thì gửi luôn, thẻ lỗi sẽ đề xuất chuyển).
    if (mode === "text" && pick?.switchedFrom && pick.model) { setConfirm({ q, opts, from: pick.switchedFrom, to: pick.model.provider }); return "confirm"; }
    return doSend(q, mode, o?.lowTrust ? { ...opts, lowTrust: true } : opts);
  }, [online, resolve, doSend, setToast, t]);

  sendRef.current = send;
  const regenerate = useCallback(async (opts: ChatSendOptions, fallbackResend: boolean) => {
    const convId = live$.current.convId;
    const q = lastUser(live$.current.msgs)?.content;
    if (!convId || !q || live$.current.busy || live$.current.elsewhere) return false;
    stick.current = true;
    silence();
    speakRef.current = !!settings.speak || live$.current.live;
    dispatch({ type: "waiting" });
    const r = await io.regenerate(convId, { ...opts, context: choiceRef.current });
    setInboxPick([]);
    if (r.ok) return true;
    dispatch({ type: "sendFailed" });
    // Kênh chat:regenerate chưa có (Agent A chưa xong): gửi lại như một tin mới thay vì báo lỗi thô.
    if (r.unavailable && fallbackResend) return doSend(opts.text ?? q, "text", { model: opts.model, provider: opts.provider, effort: opts.effort });
    setToast(r.unavailable ? t("assistant.unavailable") : r.message || t("assistant.sendFailed"));
    return false;
  }, [doSend, setToast, t, silence, settings.speak]);

  // Ô nhập chỉ bị xóa khi chắc chắn đã gửi; main từ chối thì trả chữ lại.
  const submit = () => {
    const q = text.trim();
    if (!q || busy || elsewhere) return;
    if (q.length > MAX_CHAT_CHARS) { setToast(fmt(t("assistant.tooLong"), { n: q.length, max: MAX_CHAT_CHARS })); return; }
    // Sửa tin cuối: chat:regenerate nhận `text` → main thay nội dung tin người dùng cuối rồi chạy lại (không thêm tin mới).
    if (editing) {
      if (!online) { setToast(t("assistant.offline")); return; }
      const e = edit!;
      setEdit(null); setText(e.stash);
      void regenerate({ ...resolve(q).opts, text: q }, true).then((ok) => { if (!ok) { setEdit(e); setText((cur) => (cur === e.stash ? q : mergeDraft(cur, q))); } });
      return;
    }
    noteTypedRequest();
    const decided = decideByText(q);
    if (decided) { setText(""); setToast(decided); return; }
    const r = send(q, "text");
    if (r === false || r === "confirm") return;
    setText("");
    void r.then((ok) => { if (!ok) restore(q); });
  };
  /** Bỏ chế độ sửa: trả lại bản nháp đã cất. */
  // Bắt đầu gõ: dựng sẵn tiến trình trả lời (không gửi gì, không tốn token) để câu đầu tiên không phải chờ CLI khởi động.
  const typing = text.trim().length > 0;
  useEffect(() => {
    if (!typing || live) return;
    void window.island.chat.invoke("live-warm", { mode: "text", convId: live$.current.convId ?? undefined, ...resolve(textRef.current).opts }).catch(() => undefined);
    // Đang có chữ nháp mà đổi cuộc trò chuyện: dựng sẵn cho đúng cuộc vừa mở.
  }, [typing, live, st.convId]); // eslint-disable-line react-hooks/exhaustive-deps
  const cancelEdit = () => { if (!edit) return; setEdit(null); setText(edit.stash); };
  const stop = () => {
    if (st.status === "stopping") return;
    dispatch({ type: "stopping" }); silence();
    if (busy || elsewhere) void io.stop();
  };

  /**
   * Câu ngắn "xác nhận" / "ok xác nhận" / "bỏ qua" (nói HOẶC gõ) cho các đề xuất đang chờ của tin cuối: duyệt/bỏ ngay, khỏi bấm nút.
   * Việc nhạy cảm (mở file, tìm web, giao việc cho agent) chỉ duyệt khi nói RÕ ("xác nhận", "đồng ý", "làm đi"…); "ok" trơn thì chỉ duyệt thẻ an toàn.
   * Trả lời cho người dùng (null = câu này không phải xác nhận, hoặc không có đề xuất nào đang chờ).
   */
  const decideCards = useCallback((v: VoiceVerdict): string | null => {
    const { convId, msgs } = live$.current;
    const last = msgs.at(-1);
    const pending = (last?.actions ?? []).map((a, i) => ({ a, i })).filter((x) => x.a.state === "pending");
    if (!pending.length || !convId || !last) return null;
    const { targets, tapEach } = voiceTargets(pending.map((x) => x.a.action.type), v), doable = targets.map((i) => pending[i]!);
    for (const x of doable) void io.decide(convId, last.id, x.i, v.decision);
    const left = pending.length - doable.length;
    return v.decision === "dismiss" ? t("assistant.voiceSkipped") : left ? `${doable.length ? `${t("assistant.voiceDone")} ` : ""}${t(tapEach ? "assistant.tapEach" : "assistant.tapAgent")}` : t("assistant.voiceDone");
  }, [t]);
  const decideByText = useCallback((s: string): string | null => { const v = voiceVerdict(s); return v ? decideCards(v) : null; }, [decideCards]);
  const decideByTextRef = useRef(decideByText);
  decideByTextRef.current = decideByText;

  /* ---------- micro ---------- */
  const openApp = (label: string, you: string, mode: MicMode) => void window.island.invoke<{ ok: boolean }>("voice:open-app-run", label).catch(() => ({ ok: false })).then((r) => {
    const ai = fmt(t(r.ok ? "assistant.openAppDone" : "assistant.openAppFail"), { app: label });
    bubbleSay(`app:${label}:${ai}`, ai);
    setCaption({ you, ai });
    if (mode === "live" || mode === "oneshot") say([ai]);
  });
  const againRef = useRef<(askId: string) => void>(() => undefined);
  /** Câu vừa nghe là câu trả lời cho thẻ đang chờ (core/voice-approval.ts đã xét): làm theo, hoặc nói vì sao chưa tính. */
  const answerCard = (j: Exclude<Judgement, { kind: "none" }>, s: string, mode: MicMode) => {
    const { ask, cu, perms } = va.state.current;
    if (!ask) return;
    const show = (ai: string, aloud = true) => { bubbleSay(`card:${performance.now()}`, ai); setCaption({ you: s, ai }); if (!live$.current.live) setToast(ai); if (aloud) say([ai]); };
    if (j.kind === "refused") {
      if (j.why === "button") { show(t("assistant.voiceCardButton")); return; }
      // Câu có chứa lời duyệt nên chỉ HIỆN, không đọc to (mic mở lại sẽ nghe đúng nó).
      if (j.why === "category" && ask.category) { show(fmt(t("assistant.voiceSayFull"), { phrase: t(`assistant.phrase_${ask.category}`) }), false); againRef.current(ask.id); return; }
      if (j.why === "weak" || j.why === "low-trust") show(t(j.why === "weak" ? "assistant.tapAgent" : "assistant.voiceUnclear"));
      else if (j.why !== "stale") show(t("assistant.voiceUnclear"), false); // có thể là tiếng của chính loa: không đọc thêm
      againRef.current(ask.id);
      return;
    }
    const d = j.kind === "allow" ? "allow" : "deny";
    const done = () => show(t(j.kind === "allow" ? "assistant.voiceAllowed" : "assistant.voiceSkipped"));
    if (ask.source === "cu" && cu) { void cuClient.approve(cu.id, d); done(); }
    else if (ask.source === "perm") { for (const p of perms) void workApi.decide(p.permId, d); done(); }
    else if (ask.source === "app") {
      const pa = pendingApp.current;
      pendingApp.current = null; setAppAskedAt(0);
      if (j.kind === "allow" && pa) openApp(pa.label, s, mode); else show(t("assistant.voiceSkipped"));
    } else {
      const r = decideCards({ decision: j.kind === "allow" ? "confirm" : "dismiss", explicit: j.kind === "deny" || j.explicit });
      if (r) show(r);
    }
    // "dừng lại" lúc đang có việc chạy: ngoài bỏ thẻ còn dừng luôn việc đó.
    if (j.kind === "deny" && j.stop && parseTaskCommand(s, live$.current.task)?.type === "stop_task") void send(s, "voice");
  };
  const answerRef = useRef(answerCard);
  answerRef.current = answerCard;
  const onTranscript = useCallback((s: string, meta?: { lowTrust: boolean; longOnly?: boolean }) => {
    const mode = micMode.current;
    micMode.current = null;
    const turn = va.turn.current;
    va.turn.current = null;
    const waiting = held.current;
    held.current = null; setOver(false);
    // Lượt bấm phím tắt của chính người dùng: câu chỉ dài thôi thì vẫn tin được.
    const unsure = doubtful(meta, mode === "oneshot" && !!turn && !turn.auto);
    // Trả lời thẻ xét TRƯỚC bộ lọc ậm ừ: "ừ" lúc đang có thẻ là câu trả lời.
    if (mode === "live" || mode === "oneshot") {
      noteVoiceRequest();
      const j = va.judge(s, turn, unsure);
      if (j.kind !== "none") {
        noSpeech.current = 0; engaged.current = performance.now();
        if (waiting) say(waiting);
        answerRef.current(j, s, mode);
        return;
      }
      // Lượt tự mở để nghe câu trả lời mà thẻ đã được bấm nút xong: câu "đồng ý" tới muộn không đi đâu cả.
      if (turn?.auto && !va.state.current.ask && cardReply(s)) return;
    }
    // Nghe không chắc, hoặc lượt app tự mở mà câu nói không phải câu trả lời (tiếng quanh phòng): không được tự làm ngay.
    const doubt = unsure || !!turn?.auto || longQuiet.current;
    longQuiet.current = false;
    // Ậm ừ trong lúc trợ lý đang trả lời không phải là một lượt nói.
    if (mode === "live" && live$.current.busy && isFiller(s)) { if (waiting) say(waiting); return; }
    const route = routeTranscript(mode, null); // thẻ đang chờ đã được xét ở trên
    if (route === "drop") return;
    if (route === "dictate") { setDictating(false); setText((x) => appendDictation(x, s)); setTimeout(() => composerRef.current?.focus(true), 50); return; }
    noSpeech.current = 0;
    engaged.current = performance.now();
    const reply$ = (r: string) => { bubbleSay(`r:${performance.now()}`, r); setCaption({ you: s, ai: r }); if (mode === "live" || mode === "oneshot") say([r]); };
    // Đang hỏi "Mở X nhé?" mà nói câu khác: bỏ câu hỏi và xử lý như thường.
    pendingApp.current = null; setAppAskedAt(0);
    // Lệnh rõ ràng cho việc đang chạy ("dừng vẽ", "vẽ thêm con gà") hoặc mở trang/video: main làm ngay, không hỏi lại.
    if (route === "send" && !endAsk.current && (parseTaskCommand(s, live$.current.task) || parseWebIntent(s)?.type === "play")) { send(s, "voice", { lowTrust: doubt }); return; }
    // Ý KẾT THÚC/NGHỈ có ưu tiên hơn "mở app": "kết thúc đi" không được rơi vào đường khớp tên ứng dụng.
    if (route === "send" && mode === "live") {
      const step = endStep(s, endAsk.current > 0 && performance.now() - endAsk.current < END_ASK_WINDOW_MS);
      endAsk.current = 0;
      if (step !== "chat") {
        const R = endReplies(voiceLang);
        const ai = step === "end" ? R.farewell : step === "ask" ? R.ask : R.stay;
        if (step === "ask") endAsk.current = performance.now();
        bubbleSay(`end:${performance.now()}`, ai);
        setCaption({ you: s, ai });
        if (step === "end") setEnding(true);
        say([ai]);
        return;
      }
    }
    // "mở nốt pát" / "open note pad": khớp mờ với ứng dụng thật của máy (main chỉ tra), rồi HỎI LẠI trước khi mở. Không khớp → như một câu bình thường.
    if (route === "send") {
      void window.island.invoke<{ ok: boolean; blocked?: boolean; label?: string; sure?: boolean }>("voice:open-app", s).catch(() => null).then((r) => {
        if (r?.ok && r.label && r.sure && !doubt) openApp(r.label, s, mode);
        else if (r?.ok && r.label) {
          pendingApp.current = { label: r.label, at: performance.now() }; setAppAskedAt(pendingApp.current.at);
          // Chữ trên màn hình có hướng dẫn; câu đọc to thì không chứa lời duyệt.
          bubbleSay(`ask:${performance.now()}`, fmt(t("assistant.openAppAsk"), { app: r.label }));
          setCaption({ you: s, ai: fmt(t("assistant.openAppAsk"), { app: r.label }) });
          if (mode === "live" || mode === "oneshot") say([fmt(t("assistant.openAppAskSay"), { app: r.label })]);
        } else if (r?.blocked && r.label) reply$(fmt(t("assistant.openAppShell"), { app: r.label }));
        else send(s, "voice", { lowTrust: doubt });
      });
      return;
    }
    send(s, "voice", { lowTrust: doubt });
  }, [send, say, t, voiceLang]); // eslint-disable-line react-hooks/exhaustive-deps
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  // Chỉ để KIỂM THỬ bằng CDP (như `ai:smart-preview`): đưa một câu "vừa nghe được" vào đúng đường xử lý lời nói của Live (không cần micro/whisper thật).
  useEffect(() => {
    const f = (e: Event) => {
      const d = (e as CustomEvent<unknown>).detail;
      if (typeof d !== "string" || !live$.current.live) return;
      micMode.current = "live";
      va.turn.current = { askId: va.state.current.ask?.id ?? null, startedAt: performance.now(), bargeIn: false, overlapTts: false, ttsEndedAt: -Infinity, auto: false };
      onTranscriptRef.current(d);
    };
    window.addEventListener("ai:live-transcript", f);
    return () => window.removeEventListener("ai:live-transcript", f);
  }, []);
  const micRef = useRef<ReturnType<typeof useVoice>>(null!);
  const mic = useVoice(onTranscript, useCallback((m: string) => {
    const mode = micMode.current;
    micMode.current = null;
    const turn = va.turn.current;
    va.turn.current = null;
    const waiting = held.current;
    held.current = null; setOver(false);
    if (waiting) say(waiting);
    if (mode === "dictate") setDictating(false);
    const denied = m === t("assistant.micDenied") || m === t("assistant.micMissing");
    if (turn?.auto && !denied) return; // lượt tự mở không nghe thấy gì: im lặng, thẻ vẫn còn nút
    const route = routeProblem(mode, denied, mode === "live" && !denied ? ++noSpeech.current : noSpeech.current);
    if (route === "toast") setToast(m);
    else if (route === "end") { setLive(false); setToast(m); announceActivityEnd(m); }
  }, [setToast, t, say]));
  micRef.current = mic;
  /* Nói trực tiếp: một phiên mic mở suốt cuộc nói chuyện (core/preroll.ts) → không mất đầu câu khi mic mở lại mỗi lượt / khi nói chen. */
  const liveMic = useRef<MicSession | null>(null);
  const [liveMicState, setLiveMicState] = useState<"off" | "opening" | "ready" | "failed">("off");
  const quietSince = useRef(0);
  const bargeAt = useRef<number | null>(null);
  /** Lúc phiên mic mở; còn giá trị cho tới lượt nghe đầu tiên (lượt đó lấy lại hết âm thanh từ lúc mở). */
  const firstTurnFrom = useRef<number | null>(null);
  useEffect(() => { if (!speaking && !busy) quietSince.current = performance.now(); }, [speaking, busy]);
  useEffect(() => {
    if (!live || !voice?.ready) return;
    let dead = false;
    setLiveMicState("opening");
    void (async () => {
      const prefs = await window.island.invoke<MicPrefs>("voice:prefs").catch(() => ({ mic: "", noise: false }));
      let s: MicSession;
      try { s = await MicSession.open(prefs); }
      catch {
        if (dead) return;
        // Không mở được: mỗi lượt tự mở mic riêng như cũ (mic bị chặn thì lượt đó báo lỗi và tắt nói trực tiếp như trước).
        setLiveMicState("failed");
        return;
      }
      if (dead) { s.close(); return; }
      liveMic.current = s;
      firstTurnFrom.current = performance.now();
      setLiveMicState("ready");
    })();
    // cancel TRƯỚC close: close() coi như kết thúc lượt nghe và gửi bản ghi đi nhận dạng.
    return () => { dead = true; micRef.current.cancel(); liveMic.current?.close(); liveMic.current = null; bargeAt.current = null; firstTurnFrom.current = null; setLiveMicState("off"); };
  }, [live, voice?.ready]);
  const listen = useCallback((mode: "dictate" | "oneshot" | "live") => {
    if (!voice?.ready) return false;
    micMode.current = mode;
    const session = mode === "live" ? liveMic.current : null;
    // Không lấy lại đoạn có âm báo vừa phát.
    const preMs = va.begin(session ? prerollMs(performance.now(), Math.max(quietSince.current, cueEndsAt()), bargeAt.current, firstTurnFrom.current) : 0, bargeAt.current);
    bargeAt.current = null;
    if (session) firstTurnFrom.current = null;
    if (mode === "live") { traceMark("mic"); flushTrace("mic"); }
    void mic.start({ micDenied: t("assistant.micDenied"), micMissing: t("assistant.micMissing"), noSpeech: t("assistant.noSpeech") }, { session, preMs, smart: mode === "oneshot", yieldable: mode === "live" });
    return true;
  }, [voice?.ready, mic, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const answers = useAnswerTurns(va, {
    mic, micMode, listen, live, voiceReady: !!voice?.ready, speaking, busy, dictating,
    notice: (key) => {
      const msg = t(`assistant.${key}`);
      if (!live$.current.live || work) setToast(msg);
      if (live$.current.live) setCaption((c) => ({ ...c, ai: msg }));
      // Âm báo "cần bạn" đang kêu: đọc sau nó, kẻo giọng đọc cắt mất tiếng.
      const speak = () => { if (micMode.current === null) say([msg]); }; // bạn đang nói dở (hay đang đọc chính tả): không đọc đè lên
      const cue = cueEndsAt() - performance.now();
      if (cue > 0) setTimeout(() => { if (va.state.current.ask) speak(); }, cue); else speak();
    },
  });
  againRef.current = answers.again;
  useEffect(() => {
    if (!autoListen || autoListen <= handledListen || !voice) return;
    handledListen = autoListen;
    if (busy) return; // bấm lúc đang trả lời: bỏ hẳn, không tự bật mic về sau
    if (voice.ready) listen("oneshot"); else { pinIsland(); setLive(true); }
  }, [autoListen, voice?.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!live || ending || !voice?.ready || (busy && !over) || speaking || mic.state !== "idle" || liveMicState === "opening") return;
    // Vừa nghe loa xong thì chờ một nhịp ngắn cho đuôi tiếng vọng tắt (tránh tự nghe loa); lượt nghe đầu tiên/sau lỗi thì mở gần như ngay.
    let id: ReturnType<typeof setTimeout>;
    const open = () => {
      const cue = cueEndsAt() - performance.now();
      if (cue > 0) { id = setTimeout(open, cue + ECHO_TAIL_MS); return; } // âm báo đang kêu: mic mở sau nó
      if (live$.current.live && (over || !live$.current.busy)) listen("live");
    };
    id = setTimeout(open, Math.max(liveListenDelay(performance.now() - quietSince.current), va.waitMs()));
    return () => clearTimeout(id);
  }, [live, ending, voice?.ready, busy, over, speaking, mic.state, liveMicState, va.ask?.id, answers.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  // Chào xong (hoặc không có giọng: sau một nhịp ngắn) thì dừng sạch theo đường dừng hiện có (live-end, tắt mic, thả Orb); có trần an toàn.
  useEffect(() => {
    if (!ending) return;
    if (!live) { setEnding(false); return; }
    if (speaking) return;
    const id = setTimeout(() => { setEnding(false); setLive(false); }, speaker.current.available() ? 350 : 1600);
    return () => clearTimeout(id);
  }, [ending, speaking, live]);
  useEffect(() => {
    if (!ending) return;
    const id = setTimeout(() => { setEnding(false); setLive(false); }, 15_000);
    return () => clearTimeout(id);
  }, [ending]);
  useEffect(() => {
    // Lần đầu: tự tải nhận dạng + giọng đọc ở nền (main bỏ qua nếu đã có đủ).
    if (live) {
      // Đang đọc chính tả: tắt trước, không thì lời nói vào ô nhập đang ẩn. Đã nghe thấy tiếng thì vẫn chép vào ô.
      if (winDict.active) void winDict.stop();
      else if (micMode.current === "dictate" && mic.state !== "transcribing") { if (mic.heard()) mic.stop(); else { mic.cancel(); micMode.current = null; setDictating(false); } }
      setDrawer(false); setPicker(false); pinIsland(); void window.island.invoke("voice:ensure").catch(() => undefined);
      // Khởi động trước tiến trình trả lời + giọng đọc trong lúc bạn chuẩn bị nói (không gửi câu hỏi nào, không tốn token).
      void initTrace();
      const w = choice !== "auto" ? resolve("").opts : {};
      void window.island.chat.invoke("live-warm", { convId: live$.current.convId ?? undefined, ...w }).catch(() => undefined);
      wasLive.current = true;
      return;
    }
    if (wasLive.current) { wasLive.current = false; void window.island.chat.invoke("live-end").catch(() => undefined); }
    if (micMode.current === "live") { micMode.current = null; mic.cancel(); }
    // Bấm Kết thúc khi trợ lý còn đang trả lời: dừng đọc VÀ không đọc tiếp các câu stream về sau đó.
    speakRef.current = false;
    endAsk.current = 0;
    held.current = null; setOver(false);
    hush(); noSpeech.current = 0; setCaption({ you: "", ai: "" });
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  const phase: LivePhase = mic.state === "listening" ? "listening" : mic.state === "transcribing" ? "transcribing" : speaking ? "speaking" : busy ? "thinking" : "waiting";
  /* ---------- bộ giữ hoạt động (core/activity-holds.ts): island KHÔNG tự thu gọn/ẩn khi đang nói trực tiếp hay đang trả lời ---------- */
  useEffect(() => { setHold("live", live); }, [live]);
  // Đang tự mở lượt nghe câu trả lời cũng là đang dở việc: island không được thu lại giữa chừng.
  useEffect(() => { setHold("reply", busy || answers.answering); }, [busy, answers.answering]);
  useEffect(() => { setHold("speech", speaking); }, [speaking]);
  useEffect(() => { if (busy) touchHold("reply"); }, [st.msgs, busy]);
  useEffect(() => { if (live) touchHold("live"); }, [live, phase, caption]);
  useEffect(() => () => { setHold("live", false); setHold("reply", false); setHold("speech", false); }, []);
  /* ---------- im lặng lâu: KHÔNG tắt đột ngột; báo trước và nói là tiếp tục ngay (trước đây ~25 s là tự tắt) ---------- */
  const [idleLeft, setIdleLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!live) { setIdleLeft(null); return; }
    engaged.current = performance.now();
    const id = setInterval(() => {
      const L = live$.current, m = micRef.current;
      const now = performance.now();
      if (L.busy || L.speaking || m.state === "transcribing" || (m.state === "listening" && m.heard())) engaged.current = now;
      const r = liveIdle(now - engaged.current);
      // Bóng nhỏ: mic liên tục không tự tắt (người dùng bật tắt bằng nút); câu đầu sau quãng im dài thì phải hỏi lại.
      if (bubbleModeNow()) { if (r.phase === "end") longQuiet.current = true; return; }
      if (r.phase === "end") { clearInterval(id); setLive(false); setIdleLeft(null); setToast(t("assistant.idleStop")); announceActivityEnd(t("assistant.idleStop")); return; }
      setIdleLeft((p) => { const n = r.phase === "warn" ? r.secondsLeft : null; return p === n ? p : n; });
    }, 1000);
    return () => clearInterval(id);
  }, [live, t, setToast]);
  const now = useNow(snap.permissions.length > 0 && live);
  // Nói chen lúc trợ lý đang nghĩ hoặc đang nói: ngừng đọc và NGHE ngay. Không hủy câu trả lời ở đây (tiếng ồn cũng tới được chỗ này, và khối hành động
  // nằm cuối câu trả lời): có câu nói thật thì main mới ngắt. Việc đang chạy trên máy không bao giờ bị dừng vì nói chen.
  useBargeIn(live && barge && !over && !ending && mic.state === "idle" && (speaking || busy), () => {
    engaged.current = performance.now(); bargeAt.current = performance.now();
    if (live$.current.speaking) silence();
    else if (voice?.ready) {
      const h: string[] = held.current = [];
      // Chỉ là tiếng động (chưa nghe ra tiếng nói): thôi nghe, đọc tiếp phần đã giữ.
      setTimeout(() => { if (held.current !== h || micRef.current.heard() || micRef.current.state === "transcribing") return; micMode.current = null; micRef.current.cancel(); held.current = null; setOver(false); say(h); }, 2500);
    } else return;
    setOver(true);
  });
  const micCmd = useRef<(c: MicCommand) => void>(() => undefined);
  micCmd.current = (c) => {
    if (c === "off") {
      noteTypedRequest(); // đã tắt mic thì thẻ mới không được tự mở mic lại
      if (live) setLive(false);
      else if (micMode.current === "oneshot") { micMode.current = null; va.turn.current = null; mic.cancel(); }
      return;
    }
    if (c === "done") {
      if (mic.state === "listening" && mic.heard()) mic.stop();
      else if (!live && mic.state === "listening") { micMode.current = null; mic.cancel(); }
      return;
    }
    if (!voice?.ready) { void window.island.invoke("voice:ensure").catch(() => undefined); setToast("Giọng nói chưa sẵn sàng, đang chuẩn bị. Bạn có thể gõ vào chữ trên bóng."); return; }
    engaged.current = performance.now();
    if (c === "live") { setLive(true); return; }
    if (!live && mic.state === "idle") { silence(); listen("oneshot"); }
  };
  useEffect(() => onMicRequest((c) => micCmd.current(c)), []);
  useEffect(() => {
    publishBubble({ mic: live && liveMicState === "opening" ? "opening" : mic.state, live, busy, speaking, task: !!task });
  }, [live, liveMicState, mic.state, busy, speaking, !!task]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => publishBubble({ mic: "idle", live: false, busy: false, speaking: false, task: false, freshAsk: false }), []);
  const orbTap = () => {
    engaged.current = performance.now();
    const a = orbAction(phase, mic.heard(), busy);
    if (a === "stop-listening") mic.stop();
    else if (a === "stop-reply") { void io.stop(); silence(); }
    else if (a === "hush") silence();
    else if (a === "listen") listen("live");
  };
  // Nút dừng cạnh quả cầu (bóng trò chuyện): trong Live = chạm quả cầu; ô nhập gọn = dừng câu trả lời.
  const interruptRef = useRef(() => {});
  interruptRef.current = () => {
    if (live && phase === "transcribing") { // đang chép lời: bỏ câu vừa nói (routeTranscript(null) = "drop"), rồi vòng nghe tự mở lượt mới
      micMode.current = null; mic.cancel(); held.current = null; setOver(false);
      quietSince.current = performance.now(); firstTurnFrom.current = null; // lượt nghe mới không lấy lại đoạn âm thanh của câu vừa bỏ
      if (busy) void io.stop();
      silence();
    } else if (live) orbTap();
    else if (busy || elsewhere) stop();
    else silence(); // chữ đã xong, chỉ còn giọng đọc
  };
  useEffect(() => onInterruptRequest(() => interruptRef.current()), []);
  // Vừa dừng hết (bấm bong bóng chat, phím dừng khẩn cấp, Esc hai lần): main đã dừng việc và câu trả lời; ở đây im giọng đọc và BỎ lượt nghe đang dở (không gửi đi).
  const stoppedAllRef = useRef(() => {});
  stoppedAllRef.current = () => {
    silence(); held.current = null; setOver(false);
    pendingApp.current = null; setAppAskedAt(0);
    if (micMode.current === "live" || micMode.current === "oneshot") {
      micMode.current = null; va.turn.current = null; mic.cancel();
      quietSince.current = performance.now(); firstTurnFrom.current = null; // lượt nghe mới không lấy lại đoạn vừa bỏ
    }
  };
  useEffect(() => cuClient.onStoppedAll(() => stoppedAllRef.current()), []);
  /* Đọc chính tả (nút mic) TÁCH khỏi trò chuyện trực tiếp: không bao giờ mở màn trò chuyện, không tự gửi, không đọc to.
     Engine do main chọn (core/voice-engine.ts): whisper trên máy khi đã tải; chưa tải thì Windows có sẵn (nếu dùng được); không có gì thì tự tải nền và báo tiến độ. */
  const textRef = useRef(text);
  textRef.current = text;
  const winDict = useWinDictation({
    getText: () => textRef.current, setText,
    onProblem: (f) => setToast(failureText(t, f)),
    onEnd: () => { setDictating(false); setTimeout(() => composerRef.current?.focus(true), 50); },
  });
  const [dictPrep, setDictPrep] = useState(false);
  const toggleDictate = () => {
    if (live) return; // đang trò chuyện trực tiếp: ô nhập ẩn, hai luồng không lẫn nhau
    if (dictating) { if (winDict.active) void winDict.stop(); else { if (!mic.heard() && mic.state !== "transcribing") setDictating(false); mic.stop(); } return; }
    if (mic.state !== "idle" || dictPrep) return;
    setDictPrep(true);
    void (async () => {
      try {
        const plan = await window.island.invoke<SttPlan>("stt:plan");
        if (plan.engine === "windows") { if (await winDict.start()) setDictating(true); if (plan.interim) setToast(t("assistant.vWinCloud")); }
        else if (plan.engine === "whisper") { if (listen("dictate")) setDictating(true); }
        else { void window.island.invoke("voice:ensure").catch(() => undefined); setToast(hintText(t, plan.hint, voice?.progress?.pct)); }
      } catch { setToast(t("assistant.vErrUnknown")); }
      finally { setDictPrep(false); }
    })();
  };

  /* ---------- phím tắt: Ctrl+/ mở chọn model, Ctrl+Shift+M đọc chính tả ---------- */
  const rootRef = useRef<HTMLDivElement>(null);
  // Báo cho khung bung biết đầu trang Trợ lý đang hiện (và ngăn lịch sử đang mở): island-compact.css xếp nút lùi theo đó, không phải dò cả cây bằng :has().
  useLayoutEffect(() => {
    const ex = rootRef.current?.closest<HTMLElement>(".expanded");
    if (!ex) return;
    if (!work) ex.dataset.aixHead = "";
    if (drawer) ex.dataset.aixDrawer = "";
    return () => { delete ex.dataset.aixHead; delete ex.dataset.aixDrawer; };
  }, [work, drawer]);
  const keys = useRef({ toggleDictate, live, speaking, silence });
  keys.current = { toggleDictate, live, speaking, silence };
  // Esc trong lúc nói trực tiếp: kết thúc (như nút Kết thúc).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // Tab khác đang hiện (cây này chỉ bị ẩn để Live/giọng đọc chạy tiếp): phím không thuộc về trợ lý.
      if (rootRef.current && !rootRef.current.getClientRects().length) return;
      if (e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === "/" || e.code === "Slash")) { if (!keys.current.live) { e.preventDefault(); setDrawer(false); setPicker((o) => !o); } }
      else if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === "KeyM") { e.preventDefault(); keys.current.toggleDictate(); }
      else if (e.key === "Escape" && !e.defaultPrevented) {
        if (keys.current.live) { e.preventDefault(); setLive(false); }
        else if (keys.current.speaking) { e.preventDefault(); keys.current.silence(); }
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  /* ---------- hội thoại ---------- */
  const openConv = async (id: string) => {
    const c = await io.get(id);
    if (!c) { void refresh(); return; }
    const s = await io.status();
    setRunning(s.busy ? s.convId : null);
    silence(); stick.current = true; cancelEdit(); setConfirm(null);
    push({ type: "load", conv: c, busy: s.busy && s.convId === c.id });
    // Model nhớ ở main (khi Agent A có) được ưu tiên nếu giao diện chưa nhớ gì cho hội thoại này.
    if (c.model && c.provider && !prefs.conv[c.id]) updatePrefs((p) => ({ ...p, conv: { ...p.conv, [c.id]: { provider: c.provider!, id: c.model! } } }));
    setDrawer(false);
  };
  /** Cuộc hội thoại mới trống (không gửi gì: bản ghi chỉ có khi có tin đầu tiên; phiên cũ vẫn ở danh sách). */
  const resetChat = () => {
    if (live$.current.busy || live$.current.elsewhere) void io.stop();
    // Bản nháp đang gõ đi theo sang cuộc mới.
    silence(); dispatch({ type: "reset" }); setDraft(prefs.model); setDrawer(false); cancelEdit(); setConfirm(null);
  };
  resetChatRef.current = resetChat;
  const newChat = () => {
    resetChat();
    setTimeout(() => composerRef.current?.focus(true), 60);
  };
  const del = async (id: string) => {
    if (running === id || (live$.current.busy && live$.current.convId === id)) { silence(); await io.stop(); }
    const l = await io.remove(id);
    if (l) setList(l);
    if (live$.current.convId === id) dispatch({ type: "reset" });
    updatePrefs((p) => { if (!p.conv[id]) return p; const conv = { ...p.conv }; delete conv[id]; return { ...p, conv }; });
  };
  const delAll = async () => {
    if (running || live$.current.busy) { silence(); await io.stop(); }
    for (const c of list) await io.remove(c.id);
    setList([]); dispatch({ type: "reset" }); setDrawer(false);
    updatePrefs((p) => ({ ...p, conv: {} }));
  };
  const rename = async (id: string, title: string) => { const l = await io.rename(id, title); if (l) setList(l); };

  /* ---------- tin nhắn ---------- */
  const handlers = useRef<MessageHandlers>(null!);
  handlers.current = {
    onCopy: (s) => void navigator.clipboard.writeText(s),
    onRegenerate: () => { const q = lastUser(live$.current.msgs)?.content ?? ""; void regenerate(resolve(q).opts, false); },
    onEdit: (m) => { setEdit({ convId: live$.current.convId, stash: editing ? edit!.stash : textRef.current }); setText(m.content); setTimeout(() => composerRef.current?.focus(true), 40); },
    onDecide: (m, i, d) => { const id = live$.current.convId; if (id) void io.decide(id, m.id, i, d).then((r) => { if (!r.ok && r.message) setToast(r.message); }); },
    onErrorAction: (a: ErrorAction, m: UiMessage) => {
      const q = lastUser(live$.current.msgs)?.content ?? "";
      if (a === "settings") void window.island.invoke("app:settings", "#assistant");
      else if (a === "recheck") recheck();
      else if (a === "retry") void regenerate(resolve(q).opts, true);
      else if (a === "switch") {
        // Gợi ý của main (Agent A) được ưu tiên; người dùng đã bấm nút nên mới chuyển — không bao giờ tự đổi.
        const to = m.suggest?.provider ?? otherOf(m.provider ?? curProvider);
        if (!to) return;
        const { opts, pick } = resolve(q, to);
        const sel = m.suggest?.model !== undefined && m.suggest.provider === to ? { provider: to, id: m.suggest.model } : pick?.model ? { provider: pick.model.provider, id: pick.model.id } : null;
        if (sel) choose(sel);
        void regenerate(sel ? { ...opts, provider: sel.provider, model: sel.id } : opts, true);
      }
    },
  };
  // Đối tượng ổn định cho MessageItem (memo): gọi qua ref để luôn dùng hàm mới nhất.
  const h = useMemo<MessageHandlers>(() => ({
    onCopy: (s) => handlers.current.onCopy(s), onRegenerate: () => handlers.current.onRegenerate(), onEdit: (m) => handlers.current.onEdit(m),
    onDecide: (m, i, d) => handlers.current.onDecide(m, i, d), onErrorAction: (a, m) => handlers.current.onErrorAction(a, m),
  }), []);

  const changed = useMemo(() => modelChangeIds(st.msgs), [st.msgs]);
  const labelOf = useCallback((id?: string) => { if (!id) return null; const m = prov.models.find((x) => x.id === id); return m ? shortName(m) : id; }, [prov.models]);
  const lastUserId = lastUser(st.msgs)?.id;
  const lastAsstId = [...st.msgs].reverse().find((m) => m.role === "assistant")?.id;
  const other = otherOf(curProvider);
  // Chờ kiểm tra xong mới hiện: câu trả lời cli-status về trước danh sách kênh làm băng cảnh báo chớp rồi mất (khung nhún 410 → 468 → 410).
  const legacyBanner = prov.providers === null && !prov.checking
    ? snap.settings.assistantProvider === "cli" && cli && !cli.found ? t("assistant.noCli") : snap.settings.assistantProvider === "api" && !snap.settings.hasApiKey ? t("assistant.noKey") : null
    : null;
  const orbChatCfg = parseOrbChatSettings(snap.settings.features?.orbchat);
  const orbChatHint = orbChatCfg.enabled && orbChatCfg.hotkey ? withHotkey(orbChatLabels(lang).tipKey, orbChatCfg.hotkey) : undefined;
  const srStatus = st.status === "waiting" ? t("assistant.thinkingNow") : st.status === "stopping" ? t("assistant.stopping") : "";
  // Tin mới tới không gỡ tin cũ đang hiện (người đang đọc ở trên không bị giật chỗ); chỉ bỏ bớt khi vượt RENDER_MAX.
  const tail = Math.max(0, st.msgs.length - shown);
  first.current = first.current.conv === st.convId && st.msgs.length ? { conv: st.convId, at: Math.max(Math.min(first.current.at, tail), Math.min(tail, st.msgs.length - RENDER_MAX), 0) } : { conv: st.convId, at: tail };
  const from = first.current.at;
  const sugg = [t("assistant.sugg1"), t("assistant.sugg2"), t("assistant.sugg3"), t("assistant.sugg4")];

  return (
    <div ref={rootRef} className={`assistant ai aix ${wide ? "aix-wide" : ""} ${drawer ? "drawer-open" : ""}`}>
      {!work && <div className="ai-head aix-head" data-gesture-zone="collapse">
        <button ref={histBtn} type="button" className="ai-ib" onClick={() => { setPicker(false); setDrawer(true); void refresh(); }} title={t("assistant.history")} aria-label={t("assistant.history")} aria-expanded={drawer}><Icon name="history" size={16} /></button>
        {!live && <ModelPicker choice={choice} onChoose={choose} effort={prefs.effort} onEffort={(e) => updatePrefs((p) => ({ ...p, effort: e }))} prov={{ ...prov, recheck }} prefs={prefs} updatePrefs={updatePrefs} open={picker} setOpen={setPicker} grab={() => void window.island.invoke("island:keyboard", true)} />}
        {live && <span className="grow" />}
        {workOk && !live && <button type="button" className="ai-ib" onClick={() => setWork(true)} title={tw("open")} aria-label={tw("open")}><Icon name="tools" size={16} /></button>}
        <button type="button" className="ai-ib" onClick={toggleWide} title={t(wide ? "assistant.shrink" : "assistant.expand")} aria-label={t(wide ? "assistant.shrink" : "assistant.expand")} aria-pressed={wide}><Icon name={wide ? "shrink" : "expand"} size={16} /></button>
        <button type="button" className="ai-ib" onClick={newChat} title={t("assistant.newChat")} aria-label={t("assistant.newChat")}><Icon name="compose" size={16} /></button>
      </div>}

      {!online && <div className="banner warn aix-banner" role="status">{t("assistant.offline")}</div>}
      {legacyBanner && <div className="banner warn aix-banner">{legacyBanner}</div>}
      <div className="aix-sr" role="status" aria-live="polite">{srStatus}</div>
      {/* Câu trả lời đang stream: đọc theo câu/đoạn hoàn chỉnh (khung tin nhắn bên dưới aria-live="off"); lỗi: assertive. */}
      <div className="aix-sr" aria-live="polite" aria-atomic="false">{saidPolite}</div>
      <div className="aix-sr" role="alert" aria-live="assertive">{saidAssertive}</div>

      {work && workOk ? (
        <WorkView onBack={() => setWork(false)} speak={(s) => say([plainForSpeech(s, voiceLang)])} voicePermId={answers.hint && va.ask?.source === "perm" ? permItems[0]?.permId : undefined} />
      ) : live ? (
        <LiveView idleSeconds={idleLeft} perms={snap.permissions.length > 0 ? <PermQueue perms={snap.permissions} sessions={snap.sessions} defaults={permDefaults(snap)} now={now} {...windowActions()} /> : null} voice={voice} phase={phase} levelSource={mic.levelStore} caption={caption} canSpeak={speaker.current.available()} ttsLoading={tts.installing ? tts.progress?.pct ?? 0 : null} barge={barge} last={st.msgs.at(-1)} lang={lang}
          onOrb={orbTap} onEnd={() => setLive(false)} onDecide={(m, i, d) => h.onDecide(m as UiMessage, i, d)} />
      ) : (
        <div className={`ai-thread aix-thread ${st.msgs.length ? "filled" : ""}`} ref={threadRef} onScroll={onScroll} role="log" aria-live="off" tabIndex={0} aria-label={t("assistant.history")} aria-busy={busy}>
          {st.msgs.length === 0 ? (
            <div className="ai-hello">
              <AppLogo size={40} />
              <div className="ai-greet">{t("assistant.greet")}</div>
              <div className="sub wrap">{t("assistant.greetSub")}</div>
              <div className="ai-chips">{sugg.map((s) => <button type="button" key={s} onClick={() => send(s, "text")}>{s}</button>)}</div>
            </div>
          ) : (<>
            {from > 0 && (
              <button type="button" className="aix-older" onClick={showOlder}>{fmt(t("assistant.showOlder"), { n: Math.min(OLDER_STEP, from) })}</button>
            )}
            {st.msgs.slice(from).map((m) => (
            <MessageItem key={m.id} m={m as UiMessage} lang={lang} isLastUser={m.id === lastUserId} isLastAssistant={m.id === lastAsstId} busy={busy}
              showModel={changed.has(m.id)} modelLabel={labelOf(m.model)} showCost={prefs.showCost} provider={(m as UiMessage).provider ?? curProvider}
              other={(m as UiMessage).suggest?.provider ?? (m.error ? otherOf((m as UiMessage).provider ?? curProvider) : other)}
              check={m.error ? (prov.checking ? "checking" : stateOf((m as UiMessage).provider ?? curProvider)) : undefined} h={h}
              voiceHint={answers.hint && !!va.ask?.id.startsWith(`chat:${m.id}:`)} />
            ))}
          </>)}
        </div>
      )}
      {!live && !work && (
        <div className="aix-bottom">
          {/* Nằm trong khối đáy để luôn neo ngay trên ô nhập, dù ô nhập cao bao nhiêu dòng. */}
          {jump && st.msgs.length > 0 && (
            <button type="button" className="aix-jump" onClick={toBottom} aria-label={t("assistant.toBottom")}><Icon name="chev" size={14} /> {t("assistant.toBottom")}</button>
          )}
          {confirm && (
            <div className="aix-note warn" role="alertdialog" aria-label={fmt(t("assistant.switchAsk"), { from: t(`models.${confirm.from}`), to: t(`models.${confirm.to}`) })}>
              <span>{fmt(t("assistant.switchAsk"), { from: t(`models.${confirm.from}`), to: t(`models.${confirm.to}`) })}</span>
              <button type="button" className="aix-mini pri" onClick={() => { const c = confirm; setConfirm(null); setText((cur) => (cur.trim() === c.q ? "" : cur)); void doSend(c.q, "text", c.opts).then((ok) => { if (!ok) restore(c.q); }); }}>{fmt(t("assistant.switchYes"), { to: t(`models.${confirm.to}`) })}</button>
              <button type="button" className="aix-mini" onClick={() => { setText((cur) => cur || confirm.q); setConfirm(null); }}>{t("assistant.switchNo")}</button>
            </div>
          )}
          {editing && !confirm && (
            <div className="aix-note"><Icon name="edit" size={12} /><span>{t("assistant.editing")}</span><button type="button" className="aix-mini" onClick={cancelEdit}>{t("assistant.cancel")}</button></div>
          )}
          {autoHint?.model && !confirm && !editing && (
            <div className="aix-auto" aria-live="polite">
              <Icon name="sparkle" size={12} />
              <span>{fmt(t("assistant.autoTo"), { m: shortName(autoHint.model) })} · {t(`assistant.why_${autoHint.reason}`)}</span>
              <button type="button" className="aix-link" onClick={() => setPicker(true)}>{t("assistant.override")}</button>
            </div>
          )}
          {elsewhere && <div className="aix-note" role="status"><span>{t("assistant.busyElsewhere")}</span></div>}
          <Outgoing convId={st.convId} text={text} ctx={prefs.ctx} onCtx={(c) => updatePrefs((p) => ({ ...p, ctx: c }))} inboxPick={inboxPick} onInboxPick={setInboxPick} disabled={busy || elsewhere || !online} />
          <MicLevel store={mic.levelStore}>{(level) => <Composer ref={composerRef} text={text} setText={(s) => { setText(s); if (confirm) setConfirm(null); }} onSubmit={submit} onStop={stop} busy={busy || elsewhere} speaking={speaking} stopping={st.status === "stopping"}
            dictating={dictating} preparing={dictPrep} micState={winDict.active ? "listening" : mic.state} micLevel={winDict.active ? 0 : level} onDictate={toggleDictate} onLive={() => setLive(true)} grab={grab} maxH={140} liveHint={orbChatHint} />}</MicLevel>
        </div>
      )}

      <AnimatePresence>
        {drawer && (
          <Drawer list={list} status={listStatus} onRetry={() => { setListStatus("loading"); void refresh(); }} currentId={st.convId} lang={lang} onOpen={(id) => void openConv(id)} onNew={newChat} onRename={(id, v) => void rename(id, v)}
            onDelete={(id) => void del(id)} onDeleteAll={() => void delAll()} onClose={() => { setDrawer(false); histBtn.current?.focus({ preventScroll: true }); }}
            grab={() => void window.island.invoke("island:keyboard", true)} />
        )}
      </AnimatePresence>
    </div>
  );
}

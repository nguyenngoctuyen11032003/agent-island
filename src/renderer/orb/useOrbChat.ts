import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DEFAULT_ORB_CHAT, captionHoldMs, decideOrbChat, micStep, pickCaption, sameCaption, withHotkey, type Caption, type OrbChatMode, type OrbChatSettings } from "../../core/orb-chat";
import { LangContext, type Lang } from "../i18n";
import { runtimeText, type RuntimeStatus } from "../../core/voice-runtime";
import orbChatNs from "../i18n/orbchat";
import { requestEndLive, requestInterrupt, requestLive, sendOrbText } from "../liveBus";
import type { AssistantActivity } from "./activity";
import type { CuControlPhase } from "../../core/cu/types";
import { cuClient } from "../cu/client";
import { orbLabels } from "./labels";

/**
 * Bóng trò chuyện với AI (phím tắt toàn cục "Trò chuyện với AI (bóng)"). Hook ĐỘC LẬP: App chỉ cần
 *   const oc = useOrbChat({ settings, act, busyHold, prepare });
 * rồi (1) `orbWanted ||= oc.open`, (2) `assistantHot ||= oc.open`, (3) `useOrb(..., oc.open)` (cửa sổ rộng), (4) `<OrbBubble .../>`.
 * Nguồn lệnh: kênh `orb:chat` từ main ({ op: "toggle", test? }) và sự kiện cửa sổ `ai:orb-chat` (chỉ để kiểm thử CDP: {op:"toggle"|"close", mode?}).
 * Phiên MỚI: `requestLive({ fresh: true })` — AssistantView đặt lại hội thoại trống (không nạp lại hội thoại gần nhất); phiên cũ vẫn ở danh sách.
 * Đóng: dừng Live qua đường chuẩn của AssistantView (`requestEndLive` → setLive(false): nhả hold, hush TTS), rồi mới thu Orb để island không bật lên.
 */
export type OrbChatLabels = Record<keyof typeof orbChatNs.vi, string>;
export const orbChatLabels = (lang: Lang): OrbChatLabels => (lang === "en" ? orbChatNs.en : orbChatNs.vi);
export function useOrbChatLabels(): OrbChatLabels { return orbChatLabels(useContext(LangContext)); }

/**
 * Cờ "bóng đang mở" dùng chung ngoài React: App cần nó RẤT SỚM (trước khi có `act`/`view`, để quyết định Orb và cỡ cửa sổ) còn hook đầy đủ
 * `useOrbChat` chỉ gọi được sau khi `act` có. Hook ghi cờ này; App đọc bằng `useOrbChatOpen()` / `orbChatOpenNow()`.
 */
let storeOpen = false;
const storeSubs = new Set<() => void>();
function setStoreOpen(v: boolean) { if (storeOpen === v) return; storeOpen = v; storeSubs.forEach((f) => f()); }
export const orbChatOpenNow = (): boolean => storeOpen;
export function useOrbChatOpen(): boolean {
  return useSyncExternalStore((f) => { storeSubs.add(f); return () => { storeSubs.delete(f); }; }, orbChatOpenNow, () => false);
}

export type OrbChatStatus = "listening" | "thinking" | "speaking" | "working" | "paused" | "idle" | "error";

export interface OrbChatDeps {
  settings: OrbChatSettings;
  act: AssistantActivity;
  /** Live / giọng đọc còn đang giữ (hold live|speech hoặc màn Live còn dựng): đóng xong mới thu Orb. */
  busyHold: boolean;
  /** App chuẩn bị cây trợ lý dưới Orb (setView("assistant"), bỏ cờ đóng...). */
  prepare(): void;
  /** Orb đang hiện vì trợ lý hoạt động (bỏ ghim lúc nói chuyện, ra lệnh...) dù KHÔNG mở bằng phím tắt: vẫn hiện bong bóng phụ đề/xác nhận cạnh Orb. */
  auto?: boolean;
  /** Trợ lý đang đọc to (kể cả ngoài Live). */
  speech?: boolean;
  /** Có việc chờ người dùng duyệt: hiện bong bóng kể cả khi vừa kết thúc trò chuyện. */
  urgent?: boolean;
  /** Trợ lý đang điều khiển máy tới đâu: khác "idle" thì bong bóng luôn hiện, kể cả khi chưa từng mở bóng trò chuyện. */
  control?: CuControlPhase;
  /** Lời dẫn bước đang làm ("Đang mở Paint", "Đang vẽ 12 nét"). */
  step?: string;
}

export interface OrbChatCtl {
  open: boolean;
  /** Bong bóng hiện cạnh Orb: bóng trò chuyện đang mở HOẶC Orb đang hiện vì trợ lý hoạt động. */
  on: boolean;
  closing: boolean;
  mode: OrbChatMode;
  status: OrbChatStatus;
  /** Trợ lý đang điều khiển máy: chỉ còn viên trạng thái (và thẻ chờ duyệt), bấm vào là dừng hết. */
  control: CuControlPhase;
  step?: string;
  caption: Caption | null;
  /** Bong bóng đang hiện (tự mờ sau khi chữ đứng yên đủ lâu). */
  captionShown: boolean;
  toggle(o?: { test?: boolean; mode?: OrbChatMode }): void;
  close(): void;
  /** Bấm viên trạng thái (xem `stopFromPill`). */
  interrupt(): void;
  /** Có cuộc trò chuyện để kết thúc (bóng đang mở, hoặc Orb hiện vì Live đang chạy). */
  canEnd: boolean;
  /** Dấu ✕ cạnh quả cầu: kết thúc cuộc trò chuyện. */
  end(): void;
  /** Đang trò chuyện trực tiếp (mic đang bật). */
  live: boolean;
  /** Nút mic trên thanh: chưa nghe thì bật mic, đang bật thì tắt (bóng vẫn mở). */
  mic(): void;
  /** Ẩn khung chữ cho tới lượt sau. */
  dismiss(): void;
  /** Con trỏ đang trên khung chữ hay người dùng đã cuộn: chưa tự mờ. */
  hold(on: boolean): void;
  /** Rời bóng mà KHÔNG dừng Live (bấm Orb để bung island). */
  release(): void;
  /** Hoạt động tự kết thúc (im lặng, nói "kết thúc đi", mic lỗi): trả true nếu bóng tự xử lý (hiện lý do rồi đóng), App khỏi bung island. */
  handleEnd(why: string): boolean;
  /** Bộ nhận dạng không chạy được: island đang ẩn nên bóng tự nói lý do và giữ nút sửa. */
  fix?: ReturnType<typeof runtimeText>;
  /** false: không gửi được (ô nhập giữ lại chữ). */
  submit(text: string): Promise<boolean>;
  /** Tooltip nút Orb/Live kèm phím tắt. */
  tip: string;
}

type Bridge = { on(event: string, cb: (d: unknown) => void): () => void };
const orbBridge = (): Bridge | null => ((window as unknown as { island?: { orb?: Bridge } }).island?.orb) ?? null;

async function voiceReady(): Promise<boolean | null> {
  try {
    const r = await Promise.race([
      window.island.invoke<{ ready?: boolean }>("voice:status"),
      new Promise<null>((res) => setTimeout(() => res(null), 700)),
    ]);
    return r && typeof r.ready === "boolean" ? r.ready : null;
  } catch { return null; }
}
const keyboard = (take: boolean) => { try { void window.island.invoke("island:keyboard", take).catch(() => undefined); } catch { /* chưa nối */ } };

/** Sau khi kết thúc: chặn bong bóng tự hiện lại trong bấy lâu (lượt dở dừng hẳn + 5 s chờ tắt của App). */
const ENDED_MS = 7000;

/** Trạng thái ghi trên viên. Ngoài Live (câu gõ): đang trả lời = nghĩ, chữ xong mà giọng còn đọc = nói. */
export function orbChatStatus(act: Pick<AssistantActivity, "failed" | "assistant" | "busy" | "live">, speech: boolean, control: CuControlPhase = "idle"): OrbChatStatus {
  if (control === "paused") return "paused";
  // Đang thao tác: mic đang mở hoặc đang đọc thì vẫn phải cho biết; còn lại là "đang thao tác" (cả lúc mô hình đang nghĩ).
  if (control === "working") return act.assistant === "listening" ? "listening" : act.assistant === "speaking" || speech ? "speaking" : "working";
  if (act.failed) return "error";
  if (act.assistant === "listening" || act.assistant === "speaking" || act.assistant === "thinking") return act.assistant;
  if (act.live) return "idle";
  return act.busy ? "thinking" : speech ? "speaking" : "idle";
}

/** Phụ đề đã sang lượt mới: lời của bạn đổi, hoặc câu trả lời ngắn lại hẳn (viết lại từ đầu; chữ đang chảy có thể co đi vài ký tự vì định dạng). */
export const newTurn = (was: { you: string; ai: string }, now: { you: string; ai: string }): boolean => now.you !== was.you || now.ai.length < was.ai.length / 2;

/**
 * Bấm viên trạng thái. Đang điều khiển máy: dừng MỌI thứ (phiên, việc đang chạy và hàng đợi, câu trả lời; đọc to và mic ngắt theo cu:stopped-all).
 * Không điều khiển gì: chỉ ngừng câu trả lời đang nghĩ/đang đọc, việc chạy nền giữ nguyên.
 */
export function stopFromPill(control: CuControlPhase): void {
  if (control === "idle") requestInterrupt(); else void cuClient.stopAll();
}

export function useOrbChat(d: OrbChatDeps): OrbChatCtl {
  const lang = useContext(LangContext);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [mode, setMode] = useState<OrbChatMode>("live");
  const [endNote, setEndNote] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [held, setHeld] = useState(false);
  const dRef = useRef(d);
  dRef.current = d;
  // Bản sao đồng bộ cho trình xử lý sự kiện (tránh đóng gói state cũ).
  const R = useRef({ open: false, closing: false, mode: "live" as OrbChatMode, sawLive: false });
  const apply = useCallback((p: Partial<typeof R.current>) => {
    R.current = { ...R.current, ...p };
    if (p.open !== undefined) { setOpen(p.open); setStoreOpen(p.open); }
    if (p.closing !== undefined) setClosing(p.closing);
    if (p.mode !== undefined) setMode(p.mode);
  }, []);

  // Vừa kết thúc: bong bóng tự động không bật lại vì câu trả lời đang dở còn chạy nốt (đếm giờ từ lúc lượt đó xong). Có Live mới thì thôi chặn ngay.
  const [ended, setEnded] = useState(false);
  const tail = d.act.busy || d.speech === true;
  useEffect(() => { if (!ended || tail) return; const t = setTimeout(() => setEnded(false), ENDED_MS); return () => clearTimeout(t); }, [ended, tail]);
  useEffect(() => { if (d.act.live) setEnded(false); }, [d.act.live]);

  const finish = useCallback(() => {
    apply({ open: false, closing: false, sawLive: false });
    setEndNote(null);
    keyboard(false); // cả chế độ giọng: người dùng có thể đã bấm nhãn để gõ
  }, [apply]);

  const close = useCallback(() => {
    const r = R.current;
    if (!r.open || r.closing) return;
    setEnded(true);
    if (r.mode === "text" && dRef.current.speech) requestInterrupt(); // ô nhập có đọc to: đóng là im luôn (Live thì requestEndLive lo)
    if (r.mode === "text" && !dRef.current.busyHold) { finish(); return; }
    apply({ closing: true });
    requestEndLive();
  }, [apply, finish]);

  const release = useCallback(() => { if (R.current.open) { apply({ open: false, closing: false, sawLive: false }); setEndNote(null); } }, [apply]);

  const toggle = useCallback(async (o?: { test?: boolean; mode?: OrbChatMode }) => {
    if (R.current.open && !R.current.closing) { close(); return; }
    // Chưa mở (hoặc đang đóng): mở phiên MỚI. Cần biết giọng nói có sẵn không để chọn nghe ngay hay ô nhập gọn.
    const ready = o?.mode ? o.mode === "live" : await voiceReady();
    if (R.current.open && !R.current.closing) return; // trong lúc chờ đã có lần nhấn khác mở rồi
    const s = dRef.current;
    const dec = decideOrbChat({ open: R.current.open, closing: R.current.closing, liveOn: s.act.live || s.busyHold, voiceReady: ready, listen: o?.mode ? o.mode === "live" : o?.test ? false : s.settings.listen });
    if (dec.kind !== "open") return;
    apply({ open: true, closing: false, mode: dec.mode, sawLive: false });
    setEndNote(null); setEnded(false); setDismissed(false);
    s.prepare();
    // Đang Live ở phiên khác mà phiên mới không dùng giọng: dừng Live cũ theo đường chuẩn (phiên cũ đã lưu); dùng giọng thì Live tiếp tục sang phiên mới (không ngắt mic).
    if (dec.replaceLive && dec.mode === "text") requestEndLive();
    requestLive({ fresh: true, live: dec.mode === "live" });
    if (dec.mode === "text") keyboard(true);
  }, [apply, close]);

  useEffect(() => () => setStoreOpen(false), []);
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const off = orbBridge()?.on("chat", (ev) => {
      const e = ev && typeof ev === "object" ? (ev as { op?: unknown; test?: unknown }) : {};
      if (e.op === "toggle") void toggleRef.current({ test: e.test === true });
    });
    const dom = (e: Event) => {
      const x = ((e as CustomEvent).detail ?? {}) as { op?: unknown; mode?: unknown };
      const mode = x.mode === "live" || x.mode === "text" ? x.mode : undefined;
      if (x.op === "toggle") void toggleRef.current(mode ? { mode } : undefined);
      else if (x.op === "close") closeRef.current();
    };
    window.addEventListener("ai:orb-chat", dom);
    return () => { off?.(); window.removeEventListener("ai:orb-chat", dom); };
  }, []);

  const liveOn = d.act.live || d.busyHold;
  // Đang đóng: đợi Live/giọng đọc thả hẳn rồi mới thu Orb (thu sớm khiến island bật lên vì còn hold). Quá 1,5 s thì thu luôn.
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(finish, liveOn ? 1500 : 60);
    return () => clearTimeout(t);
  }, [closing, liveOn, finish]);
  // Live tự dừng (im lặng quá lâu, người dùng nói "kết thúc đi", lỗi cứng...): hiện lý do một chút rồi thu bóng. Không bao giờ giữ bóng mở khi AI đã dừng.
  useEffect(() => {
    if (!open || closing || mode !== "live") return;
    if (liveOn) { R.current.sawLive = true; return; }
    if (!R.current.sawLive) return;
    const t = setTimeout(() => { if (R.current.open && !R.current.closing) finish(); }, endNote ? 3800 : 1200);
    return () => clearTimeout(t);
  }, [open, closing, mode, liveOn, endNote, finish]);
  // Ô nhập gọn: câu trả lời xong (không còn bận) thì giữ bóng mở để hỏi tiếp; Esc/phím tắt đóng.

  const handleEnd = useCallback((why: string) => {
    if (!R.current.open) return false;
    setEndNote(why);
    return true;
  }, []);

  const submit = useCallback(async (text: string) => { const q = text.trim(); setDismissed(false); return q ? sendOrbText(q) : false; }, []);

  const act = d.act;
  const control = d.control ?? "idle";
  const status = orbChatStatus(act, d.speech === true, control);
  const on = open || (!!d.auto && (!ended || !!d.urgent)) || control !== "idle";
  const next = useMemo<Caption | null>(() => (endNote ? { who: "note", text: endNote } : on ? pickCaption({ you: act.you, ai: act.ai, reply: act.reply, assistant: act.assistant, failed: act.failed }) : null), [on, endNote, act.you, act.ai, act.reply, act.assistant, act.failed]);
  const capRef = useRef<Caption | null>(null);
  if (!sameCaption(capRef.current, next)) capRef.current = next;
  const caption = capRef.current;
  const speaking = status === "speaking";
  const [shown, setShown] = useState(false);
  // Hiện và hẹn giờ mờ tách riêng: thả `held` chỉ đếm giờ lại, không bật lại chữ đã mờ.
  useEffect(() => { setShown(!!(on && caption)); }, [on, caption, speaking]);
  useEffect(() => {
    if (!on || !caption || speaking || held) return; // giọng còn đọc (hay đang đọc dở trong khung) thì chữ còn đó
    const t = setTimeout(() => setShown(false), caption.who === "error" ? 8000 : captionHoldMs(caption.text));
    return () => clearTimeout(t);
  }, [on, caption, speaking, held]);

  // Người dùng ẩn khung chữ: ẩn hết câu trả lời này, lượt sau hiện lại. Trong MỘT câu trả lời trạng thái có thể đi nói → nghĩ → nói (giọng đọc đuổi kịp chữ)
  // nên chỉ tính là lượt mới khi lời của bạn đổi, câu trả lời bắt đầu lại từ đầu, gửi câu gõ mới hoặc bong bóng mở lại. Lỗi và lý do kết thúc thì luôn hiện.
  const turn = useRef({ you: "", ai: "" });
  useEffect(() => {
    if (newTurn(turn.current, act)) setDismissed(false);
    turn.current = { you: act.you, ai: act.ai };
  }, [act.you, act.ai]);
  useEffect(() => { if (on) setDismissed(false); }, [on]);
  const captionShown = shown && !(dismissed && caption && (caption.who === "ai" || caption.who === "you"));

  // ✕: dừng luôn câu trả lời đang dở (đang nghe thì không: chạm lúc nghe là "gửi câu vừa nói").
  const end = () => {
    if (status === "thinking" || status === "speaking") requestInterrupt();
    if (R.current.open) close(); else { setEnded(true); requestEndLive(); }
  };

  // Tắt mic phải đổi sang chế độ gõ (và nhận bóng nếu nó tự hiện) TRƯỚC, không thì "Live tự dừng" ở trên thu luôn cả bóng.
  const mic = () => {
    const r = R.current;
    const step = micStep({ open: r.open, live: dRef.current.act.live, mode: r.mode });
    if (step.releaseKeyboard) keyboard(false);
    if (step.patch) {
      if (!r.open) dRef.current.prepare();
      apply({ ...step.patch, closing: false, sawLive: false });
      setEndNote(null);
    }
    if (step.action === "end") requestEndLive(); else requestLive({ fresh: false });
  };

  // Thẻ Live (lỗi + nút sửa) nằm trong island đang ẩn: đọc trạng thái nhận dạng ở đây. Người chỉ dùng ô gõ (tắt "nghe ngay") thì không nhắc.
  const voiceWanted = (open && d.settings.listen) || act.live;
  const [runtime, setRuntime] = useState<RuntimeStatus>();
  useEffect(() => {
    if (!voiceWanted) return;
    let alive = true, pushed = false;
    const off = window.island.onVoice?.((ev: { type?: string; status?: { runtime?: RuntimeStatus } }) => {
      if (ev?.type === "voice") { pushed = true; setRuntime(ev.status?.runtime); }
    });
    void Promise.resolve(window.island.invoke<{ runtime?: RuntimeStatus } | null>("voice:status"))
      .then((v) => { if (alive && !pushed) setRuntime(v?.runtime); }, () => undefined);
    return () => { alive = false; off?.(); };
  }, [voiceWanted]);
  const fix = voiceWanted ? runtimeText(runtime, lang) : null;

  const labels = orbChatLabels(lang);
  // Tooltip nút Orb: gợi ý thao tác + phím tắt của bóng trò chuyện (nếu đang bật và đã gán phím).
  const keyPart = d.settings.enabled && d.settings.hotkey ? ` · ${withHotkey(labels.tipKey, d.settings.hotkey)}` : "";
  const tip = `${open ? labels.hint : orbLabels(lang).hint}${keyPart}`;
  return { open, on, closing, mode, status, control, step: d.step, caption, captionShown, interrupt: () => stopFromPill(control), fix, canEnd: open || act.live, end, live: act.live, mic, dismiss: () => setDismissed(true), hold: setHeld, toggle: (o) => void toggle(o), close, release, handleEnd, submit, tip };
}

export { DEFAULT_ORB_CHAT };

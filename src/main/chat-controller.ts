import { fold } from "../core/app-match";
import { groundedAction, settleAction, settleTurn } from "../core/auto-ground";
import { autoRunnable, describeAction, validateAction, validateRemember, visibleText, type IslandAction } from "../core/actions";
import { parseRemember } from "../core/memory";
import { buildBrief } from "../core/task-brief";
import { isJob, leansBack, offerOf } from "../core/job-wish";
import { isFiller, parseTaskCommand, settleSteer, type TaskState } from "../core/task-talk";
import { voiceVerdict } from "../core/voice-intent";
import { describeDevice, parseDeviceIntent } from "../core/device-intent";
import { parseWebIntent } from "../core/web-intent";
import { EFFORTS, type ChatSendOptions, type ChatStreamPayload, type MessageUsage, type ProviderId, type ProviderSuggestion, type StreamErrorCode, type StreamEvent } from "../core/provider-types";
import { isModelId } from "./providers/models";
import { isProviderId } from "./providers/registry";
import { emitStream as runtimeEmitStream } from "./providers/runtime";
import { sanitizeChoice, type ContextChoice } from "./chat-context";
import type { OutgoingPreview } from "../core/prompt-guard";
import { MAX_CHAT_CHARS as MAX_QUESTION } from "../core/chat-types";
import type { TaskFrom } from "./app/computer-task";
import { titleFrom, type ChatStore, type ChatAction, type ChatMessage, type ConversationSummary } from "./chat-store";

export type ChatMode = "text" | "voice";

export interface ChatEvent {
  type: "start-voice" | "start" | "delta" | "done" | "error" | "action" | "list";
  convId?: string;
  [k: string]: unknown;
}

type Past = Array<{ role: "user" | "assistant"; content: string }>;

export interface ConverseIn {
  question: string; past: Past; mode: ChatMode; projects: string[]; onDelta(t: string): void; signal: AbortSignal;
  /** undefined = theo cài đặt (features.assistant). */
  provider?: ProviderId;
  /** "" = để CLI tự chọn; undefined = theo cài đặt. */
  model?: string;
  effort?: string;
  onEvent?(ev: StreamEvent): void;
  /** Công tắc ngữ cảnh của người dùng cho lượt này (trạng thái agent / lịch / mục hộp thư đã chọn). */
  context?: ContextChoice;
  /** Hội thoại của lượt này (tiến trình bền vững của chế độ nói trực tiếp dùng để biết ngữ cảnh còn đồng bộ không). */
  convId?: string;
  /** Việc đang chạy trên máy lúc hỏi (null = rảnh). */
  task?: TaskState | null;
  /** Câu trả lời trước bị người dùng nói chen nên đã bỏ. */
  interrupted?: boolean;
  /** Ghi mốc đo độ trễ; chỉ có khi bật AGENT_ISLAND_VOICE_TRACE. */
  trace?: (name: string, extra?: Record<string, unknown>) => void;
}
export interface ConverseOut { text: string; actions: IslandAction[]; dropped?: Array<{ type: string; reason: string }>; tokens: number; usage?: MessageUsage; thinking?: string; provider?: ProviderId; model?: string }

export interface ChatDeps {
  store: ChatStore;
  converse(o: ConverseIn): Promise<ConverseOut>;
  projects(): string[];
  /** `from`: nhà cung cấp/model đã trả lời tin chứa thẻ + cuộc trò chuyện (hành động `computer`/`work` chạy bằng đúng cái đó, kết quả quay về đó). */
  runAction(a: IslandAction, from?: TaskFrom): Promise<{ ok: boolean; message?: string; /** Điều phải nói lại cho người dùng (thành tin trả lời). */ say?: string }>;
  /** Việc đang chạy do trò chuyện giao (app/computer-task.ts activeChatTask). */
  activeTask?(): TaskState | null;
  /** Người dùng nói tiếp khi câu trả lời đang ra chữ: chờ nó xong tối đa ngần này rồi mới ngắt (mặc định 1500 ms). */
  yieldMs?: number;
  /** "Tự làm khi được giao" (cài đặt trợ lý autoAct): hành động `work`/`computer` chạy ngay, không chờ bấm thẻ. */
  autoAct?(): boolean;
  /** Cả câu chỉ là lệnh mở một ứng dụng có thật trên máy và khớp chắc → mở ngay, không gọi mô hình. */
  openApp?(text: string): { label: string; lang: "vi" | "en" } | null;
  /** Công tắc Chế độ làm việc (features.work.enabled). false ⇒ hành động `work` KHÔNG tự chạy: thẻ có nút "Bật & làm". Thiếu = coi như bật (cũ). */
  workEnabled?(): boolean;
  /** Bật công tắc Chế độ làm việc (chỉ gọi khi người dùng bấm thẻ needsEnable). */
  enableWork?(): void | Promise<void>;
  /** Như trên cho Điều khiển máy (features.cu.enabled) và hành động `computer`. */
  computerEnabled?(): boolean;
  enableComputer?(): void | Promise<void>;
  /** Mô tả đích thực mà hành động sẽ tác động (ví dụ tên app tìm được), để hiện trên thẻ xác nhận. */
  preview(a: IslandAction): string | undefined;
  /** Đường dẫn đích của hành động `open` lúc tạo thẻ (lưu vào thẻ; xác nhận chỉ mở đúng đường dẫn này). undefined = chưa xem trước được. */
  openPath?(query: string): string | undefined;
  emit(ev: ChatEvent): void;
  /** "Sẽ gửi: …" — assistant.preview (cùng hàm ghép với converse). Không có → chat:preview trả null. */
  outgoing?(o: { question: string; past: Past; context?: ContextChoice }): OutgoingPreview & { sources?: unknown[] };
  /** Kênh chat:stream. Mặc định: runtime.emitStream (features/providers.ts gắn vào cửa sổ). */
  emitStream?(p: ChatStreamPayload): void;
  /** Nhịp gộp delta trên chat:stream (30–60 ms). */
  streamThrottleMs?: number;
  /** Nhịp riêng cho chế độ giọng nói (mặc định 16 ms): chữ đến tai nhanh hơn, giao diện vẫn gộp theo khung hình. */
  voiceThrottleMs?: number;
  /** Khởi động trước phiên nói trực tiếp (chỉ dựng tiến trình, không gửi câu hỏi) / kết thúc. */
  warmLive?(o: { mode?: ChatMode; provider?: ProviderId; model?: string; effort?: string; projects: string[]; /** Cuộc trò chuyện sắp nhắn; thiếu = cuộc mới. */ convId?: string }): Promise<void>;
  endLive?(): void;
  /** Nhà máy hàm đo độ trễ theo tin nhắn (undefined = không đo). */
  traceFor?(msgId: string): ConverseIn["trace"];
}

const DEFAULT_THROTTLE = 40;
const VOICE_THROTTLE = 16;
const YIELD_MS = 1500;
/** Chờ cuộc trò chuyện KHÁC trả lời xong trước khi nhận lời nói mới. */
const ELSEWHERE_MS = 8000;

type Fail = { ok: false; message: string };

/** ChatSendOptions (hợp đồng chung) + công tắc ngữ cảnh của M6-assistant. Trường `context` đi qua cùng tham số thứ 4 của chat:send / chat:regenerate. */
export type ChatSendOptionsX = ChatSendOptions & { context?: ContextChoice; /** Lượt nói nghe không chắc (core/stt-trust.ts): không tự làm gì ngoài dừng việc. */ lowTrust?: boolean };

/** Kiểm tra tham số tùy chọn từ renderer (không tin renderer): provider whitelist, model đúng dạng id, effort whitelist. */
export function sanitizeSendOptions(raw: unknown): ChatSendOptionsX | Fail {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "Tùy chọn không hợp lệ." };
  const r = raw as Record<string, unknown>;
  const out: ChatSendOptionsX = {};
  if (r.context !== undefined) out.context = sanitizeChoice(r.context);
  if (r.provider !== undefined) { if (!isProviderId(r.provider)) return { ok: false, message: "Provider không hợp lệ." }; out.provider = r.provider; }
  if (r.model !== undefined) { if (typeof r.model !== "string" || (r.model !== "" && !isModelId(r.model))) return { ok: false, message: "Tên model không hợp lệ." }; out.model = r.model; }
  if (r.effort !== undefined) { if (!(EFFORTS as readonly unknown[]).includes(r.effort)) return { ok: false, message: "Mức effort không hợp lệ." }; out.effort = r.effort as ChatSendOptions["effort"]; }
  if (r.auto === true) out.auto = true;
  if (r.lowTrust === true) out.lowTrust = true;
  if (r.text !== undefined) {
    if (typeof r.text !== "string") return { ok: false, message: "Nội dung không hợp lệ." };
    const text = r.text.trim();
    if (!text) return { ok: false, message: "Câu hỏi trống." };
    if (text.length > MAX_QUESTION) return { ok: false, message: `Câu hỏi quá dài (tối đa ${MAX_QUESTION} ký tự).` };
    out.text = text;
  }
  return out;
}

/** Gộp delta/thinking theo nhịp để renderer không phải vẽ lại cho từng token. */
class StreamBatcher {
  private delta = "";
  private thinking = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sentDelta = false;
  constructor(private out: (ev: StreamEvent) => void, private ms: number) {}
  push(ev: StreamEvent) {
    if (ev.t === "delta" || ev.t === "thinking") {
      if (ev.t === "delta") this.delta += ev.text; else this.thinking += ev.text;
      // Chữ ĐẦU TIÊN đi ngay (không chờ hết nhịp gộp): đó là mốc để đọc to câu đầu sớm.
      if (ev.t === "delta" && !this.sentDelta) { this.sentDelta = true; this.flush(); return; }
      this.timer ??= setTimeout(() => this.flush(), this.ms);
      return;
    }
    this.flush();
    this.out(ev);
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.thinking) { const text = this.thinking; this.thinking = ""; this.out({ t: "thinking", text }); }
    if (this.delta) { const text = this.delta; this.delta = ""; this.out({ t: "delta", text }); }
  }
}

interface Structured { code: StreamErrorCode; hint?: string; suggest?: ProviderSuggestion }
const CODES: readonly StreamErrorCode[] = ["not_installed", "not_logged_in", "rate_limited", "timeout", "cancelled", "failed"];
/** ProviderError (providers/errors.ts) hoặc lỗi bất kỳ có cùng hình dạng. */
function structured(e: unknown): Structured {
  const x = e as { code?: unknown; hint?: unknown; suggest?: unknown };
  const code = CODES.includes(x?.code as StreamErrorCode) ? (x.code as StreamErrorCode) : "failed";
  return {
    code,
    ...(typeof x?.hint === "string" ? { hint: x.hint } : {}),
    ...(x?.suggest && typeof x.suggest === "object" && isProviderId((x.suggest as ProviderSuggestion).provider) ? { suggest: x.suggest as ProviderSuggestion } : {}),
  };
}

/** Điều khiển một lượt trò chuyện tại một thời điểm: lưu, stream, đề xuất hành động; mọi hành động chỉ chạy khi người dùng xác nhận. */
export class ChatController {
  /** `msgId` + `partial`: tin đang trả lời và phần chữ ĐÃ phát qua chat:stream (giao diện dựng lại thì lấy từ đây). */
  private current: { convId: string; ctl: AbortController; msgId?: string; partial?: string } | null = null;
  private running: Promise<void> | null = null;
  /** Các câu nói tới khi đang bận: xử lý lần lượt, không câu nào bị rơi. */
  private turns: Promise<unknown> = Promise.resolve();
  private interrupted: string | null = null;
  constructor(private d: ChatDeps) {}

  get busy() { return !!this.current; }
  /** Cuộc trò chuyện đang được trả lời (để giao diện mở lại đúng chỗ khi được dựng lại). */
  get currentConv() { return this.current?.convId ?? null; }
  list(): ConversationSummary[] { return this.d.store.list(); }
  /** chat:get: kèm phần chữ đã phát của lượt đang chạy (kho chỉ ghi khi xong). */
  conversation(id: string) {
    const conv = this.d.store.get(id);
    const cur = this.current;
    if (!conv || cur?.convId !== id || !cur.partial) return conv;
    return { ...conv, messages: conv.messages.map((m) => (m.id === cur.msgId ? { ...m, content: cur.partial! } : m)) };
  }

  /**
   * Chọn provider/model cho lượt này: tùy chọn gửi kèm > model đã nhớ của hội thoại > cài đặt.
   * Lựa chọn tường minh được nhớ cho hội thoại; không bao giờ tự đổi provider khi lỗi.
   */
  private pick(convId: string, opts: ChatSendOptionsX): { provider?: ProviderId; model?: string; effort?: string; context?: ContextChoice; pinned: boolean; lowTrust?: boolean } {
    const conv = this.d.store.get(convId)!;
    const auto = opts.auto === true;
    const provider = opts.provider ?? conv.provider;
    const model = opts.model !== undefined ? opts.model : provider && provider === conv.provider ? conv.model : undefined;
    // "Tự động" chỉ chọn model cho CÂU TRẢ LỜI này: không nhớ làm model của hội thoại, và không quyết model của việc work/computer (C-F1).
    if (provider && !auto && (opts.provider !== undefined || opts.model !== undefined)) this.d.store.setModel(convId, model ?? "", provider);
    return { provider, model, effort: opts.effort, ...(opts.context ? { context: opts.context } : {}), pinned: !auto && model !== undefined, ...(opts.lowTrust ? { lowTrust: true } : {}) };
  }

  /**
   * Nhận một lượt từ giao diện. Rảnh → như `send`. Đang trả lời mà người dùng NÓI tiếp: không bỏ câu đó. Câu trả lời chưa ra chữ (hoặc còn dài) thì ngắt
   * và trả lời cả hai ý; sắp xong thì để xong (khối hành động nằm cuối câu trả lời, ngắt là mất việc). Chỉ ngắt CÂU TRẢ LỜI, không bao giờ đụng việc đang chạy.
   */
  submit(convIdIn: string | null, textIn: string, mode: ChatMode, optsIn?: unknown): Promise<ReturnType<ChatController["send"]>> {
    // Vừa bấm dừng mà lượt cũ chưa dọn xong: chờ nó rồi nhận tin mới, không báo "đang trả lời".
    if (mode !== "voice" && this.current?.ctl.signal.aborted) return within(this.running, ELSEWHERE_MS).then(() => this.send(convIdIn, textIn, mode, optsIn));
    if (mode !== "voice" || (!this.current && !this.waiting)) return Promise.resolve(this.send(convIdIn, textIn, mode, optsIn));
    this.waiting++;
    const stops = this.stops;
    const job = this.turns.then(async () => {
      try {
        const cur = this.current;
        if (cur) {
          const same = cur.convId === convIdIn;
          if (!same || cur.partial) await within(this.running, same ? this.d.yieldMs ?? YIELD_MS : ELSEWHERE_MS);
          if (same && this.current === cur) { cur.ctl.abort(); await this.running; this.interrupted = cur.convId; }
        }
        // Người dùng đã bấm dừng trong lúc câu này còn chờ: dừng là dừng cả nó.
        if (stops !== this.stops) return { ok: false, message: "Đã dừng." } as const;
        return this.send(convIdIn, textIn, mode, optsIn);
      } finally { this.waiting--; }
    });
    this.turns = job.catch(() => undefined);
    return job;
  }
  private waiting = 0;
  /** Số lần bấm dừng: câu nói xếp hàng từ trước lần dừng gần nhất thì bỏ. */
  private stops = 0;

  /**
   * Hành động có được tự chạy không (không chờ bấm thẻ): theo `autoAct` và phải có gốc trong LỜI của người dùng (core/auto-ground.ts), nên dữ liệu
   * không tin cậy dụ mô hình cũng chỉ ra thẻ chờ. Dừng việc thì không cần `autoAct` (dừng luôn là an toàn). `open` chưa tìm ra đích thì chờ.
   */
  private mayAuto(it: ChatAction, said: readonly string[], agreed: string): boolean {
    const a = it.action;
    if (a.type !== "stop_task" && (!this.d.autoAct?.() || !autoRunnable(a))) return false;
    if (a.type === "open" && !it.path) return false;
    return groundedAction(a, said, agreed);
  }

  /** Câu lệnh đã rõ: làm ngay, không gọi mô hình (dừng/thêm vào việc đang chạy, mở trang, mở video). */
  private quick(question: string, task: TaskState | null): ConverseOut | null {
    const out = (text: string, a: IslandAction): ConverseOut => ({ text, actions: [a], tokens: 0 });
    const c = parseTaskCommand(question, task);
    if (c?.type === "stop_task") return out(c.lang === "en" ? "Okay, stopping it." : "Ok, mình dừng việc đó lại.", { type: "stop_task" });
    if (c?.type === "steer") return out(c.lang === "en" ? "Got it, adding that now." : "Được, mình thêm ngay.", { type: "steer", text: c.text });
    if (!this.d.autoAct?.()) return null;
    const d = parseDeviceIntent(question, task ? [task.task, ...task.steers].join("\n") : undefined);
    if (d) return out(describeDevice(d.action, d.lang === "vi") + ".", d.action);
    const w = parseWebIntent(question);
    const app = w?.type === "play" ? null : this.d.openApp?.(question);
    // Vừa là trang vừa là ứng dụng đã cài ("mở Claude"): mở ứng dụng, giống khi nói trực tiếp.
    if (app && (w?.type !== "web" || ` ${fold(app.label)} `.includes(` ${fold(w.label)} `))) return out(app.lang === "en" ? `Opening ${app.label}.` : `Mình mở ${app.label} nhé.`, { type: "open", query: app.label });
    if (w?.type === "web") return out(w.lang === "en" ? `Opening ${w.label}.` : `Mình mở ${w.label} nhé.`, { type: "web", url: w.url });
    if (w?.type === "play") return out(w.lang === "en" ? `Opening ${w.query} on YouTube.` : `Mình mở ${w.query} trên YouTube nhé.`, { type: "play", query: w.query });
    return null;
  }

  /** Bắt đầu một lượt. Trả về ngay; kết quả tới qua `emit` (chat:event) và chat:stream. */
  send(convIdIn: string | null, textIn: string, mode: ChatMode, optsIn?: unknown): { ok: true; convId: string; userMsg: ChatMessage; assistantMsg: ChatMessage } | Fail {
    const text = String(textIn ?? "").trim();
    if (!text) return { ok: false, message: "Câu hỏi trống." };
    if (text.length > MAX_QUESTION) return { ok: false, message: `Câu hỏi quá dài (tối đa ${MAX_QUESTION} ký tự).` };
    if (this.current) return { ok: false, message: "Trợ lý đang trả lời, hãy dừng hoặc đợi xong." };
    const opts = sanitizeSendOptions(optsIn);
    if ("ok" in opts) return opts;
    const conv = (convIdIn ? this.d.store.get(convIdIn) : undefined) ?? this.d.store.create();
    const past = toPast(conv.messages);
    const sel = this.pick(conv.id, opts);
    const userMsg = this.d.store.append(conv.id, { role: "user", content: text, voice: mode === "voice" || undefined })!;
    const assistantMsg = this.d.store.append(conv.id, { role: "assistant", content: "", ...(sel.model !== undefined ? { model: sel.model } : {}), ...(sel.provider ? { provider: sel.provider } : {}), ...(sel.pinned ? { modelPinned: true } : {}) })!;
    const ctl = new AbortController();
    this.current = { convId: conv.id, ctl };
    this.d.emit({ type: "start", convId: conv.id, userMsg, assistantMsg, title: this.d.store.get(conv.id)!.title });
    this.running = this.run(conv.id, assistantMsg.id, text, past, mode, sel, ctl);
    return { ok: true, convId: conv.id, userMsg, assistantMsg };
  }

  /** Chạy lại câu hỏi cuối của hội thoại: bỏ (các) câu trả lời sau nó, kể cả tin lỗi, rồi trả lời lại (có thể với model khác). */
  regenerate(convId: string, optsIn?: unknown): { ok: true; convId: string; assistantMsg: ChatMessage } | Fail {
    if (this.current) return { ok: false, message: "Trợ lý đang trả lời, hãy dừng hoặc đợi xong." };
    const conv = typeof convId === "string" ? this.d.store.get(convId) : undefined;
    if (!conv) return { ok: false, message: "Không tìm thấy cuộc trò chuyện." };
    let i = conv.messages.length - 1;
    while (i >= 0 && conv.messages[i]!.role !== "user") i--;
    if (i < 0) return { ok: false, message: "Chưa có câu hỏi nào để tạo lại." };
    const opts = sanitizeSendOptions(optsIn);
    if ("ok" in opts) return opts;
    const userMsg = conv.messages[i]!;
    const past = toPast(conv.messages.slice(0, i));
    this.d.store.truncateAfter(conv.id, userMsg.id);
    // "Sửa tin cuối": thay nội dung tin người dùng (và tiêu đề nếu đó là câu hỏi đầu tiên, tiêu đề chưa bị đổi tay).
    const edited = opts.text !== undefined && opts.text !== userMsg.content ? opts.text : undefined;
    if (edited !== undefined) {
      const firstUser = conv.messages.findIndex((m) => m.role === "user") === i;
      if (firstUser && conv.title === titleFrom(userMsg.content)) this.d.store.rename(conv.id, titleFrom(edited));
      this.d.store.update(conv.id, userMsg.id, { content: edited });
    }
    const sel = this.pick(conv.id, opts);
    const assistantMsg = this.d.store.append(conv.id, { role: "assistant", content: "", ...(sel.model !== undefined ? { model: sel.model } : {}), ...(sel.provider ? { provider: sel.provider } : {}), ...(sel.pinned ? { modelPinned: true } : {}) })!;
    const ctl = new AbortController();
    this.current = { convId: conv.id, ctl };
    // `regenerate: true` + `userMsgId`: giao diện bỏ mọi tin sau userMsgId rồi thêm assistantMsg (không thêm lại tin người dùng).
    // `userText`: có khi tin người dùng vừa được sửa → giao diện thay nội dung tin đó.
    this.d.emit({ type: "start", convId: conv.id, assistantMsg, regenerate: true, userMsgId: userMsg.id, title: this.d.store.get(conv.id)?.title ?? conv.title, ...(edited !== undefined ? { userText: edited } : {}) });
    this.running = this.run(conv.id, assistantMsg.id, edited ?? userMsg.content, past, userMsg.voice ? "voice" : "text", sel, ctl);
    return { ok: true, convId: conv.id, assistantMsg };
  }

  /**
   * "Sẽ gửi: …": những gì lượt tiếp theo của hội thoại `convId` (null = hội thoại mới) sẽ gửi cho mô hình, kèm các nguồn bật/tắt được.
   * Không chạy mô hình. Kênh IPC đề xuất: chat:preview(convId, text, context). Trả null nếu chưa nối `outgoing`.
   */
  preview(convId: string | null, textIn: string, contextIn?: unknown): (OutgoingPreview & { sources?: unknown[] }) | null {
    if (!this.d.outgoing) return null;
    const question = String(textIn ?? "").slice(0, MAX_QUESTION);
    const conv = convId ? this.d.store.get(convId) : undefined;
    return this.d.outgoing({ question, past: conv ? toPast(conv.messages) : [], context: sanitizeChoice(contextIn) });
  }

  /**
   * Chế độ nói trực tiếp bắt đầu: khởi động trước tiến trình trả lời (không gửi câu hỏi, không tốn token).
   * Provider/model theo hội thoại hiện có (nếu có), nếu không thì theo cài đặt.
   */
  async warmLive(optsIn?: unknown): Promise<{ ok: boolean }> {
    if (!this.d.warmLive) return { ok: false };
    const raw = optsIn && typeof optsIn === "object" ? (optsIn as Record<string, unknown>) : {};
    const conv = typeof raw.convId === "string" ? this.d.store.get(raw.convId.slice(0, 200)) : undefined;
    const provider = isProviderId(raw.provider) ? raw.provider : conv?.provider;
    const model = typeof raw.model === "string" && (raw.model === "" || isModelId(raw.model)) ? raw.model : provider && provider === conv?.provider ? conv?.model : undefined;
    const effort = (EFFORTS as readonly unknown[]).includes(raw.effort) ? (raw.effort as string) : undefined;
    try { await this.d.warmLive({ mode: raw.mode === "text" ? "text" : "voice", ...(provider ? { provider } : {}), ...(model !== undefined ? { model } : {}), ...(effort ? { effort } : {}), ...(conv ? { convId: conv.id } : {}), projects: this.d.projects() }); return { ok: true }; }
    catch { return { ok: false }; }
  }
  endLive(): { ok: true } { try { this.d.endLive?.(); } catch { /* không có gì để tắt */ } return { ok: true }; }

  /** Nhớ model/provider cho hội thoại (người dùng đổi ở bộ chọn model). "" = để CLI tự chọn. */
  setModel(convId: string, model: unknown, provider: unknown): { ok: true } | Fail {
    if (!isProviderId(provider)) return { ok: false, message: "Provider không hợp lệ." };
    if (typeof model !== "string" || (model !== "" && !isModelId(model))) return { ok: false, message: "Tên model không hợp lệ." };
    if (typeof convId !== "string" || !this.d.store.setModel(convId, model, provider)) return { ok: false, message: "Không tìm thấy cuộc trò chuyện." };
    return { ok: true };
  }

  private async run(convId: string, msgId: string, question: string, past: Past, mode: ChatMode, sel: { provider?: ProviderId; model?: string; effort?: string; context?: ContextChoice; pinned?: boolean; lowTrust?: boolean }, ctl: AbortController) {
    let acc = "";
    let meta: { model?: string; provider?: ProviderId } = { ...(sel.model !== undefined ? { model: sel.model } : {}), ...(sel.provider ? { provider: sel.provider } : {}) };
    const sink = this.d.emitStream ?? runtimeEmitStream;
    const trace = this.d.traceFor?.(msgId);
    let sentFirst = false;
    const stream = new StreamBatcher((ev) => {
      if (ev.t === "delta" && !sentFirst) { sentFirst = true; trace?.("streamOut"); }
      if (ev.t === "delta" && this.current?.ctl === ctl) { this.current.msgId = msgId; this.current.partial = (this.current.partial ?? "") + ev.text; }
      sink({ ...ev, convId, msgId, ...meta } as ChatStreamPayload);
    }, mode === "voice" ? (this.d.voiceThrottleMs ?? VOICE_THROTTLE) : (this.d.streamThrottleMs ?? DEFAULT_THROTTLE));
    trace?.("run");
    stream.push({ t: "start" });
    const interrupted = this.interrupted === convId;
    this.interrupted = null;
    // Mốc người dùng giao việc: họ bấm dừng phiên điều khiển máy sau mốc này thì việc này không tự mở lại phiên.
    const askedAt = Date.now();
    try {
      const task = this.d.activeTask?.() ?? null;
      const quick = this.quick(question, task);
      // Nghe không chắc mà lệnh làm tắt không phải "dừng việc": vẫn ra thẻ nhưng hỏi lại, không nói "đang mở…" (câu này được đọc to: không chứa cụm duyệt).
      const fast = quick && sel.lowTrust && quick.actions[0]?.type !== "stop_task"
        ? { ...quick, text: /^(?:Got it|Opening) /.test(quick.text) || !/[à-ỹđ]/i.test(quick.text) ? "I did not run that one. Look at the card below." : "Câu này mình chưa tự làm. Bạn xem thẻ bên dưới nhé." }
        : quick;
      if (fast) await Promise.resolve(); // như mọi lượt khác: kết quả tới SAU khi send() đã trả về
      const r = fast ?? await this.d.converse({
        ...(task ? { task } : {}), ...(interrupted ? { interrupted } : {}),
        question, past, mode, projects: this.d.projects(), signal: ctl.signal,
        ...(sel.provider ? { provider: sel.provider } : {}), ...(sel.model !== undefined ? { model: sel.model } : {}), ...(sel.effort ? { effort: sel.effort } : {}),
        ...(sel.context ? { context: sel.context } : {}), convId, ...(trace ? { trace } : {}),
        onDelta: (t) => { acc += t; this.d.emit({ type: "delta", convId, msgId, text: t }); stream.push({ t: "delta", text: t }); },
        onEvent: (ev) => { if (ev.t === "thinking" || ev.t === "usage") stream.push(ev); },
      });
      meta = { ...meta, ...(r.model !== undefined ? { model: r.model } : {}), ...(r.provider ? { provider: r.provider } : {}) };
      const text = r.text.trim() || visibleText(acc);
      // Câu lệnh ghi nhớ RÕ RÀNG của chính người dùng → thẻ xác nhận do main sinh (mô hình không thể tạo thẻ này).
      const rem = parseRemember(question);
      // Lời của người dùng cho lượt này; câu chỉ là "ừ"/"đồng ý" (hoặc nói chen nối tiếp, trả lời ngắn cho câu trợ lý vừa hỏi) thì tính cả câu trước của họ.
      const yes = voiceVerdict(question)?.decision === "confirm";
      const said = [question, ...(yes || isFiller(question) || interrupted || leansBack(question, r.actions) ? past.filter((m) => m.role === "user").slice(-1).map((m) => m.content) : [])];
      const before = past.at(-1), agreed = yes && before?.role === "assistant" ? offerOf(before.content) : "";
      // Tắt "Tự làm khi được giao" thì mọi việc đều chờ bấm: thẻ giữ cách viết đủ ý của mô hình.
      const settled = fast ? r.actions : this.d.autoAct?.() ? settleTurn(r.actions, said, agreed) : r.actions.map((a) => (isJob(a) ? a : settleAction(a, said)));
      const spoken = past.filter((m) => m.role === "user").map((m) => m.content);
      const actions: ChatAction[] = [...settled.map((a): IslandAction => (a.type === "steer" ? { ...a, text: settleSteer(a.text, said) } : a)), ...(rem ? [{ type: "remember", text: rem } as IslandAction] : [])].map((a, i) => {
        // Lệnh là `a.task` (nguyên văn khi mô hình diễn thêm); tên/đường dẫn mô hình đã tra ra đi kèm làm diễn giải cho người thực hiện.
        const was = r.actions[i];
        const brief = isJob(a) && was && isJob(was) ? buildBrief({ question, past: spoken, task: a.task, proposed: was.task }) : undefined;
        const path = a.type === "open" ? this.d.openPath?.(a.query) : undefined;
        const needsEnable = (a.type === "work" && this.d.workEnabled?.() === false) || (a.type === "computer" && this.d.computerEnabled?.() === false);
        return { action: a, state: "pending" as const, preview: this.d.preview(a), ...(path ? { path } : {}), ...(needsEnable ? { needsEnable: true } : {}), ...(brief ? { brief } : {}) };
      });
      const autoRun = actions.map((it) => (fast || this.mayAuto(it, said, agreed)) && !it.needsEnable);
      const go = actions.map((it, i) => autoRun[i]! && (!sel.lowTrust || it.action.type === "stop_task"));
      // Việc lẽ ra chạy ngay bị giữ lại vì nghe không chắc: mô hình đã viết "mình làm ngay" nên phải nói rõ là chưa (câu được đọc to: không chứa lời duyệt).
      const held = !fast && actions.some((_, i) => autoRun[i] && !go[i]);
      const shown = held ? `${text}\n\n${/[à-ỹđ]/i.test(`${text} ${question}`) ? "Câu này mình nghe chưa chắc nên chưa tự làm. Bạn xem thẻ bên dưới nhé." : "I did not hear that clearly, so I have not run it. Look at the card below."}` : text;
      this.d.store.update(convId, msgId, {
        content: shown, actions: actions.length ? actions : undefined, ...(r.dropped?.length ? { dropped: r.dropped } : {}),
        ...meta, ...(r.usage ? { usage: r.usage } : {}), ...(r.thinking ? { thinking: r.thinking } : {}),
      });
      this.d.emit({ type: "done", convId, msgId, text: shown, actions, ...(r.dropped?.length ? { dropped: r.dropped } : {}), tokens: r.tokens, usage: r.usage, ...meta });
      stream.push({ t: "done", text: shown });
      // Việc người dùng giao bằng lời/tin nhắn (làm việc thật, thao tác máy): làm ngay, như ra lệnh cho Claude Code/Codex.
      actions.forEach((_, i) => { if (go[i]) void this.decide(convId, msgId, i, "confirm", askedAt).then((x) => { if (!x.ok) this.postResult({ convId, ok: false, text: x.message ?? "", ...(x.silent ? { silent: true } : {}) }); }); });
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        // Dừng giữa chừng: giữ phần đã nhận được.
        const partial = visibleText(acc);
        this.d.store.update(convId, msgId, { content: partial });
        this.d.emit({ type: "done", convId, msgId, text: partial, actions: [], stopped: true });
        stream.push({ t: "done", text: partial, stopped: true });
      } else {
        const message = (e as Error).message || "Lỗi không rõ";
        const s = structured(e);
        // Lỗi giữa chừng: GIỮ chữ đã stream (đã đọc/đã đọc to một nửa), thông điệp lỗi nằm ở thẻ lỗi bên dưới. Chưa có chữ nào → như cũ.
        const partial = visibleText(acc).trim();
        this.d.store.update(convId, msgId, partial ? { content: partial, error: true, errorText: message } : { content: message, error: true });
        this.d.emit({ type: "error", convId, msgId, message, ...s });
        stream.push({ t: "error", message, ...s });
      }
    } finally {
      stream.flush();
      if (this.current?.ctl === ctl) this.current = null;
      this.d.store.flush();
    }
  }

  /**
   * Dừng lượt đang chạy (hủy tiến trình con qua tín hiệu abort → killTree trong providers/spawn). An toàn khi gọi nhiều lần hoặc khi rảnh.
   * Trả Promise xong khi lượt đã dọn xong (tiến trình con đã bị kill), tối đa `waitMs` để thoát app không bị treo. Main gọi lúc before-quit.
   */
  stop(waitMs = 5000): Promise<void> {
    this.stops++;
    this.current?.ctl.abort();
    const running = this.running;
    if (!running) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const t = setTimeout(resolve, waitMs);
      void running.finally(() => { clearTimeout(t); resolve(); });
    });
  }

  /**
   * Kết quả của việc đã giao từ cuộc trò chuyện (Chế độ làm việc / Điều khiển máy) → thêm thành tin trả lời của trợ lý trong đúng
   * cuộc trò chuyện đó (được đọc to nếu đang nói chuyện bằng giọng). Đang có lượt trả lời trong cùng cuộc trò chuyện thì chờ lượt đó xong.
   */
  postResult(r: { convId: string; ok: boolean; text: string; provider?: ProviderId; model?: string; silent?: boolean }): void {
    const go = () => {
      if (!this.d.store.get(r.convId)) return;
      const body = r.text.trim();
      const content = r.ok ? body || "Xong rồi." : `Chưa làm xong: ${body || "gặp lỗi không rõ."}`;
      const msg = this.d.store.append(r.convId, { role: "assistant", content, ...(r.provider ? { provider: r.provider } : {}), ...(r.model !== undefined ? { model: r.model } : {}) });
      if (!msg) return;
      const sink = this.d.emitStream ?? runtimeEmitStream;
      // `silent`: người dùng vừa bấm dừng, giao diện hiện chữ mà không đọc to.
      const meta = { ...(r.provider ? { provider: r.provider } : {}), ...(r.model !== undefined ? { model: r.model } : {}), ...(r.silent ? { silent: true } : {}) };
      sink({ t: "start", convId: r.convId, msgId: msg.id, ...meta } as ChatStreamPayload);
      sink({ t: "done", text: content, convId: r.convId, msgId: msg.id, ...meta } as ChatStreamPayload);
      this.d.store.flush();
    };
    if (this.current?.convId === r.convId && this.running) void this.running.finally(go);
    else go();
  }

  /** Người dùng bấm xác nhận/bỏ qua một thẻ. Renderer chỉ gửi vị trí: dữ liệu hành động lấy từ kho (không tin renderer). */
  async decide(convId: string, msgId: string, index: number, decision: "confirm" | "dismiss", askedAt = Date.now()): Promise<{ ok: boolean; message?: string; silent?: boolean }> {
    const stops = this.stops;
    const msg = this.d.store.get(convId)?.messages.find((m) => m.id === msgId);
    const item = msg?.actions?.[index];
    if (!item) return { ok: false, message: "Không tìm thấy đề xuất." };
    if (item.state !== "pending" && !(item.state === "failed" && decision === "confirm")) return { ok: false, message: "Đề xuất này đã được xử lý." };
    if (decision === "dismiss") {
      this.d.store.setActionState(convId, msgId, index, "dismissed");
      this.d.emit({ type: "action", convId, msgId, index, state: "dismissed" });
      return { ok: true };
    }
    // Kiểm tra lại ngay trước khi chạy (giờ hẹn có thể đã qua).
    const a = item.action.type === "remember" ? validateRemember(item.action) : validateAction(item.action);
    if (!a) {
      this.d.store.setActionState(convId, msgId, index, "failed", "Đề xuất không còn hợp lệ hoặc đã quá hạn.");
      this.d.emit({ type: "action", convId, msgId, index, state: "failed", note: "Đề xuất không còn hợp lệ hoặc đã quá hạn." });
      return { ok: false, message: "Đề xuất không còn hợp lệ hoặc đã quá hạn." };
    }
    // `open` chỉ mở đúng đường dẫn đã xem trước lúc tạo thẻ; chưa có xem trước thì không cho xác nhận.
    let toRun: IslandAction = a;
    if (a.type === "open") {
      if (!item.path) {
        const note = "Chưa xem trước được đích cần mở; hãy nhờ trợ lý đề xuất lại.";
        this.d.store.setActionState(convId, msgId, index, "failed", note);
        this.d.emit({ type: "action", convId, msgId, index, state: "failed", note });
        return { ok: false, message: note };
      }
      toRun = { ...a, path: item.path };
    }
    // Công tắc đang tắt: bấm thẻ là sự đồng ý của người dùng để BẬT (không có đường mã nào tự bật).
    if ((a.type === "work" || a.type === "computer") && item.needsEnable) {
      try { await (a.type === "work" ? this.d.enableWork?.() : this.d.enableComputer?.()); } catch (e) {
        const note = `Không bật được ${a.type === "work" ? "Chế độ làm việc" : "Điều khiển máy"}: ${(e as Error).message}`;
        this.d.store.setActionState(convId, msgId, index, "failed", note);
        this.d.emit({ type: "action", convId, msgId, index, state: "failed", note });
        return { ok: false, message: note };
      }
    }
    // Đánh dấu trước khi chạy để bấm hai lần không chạy hai lần.
    this.d.store.setActionState(convId, msgId, index, "done");
    // Việc giao cho agent khởi động mất vài giây: báo ngay để thẻ không còn mời bấm hay trả lời bằng giọng ("thôi" lúc này không bỏ được nữa).
    if (a.type === "computer" || a.type === "work") this.d.emit({ type: "action", convId, msgId, index, state: "done" });
    let r: { ok: boolean; message?: string; say?: string; silent?: boolean };
    // Bấm dừng trong lúc đang chuẩn bị giao việc (bật công tắc, xem trước…): không giao nữa.
    if ((a.type === "computer" || a.type === "work") && stops !== this.stops) r = { ok: false, message: "Đã dừng theo yêu cầu, chưa làm gì.", silent: true };
    else try { const msg = a.type === "computer" || a.type === "work" ? this.d.store.get(convId)?.messages.find((m) => m.id === msgId) : undefined;
      // Model của việc work/computer: CHỈ khi người dùng chọn tay cho tin này; "Tự động" (theo độ dài câu) không được quyết việc làm thật.
      // Tới đây là đơn của chính người dùng: tự chạy vì có gốc trong lời họ (mayAuto), hoặc họ bấm/nói đồng ý trên thẻ. Cờ chỉ đặt ở đây, không lấy từ khối của mô hình.
      r = msg ? await this.d.runAction(toRun, { provider: msg.provider, ...(msg.modelPinned && msg.model !== undefined ? { model: msg.model } : {}), convId, userAsked: true, askedAt, ...(item.brief ? { brief: item.brief } : {}) }) : await this.d.runAction(toRun); } catch (e) { r = { ok: false, message: (e as Error).message }; }
    const state = r.ok ? "done" : "failed";
    this.d.store.setActionState(convId, msgId, index, state, r.message);
    this.d.emit({ type: "action", convId, msgId, index, state, note: r.message });
    this.d.store.flush();
    if (r.ok && r.say) this.postResult({ convId, ok: true, text: r.say });
    return r;
  }
}

/** Chờ `p` xong nhưng không quá `ms`. */
const within = (p: Promise<unknown> | null, ms: number): Promise<void> => new Promise((resolve) => { const t = setTimeout(resolve, ms); void Promise.resolve(p).finally(() => { clearTimeout(t); resolve(); }); });

const STATE: Record<string, string> = { done: "đã làm", failed: "làm không được", dismissed: "người dùng bỏ qua" };
/** Câu trả lời chỉ có thẻ hành động vẫn phải có mặt trong lịch sử, nếu không mô hình tưởng yêu cầu đó chưa ai làm. */
const cardsOnly = (m: ChatMessage): string => (m.role === "assistant" && m.actions?.length ? m.actions.map((a) => `(${describeAction(a.action)}: ${STATE[a.state] ?? "đang chờ người dùng bấm"})`).join("\n") : "");
export const toPast = (messages: ChatMessage[]): Past => messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content.trim() ? m.content : cardsOnly(m) })).filter((m) => m.content.trim());

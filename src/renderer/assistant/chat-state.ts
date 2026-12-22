import type { ActionState, ChatAction, ChatMessage, Conversation } from "../../core/chat-types";
import type { ChatStreamPayload, MessageUsage, ProviderId, ProviderSuggestion, StreamErrorCode } from "../../core/provider-types";
import { classifyError, type UiErrorCode } from "./errors";

/** Tin nhắn trên giao diện = ChatMessage + trạng thái tạm (không lưu). */
export interface UiMessage extends ChatMessage {
  provider?: ProviderId;
  streaming?: boolean;
  stopped?: boolean;
  errorCode?: UiErrorCode;
  /** Lệnh hướng dẫn kèm lỗi (vd "claude auth login") — chỉ hiển thị để sao chép, không tự chạy. */
  hint?: string;
  /** Gợi ý chuyển provider từ main (Agent A) — người dùng bấm mới chuyển. */
  suggest?: ProviderSuggestion;
}

export type ChatStatus = "idle" | "waiting" | "streaming" | "stopping";

export interface ChatState {
  convId: string | null;
  msgs: UiMessage[];
  status: ChatStatus;
  /** Tin trợ lý đang được trả lời. */
  activeId: string | null;
  /** Kênh nào đang phát delta cho từng tin: chỉ một kênh được cộng chữ (khi main phát cả chat:event lẫn chat:stream). */
  owner: Record<string, "event" | "stream">;
}

export const initialChat: ChatState = { convId: null, msgs: [], status: "idle", activeId: null, owner: {} };

/** Sự kiện kênh cũ chat:event (src/main/chat-controller.ts). */
export type LegacyEvent =
  | { type: "start"; convId: string; userMsg: ChatMessage; assistantMsg: ChatMessage; title?: string; regenerate?: undefined }
  /** Tạo lại (chat:regenerate): không có userMsg; giao diện bỏ mọi tin sau userMsgId rồi thêm assistantMsg. */
  | { type: "start"; convId: string; assistantMsg: ChatMessage; regenerate: true; userMsgId: string; title?: string; userText?: string }
  | { type: "delta"; convId: string; msgId: string; text: string }
  | { type: "done"; convId: string; msgId: string; text: string; actions?: ChatAction[]; dropped?: Array<{ type: string; reason: string }>; stopped?: boolean; model?: string; provider?: ProviderId; usage?: MessageUsage }
  | { type: "error"; convId: string; msgId: string; message: string; code?: StreamErrorCode; hint?: string; suggest?: ProviderSuggestion }
  | { type: "action"; convId: string; msgId: string; index: number; state: ActionState; note?: string };

export type ChatAct =
  | { type: "load"; conv: Pick<Conversation, "id" | "messages"> | null; busy?: boolean }
  | { type: "reset" }
  | { type: "legacy"; ev: LegacyEvent }
  | { type: "stream"; p: ChatStreamPayload }
  | { type: "batch"; acts: ChatAct[] }
  | { type: "waiting" }
  | { type: "sendFailed" }
  | { type: "stopping" };

const busy = (s: ChatStatus) => s !== "idle";
const patch = (msgs: UiMessage[], id: string, f: (m: UiMessage) => UiMessage): UiMessage[] => {
  const i = msgs.findIndex((m) => m.id === id);
  if (i < 0) return msgs;
  const next = msgs.slice();
  next[i] = f(msgs[i]!);
  return next;
};
const finish = (s: ChatState, id: string): Pick<ChatState, "status" | "activeId" | "owner"> => {
  const owner = { ...s.owner };
  delete owner[id];
  return { status: s.activeId === id || s.activeId === null ? "idle" : s.status, activeId: s.activeId === id ? null : s.activeId, owner };
};

function onLegacy(s: ChatState, ev: LegacyEvent): ChatState {
  if (ev.type === "start" && ev.regenerate) {
    let base = ev.convId === s.convId ? s.msgs.filter((m) => m.id !== ev.assistantMsg.id) : [];
    const i = base.findIndex((m) => m.id === ev.userMsgId);
    if (i >= 0) base = base.slice(0, i + 1);
    // Sửa tin cuối: main gửi kèm nội dung mới của tin người dùng.
    if (i >= 0 && typeof ev.userText === "string") base = patch(base, ev.userMsgId, (m) => ({ ...m, content: ev.userText! }));
    return { ...s, convId: ev.convId, msgs: [...base, { ...ev.assistantMsg, streaming: true }], status: "waiting", activeId: ev.assistantMsg.id };
  }
  if (ev.type === "start") {
    const base = ev.convId === s.convId ? s.msgs.filter((m) => m.id !== ev.userMsg.id && m.id !== ev.assistantMsg.id) : [];
    return { ...s, convId: ev.convId, msgs: [...base, ev.userMsg, { ...ev.assistantMsg, streaming: true }], status: "waiting", activeId: ev.assistantMsg.id };
  }
  if (ev.convId !== s.convId) return s;
  switch (ev.type) {
    case "delta": {
      if (s.owner[ev.msgId] === "stream") return s;
      return { ...s, msgs: patch(s.msgs, ev.msgId, (m) => ({ ...m, content: m.content + ev.text, streaming: true })), status: s.status === "stopping" ? "stopping" : "streaming", owner: { ...s.owner, [ev.msgId]: "event" } };
    }
    case "done":
      return { ...s, msgs: patch(s.msgs, ev.msgId, (m) => ({ ...m, content: ev.text, actions: ev.actions?.length ? ev.actions : m.actions, ...(ev.dropped?.length ? { dropped: ev.dropped } : {}), streaming: false, stopped: !!ev.stopped || undefined, model: ev.model ?? m.model, provider: ev.provider ?? m.provider, usage: ev.usage ?? m.usage })), ...finish(s, ev.msgId) };
    case "error":
      return { ...s, msgs: patch(s.msgs, ev.msgId, (m) => ({ ...m, content: m.content || ev.message, ...(m.content.trim() ? { errorText: ev.message } : {}), error: true, errorCode: classifyError(ev.message, ev.code), hint: ev.hint, suggest: ev.suggest, streaming: false })), ...finish(s, ev.msgId) };
    case "action":
      return { ...s, msgs: patch(s.msgs, ev.msgId, (m) => (m.actions ? { ...m, actions: m.actions.map((a, i) => (i === ev.index ? { ...a, state: ev.state, note: ev.note } : a)) } : m)) };
  }
}

function onStream(s: ChatState, p: ChatStreamPayload): ChatState {
  // Hội thoại mới chưa có id: nhận id từ sự kiện đầu tiên của lượt đang chờ.
  const adopt = s.convId === null && s.status === "waiting";
  if (p.convId !== s.convId && !adopt) return s;
  let st: ChatState = adopt ? { ...s, convId: p.convId } : s;
  if (!st.msgs.some((m) => m.id === p.msgId)) {
    if (p.t === "error" || p.t === "done" || p.t === "start" || p.t === "delta" || p.t === "thinking") {
      st = { ...st, msgs: [...st.msgs, { id: p.msgId, role: "assistant", content: "", ts: Date.now(), streaming: true, model: p.model, provider: p.provider }], activeId: p.msgId, status: busy(st.status) ? st.status : "waiting" };
    } else return st;
  }
  const meta = (m: UiMessage): UiMessage => ({ ...m, model: p.model ?? m.model, provider: p.provider ?? m.provider });
  switch (p.t) {
    case "start":
      return { ...st, msgs: patch(st.msgs, p.msgId, (m) => ({ ...meta(m), streaming: true })), activeId: p.msgId, status: st.status === "stopping" ? "stopping" : "waiting" };
    case "thinking":
      return { ...st, msgs: patch(st.msgs, p.msgId, (m) => ({ ...meta(m), thinking: (m.thinking ?? "") + p.text })) };
    case "delta":
      if (st.owner[p.msgId] === "event") return st;
      return { ...st, msgs: patch(st.msgs, p.msgId, (m) => ({ ...meta(m), content: m.content + p.text, streaming: true })), status: st.status === "stopping" ? "stopping" : "streaming", owner: { ...st.owner, [p.msgId]: "stream" } };
    case "usage":
      return { ...st, msgs: patch(st.msgs, p.msgId, (m) => ({ ...m, usage: { input: p.input, output: p.output, costUsd: p.costUsd } })) };
    case "done":
      return { ...st, msgs: patch(st.msgs, p.msgId, (m) => ({ ...meta(m), content: p.text || m.content, streaming: false, stopped: p.stopped || m.stopped })), ...finish(st, p.msgId) };
    case "error":
      if (p.code === "cancelled") return { ...st, msgs: patch(st.msgs, p.msgId, (m) => ({ ...meta(m), streaming: false, stopped: true })), ...finish(st, p.msgId) };
      return { ...st, msgs: patch(st.msgs, p.msgId, (m) => ({ ...meta(m), content: m.content || p.message, ...(m.content.trim() ? { errorText: p.message } : {}), error: true, errorCode: classifyError(p.message, p.code), hint: p.hint ?? m.hint, suggest: p.suggest ?? m.suggest, streaming: false })), ...finish(st, p.msgId) };
  }
}

/** Tin lỗi đã lưu chỉ có `error` + thông điệp (mã lỗi không được lưu): đoán lại mã để thẻ lỗi mở lại vẫn đúng tiêu đề và nút khắc phục. */
const restoreError = (m: UiMessage): UiMessage => (m.error && !m.errorCode ? { ...m, errorCode: classifyError(m.errorText ?? m.content) } : m);

export function chatReducer(s: ChatState, a: ChatAct): ChatState {
  switch (a.type) {
    case "load":
      if (!a.conv) return initialChat;
      return { ...initialChat, convId: a.conv.id, msgs: a.conv.messages.map(restoreError), status: a.busy ? "waiting" : "idle", activeId: a.busy ? a.conv.messages.at(-1)?.id ?? null : null };
    case "reset": return initialChat;
    case "legacy": return onLegacy(s, a.ev);
    case "stream": return onStream(s, a.p);
    case "batch": return a.acts.reduce(chatReducer, s);
    case "waiting": return busy(s.status) ? s : { ...s, status: "waiting" };
    case "sendFailed": return { ...s, status: "idle", activeId: null };
    case "stopping": return busy(s.status) ? { ...s, status: "stopping" } : s;
  }
}

/** Nhãn model chỉ hiện khi đổi model giữa chừng: tin trợ lý đầu tiên có model, hoặc model khác tin trợ lý trước. */
export function modelChangeIds(msgs: ChatMessage[]): Set<string> {
  const out = new Set<string>();
  let prev: string | undefined;
  let seen = false;
  for (const m of msgs) {
    if (m.role !== "assistant" || !m.model) continue;
    if (seen && m.model !== prev) out.add(m.id);
    prev = m.model;
    seen = true;
  }
  return out;
}

/** Tin người dùng cuối (để Tạo lại / Sửa). */
export const lastUser = (msgs: ChatMessage[]): ChatMessage | undefined => [...msgs].reverse().find((m) => m.role === "user");

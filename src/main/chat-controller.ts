import { validateAction, visibleText, type IslandAction } from "../core/actions";
import type { ChatStore, ChatAction, ChatMessage, ConversationSummary } from "./chat-store";

export type ChatMode = "text" | "voice";

export interface ChatEvent {
  type: "start-voice" | "start" | "delta" | "done" | "error" | "action" | "list";
  convId?: string;
  [k: string]: unknown;
}

export interface ChatDeps {
  store: ChatStore;
  converse(o: { question: string; past: Array<{ role: "user" | "assistant"; content: string }>; mode: ChatMode; projects: string[]; onDelta(t: string): void; signal: AbortSignal }): Promise<{ text: string; actions: IslandAction[]; tokens: number }>;
  projects(): string[];
  runAction(a: IslandAction): Promise<{ ok: boolean; message?: string }>;
  /** Mô tả đích thực mà hành động sẽ tác động (ví dụ tên app tìm được), để hiện trên thẻ xác nhận. */
  preview(a: IslandAction): string | undefined;
  emit(ev: ChatEvent): void;
}

const MAX_QUESTION = 8000;

/** Điều khiển một lượt trò chuyện tại một thời điểm: lưu, stream, đề xuất hành động; mọi hành động chỉ chạy khi người dùng xác nhận. */
export class ChatController {
  private current: { convId: string; ctl: AbortController } | null = null;
  constructor(private d: ChatDeps) {}

  get busy() { return !!this.current; }
  /** Cuộc trò chuyện đang được trả lời (để giao diện mở lại đúng chỗ khi được dựng lại). */
  get currentConv() { return this.current?.convId ?? null; }
  list(): ConversationSummary[] { return this.d.store.list(); }

  /** Bắt đầu một lượt. Trả về ngay; kết quả tới qua `emit`. */
  send(convIdIn: string | null, textIn: string, mode: ChatMode): { ok: true; convId: string; userMsg: ChatMessage; assistantMsg: ChatMessage } | { ok: false; message: string } {
    const text = String(textIn ?? "").trim().slice(0, MAX_QUESTION);
    if (!text) return { ok: false, message: "Câu hỏi trống." };
    if (this.current) return { ok: false, message: "Trợ lý đang trả lời, hãy dừng hoặc đợi xong." };
    const conv = (convIdIn ? this.d.store.get(convIdIn) : undefined) ?? this.d.store.create();
    const past = conv.messages.filter((m) => !m.error && m.content.trim()).map((m) => ({ role: m.role, content: m.content }));
    const userMsg = this.d.store.append(conv.id, { role: "user", content: text, voice: mode === "voice" || undefined })!;
    const assistantMsg = this.d.store.append(conv.id, { role: "assistant", content: "" })!;
    const ctl = new AbortController();
    this.current = { convId: conv.id, ctl };
    this.d.emit({ type: "start", convId: conv.id, userMsg, assistantMsg, title: this.d.store.get(conv.id)!.title });
    void this.run(conv.id, assistantMsg.id, text, past, mode, ctl);
    return { ok: true, convId: conv.id, userMsg, assistantMsg };
  }

  private async run(convId: string, msgId: string, question: string, past: Array<{ role: "user" | "assistant"; content: string }>, mode: ChatMode, ctl: AbortController) {
    let acc = "";
    try {
      const r = await this.d.converse({ question, past, mode, projects: this.d.projects(), signal: ctl.signal, onDelta: (t) => { acc += t; this.d.emit({ type: "delta", convId, msgId, text: t }); } });
      const text = r.text.trim() || visibleText(acc);
      const actions: ChatAction[] = r.actions.map((a) => ({ action: a, state: "pending" as const, preview: this.d.preview(a) }));
      this.d.store.update(convId, msgId, { content: text, actions: actions.length ? actions : undefined });
      this.d.emit({ type: "done", convId, msgId, text, actions, tokens: r.tokens });
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        // Dừng giữa chừng: giữ phần đã nhận được.
        const partial = visibleText(acc);
        this.d.store.update(convId, msgId, { content: partial });
        this.d.emit({ type: "done", convId, msgId, text: partial, actions: [], stopped: true });
      } else {
        const message = (e as Error).message || "Lỗi không rõ";
        this.d.store.update(convId, msgId, { content: message, error: true });
        this.d.emit({ type: "error", convId, msgId, message });
      }
    } finally {
      this.current = null;
      this.d.store.flush();
    }
  }

  stop() { this.current?.ctl.abort(); }

  /** Người dùng bấm xác nhận/bỏ qua một thẻ. Renderer chỉ gửi vị trí: dữ liệu hành động lấy từ kho (không tin renderer). */
  async decide(convId: string, msgId: string, index: number, decision: "confirm" | "dismiss"): Promise<{ ok: boolean; message?: string }> {
    const msg = this.d.store.get(convId)?.messages.find((m) => m.id === msgId);
    const item = msg?.actions?.[index];
    if (!item) return { ok: false, message: "Không tìm thấy đề xuất." };
    if (item.state !== "pending") return { ok: false, message: "Đề xuất này đã được xử lý." };
    if (decision === "dismiss") {
      this.d.store.setActionState(convId, msgId, index, "dismissed");
      this.d.emit({ type: "action", convId, msgId, index, state: "dismissed" });
      return { ok: true };
    }
    // Kiểm tra lại ngay trước khi chạy (giờ hẹn có thể đã qua).
    const a = validateAction(item.action);
    if (!a) {
      this.d.store.setActionState(convId, msgId, index, "failed", "Đề xuất không còn hợp lệ hoặc đã quá hạn.");
      this.d.emit({ type: "action", convId, msgId, index, state: "failed", note: "Đề xuất không còn hợp lệ hoặc đã quá hạn." });
      return { ok: false, message: "Đề xuất không còn hợp lệ hoặc đã quá hạn." };
    }
    // Đánh dấu trước khi chạy để bấm hai lần không chạy hai lần.
    this.d.store.setActionState(convId, msgId, index, "done");
    let r: { ok: boolean; message?: string };
    try { r = await this.d.runAction(a); } catch (e) { r = { ok: false, message: (e as Error).message }; }
    const state = r.ok ? "done" : "failed";
    this.d.store.setActionState(convId, msgId, index, state, r.message);
    this.d.emit({ type: "action", convId, msgId, index, state, note: r.message });
    this.d.store.flush();
    return r;
  }
}

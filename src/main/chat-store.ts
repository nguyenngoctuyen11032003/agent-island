import { randomUUID } from "node:crypto";
import { encryptPlainBackup, readJsonSafe, writeJsonAtomic, type FileCodec } from "./safe-fs";
import { dataCodec } from "./secure/data-codec";
import type { IslandAction } from "../core/actions";
import type { ProviderId } from "../core/provider-types";

export type { ActionState, ChatAction, ChatMessage, Conversation, ConversationSummary } from "../core/chat-types";
import type { ActionState, ChatAction, ChatMessage, Conversation, ConversationSummary } from "../core/chat-types";

export const MAX_CONVERSATIONS = 60;
export const MAX_MESSAGES = 200;
const MAX_CONTENT = 24_000;

export const titleFrom = (text: string) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 48 ? t.slice(0, 47).trimEnd() + "…" : t || "Cuộc trò chuyện mới";
};

/** Model ghi cho tin trợ lý cũ (trước khi có provider) — giao diện hiển thị đúng như vậy. */
export const UNKNOWN_MODEL = "unknown";

/** Nâng cấp nhẹ dữ liệu cũ khi nạp: chỉ THÊM trường, không xóa/đổi gì khác. */
export function migrate(c: Conversation): Conversation {
  // Tệp hỏng/sửa tay: bỏ tin không phải đối tượng hợp lệ (null, thiếu nội dung, sai vai) để list()/toPast() không bao giờ ném lỗi; sửa tiêu đề/mốc giờ sai kiểu.
  c.messages = c.messages.filter((m) => !!m && typeof m === "object" && (m.role === "user" || m.role === "assistant") && typeof m.content === "string");
  if (typeof c.title !== "string" || !c.title.trim()) c.title = "Cuộc trò chuyện mới";
  if (!Number.isFinite(c.createdAt)) c.createdAt = c.messages[0]?.ts ?? 0;
  if (!Number.isFinite(c.updatedAt)) c.updatedAt = c.messages.at(-1)?.ts ?? c.createdAt;
  const ids = new Set<string>();
  for (const m of c.messages) {
    if (m.role === "assistant" && typeof m.model !== "string") m.model = UNKNOWN_MODEL;
    // Mã trùng/thiếu làm nút trên tin (chạy thẻ, tạo lại) trỏ nhầm tin.
    if (typeof m.id !== "string" || !m.id || ids.has(m.id)) m.id = randomUUID();
    ids.add(m.id);
    if (!Number.isFinite(m.ts)) m.ts = c.createdAt;
    if (m.actions !== undefined) {
      const ok = Array.isArray(m.actions) ? m.actions.filter((a) => !!a && typeof a === "object" && typeof a.action?.type === "string") : [];
      if (ok.length) m.actions = ok; else delete m.actions;
    }
  }
  return c;
}

type MessagePatch = Partial<Pick<ChatMessage, "content" | "error" | "actions" | "model" | "provider" | "usage" | "thinking" | "dropped" | "errorText">>;
const MAX_THINKING = 24_000;

/** Các cuộc trò chuyện của khung Chat: lưu cục bộ (~/.agent-island), ghi nguyên tử, có giới hạn số lượng. */
export class ChatStore {
  private convs = new Map<string, Conversation>();
  private timer?: NodeJS.Timeout;
  /** Chưa nạp xong thì KHÔNG được ghi (kẻo đè tệp thật bằng danh sách trống). */
  private loaded = false;

  /** `deferLoad`: bản chạy thật nạp sau khi khóa dữ liệu mở xong (`boot()` gọi `load()`); mặc định nạp ngay như cũ. */
  constructor(private file: string | null = null, private writeDelayMs = 400, private codec: FileCodec = dataCodec, deferLoad = false) { if (!deferLoad) this.load(); else this.loaded = !file; }

  load() {
    if (!this.file) { this.loaded = true; return; }
    this.loaded = true;
    // M11: file hỏng/cụt → tự khôi phục từ chat.json.bak (báo qua safe-fs); chưa có file → bắt đầu trống; không bao giờ làm sập app.
    const r = readJsonSafe<Conversation[]>(this.file, { label: "chat", codec: this.codec, shape: (v) => (Array.isArray(v) ? (v as Conversation[]) : undefined) });
    const arr = r.value;
    if (!arr) return;
    try { for (const c of arr) if (c && typeof c.id === "string" && Array.isArray(c.messages)) this.convs.set(c.id, migrate(c)); } catch { /* phần tử lạ: giữ những gì đã nạp */ }
    // Tệp chữ thường cũ → ghi lại ngay dạng mã hóa (.bak chữ thường được giữ một lần).
    if (r.reencode) this.flush();
    else if (r.source === "main") encryptPlainBackup(this.file, this.codec); // lần nạp sau khi di chuyển: .bak chữ thường (giữ một lần) → mã hóa
  }

  /** Ghi tạm rồi đổi tên: tắt máy giữa chừng không làm hỏng file cũ. */
  flush(): boolean {
    clearTimeout(this.timer);
    if (!this.file || !this.loaded) return !this.file;
    // Ghi hay (mỗi ~400 ms khi đang stream): chỉ xoay .bak tối đa 1 lần/2 phút.
    try { writeJsonAtomic(this.file, [...this.convs.values()], { backup: { minIntervalMs: 120_000 }, codec: this.codec }); return true; } catch { return false; /* đĩa lỗi: bỏ qua */ }
  }

  /**
   * Gộp hội thoại cứu được từ tệp từng không mở được khóa (secure/rescue.ts). Trùng mã: giữ bản cập nhật MỚI HƠN. Không bỏ hội thoại nào vì quá
   * MAX_CONVERSATIONS. Ghi đĩa ngay; trả số hội thoại thêm/cập nhật, undefined = chưa ghi được (người gọi giữ tệp gốc).
   */
  mergeRecovered(raw: unknown): number | undefined {
    if (!this.loaded) return undefined;
    let n = 0;
    for (const c of Array.isArray(raw) ? (raw as Conversation[]) : []) {
      if (!c || typeof c.id !== "string" || !Array.isArray(c.messages)) continue;
      const m = migrate(c);
      const cur = this.convs.get(m.id);
      if (m.messages.length === 0 || (cur && cur.updatedAt >= m.updatedAt)) continue;
      this.convs.set(m.id, m); n++;
    }
    return n === 0 || this.flush() ? n : undefined;
  }

  private dirty() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), this.writeDelayMs); }

  list(): ConversationSummary[] {
    return [...this.convs.values()].sort((a, b) => b.updatedAt - a.updatedAt).map((c) => ({
      id: c.id, title: c.title, updatedAt: c.updatedAt, count: c.messages.length,
      preview: c.messages.filter((m) => !m.error).at(-1)?.content.replace(/\s+/g, " ").slice(0, 80) ?? "",
    }));
  }

  get(id: string) { return this.convs.get(id); }

  create(now = Date.now()): Conversation {
    const c: Conversation = { id: randomUUID(), title: "Cuộc trò chuyện mới", createdAt: now, updatedAt: now, messages: [] };
    this.convs.set(c.id, c);
    // Giữ tối đa MAX_CONVERSATIONS: bỏ cái cũ nhất.
    if (this.convs.size > MAX_CONVERSATIONS) {
      const oldest = [...this.convs.values()].sort((a, b) => a.updatedAt - b.updatedAt)[0]!;
      if (oldest.id !== c.id) this.convs.delete(oldest.id);
    }
    this.dirty();
    return c;
  }

  append(id: string, m: Omit<ChatMessage, "id" | "ts"> & { ts?: number }): ChatMessage | null {
    const c = this.convs.get(id);
    if (!c) return null;
    const msg: ChatMessage = { ...m, id: randomUUID(), ts: m.ts ?? Date.now(), content: m.content.slice(0, MAX_CONTENT) };
    c.messages.push(msg);
    if (c.messages.length > MAX_MESSAGES) c.messages.splice(0, c.messages.length - MAX_MESSAGES);
    c.updatedAt = msg.ts;
    if (m.role === "user" && c.messages.filter((x) => x.role === "user").length === 1) c.title = titleFrom(m.content);
    this.dirty();
    return msg;
  }

  /** Cập nhật nội dung/hành động của một tin (khi mô hình trả lời xong). */
  update(id: string, msgId: string, patch: MessagePatch): boolean {
    const m = this.convs.get(id)?.messages.find((x) => x.id === msgId);
    if (!m) return false;
    if (patch.content !== undefined) m.content = patch.content.slice(0, MAX_CONTENT);
    if (patch.error !== undefined) m.error = patch.error;
    if (patch.actions !== undefined) m.actions = patch.actions;
    if (patch.model !== undefined) m.model = patch.model;
    if (patch.provider !== undefined) m.provider = patch.provider;
    if (patch.usage !== undefined) m.usage = patch.usage;
    if (patch.errorText !== undefined) m.errorText = patch.errorText.slice(0, 2000);
    if (patch.dropped !== undefined) m.dropped = patch.dropped.slice(0, 8);
    if (patch.thinking !== undefined) m.thinking = patch.thinking.slice(0, MAX_THINKING);
    this.convs.get(id)!.updatedAt = Date.now();
    this.dirty();
    return true;
  }

  /** Nhớ model/provider cho hội thoại ("" = để CLI tự chọn). */
  setModel(id: string, model: string, provider: ProviderId): boolean {
    const c = this.convs.get(id);
    if (!c) return false;
    c.model = model; c.provider = provider;
    this.dirty();
    return true;
  }

  /** Xóa mọi tin SAU tin `msgId` (dùng cho "tạo lại câu trả lời"). */
  truncateAfter(id: string, msgId: string): boolean {
    const c = this.convs.get(id);
    const i = c?.messages.findIndex((x) => x.id === msgId) ?? -1;
    if (!c || i < 0) return false;
    c.messages.splice(i + 1);
    c.updatedAt = Date.now();
    this.dirty();
    return true;
  }

  setActionState(id: string, msgId: string, index: number, state: ActionState, note?: string): boolean {
    const a = this.convs.get(id)?.messages.find((x) => x.id === msgId)?.actions?.[index];
    if (!a) return false;
    a.state = state;
    if (note !== undefined) a.note = note;
    this.dirty();
    return true;
  }

  rename(id: string, title: string): boolean {
    const c = this.convs.get(id);
    const t = title.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!c || !t) return false;
    c.title = t; this.dirty();
    return true;
  }

  remove(id: string): boolean { const ok = this.convs.delete(id); if (ok) this.dirty(); return ok; }
  clear() { this.convs.clear(); this.dirty(); }
}

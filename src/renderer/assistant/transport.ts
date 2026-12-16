import type { ChatMessage, Conversation, ConversationSummary } from "../../core/chat-types";
import type { ChatSendOptions, ChatStreamPayload, ModelInfo, ProviderId, ProviderStatus } from "../../core/provider-types";
import { api, onEvent } from "../ipc-ns";
import type { LegacyEvent } from "./chat-state";
import { isUnavailable } from "./errors";

/**
 * Lớp gọi IPC của Trợ lý. Mọi kênh mới của Agent A có thể chưa có handler: hàm trả về `null` / `{ unavailable: true }`
 * thay vì ném lỗi, để giao diện hiện trạng thái "chưa khả dụng" mềm.
 */
const chat = api("chat");

export type Result = { ok: true } | { ok: false; unavailable?: boolean; message?: string };

async function soft<T>(p: () => Promise<T>): Promise<T | null> {
  try { return await p(); } catch (e) { if (isUnavailable(e)) return null; throw e; }
}

export const getProviders = (): Promise<ProviderStatus[] | null> => soft(() => chat.providers()).then((r) => (Array.isArray(r) ? r : null), () => null);
export const getModels = (): Promise<ModelInfo[] | null> => soft(() => chat.models()).then((r) => (Array.isArray(r) ? r : null), () => null);

/** Mọi provider báo version "mock" → đang chạy AGENT_ISLAND_MOCK_CHAT=1: gửi qua chat:mock-run để thử giao diện không tốn token. */
export const isMockSetup = (p: ProviderStatus[] | null): boolean => !!p?.length && p.every((x) => x.version === "mock");
export const MOCK_CONV = "mock";

export async function send(convId: string | null, text: string, mode: "text" | "voice", opts: ChatSendOptions, mock: boolean): Promise<Result> {
  try {
    if (mock) {
      void chat["mock-run"](text, opts.model ?? "mock-fast", opts.provider ?? "claude").catch(() => undefined);
      return { ok: true };
    }
    const r = await chat.send(convId, text, mode, opts);
    return r?.ok ? { ok: true } : { ok: false, message: r?.message };
  } catch (e) {
    return { ok: false, unavailable: isUnavailable(e), message: e instanceof Error ? e.message : String(e) };
  }
}

export async function stop(mock: boolean): Promise<void> {
  try { await (mock ? chat["mock-stop"]() : chat.stop()); } catch { /* đã dừng / chưa có kênh */ }
}

/** Tạo lại câu trả lời cuối (tùy chọn: thay nội dung tin người dùng cuối = "sửa rồi gửi lại"). */
export async function regenerate(convId: string, opts: ChatSendOptions & { text?: string }): Promise<Result> {
  try {
    const r = await chat.regenerate(convId, opts);
    return r && (r as { ok?: boolean }).ok === false ? { ok: false, message: (r as { message?: string }).message } : { ok: true };
  } catch (e) {
    return { ok: false, unavailable: isUnavailable(e), message: e instanceof Error ? e.message : String(e) };
  }
}

/** Nhớ model theo hội thoại ở main; trả false nếu kênh chưa có (giao diện vẫn nhớ trong localStorage). */
export async function setConvModel(convId: string, model: string, provider: ProviderId): Promise<boolean> {
  try { await chat["set-model"](convId, model, provider); return true; } catch { return false; }
}

export const list = (): Promise<ConversationSummary[]> => chat.list().catch(() => []);
export const get = (id: string): Promise<Conversation | null> => chat.get(id).catch(() => null);
export const remove = (id: string): Promise<ConversationSummary[] | null> => chat.delete(id).catch(() => null);
export const rename = (id: string, title: string): Promise<ConversationSummary[] | null> => chat.rename(id, title).catch(() => null);
export const status = (): Promise<{ busy: boolean; convId: string | null }> => chat.status().catch(() => ({ busy: false, convId: null }));
export const decide = (convId: string, msgId: string, index: number, d: "confirm" | "dismiss") => chat.action(convId, msgId, index, d).catch((e: unknown) => ({ ok: false, message: String(e) }));

export const onStream = (cb: (p: ChatStreamPayload) => void): (() => void) => onEvent("chat", "stream", (p) => { if (p && typeof p === "object" && typeof p.convId === "string" && typeof p.msgId === "string") cb(p); });
export const onLegacy = (cb: (ev: LegacyEvent) => void): (() => void) => window.island.onChat((ev) => { if (ev && typeof ev === "object" && typeof ev.type === "string") cb(ev as LegacyEvent); });

export const localUserMsg = (text: string): ChatMessage => ({ id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, role: "user", content: text, ts: Date.now() });

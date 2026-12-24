import type { Conversation, ConversationSummary } from "../../core/chat-types";
import type { ContextChoice, OutgoingPreviewResult } from "../../core/prompt-guard";
import { parsePreview } from "./outgoing-model";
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

/**
 * AGENT_ISLAND_MOCK_CHAT=1: main dùng provider giả cho chính chat:send (hội thoại được lưu, tạo lại, dừng… như thật) —
 * giao diện không cần đường riêng.
 */
export type SendOpts = ChatSendOptions & { context?: ContextChoice; /** Lời nói nghe không chắc: main không tự chạy hành động nào của lượt này. */ lowTrust?: boolean };
export async function send(convId: string | null, text: string, mode: "text" | "voice", opts: SendOpts): Promise<Result> {
  try {
    const r = await chat.send(convId, text, mode, opts);
    return r?.ok ? { ok: true } : { ok: false, message: r?.message };
  } catch (e) {
    return { ok: false, unavailable: isUnavailable(e), message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * "Sẽ gửi: …": chat:preview(convId, text, context) → những gì lượt tiếp theo sẽ gửi cho mô hình (không chạy mô hình, không tốn token).
 * Kênh chưa nối / lỗi / sai hình → null (giao diện ẩn hàng "Sẽ gửi" thay vì báo lỗi).
 */
export async function preview(convId: string | null, text: string, context: ContextChoice): Promise<OutgoingPreviewResult | null> {
  try {
    const call = (chat as unknown as Record<string, ((...a: unknown[]) => Promise<unknown>) | undefined>)["preview"];
    return parsePreview(await call?.(convId, text, context));
  } catch { return null; }
}

export interface SafetyInfo { sandbox: "read-only" | "restricted" | "unknown"; tools: string[]; webSearch: boolean; note: string; violations: string[] }
/** chat:safety → { claude, codex }: quyền hạn thực sự của CLI (Cài đặt › Trợ lý). Chưa nối / sai hình → null. */
export async function safety(): Promise<Record<ProviderId, SafetyInfo> | null> {
  try {
    const call = (chat as unknown as Record<string, ((...a: unknown[]) => Promise<unknown>) | undefined>)["safety"];
    const r = (await call?.()) as Record<string, Partial<SafetyInfo> | undefined> | null | undefined;
    const one = (x: Partial<SafetyInfo> | undefined): SafetyInfo | null => (x && (x.sandbox === "read-only" || x.sandbox === "restricted" || x.sandbox === "unknown") && Array.isArray(x.tools) && typeof x.note === "string"
      ? { sandbox: x.sandbox, tools: x.tools.filter((t): t is string => typeof t === "string").slice(0, 20), webSearch: x.webSearch === true, note: x.note.slice(0, 600), violations: Array.isArray(x.violations) ? x.violations.filter((v): v is string => typeof v === "string").slice(0, 10) : [] } : null);
    const claude = one(r?.claude), codex = one(r?.codex);
    return claude && codex ? { claude, codex } : null;
  } catch { return null; }
}

export async function stop(): Promise<void> {
  try { await chat.stop(); } catch { /* đã dừng / chưa có kênh */ }
}

/** Tạo lại câu trả lời cho câu hỏi cuối đã lưu (có thể với model khác). */
export async function regenerate(convId: string, opts: SendOpts): Promise<Result> {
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
/** Như list() nhưng phân biệt "không tải được" (null) với "chưa có hội thoại nào" ([]) để ngăn kéo hiện đúng trạng thái lỗi + Thử lại. */
export const listChecked = (): Promise<ConversationSummary[] | null> => chat.list().then((r) => (Array.isArray(r) ? r : null), () => null);
export const get = (id: string): Promise<Conversation | null> => chat.get(id).catch(() => null);
export const remove = (id: string): Promise<ConversationSummary[] | null> => chat.delete(id).catch(() => null);
export const rename = (id: string, title: string): Promise<ConversationSummary[] | null> => chat.rename(id, title).catch(() => null);
export const status = (): Promise<{ busy: boolean; convId: string | null }> => chat.status().catch(() => ({ busy: false, convId: null }));
export const decide = (convId: string, msgId: string, index: number, d: "confirm" | "dismiss") => chat.action(convId, msgId, index, d).catch((e: unknown) => ({ ok: false, message: String(e) }));

export const onStream = (cb: (p: ChatStreamPayload) => void): (() => void) => onEvent("chat", "stream", (p) => { if (p && typeof p === "object" && typeof p.convId === "string" && typeof p.msgId === "string") cb(p); });
export const onLegacy = (cb: (ev: LegacyEvent) => void): (() => void) => window.island.onChat((ev) => { if (ev && typeof ev === "object" && typeof ev.type === "string") cb(ev as LegacyEvent); });

/* G3: "ghi nhớ" của trợ lý (người dùng tự quản). Kênh chưa nối / lỗi → trả null / lỗi mềm, không ném. */
export interface MemoryRow { id: string; text: string; ts: number }
export type MemoryOp = { ok: true; item: MemoryRow } | { ok: false; message: string };
const memCall = (name: string, ...a: unknown[]): Promise<unknown> => {
  const f = (chat as unknown as Record<string, ((...x: unknown[]) => Promise<unknown>) | undefined>)[name];
  return f ? f(...a) : Promise.reject(new Error("unavailable"));
};
const asOp = (r: unknown): MemoryOp => {
  const o = r as { ok?: unknown; item?: Partial<MemoryRow>; message?: unknown } | null;
  if (o?.ok === true && o.item && typeof o.item.id === "string" && typeof o.item.text === "string") return { ok: true, item: { id: o.item.id, text: o.item.text, ts: typeof o.item.ts === "number" ? o.item.ts : 0 } };
  return { ok: false, message: typeof o?.message === "string" ? o.message.slice(0, 300) : "" };
};
export async function memoryList(): Promise<MemoryRow[] | null> {
  try {
    const r = await memCall("memory-list");
    return Array.isArray(r) ? r.filter((x): x is MemoryRow => !!x && typeof x.id === "string" && typeof x.text === "string").slice(0, 50) : null;
  } catch { return null; }
}
export const memoryAdd = (text: string): Promise<MemoryOp> => memCall("memory-add", text).then(asOp, () => ({ ok: false, message: "" }));
export const memoryUpdate = (id: string, text: string): Promise<MemoryOp> => memCall("memory-update", id, text).then(asOp, () => ({ ok: false, message: "" }));
export const memoryRemove = (id: string): Promise<boolean> => memCall("memory-remove", id).then((r) => (r as { ok?: unknown } | null)?.ok === true, () => false);
export const memoryClear = (): Promise<boolean> => memCall("memory-clear").then((r) => (r as { ok?: unknown } | null)?.ok === true, () => false);

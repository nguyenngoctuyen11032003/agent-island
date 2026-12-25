import type { ContextChoice, OutgoingParts, SourceInfo } from "../core/prompt-guard";

export type { ContextChoice, SourceInfo, OutgoingPreviewResult } from "../core/prompt-guard";

/**
 * Ngữ cảnh gửi cho trợ lý: ai được phép vào lời nhắc và theo điều kiện nào (M6-assistant, mục 10.6).
 * File THUẦN (không Electron): modules/assistant.ts dùng để dựng OutgoingParts cho CẢ lúc gửi thật (converse) lẫn
 * lúc xem trước (preview) — hai nơi gọi cùng một hàm nên "Sẽ gửi: …" không thể lệch với lời nhắc thật.
 *
 * Quy tắc riêng tư:
 *  - Trạng thái agent / lịch: theo cài đặt hiện có, thêm công tắc từng lượt của người dùng (choice).
 *  - Hộp thư: MẶC ĐỊNH TẮT. Chỉ vào ngữ cảnh khi (1) cài đặt `features.assistant.inboxContext === true` VÀ (2) người dùng chọn
 *    đúng mục đó cho lượt này VÀ (3) mục không bị đánh dấu nhạy cảm. Khi chưa bật, nguồn hộp thư không bị liệt kê, không bị đọc.
 */

const MAX_INBOX_PICK = 5;
const ID = /^[\w.:-]{1,80}$/;

export function sanitizeChoice(raw: unknown): ContextChoice {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: ContextChoice = {};
  if (typeof r.agents === "boolean") out.agents = r.agents;
  if (typeof r.calendar === "boolean") out.calendar = r.calendar;
  if (typeof r.memory === "boolean") out.memory = r.memory;
  if (Array.isArray(r.inbox)) out.inbox = [...new Set(r.inbox.filter((x): x is string => typeof x === "string" && ID.test(x)))].slice(0, MAX_INBOX_PICK);
  return out;
}

/** Nguồn dữ liệu hộp thư mà người tích hợp nối vào (src/main/inbox/**). Chỉ đọc; trả văn bản ĐÃ qua redact của hộp thư. */
export interface InboxContextSource {
  /** Danh sách để người dùng chọn: chỉ id + nhãn ngắn (không gửi đi đâu). `sensitive` = tin nhạy cảm (OTP, ngân hàng…): không bao giờ vào ngữ cảnh. */
  list(): Array<{ id: string; label: string; sensitive?: boolean }>;
  /** Nội dung các mục đã chọn (chỉ gọi cho id người dùng chọn). */
  read(ids: string[]): Array<{ id: string; label?: string; text: string }>;
}

let inboxSource: InboxContextSource | null = null;
/** Người tích hợp gọi một lần lúc khởi động (xem NOTES/agents-assistant.md). null = gỡ. */
export function setInboxContextSource(s: InboxContextSource | null): void { inboxSource = s; }
export function getInboxContextSource(): InboxContextSource | null { return inboxSource; }

/** Đọc cờ bật hộp thư từ cài đặt (features.assistant.inboxContext). Thiếu / sai kiểu → false. */
export function inboxOptIn(settings: unknown): boolean {
  const a = (settings as { features?: { assistant?: { inboxContext?: unknown } } } | null)?.features?.assistant;
  return a?.inboxContext === true;
}

/** Cờ cho phép đưa "ghi nhớ" vào ngữ cảnh (features.assistant.memoryContext). Thiếu / sai kiểu → false (mặc định TẮT). */
export function memoryOptIn(settings: unknown): boolean {
  const a = (settings as { features?: { assistant?: { memoryContext?: unknown } } } | null)?.features?.assistant;
  return a?.memoryContext === true;
}

export interface PartsEnv {
  /** Cài đặt cũ `assistantWithAgents !== false`. */
  agentsEnabled: boolean;
  /** Trả khối <untrusted_data kind="agent_status"> đã đóng khung. Chỉ gọi khi nguồn bật. */
  agents(): string;
  /** Nếu có: chỉ kèm trạng thái agent khi câu hỏi (hoặc tin liền trước, xem agentsRelevant) khớp mẫu này — khỏi tốn token ở mọi tin. Thiếu = luôn kèm. */
  agentsHint?: RegExp;
  /** Module Lịch đang bật. */
  calendarEnabled: boolean;
  /** Trả khối lịch đã đóng khung, hoặc "" nếu chưa có dữ liệu. Chỉ gọi khi bật và câu hỏi liên quan. */
  calendar(): string;
  calendarHint: RegExp;
  inboxOptIn: boolean;
  inbox?: InboxContextSource | null;
  /** Người dùng đã bật nguồn "Ghi nhớ" (mặc định tắt). */
  memoryEnabled?: boolean;
  /** Khối ghi nhớ (chưa đóng khung) hoặc "" nếu chưa có mục nào. Chỉ gọi khi nguồn bật. */
  memory?(): string;
}

export interface PartsInput {
  question: string;
  past?: ReadonlyArray<{ role: "user" | "assistant"; content: string }>;
  choice?: ContextChoice;
}

/** Dựng OutgoingParts: nơi DUY NHẤT quyết định nguồn nào được đọc và gửi. */
export function buildParts(env: PartsEnv, o: PartsInput): OutgoingParts {
  const c = o.choice ?? {};
  const parts: OutgoingParts = { question: o.question, past: o.past };

  if (env.agentsEnabled) {
    if (c.agents === false) parts.agents = { text: "", enabled: false };
    else if (!agentsRelevant(env, o.question, o.past)) parts.agents = { text: "", relevant: false };
    else parts.agents = { text: env.agents(), wrapped: true };
  }
  if (env.calendarEnabled) {
    if (c.calendar === false) parts.calendar = { text: "", enabled: false };
    else if (!env.calendarHint.test(o.question)) parts.calendar = { text: "", relevant: false };
    else parts.calendar = { text: env.calendar(), wrapped: true };
  }
  if (env.memoryEnabled && env.memory) {
    if (c.memory === false) parts.memory = { text: "", enabled: false };
    else parts.memory = { text: env.memory(), wrapped: false };
  }
  if (env.inboxOptIn && env.inbox) {
    const picked = new Set(c.inbox ?? []);
    const listed = safeList(env.inbox);
    const readable = listed.filter((i) => picked.has(i.id) && !i.sensitive).map((i) => i.id);
    const texts = new Map<string, { label?: string; text: string }>();
    if (readable.length) { try { for (const r of env.inbox.read(readable)) if (readable.includes(r.id)) texts.set(r.id, r); } catch { /* nguồn lỗi: coi như rỗng */ } }
    parts.inbox = {
      optIn: true,
      items: listed.map((i) => ({ id: i.id, label: i.label, selected: picked.has(i.id), text: i.sensitive ? "" : texts.get(i.id)?.text ?? "" })),
    };
  }
  return parts;
}

/** Dấu hiệu câu hỏi nối tiếp câu trả lời trước ("mở nó đi", "còn cái kia?"). */
const FOLLOW_UP = /(?<![\p{L}])(?:nó|đó|kia|còn|thế|vậy|mở|cái (?:nào|đầu|thứ)|it|that|one)(?![\p{L}])/iu;

/**
 * Hỏi tiếp vẫn tính liên quan nếu tin người dùng gần nhất nói về agent. Câu trả lời của trợ lý chỉ được tính khi câu mới
 * là câu nối tiếp: nếu không, một lần lỡ nhắc tới phiên sẽ kéo bảng trạng thái theo mọi lượt sau.
 */
export function agentsRelevant(env: Pick<PartsEnv, "agentsHint">, question: string, past?: PartsInput["past"]): boolean {
  const h = env.agentsHint;
  if (!h) return true;
  if (h.test(question)) return true;
  const last = (role: "user" | "assistant") => [...(past ?? [])].reverse().find((m) => m.role === role)?.content.slice(0, 600) ?? "";
  return h.test(last("user")) || (FOLLOW_UP.test(question) && h.test(last("assistant")));
}

function safeList(s: InboxContextSource) {
  try { return s.list().slice(0, 50); } catch { return []; }
}

export function describeSources(env: PartsEnv, o: { question: string; past?: PartsInput["past"]; choice?: ContextChoice }): SourceInfo[] {
  const c = o.choice ?? {};
  const picked = new Set(c.inbox ?? []);
  const inboxOn = env.inboxOptIn && !!env.inbox;
  return [
    { id: "agents", available: env.agentsEnabled, on: env.agentsEnabled && c.agents !== false, relevant: agentsRelevant(env, o.question, o.past) },
    { id: "calendar", available: env.calendarEnabled, on: env.calendarEnabled && c.calendar !== false, relevant: env.calendarHint.test(o.question) },
    // Nguồn "ghi nhớ" chỉ được liệt kê khi người dùng đã bật ở Cài đặt (mặc định tắt → danh sách nguồn không đổi so với trước).
    ...(env.memoryEnabled && env.memory ? [{ id: "memory" as const, available: true, on: c.memory !== false }] : []),
    { id: "inbox", available: inboxOn, on: inboxOn && picked.size > 0, ...(inboxOn ? { items: safeList(env.inbox!).map((i) => ({ id: i.id, label: i.label, selected: picked.has(i.id) && !i.sensitive, ...(i.sensitive ? { sensitive: true } : {}) })) } : {}) },
  ];
}


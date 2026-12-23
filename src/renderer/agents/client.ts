// Client IPC M6-session: namespace "agentx" (người tích hợp đăng ký ở features/agentx.ts; kênh trong AGENTX_CHANNELS).
// Dùng cầu window.island.agentx trực tiếp (như ent/client.ts): "agentx" chưa có trong IslandNsName (global.d.ts, file chung).
// Thiếu cầu → mọi lời gọi reject, giao diện bỏ qua lặng lẽ (cảnh báo/tóm tắt là phần phụ, không được làm hỏng tab Agent).
import type { InsightKind, SessionInsight, TurnSummary } from "../../core/agent-types";

interface Bridge { invoke(name: string, ...args: unknown[]): Promise<unknown>; on(event: string, cb: (d: unknown) => void): () => void }

function bridge(): Bridge | undefined {
  return (globalThis as unknown as { window?: { island?: { agentx?: Bridge } } }).window?.island?.agentx;
}

const call = (name: string, ...args: unknown[]): Promise<unknown> => { const b = bridge(); return b ? b.invoke(name, ...args) : Promise.reject(new Error("agentx bridge missing")); };

/** Dữ liệu cảnh báo + tóm tắt mà main trả cho kênh "insights". */
export interface AgentxState { insights: SessionInsight[]; summaries: TurnSummary[] }

export const EMPTY_STATE: AgentxState = { insights: [], summaries: [] };

export const agentxApi = {
  /** Cảnh báo đang có + tóm tắt gần nhất mỗi phiên. */
  insights: (): Promise<unknown> => call("insights"),
  /** Bản đầy đủ của phiên đã xong/ẩn (ảnh chụp chỉ có bản cắt gọn). */
  detail: (sessionId: string): Promise<unknown> => call("detail", sessionId),
  pin: (sessionId: string, on: boolean): Promise<unknown> => call("pin", sessionId, on),
  rename: (sessionId: string, name: string): Promise<unknown> => call("rename", sessionId, name),
  hideOld: (hours: number): Promise<unknown> => call("hideOld", hours),
  dismissInsight: (id: string): Promise<unknown> => call("dismissInsight", id),
  /** Nhấp vào thông báo = đã đọc: hộp thư đánh dấu đã đọc, huy hiệu giảm, popup đóng (thẻ quyền chưa quyết chỉ "đã xem"). Lỗi → bỏ qua (nhấp vẫn mở island như cũ). */
  ack: (p: import("../../core/agent-types").AckPayload): Promise<unknown> => call("ack", p),
  /** Hẹn nhắc lại phiên Cần bạn sau N phút (0 = bỏ hẹn). Chỉ trong RAM ở tiến trình chính; hết hạn thì thông báo + chuông hiện lại. */
  snooze: (sessionId: string, minutes: number): Promise<unknown> => call("snooze", sessionId, minutes),
  /** Thư mục và phiên có thể giao việc. */
  launchTargets: (): Promise<unknown> => call("launchTargets"),
  /** Hộp thoại hệ thống chọn thư mục khác; null = hủy. */
  launchFolder: (): Promise<unknown> => call("launchFolder"),
  /** Lưu lựa chọn hiển thị (nhóm theo dự án, chỉ "cần tôi", cách xếp). */
  setView: (patch: { groupByProject?: boolean; onlyNeedsMe?: boolean; sortMode?: "status" | "project" | "recent" }): Promise<unknown> => call("setView", patch),
};

/** Đăng ký sự kiện đẩy "agentx:<event>". Thiếu cầu → hàm hủy rỗng. */
export function onAgentx(event: string, cb: (data: unknown) => void): () => void {
  const b = bridge();
  return b ? b.on(event, cb) : () => {};
}

/** Phóng tay: chỉ để Cài đặt/test mở bàn phím cho ô nhập (island không nhận bàn phím mặc định). Lỗi → bỏ qua. */
export function grabKeyboard(on: boolean): void {
  try { const w = (globalThis as unknown as { window?: { island?: { invoke?(c: string, ...a: unknown[]): Promise<unknown> } } }).window; void w?.island?.invoke?.("island:keyboard", on)?.catch(() => {}); } catch { /* bỏ qua */ }
}

// ---------------------------------------------------------------- làm sạch dữ liệu từ main (không tin mù)

const KINDS: readonly InsightKind[] = ["context-high", "usage-high", "usage-fast", "repeat-fail", "long-run"];
const SOURCES = new Set(["statusline", "transcript", "hook"]);
const OUTCOMES = new Set(["success", "error", "needs-you", "unknown"]);
const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const str = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.length > 0 ? v.slice(0, max) : undefined);

export function sanitizeInsight(x: unknown): SessionInsight | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  const id = str(o.id, 200), sessionId = str(o.sessionId, 200);
  if (!id || !sessionId || !KINDS.includes(o.kind as InsightKind) || !fin(o.ts)) return null;
  const detail = str(o.detail, 120);
  return {
    id, sessionId, kind: o.kind as InsightKind, ts: o.ts,
    ...(fin(o.value) ? { value: o.value } : {}),
    ...(detail ? { detail } : {}),
    ...(typeof o.source === "string" && SOURCES.has(o.source) ? { source: o.source as SessionInsight["source"] } : {}),
  };
}

export function sanitizeSummary(x: unknown): TurnSummary | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  const sessionId = str(o.sessionId, 200);
  if (!sessionId || !fin(o.at) || typeof o.outcome !== "string" || !OUTCOMES.has(o.outcome)) return null;
  const line = str(o.line, 200);
  return {
    sessionId, at: o.at, outcome: o.outcome as TurnSummary["outcome"],
    ...(fin(o.filesChanged) && o.filesChanged >= 0 ? { filesChanged: Math.round(o.filesChanged) } : {}),
    ...(fin(o.durationMs) && o.durationMs >= 0 ? { durationMs: o.durationMs } : {}),
    ...(fin(o.toolCalls) && o.toolCalls >= 0 ? { toolCalls: Math.round(o.toolCalls) } : {}),
    ...(line ? { line } : {}),
  };
}

/** Chấp nhận `{ insights, summaries }` hoặc mảng cảnh báo trần; sai dạng → null. Phần tử hỏng bị bỏ, không làm hỏng cả danh sách. */
export function sanitizeState(x: unknown): AgentxState | null {
  if (Array.isArray(x)) return { insights: x.map(sanitizeInsight).filter((i): i is SessionInsight => !!i).slice(0, 50), summaries: [] };
  const o = x as { insights?: unknown; summaries?: unknown } | null;
  if (!o || typeof o !== "object") return null;
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    insights: list(o.insights).map(sanitizeInsight).filter((i): i is SessionInsight => !!i).slice(0, 50),
    summaries: list(o.summaries).map(sanitizeSummary).filter((s): s is TurnSummary => !!s).slice(0, 100),
  };
}

import { classifySensitivity } from "../../../core/inbox-normalize";
import type { RawInboxItem, SourceHealth } from "../../../core/inbox-types";
import type { BackoffPolicy, CatchUpResult, Source, SourceContext } from "../source";

/**
 * Nguồn "Agent" (Claude Code, Codex): phiên đang chờ bạn, phiên xong việc, yêu cầu duyệt quyền.
 * Dữ liệu đến từ hook hiện có (qua index.ts), không có tiến trình riêng. Kênh "hook", độ tin cậy cao.
 * Yêu cầu duyệt quyền vẫn đi đường riêng tới island (broker); ở đây chỉ GHI LẠI để không bị mất khi DND/họp.
 */
/** `project`: tên hiển thị của phiên ("web-app #2"). `detail`: dòng dưới tiêu đề (câu đang hỏi, lệnh xin chạy, tên việc) để phân biệt các hàng. */
export type AgentEvent = { detail?: string } & (
  | { type: "permission"; sessionId: string; project: string; agent: string; tool: string; at: number; requestId?: number; /** Loại subagent xin quyền (gom vào thẻ phiên); thiếu = agent chính. */ sub?: string; /** Nơi phiên đang chạy (vscode, desktop, cli): để hộp thư hiện đúng icon. */ where?: string; lang?: "vi" | "en" }
  | { type: "waiting" | "done"; sessionId: string; project: string; agent?: string; at: number; lang?: "vi" | "en" }
  /** Agent chính đã dừng mà đang hỏi/đề nghị bước tiếp (hoặc lượt lỗi): `excerpt` là câu trích ngắn đã che bí mật. */
  | { type: "ask"; sessionId: string; project: string; agent?: string; at: number; excerpt?: string; failure?: boolean; lang?: "vi" | "en" });

/** Chi tiết dính bí mật thì BỎ: để lại, normalize coi cả mục là nhạy cảm và xóa trắng hàng (mất cả tiêu đề). */
const safeDetail = (d: string | undefined): string => {
  const t = d?.trim();
  return t && classifySensitivity(t, { patternsOnly: true }) === "none" ? t : "";
};

/** Tên hiển thị theo id agent (M6); `source` cũ ("cli", "vscode"…) rơi về Claude như trước. */
const AGENT_LABEL: Record<string, string> = { claude: "Claude", codex: "Codex", gemini: "Gemini", cursor: "Cursor", copilot: "Copilot", opencode: "OpenCode", aider: "Aider", cli: "Claude", vscode: "Claude", desktop: "Claude", unknown: "Claude" };

const BACKOFF: BackoffPolicy = { baseMs: 1_000, capMs: 30_000, jitter: "full", resetAfterSuccess: true, honorRetryAfter: false };
/** Trần hàng đợi giữ tin (RAM): hàng chục byte/tin nên 5.000 tin chỉ vài trăm KB; quá trần mới bỏ (cực hiếm: kho hỏng kéo dài hàng giờ). */
const QUEUE_MAX = 5_000;

export function agentEventToRaw(e: AgentEvent): RawInboxItem {
  const agent = "agent" in e && e.agent ? e.agent : "claude";
  const label = AGENT_LABEL[agent] ?? "Agent";
  const permission = e.type === "permission";
  const en = e.lang === "en";
  const sub = permission && e.sub !== undefined ? (en ? ` (subagent ${e.sub})` : ` (agent con ${e.sub})`) : "";
  const title = e.type === "permission" ? (en ? `${label}${sub} asks permission: ${e.tool}` : `${label}${sub} xin quyền: ${e.tool}`)
    : e.type === "waiting" ? (en ? `${label} is waiting for you` : `${label} đang chờ bạn`)
    : e.type === "ask" ? (en ? `${label} ${e.failure ? "hit an error" : "is asking you"}${e.excerpt ? `: ${e.excerpt}` : ""}` : `${label} ${e.failure ? "gặp lỗi" : "đang hỏi bạn"}${e.excerpt ? `: ${e.excerpt}` : ""}`)
    : (en ? `${label} finished` : `${label} đã xong việc`);
  return {
    sourceId: "agent",
    channel: "hook",
    routeHint: e.type === "permission" ? e.where ?? agent : agent,
    // Cùng phiên, cùng loại, cùng giây: một tin. Yêu cầu quyền có id riêng (khác yêu cầu → khác tin).
    externalId: permission ? `perm|${e.sessionId}|${e.requestId ?? e.at}` : `${e.type}|${e.sessionId}|${e.at}`,
    kind: "agent",
    logicalSource: "agent",
    receivedAt: e.at,
    senderName: label,
    conversationKey: `agent|${e.sessionId}`,
    conversationKind: "agent-session",
    conversationTitle: e.project,
    title,
    body: safeDetail(e.detail),
    hintPriority: permission ? 4 : e.type === "waiting" || e.type === "ask" ? 3 : 2,
    deepLink: { kind: "none" },
  };
}

export interface AgentSource extends Source { push(e: AgentEvent): void }

export function createAgentSource(): AgentSource {
  let ctx: SourceContext | undefined;
  let lastEventAt: number | undefined;
  const queue: RawInboxItem[] = []; // tin đến trước khi nguồn start, hoặc kho vừa không ghi được: không được mất (hook không có nơi đọc lại)

  const enqueue = (raw: RawInboxItem) => { if (queue.length < QUEUE_MAX) queue.push(raw); };
  const send = (c: SourceContext, raw: RawInboxItem) => { void c.emit(raw).then((a) => { if (a.transient) enqueue(raw); }, () => enqueue(raw)); };
  const flush = () => { const c = ctx; if (!c) return; while (queue.length) send(c, queue.shift()!); };
  return {
    id: "agent", type: "agent", channel: "hook", reliability: "high", backoff: BACKOFF, requiredPermissions: [],
    async start(c) { if (ctx) return; ctx = c; c.touchSuccess(); flush(); },
    async stop() { ctx = undefined; },
    push(e) {
      lastEventAt = e.at;
      const raw = agentEventToRaw(e);
      if (ctx) send(ctx, raw); else enqueue(raw);
    },
    health(): Omit<SourceHealth, "counters" | "sourceId"> {
      return { status: ctx ? "ok" : "starting", connectionMode: "Hook Claude Code / Codex", reliability: "high", lastEventAt, lastSuccessAt: ctx ? ctx.now() : undefined, consecutiveFailures: 0 };
    },
    async catchUp(): Promise<CatchUpResult> { flush(); return { fetched: 0, complete: true }; },
  };
}

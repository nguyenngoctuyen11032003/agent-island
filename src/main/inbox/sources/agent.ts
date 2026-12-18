import type { RawInboxItem, SourceHealth } from "../../../core/inbox-types";
import type { BackoffPolicy, CatchUpResult, Source, SourceContext } from "../source";

/**
 * Nguồn "Agent" (Claude Code, Codex): phiên đang chờ bạn, phiên xong việc, yêu cầu duyệt quyền.
 * Dữ liệu đến từ hook hiện có (qua index.ts), không có tiến trình riêng. Kênh "hook", độ tin cậy cao.
 * Yêu cầu duyệt quyền vẫn đi đường riêng tới island (broker); ở đây chỉ GHI LẠI để không bị mất khi DND/họp.
 */
export type AgentEvent =
  | { type: "permission"; sessionId: string; project: string; agent: string; tool: string; at: number; requestId?: number }
  | { type: "waiting" | "done"; sessionId: string; project: string; agent?: string; at: number };

/** Tên hiển thị theo id agent (M6); `source` cũ ("cli", "vscode"…) rơi về Claude như trước. */
const AGENT_LABEL: Record<string, string> = { claude: "Claude", codex: "Codex", gemini: "Gemini", cursor: "Cursor", copilot: "Copilot", opencode: "OpenCode", aider: "Aider", cli: "Claude", vscode: "Claude", desktop: "Claude", unknown: "Claude" };

const BACKOFF: BackoffPolicy = { baseMs: 1_000, capMs: 30_000, jitter: "full", resetAfterSuccess: true, honorRetryAfter: false };
/** Trần hàng đợi giữ tin (RAM): hàng chục byte/tin nên 5.000 tin chỉ vài trăm KB; quá trần mới bỏ (cực hiếm: kho hỏng kéo dài hàng giờ). */
const QUEUE_MAX = 5_000;

export function agentEventToRaw(e: AgentEvent): RawInboxItem {
  const agent = "agent" in e && e.agent ? e.agent : "claude";
  const label = AGENT_LABEL[agent] ?? "Agent";
  const permission = e.type === "permission";
  return {
    sourceId: "agent",
    channel: "hook",
    routeHint: agent,
    // Cùng phiên, cùng loại, cùng giây: một tin. Yêu cầu quyền có id riêng (khác yêu cầu → khác tin).
    externalId: permission ? `perm|${e.sessionId}|${e.requestId ?? e.at}` : `${e.type}|${e.sessionId}|${e.at}`,
    kind: "agent",
    logicalSource: "agent",
    receivedAt: e.at,
    senderName: label,
    conversationKey: `agent|${e.sessionId}`,
    conversationKind: "agent-session",
    conversationTitle: e.project,
    title: permission ? `${label} xin quyền: ${e.tool}` : e.type === "waiting" ? `${label} đang chờ bạn` : `${label} đã xong việc`,
    body: e.project,
    hintPriority: permission ? 4 : e.type === "waiting" ? 3 : 2,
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

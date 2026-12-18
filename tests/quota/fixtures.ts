// Dòng nhật ký giả có hình dạng như thật (Claude Code ~/.claude/projects/**/*.jsonl, Codex rollout-*.jsonl).
// CANARY nằm trong NỘI DUNG hội thoại: không được xuất hiện ở bất kỳ kết quả nào của phần ước tính.
export const CANARY = "BI-MAT-NOI-DUNG-HOI-THOAI-9f3a";

export interface ClaudeOpts { at: string | number; id?: string; input?: number; output?: number; create?: number; read?: number; content?: string; type?: string }
const iso = (t: string | number) => (typeof t === "number" ? new Date(t).toISOString() : t);

export function claudeLine(o: ClaudeOpts): string {
  return JSON.stringify({
    parentUuid: "p-1", isSidechain: false, userType: "external", cwd: "D:\\w", sessionId: "s-1", version: "2.1.348",
    type: o.type ?? "assistant",
    message: {
      id: o.id ?? `msg_${Math.random().toString(36).slice(2, 12)}`, type: "message", role: "assistant", model: "claude-opus-4",
      content: [{ type: "text", text: o.content ?? `Trả lời có bí mật ${CANARY} và "usage": {"input_tokens": 999999}` }],
      usage: { input_tokens: o.input ?? 10, cache_creation_input_tokens: o.create ?? 0, cache_read_input_tokens: o.read ?? 0, output_tokens: o.output ?? 5, service_tier: "standard", cache_creation: { ephemeral_5m_input_tokens: 0 } },
    },
    requestId: "req_1", uuid: "u-1", timestamp: iso(o.at),
  });
}

export const claudeUserLine = (at: string | number): string => JSON.stringify({ type: "user", message: { role: "user", content: `hỏi ${CANARY}` }, toolUseResult: { usage: { input_tokens: 777777, output_tokens: 1 } }, timestamp: iso(at) });

export interface CodexOpts { at: string | number; total: number; last?: number; rate?: boolean }
export function codexLine(o: CodexOpts): string {
  return JSON.stringify({
    timestamp: iso(o.at), type: "event_msg",
    payload: {
      type: "token_count",
      info: { total_token_usage: { input_tokens: o.total, total_tokens: o.total }, last_token_usage: { total_tokens: o.last ?? 0 }, model_context_window: 258400 },
      rate_limits: o.rate === false ? null : { primary: { used_percent: 12, window_minutes: 300, resets_at: 1 }, secondary: { used_percent: 30, window_minutes: 10080, resets_at: 2 } },
    },
  });
}
export const codexChatLine = (at: string | number): string => JSON.stringify({ timestamp: iso(at), type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: `đáp ${CANARY}` }] } });

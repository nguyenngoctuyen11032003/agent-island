import { AGENT_IDS, isAgentId, type AgentId } from "../core/agent-types";
import type { AgentEvent } from "../core/types";
import { aiderAdapter } from "./aider";
import type { AdapterNormalizeOptions, AgentAdapter, HookEnvelope } from "./agent-adapter";
import { claudeAdapter } from "./claude-adapter";
import { codexAdapter } from "./codex-adapter";
import { copilotAdapter } from "./copilot";
import { cursorAdapter } from "./cursor";
import { geminiAdapter } from "./gemini";
import { opencodeAdapter } from "./opencode";

/**
 * Registry các adapter. Thêm agent mới = viết một file adapter rồi `registerAdapter(...)` (hoặc thêm vào danh sách dưới);
 * reducer và phần còn lại của app không đổi.
 */

const adapters = new Map<AgentId, AgentAdapter>();

export function registerAdapter(a: AgentAdapter): void {
  if (!isAgentId(a.id)) throw new Error(`AgentId không hợp lệ: ${String(a.id)}`);
  adapters.set(a.id, a);
}

export function adapterFor(id: unknown): AgentAdapter | undefined {
  return isAgentId(id) ? adapters.get(id) : undefined;
}

/** Theo thứ tự AGENT_IDS (ổn định cho giao diện). */
export function listAdapters(): AgentAdapter[] {
  return AGENT_IDS.map((id) => adapters.get(id)).filter((a): a is AgentAdapter => !!a);
}

/**
 * Phong bì hook → AgentEvent: chọn adapter theo `env.agent` (mặc định "claude"). id lạ/không đăng ký → null, KHÔNG ném lỗi;
 * adapter ném lỗi bất ngờ (payload dị dạng) cũng → null để một sự kiện hỏng không làm sập đường nhận sự kiện.
 */
export function normalizeEnvelope(env: HookEnvelope, opts: AdapterNormalizeOptions = {}): AgentEvent | null {
  const raw = (env as { agent?: unknown } | null | undefined)?.agent;
  const id = raw === undefined ? "claude" : raw;
  const a = adapterFor(id);
  if (!a) return null;
  try { return a.normalize(env, opts); } catch { return null; }
}

for (const a of [claudeAdapter, codexAdapter, geminiAdapter, cursorAdapter, copilotAdapter, opencodeAdapter, aiderAdapter]) registerAdapter(a);

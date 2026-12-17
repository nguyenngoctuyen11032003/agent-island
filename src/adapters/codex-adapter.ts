import { codexHooks } from "../cli/adapter-hooks";
import { readCodexUsage } from "./codex-sessions";
import { codexDecisionOutput, codexPermissionExtras, normalizeCodex, sanitizeCodexDecision } from "./codex";
import { detectByCommands, wrapResponseWith, type AgentAdapter } from "./agent-adapter";

/**
 * Adapter Codex: lớp MỎNG bọc codex.ts / codex-sessions.ts / codex-hooks-config.ts. KHÔNG đổi hành vi (chỉ thêm `agent: "codex"` cho sự kiện).
 * Trả lời quyền: bộ giữ quyền ghi câu trả lời kiểu Claude, `wrapResponse` dịch sang schema Codex (giống `codexResponse` trong main/integrate.ts).
 */
export const codexAdapter: AgentAdapter = {
  id: "codex",
  name: "Codex",
  docsUrl: "https://learn.chatgpt.com/docs/hooks",
  caps: { level: "hooks", permissions: true, usage: true, install: true, limitation: "adapters.limit_codex" },
  detectCommands: [{ cmd: "codex", args: ["--version"] }],
  processNames: ["codex.exe"],
  normalize(env, opts = {}) {
    const p = (env.payload ?? {}) as Record<string, unknown>;
    const originator = opts.resolveOriginator?.(p.transcript_path);
    const ev = normalizeCodex(env, { storePrompt: opts.storePrompt !== false }, originator);
    if (ev) ev.agent = "codex";
    return ev;
  },
  permission: {
    extras: codexPermissionExtras,
    respond: (decision, _payload, opts) => codexDecisionOutput(decision, opts?.message),
    wrapResponse: (res) => wrapResponseWith(res, sanitizeCodexDecision),
  },
  usage: { source: "rollout", read: (paths) => readCodexUsage(paths.codexDir) },
  hooks: codexHooks,
  detect(io) { return detectByCommands(codexAdapter, io); },
};

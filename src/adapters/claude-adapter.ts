import { claudeHooks } from "../cli/adapter-hooks";
import { decisionOutput, permissionExtras } from "../core/permission-info";
import { detectByCommands, type AgentAdapter } from "./agent-adapter";
import { normalizeHook } from "./hooks";

/**
 * Adapter Claude Code: lớp MỎNG bọc code sẵn có (hooks.ts, core/permission-info.ts, cli/hooks-config.ts). KHÔNG đổi hành vi —
 * khác duy nhất: sự kiện có thêm `agent: "claude"` (reducer ghi vào phiên). Mức dùng đến từ status line (hook --status → /status).
 */
export const claudeAdapter: AgentAdapter = {
  id: "claude",
  name: "Claude Code",
  docsUrl: "https://code.claude.com/docs/en/hooks",
  caps: { level: "hooks", permissions: true, usage: true, install: true },
  detectCommands: [{ cmd: "claude", args: ["--version"] }],
  processNames: ["claude.exe"],
  normalize(env, opts = {}) {
    const ev = normalizeHook(env, { storePrompt: opts.storePrompt !== false });
    if (ev) ev.agent = "claude";
    return ev;
  },
  permission: {
    extras: permissionExtras,
    respond: (decision, payload, opts) => decisionOutput(decision, payload, { always: opts?.always, picked: opts?.picked }, "claude"),
  },
  usage: { source: "statusline" },
  hooks: claudeHooks,
  detect(io) { return detectByCommands(claudeAdapter, io); },
};

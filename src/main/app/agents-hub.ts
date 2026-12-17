import { homedir } from "node:os";
import { createAgentxService, type AgentxService } from "../agentx/service";
import { createAdapterService, createRun, type AdapterService } from "../adapters/service";
import type { RemoteService } from "../remote/service";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import agentsFragment from "../settings-fragments/agents";
import type { Settings } from "../settings";
import type { AgentsSettings } from "../../core/agent-types";
import { broker, contextAtBySession, contextBySession, ctx, log, store, usageTracker } from "./context";

/**
 * Trung tâm dịch vụ M6 (theo dõi agent): trải nghiệm phiên, adapter, từ xa, quy tắc quyền. Dựng một lần ở boot() (initAgentsHub),
 * nơi khác chỉ đọc `hub.<x>` (có thể chưa dựng nếu module "agents" tắt). Không import snapshot/settings-apply để tránh vòng phụ thuộc:
 * các hàm đó được truyền vào lúc dựng.
 */
export const hub: { agentx?: AgentxService; adapters?: AdapterService; remote?: RemoteService } & Record<string, unknown> = {};

export const agentsSettings = (s: Settings = ctx.settings): AgentsSettings => fragmentOf(s, agentsFragment);

export interface HubDeps {
  pushState(): void;
  broadcast(channel: string, data?: unknown): void;
  applySettings(next: Settings): Promise<unknown> | void;
}

/** Gộp một mảnh vào settings.features.agents (gộp NÔNG theo nhóm: truyền cả nhóm). */
export function patchAgents(deps: Pick<HubDeps, "applySettings">, patch: Record<string, unknown>) {
  void deps.applySettings({ ...ctx.settings, features: mergeFeatures(ctx.settings.features, { agents: patch }) });
}

export function initAgentsHub(deps: HubDeps) {
  hub.agentx = createAgentxService({
    settings: () => agentsSettings(),
    sessions: () => store.all(),
    contextOf: (id) => {
      const pct = contextBySession.get(id);
      const at = contextAtBySession.get(id);
      return pct === undefined ? undefined : at ? { pct, at } : pct;
    },
    usage: () => usageTracker.list(),
    notify: (n) => {
      deps.pushState();
      deps.broadcast("agentx:changed", { type: n.type });
    },
    setSettings: (p) => patchAgents(deps, p),
    now: Date.now,
    pendingPermissions: (sid) => broker.list().filter((x) => x.sessionId === sid).length,
  });
  hub.adapters = createAdapterService({
    homeDir: homedir(),
    env: process.env,
    run: createRun(),
    log: (m) => log(`[adapters] ${m}`),
    approveFromIsland: () => ctx.settings.approveFromIsland,
  });
}

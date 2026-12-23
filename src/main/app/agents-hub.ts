import { homedir } from "node:os";
import { createAgentxService, type AgentxService } from "../agentx/service";
import { createAdapterService, createRun, type AdapterService } from "../adapters/service";
import type { RemoteService } from "../remote/service";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import agentsFragment from "../settings-fragments/agents";
import type { Settings } from "../settings";
import type { AgentsSettings } from "../../core/agent-types";
import { createPermServices, type PermServices } from "../permrules";
import { DATA_DIR } from "../paths";
import { linkPermissionWaits } from "../perm-wait";
import { followClock } from "./clock-follow";
import { broker, contextAtBySession, contextBySession, ctx, log, modOn, store, usageTracker } from "./context";

/**
 * Trung tâm dịch vụ M6 (theo dõi agent): trải nghiệm phiên, adapter, từ xa, quy tắc quyền. Dựng một lần ở boot() (initAgentsHub),
 * nơi khác chỉ đọc `hub.<x>` (có thể chưa dựng nếu module "agents" tắt). Không import snapshot/settings-apply để tránh vòng phụ thuộc:
 * các hàm đó được truyền vào lúc dựng.
 */
export const hub: { agentx?: AgentxService; adapters?: AdapterService; remote?: RemoteService; perm?: PermServices } = {};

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
  // Quy tắc "Luôn cho phép" do island quản lý + nhật ký quyết định (10.2). Quy tắc chỉ tự duyệt khi module agents bật.
  const perm = createPermServices({
    dir: DATA_DIR,
    now: Date.now,
    safeList: () => agentsSettings().safeList,
    enabled: () => modOn("agents"),
    logEnabled: () => agentsSettings().decisionLog.enabled,
    logKeepDays: () => agentsSettings().decisionLog.keepDays,
    live: () => store.all().filter((x) => x.state !== "ended").map((x) => x.id),
  });
  hub.perm = perm;
  perm.rules.prune(Date.now());
  perm.log.prune();
  // Mọi điểm kết thúc của một thẻ quyền đều vào nhật ký (broker đã kiểm điều kiện; ở đây chỉ ghi và tạo quy tắc).
  broker.onDecided = (v, result, opts, by) => {
    if (result === "allow" && opts.alwaysChoice) {
      const r = perm.engine.addFromDecision(v, opts.alwaysChoice, by === "phone" ? "phone" : "island");
      if (!r.ok) log(`[perm] không tạo được quy tắc: ${r.error}`);
      perm.engine.recordView(v, "allow", by);
      return;
    }
    if (result === "terminal") perm.engine.recordView(v, by === "system" ? "released" : "terminal", by);
    else perm.engine.recordView(v, result, by);
  };
  broker.onClosed = (v, reason) => perm.engine.recordView(v, reason === "expired" ? "expired" : "closed", reason === "expired" ? "system" : "terminal");
  followClock(store); // giờ máy bị chỉnh: dấu đã xem và hẹn nhắc lại dời theo mốc của phiên
  linkPermissionWaits(store, broker); // phiên "Cần bạn" luôn khớp hàng đợi quyền (kể cả khi trả lời ở terminal)
}

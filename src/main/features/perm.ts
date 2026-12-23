import { app } from "electron";
import { join } from "node:path";
import { AGENT_IDS, RULE_EXPIRIES, type DecisionResult, type RuleExpiry } from "../../core/agent-types";
import { dayKey } from "../../core/focus-stats";
import type { FeatureContext } from "../ipc-registry";
import { agentsSettings, hub } from "../app/agents-hub";

/**
 * Feature "perm" (M6, 10.2): quy tắc "Luôn cho phép", nhật ký quyết định, danh sách lệnh an toàn.
 * Kênh (PERM_CHANNELS): rules · ruleRevoke(id) · ruleExpiry(id, expiry) · ruleRemind(id) · log(q) · logExport · logClear · safeList.
 * `perm:decide` và `perm:decideBatch` nằm ở app/ipc-core.ts (cùng broker). KHÔNG nhận đường dẫn từ renderer: xuất luôn vào thư mục Tải xuống.
 */
const RESULTS: readonly DecisionResult[] = ["allow", "deny", "terminal", "closed", "auto-rule", "auto-safe", "expired", "released"];
const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 80;

export function register(f: FeatureContext): void {
  f.handle("perm:rules", () => hub.perm?.rules.list() ?? []);
  f.handle("perm:ruleRevoke", (_e, rid: unknown) => (id(rid) ? hub.perm?.rules.revoke(rid) ?? false : false));
  f.handle("perm:ruleExpiry", (_e, rid: unknown, expiry: unknown) =>
    id(rid) && typeof expiry === "string" && (RULE_EXPIRIES as readonly string[]).includes(expiry) ? hub.perm?.rules.setExpiry(rid, expiry as RuleExpiry, Date.now()) ?? false : false);
  f.handle("perm:ruleRemind", (_e, rid: unknown) => (id(rid) ? hub.perm?.rules.remind(rid) ?? false : false));
  f.handle("perm:log", (_e, q: unknown) => {
    const r = q && typeof q === "object" ? (q as Record<string, unknown>) : {};
    return hub.perm?.log.query({
      limit: typeof r.limit === "number" && Number.isFinite(r.limit) ? Math.max(1, Math.min(1000, Math.round(r.limit))) : 100,
      ...(typeof r.before === "number" && Number.isFinite(r.before) ? { before: r.before } : {}),
      ...(typeof r.result === "string" && (RESULTS as readonly string[]).includes(r.result) ? { result: r.result as DecisionResult } : {}),
      ...(typeof r.agent === "string" && (AGENT_IDS as readonly string[]).includes(r.agent) ? { agent: r.agent as (typeof AGENT_IDS)[number] } : {}),
    }) ?? [];
  });
  f.handle("perm:logExport", () => {
    if (!hub.perm) return { ok: false, count: 0 };
    const day = dayKey(Date.now());
    let dir: string;
    try { dir = app.getPath("downloads"); } catch { return { ok: false, count: 0 }; }
    const r = hub.perm.log.exportTo(join(dir, `agent-island-quyet-dinh-${day}.json`));
    return { ok: r.ok, ...(r.path ? { path: r.path } : {}), count: r.count };
  });
  f.handle("perm:logClear", () => hub.perm?.log.clear() ?? 0);
  f.handle("perm:safeList", () => agentsSettings(f.settings()).safeList);
}

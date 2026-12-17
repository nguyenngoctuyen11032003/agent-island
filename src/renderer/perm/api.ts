// Client IPC "perm" (kênh = PERM_CHANNELS trong core/agent-types.ts). Dùng cầu window.island.perm.invoke trực tiếp:
// namespace "perm" chưa có trong IslandNsName (global.d.ts là file chung do người tích hợp giữ).
// Thiếu cầu → mọi lời gọi reject để giao diện hiện trạng thái lỗi thay vì vỡ. Mọi kết quả được kiểm hình dạng.
import type { AgentId, DecisionLogEntry, DecisionResult, PermRule, RuleExpiry, SafeListSettings } from "../../core/agent-types";

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;

export interface LogQueryArgs { limit?: number; before?: number; result?: DecisionResult; agent?: AgentId }
export interface ExportOutcome { ok: boolean; path?: string; count: number }

export interface PermApi {
  rules(): Promise<PermRule[]>;
  ruleRevoke(id: string): Promise<boolean>;
  ruleExpiry(id: string, expiry: RuleExpiry): Promise<boolean>;
  ruleRemind(id: string): Promise<boolean>;
  log(q: LogQueryArgs): Promise<DecisionLogEntry[]>;
  logExport(): Promise<ExportOutcome>;
  logClear(): Promise<number>;
  safeList(): Promise<SafeListSettings>;
}

/** Cầu thật (nếu có). */
export function bridgeInvoke(): Invoke | null {
  const b = (globalThis as unknown as { window?: { island?: { perm?: { invoke?: Invoke } } } }).window?.island?.perm;
  return b && typeof b.invoke === "function" ? (name, ...args) => b.invoke!(name, ...args) : null;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function createPermApi(get: () => Invoke | null = bridgeInvoke): PermApi {
  const call = (name: string, ...args: unknown[]): Promise<unknown> => {
    const inv = get();
    return inv ? inv(name, ...args) : Promise.reject(new Error("perm bridge missing"));
  };
  return {
    rules: async () => { const r = await call("rules"); if (!Array.isArray(r)) throw new Error("bad rules"); return r as PermRule[]; },
    ruleRevoke: async (id) => (await call("ruleRevoke", id)) === true,
    ruleExpiry: async (id, e) => (await call("ruleExpiry", id, e)) === true,
    ruleRemind: async (id) => (await call("ruleRemind", id)) === true,
    log: async (q) => { const r = await call("log", q); if (!Array.isArray(r)) throw new Error("bad log"); return r as DecisionLogEntry[]; },
    logExport: async () => { const r = rec(await call("logExport")); return { ok: r.ok === true, ...(typeof r.path === "string" ? { path: r.path } : {}), count: typeof r.count === "number" ? r.count : 0 }; },
    logClear: async () => { const r = await call("logClear"); return typeof r === "number" ? r : 0; },
    safeList: async () => { const r = rec(await call("safeList")); return { enabled: r.enabled === true, commands: Array.isArray(r.commands) ? r.commands.filter((x): x is string => typeof x === "string") : [] }; },
  };
}

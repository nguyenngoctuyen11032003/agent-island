/**
 * Dịch vụ Live Activity: nối registry + kho + hạn mức tần suất. Mọi đường đẩy (HTTP, WebSocket, connector nội bộ)
 * đi qua `push()` nên cùng một chuỗi kiểm: quyền → tần suất → schema → quota → kho.
 *
 *  - Plugin ngoài (source = id plugin): quyền lấy từ registry; tối đa `LA_LIMITS.maxUpdatesPerSec` lần/giây và `maxPerPlugin` activity.
 *  - Connector nội bộ (source = `builtin:<id>`): quyền cố định `liveActivity.write` (KHÔNG actions.callback/priority.high);
 *    hạn mức riêng cao hơn: `LA_BUILTIN_LIMITS` (10 lần/giây, 8 activity đồng thời mỗi connector).
 *  - MỘT timer duy nhất, đặt tới `nextExpiry()`; kho rỗng thì không có timer.
 *  - Mọi thay đổi → `onChange` (đồng bộ, trong cùng tiến trình main).
 */
import { performance } from "node:perf_hooks";
import { createRateLimiter } from "../../core/la-limits";
import { validateActivity } from "../../core/la-schema";
import { createLaStore, type LaStore } from "../../core/la-store";
import { toView } from "../../core/la-map";
import { LA_LIMITS, type LaActivityView, type LaConnectorId, type LaError, type LaPermission, type LaResult, type LiveActivity } from "../../core/m9-types";
import type { LaRegistry } from "./registry";

export const LA_BUILTIN_PREFIX = "builtin:";
/** Hạn mức riêng cho connector nội bộ (đẩy vài activity mỗi lần poll). Plugin ngoài vẫn theo LA_LIMITS. */
export const LA_BUILTIN_LIMITS = { maxUpdatesPerSec: 10, maxPerConnector: 8 } as const;
const BUILTIN_GRANTS: readonly LaPermission[] = ["liveActivity.write"];
const BUILTIN_NAMES: Record<LaConnectorId, string> = { ci: "CI", downloads: "Tải xuống", obs: "OBS", ha: "Home Assistant", jira: "Jira", linear: "Linear" };
const MAX_TIMEOUT_MS = 2_147_483_647;

export const isBuiltinSource = (s: string): boolean => s.startsWith(LA_BUILTIN_PREFIX);
export const builtinSource = (id: string): string => `${LA_BUILTIN_PREFIX}${id}`;

/** Nơi nhận sự kiện hướng ra ngoài (WebSocket hub). */
export interface LaSink {
  action(pluginId: string, activityId: string, actionId: string, at: number): boolean;
  /** Đóng mọi WebSocket của plugin. */
  kick(pluginId: string, why: "revoked" | "disabled"): void;
}

export interface LaServiceOpts {
  registry: LaRegistry;
  now?: () => number;
  log?: (msg: string) => void;
}
export interface PushOpts {
  /** Mốc `performance.now()` lúc nhận request (để đo độ trễ tới `onChange`). */
  t0?: number;
}
export interface LaService {
  readonly store: LaStore;
  push(source: string, input: unknown, opts?: PushOpts): LaResult<{ id: string }>;
  pushConnector(connector: string, input: unknown, opts?: PushOpts): LaResult<{ id: string }>;
  remove(source: string, id: string): LaResult<null>;
  purgeSource(source: string): number;
  /** Người dùng đóng một activity. `activityId` = `<source>:<id>` (khóa), `la:<source>:<id>` hoặc id trần (nếu duy nhất). */
  dismiss(activityId: string): boolean;
  /** Chuyển nút người dùng bấm tới plugin (cần quyền `actions.callback` HIỆN TẠI). */
  action(activityId: string, actionId: string): { delivered: boolean };
  views(): LaActivityView[];
  sourceName(source: string): string;
  setSink(s: LaSink | undefined): void;
  getSink(): LaSink | undefined;
  onChange(cb: () => void): () => void;
  /** Xóa mọi activity và hủy timer. */
  clear(): void;
  /** Số timer đang chờ (0 hoặc 1) — để test. */
  timerArmed(): boolean;
  stats(): { pushes: number; lastLatencyMs?: number; maxLatencyMs?: number };
  /** Dọn khi đóng: hủy timer. */
  dispose(): void;
}

const err = (e: LaError): { ok: false; error: LaError } => ({ ok: false, error: e });

/** Kho ghép: plugin ngoài (tối đa 5/plugin) + connector nội bộ (tối đa 8/connector, dùng hai kho con 5+5 do kho lõi cố định mức 5). */
function createCompositeStore(onChange: () => void): LaStore {
  const plug = createLaStore({ onChange });
  const b1 = createLaStore({ onChange });
  const b2 = createLaStore({ onChange });
  const all = [plug, b1, b2];
  const shardsOf = (source: string): LaStore[] => (isBuiltinSource(source) ? [b1, b2] : [plug]);
  return {
    upsert(a) {
      if (!isBuiltinSource(a.source)) return plug.upsert(a);
      for (const s of [b1, b2]) if (s.get(a.source, a.id)) return s.upsert(a);
      let live = 0;
      for (const s of [b1, b2]) for (const x of s.listBySource(a.source)) if (x.expiresAt > a.updatedAt) live++;
      if (live >= LA_BUILTIN_LIMITS.maxPerConnector) return err({ code: "quota_exceeded", message: "Connector đã đạt số activity tối đa", field: "id" });
      const r = b1.upsert(a);
      if (r.ok || r.error.code !== "quota_exceeded") return r;
      return b2.upsert(a);
    },
    remove(source, id) { return shardsOf(source).some((s) => s.remove(source, id)); },
    purgeSource(source) { let n = 0; for (const s of shardsOf(source)) n += s.purgeSource(source); return n; },
    sweep(now) { let n = 0; for (const s of all) n += s.sweep(now); return n; },
    nextExpiry() {
      let m: number | undefined;
      for (const s of all) { const e = s.nextExpiry(); if (e !== undefined && (m === undefined || e < m)) m = e; }
      return m;
    },
    list() { return all.flatMap((s) => s.list()).sort((x, y) => x.createdAt - y.createdAt); },
    listBySource(source) { return shardsOf(source).flatMap((s) => s.listBySource(source)).sort((x, y) => x.createdAt - y.createdAt); },
    get(source, id) { for (const s of shardsOf(source)) { const a = s.get(source, id); if (a) return a; } return undefined; },
    countBySource(source) { return shardsOf(source).reduce((n, s) => n + s.countBySource(source), 0); },
    size() { return all.reduce((n, s) => n + s.size(), 0); },
  };
}

export function createLaService(o: LaServiceOpts): LaService {
  const now = o.now ?? (() => Date.now());
  const listeners = new Set<() => void>();
  const pluginLimiter = createRateLimiter({ perSec: LA_LIMITS.maxUpdatesPerSec });
  const builtinLimiter = createRateLimiter({ perSec: LA_BUILTIN_LIMITS.maxUpdatesPerSec });
  let sink: LaSink | undefined;
  let timer: NodeJS.Timeout | undefined;
  let pushes = 0;
  let lastLatency: number | undefined;
  let maxLatency: number | undefined;
  let pendingT0: number | undefined;
  let disposed = false;

  const arm = (): void => {
    if (timer) { clearTimeout(timer); timer = undefined; }
    if (disposed) return;
    const next = store.nextExpiry();
    if (next === undefined) return;
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(0, next - now()));
    timer = setTimeout(() => { timer = undefined; store.sweep(now()); arm(); }, delay);
    timer.unref();
  };
  const emit = (): void => {
    if (pendingT0 !== undefined) {
      const ms = performance.now() - pendingT0;
      lastLatency = ms;
      if (maxLatency === undefined || ms > maxLatency) maxLatency = ms;
      pendingT0 = undefined;
    }
    arm();
    for (const cb of [...listeners]) { try { cb(); } catch { /* người nghe lỗi không được làm hỏng dịch vụ */ } }
  };
  const store: LaStore = createCompositeStore(emit);

  const sourceName = (source: string): string => {
    if (isBuiltinSource(source)) return BUILTIN_NAMES[source.slice(LA_BUILTIN_PREFIX.length) as LaConnectorId] ?? source;
    return o.registry.get(source)?.name ?? source;
  };
  const idOf = (input: unknown): string | undefined => {
    if (input && typeof input === "object" && !Array.isArray(input)) { const v = (input as Record<string, unknown>)["id"]; if (typeof v === "string" && v.length <= 128) return v; }
    return undefined;
  };

  const push = (source: string, input: unknown, po?: PushOpts): LaResult<{ id: string }> => {
    const t = now();
    const builtin = isBuiltinSource(source);
    let grants: readonly LaPermission[];
    if (builtin) grants = BUILTIN_GRANTS;
    else {
      const rec = o.registry.get(source);
      if (!rec || rec.revokedAt !== undefined) return err({ code: "unauthorized", message: "Plugin không tồn tại hoặc đã bị thu hồi" });
      if (!rec.enabled) return err({ code: "revoked", message: "Plugin đã bị tắt" });
      grants = rec.permissions;
    }
    if (!grants.includes("liveActivity.write")) return err({ code: "forbidden", message: "Plugin không có quyền ghi Live Activity" });
    const lim = (builtin ? builtinLimiter : pluginLimiter).take(source, t);
    if (!lim.ok) return err({ code: "rate_limited", message: "Cập nhật quá nhanh", retryAfterSec: lim.retryAfterSec });
    const id = idOf(input);
    const previous = id !== undefined ? store.get(source, id) : undefined;
    const v = validateActivity(input, { source, now: t, grants, ...(previous ? { previous } : {}) });
    if (!v.ok) return v;
    pendingT0 = po?.t0;
    const r = store.upsert(v.value);
    pendingT0 = undefined;
    if (!r.ok) return r;
    pushes++;
    if (!builtin) o.registry.touch(source);
    return { ok: true, value: { id: v.value.id } };
  };

  const resolve = (activityId: string): LiveActivity | undefined => {
    if (typeof activityId !== "string" || activityId.length > 200) return undefined;
    const key = activityId.startsWith("la:") ? activityId.slice(3) : activityId;
    const all = store.list();
    const exact = all.find((a) => `${a.source}:${a.id}` === key);
    if (exact) return exact;
    // Id trần chỉ dùng được khi DUY NHẤT: hai plugin cùng id (vd mặc định "cli") thì không chọn bừa cái đầu tiên (đóng/bấm nhầm của plugin khác).
    const bare = all.filter((a) => a.id === key);
    return bare.length === 1 ? bare[0] : undefined;
  };

  return {
    store,
    push,
    pushConnector: (connector, input, po) => push(builtinSource(connector), input, po),
    remove(source, id) {
      if (typeof id !== "string") return err({ code: "bad_schema", message: "id không hợp lệ", field: "id" });
      return store.remove(source, id) ? { ok: true, value: null } : err({ code: "not_found", message: "Không có activity này" });
    },
    purgeSource: (s) => store.purgeSource(s),
    dismiss(activityId) {
      const a = resolve(activityId);
      return a ? store.remove(a.source, a.id) : false;
    },
    action(activityId, actionId) {
      const a = resolve(activityId);
      if (!a || typeof actionId !== "string" || !a.actions.some((x) => x.id === actionId)) return { delivered: false };
      if (isBuiltinSource(a.source)) return { delivered: false };
      const rec = o.registry.get(a.source);
      if (!rec || !rec.enabled || rec.revokedAt !== undefined || !rec.permissions.includes("actions.callback")) return { delivered: false };
      return { delivered: sink?.action(rec.id, a.id, actionId, now()) === true };
    },
    views() { return store.list().map((a) => toView(a, sourceName(a.source))); },
    sourceName,
    setSink(s) { sink = s; },
    getSink: () => sink,
    onChange(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    clear() {
      for (const a of store.list()) store.purgeSource(a.source);
      arm();
    },
    timerArmed: () => timer !== undefined,
    stats: () => ({ pushes, ...(lastLatency !== undefined ? { lastLatencyMs: lastLatency } : {}), ...(maxLatency !== undefined ? { maxLatencyMs: maxLatency } : {}) }),
    dispose() { disposed = true; if (timer) { clearTimeout(timer); timer = undefined; } listeners.clear(); },
  };

}

/** Nối hook của registry với dịch vụ: thu hồi/tắt/mất quyền → activity biến mất NGAY và WebSocket bị đóng. */
export function wireRegistry(registry: LaRegistry, service: LaService, onPluginsChanged: () => void): void {
  registry.setHooks({
    onDeactivate(id, why) {
      service.purgeSource(id);
      service.getSink()?.kick(id, why);
    },
    onRotate(id) { service.getSink()?.kick(id, "disabled"); },
    onPermissionsLost(id, lost) {
      // Mất quyền ghi/nút/ưu tiên cao: activity đã lưu mang các đặc tính đó → gỡ ngay (plugin đẩy lại thì được kiểm theo quyền mới).
      if (lost.some((p) => p === "liveActivity.write" || p === "actions.callback" || p === "priority.high")) service.purgeSource(id);
    },
    onChange: onPluginsChanged,
  });
}

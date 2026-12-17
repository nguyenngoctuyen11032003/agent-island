// Cầu mỏng tới `window.island.la` (kênh `la:*`, xem core/m9-types.ts). AN TOÀN khi cầu chưa có: mọi lời gọi trả
// `{ ok: false, code: "no-bridge" }` thay vì ném. Không bao giờ ghi nội dung activity/token vào log; lỗi trả về là MÃ, không phải thông điệp thô.
import type { LaActivityView, LaConnectorView, LaPermission, LaPluginView, LaStatus, PluginManifest } from "../../core/m9-types";
import { LA_PERMISSIONS } from "../../core/m9-types";
import { parseActivities, parseConnectors, parsePlugins, parseStatus } from "./model";

export type BridgeCode = "no-bridge" | "failed" | "invalid";
export type BridgeResult<T> = { ok: true; value: T } | { ok: false; code: BridgeCode; /** Chỉ có khi main kiểm manifest và trả lý do (thông điệp của lõi, không chứa token/nội dung). */ detail?: string };

/** Phần của `window.island.la` mà bridge dùng (IslandNsBridge). */
export interface RawLaBridge {
  invoke(name: string, ...args: unknown[]): Promise<unknown>;
  on(event: string, cb: (data: unknown) => void): () => void;
}
export type GetRaw = () => RawLaBridge | undefined;

export const defaultRaw: GetRaw = () => {
  const w = (globalThis as unknown as { window?: { island?: { la?: Partial<RawLaBridge> } } }).window;
  const b = w?.island?.la;
  return b && typeof b.invoke === "function" && typeof b.on === "function" ? (b as RawLaBridge) : undefined;
};

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export interface TokenReply { plugin?: LaPluginView; token: string }
export interface LaBridge {
  /** Có cầu thật không (để giao diện báo "chưa kết nối" thay vì giả vờ). */
  available(): boolean;
  status(): Promise<BridgeResult<LaStatus>>;
  plugins(): Promise<BridgeResult<LaPluginView[]>>;
  pluginCreate(input: { name: string; permissions: LaPermission[]; networkHosts?: string[] }): Promise<BridgeResult<TokenReply>>;
  manifestPreview(jsonText: string): Promise<BridgeResult<PluginManifest>>;
  pluginImport(jsonText: string): Promise<BridgeResult<TokenReply>>;
  pluginSetPermissions(id: string, permissions: LaPermission[]): Promise<BridgeResult<LaPluginView | null>>;
  pluginSetEnabled(id: string, enabled: boolean): Promise<BridgeResult<LaPluginView | null>>;
  pluginRevoke(id: string): Promise<BridgeResult<null>>;
  pluginRotate(id: string): Promise<BridgeResult<TokenReply>>;
  activities(): Promise<BridgeResult<LaActivityView[]>>;
  action(activityId: string, actionId: string): Promise<BridgeResult<{ delivered: boolean }>>;
  dismiss(activityId: string): Promise<BridgeResult<null>>;
  connectors(): Promise<BridgeResult<LaConnectorView[]>>;
  /** Đăng ký sự kiện main → renderer. Không có cầu → hàm hủy rỗng. */
  onActivities(cb: (list: LaActivityView[]) => void): () => void;
  onPlugins(cb: (list: LaPluginView[]) => void): () => void;
  onConnectors(cb: (list: LaConnectorView[]) => void): () => void;
}

function parseManifest(v: unknown): PluginManifest | null {
  const r = rec(v);
  if (typeof r.name !== "string" || typeof r.author !== "string" || typeof r.version !== "string") return null;
  const perms = (Array.isArray(r.permissions) ? r.permissions : []).filter((p): p is LaPermission => (LA_PERMISSIONS as readonly unknown[]).includes(p));
  const net = (Array.isArray(r.network) ? r.network : []).filter((h): h is string => typeof h === "string").map((h) => h.slice(0, 253)).slice(0, 16);
  return {
    name: r.name.slice(0, 64), version: r.version.slice(0, 32), author: r.author.slice(0, 80), description: typeof r.description === "string" ? r.description.slice(0, 300) : "",
    permissions: LA_PERMISSIONS.filter((p) => perms.includes(p)), ...(typeof r.displayName === "string" ? { displayName: r.displayName.slice(0, 64) } : {}), ...(net.length ? { network: net } : {}),
    ...(typeof r.apiVersion === "number" ? { apiVersion: r.apiVersion } : {}),
  };
}
function parseTokenReply(v: unknown): TokenReply | null {
  const r = rec(v);
  if (typeof r.token !== "string" || !r.token) return null;
  const plugin = parsePlugins([r.plugin])[0];
  return { token: r.token, ...(plugin ? { plugin } : {}) };
}

type Parsed<T> = { v: T } | null;
const wrap = <T>(v: T | null): Parsed<T> => (v === null ? null : { v });
const VOID = (): Parsed<null> => ({ v: null });

export function createLaBridge(getRaw: GetRaw = defaultRaw): LaBridge {
  async function call<T>(name: string, args: unknown[], parse: (v: unknown) => Parsed<T>): Promise<BridgeResult<T>> {
    const raw = getRaw();
    if (!raw) return { ok: false, code: "no-bridge" };
    try {
      const p = parse(await raw.invoke(name, ...args));
      return p === null ? { ok: false, code: "invalid" } : { ok: true, value: p.v };
    } catch {
      // Không lấy thông điệp lỗi của IPC: có thể kèm tham số (token/nội dung).
      return { ok: false, code: "failed" };
    }
  }
  const on = <T>(event: string, parse: (v: unknown) => T, cb: (v: T) => void): (() => void) => {
    const raw = getRaw();
    if (!raw) return () => {};
    try { return raw.on(event, (d) => cb(parse(d))); } catch { return () => {}; }
  };
  const optPlugin = (v: unknown): Parsed<LaPluginView | null> => ({ v: parsePlugins([v])[0] ?? null });
  return {
    available: () => getRaw() !== undefined,
    status: () => call("status", [], (v) => wrap(parseStatus(v))),
    plugins: () => call("plugins", [], (v) => (Array.isArray(v) ? { v: parsePlugins(v) } : null)),
    pluginCreate: (input) => call("pluginCreate", [input], (v) => wrap(parseTokenReply(v))),
    async manifestPreview(jsonText) {
      const raw = getRaw();
      if (!raw) return { ok: false, code: "no-bridge" };
      try {
        const r = rec(await raw.invoke("manifestPreview", jsonText));
        if (r.ok === true) { const m = parseManifest(r.value); return m ? { ok: true, value: m } : { ok: false, code: "invalid" }; }
        const e = rec(r.error);
        return { ok: false, code: "invalid", ...(typeof e.message === "string" ? { detail: e.message.slice(0, 200) } : {}) };
      } catch { return { ok: false, code: "failed" }; }
    },
    pluginImport: (jsonText) => call("pluginImport", [jsonText], (v) => wrap(parseTokenReply(v))),
    pluginSetPermissions: (id, permissions) => call("pluginSetPermissions", [{ id, permissions }], optPlugin),
    pluginSetEnabled: (id, enabled) => call("pluginSetEnabled", [{ id, enabled }], optPlugin),
    pluginRevoke: (id) => call("pluginRevoke", [id], VOID),
    pluginRotate: (id) => call("pluginRotate", [id], (v) => wrap(parseTokenReply(v))),
    activities: () => call("activities", [], (v) => (Array.isArray(v) ? { v: parseActivities(v) } : null)),
    action: (activityId, actionId) => call("action", [{ activityId, actionId }], (v) => ({ v: { delivered: rec(v).delivered === true } })),
    dismiss: (activityId) => call("dismiss", [activityId], VOID),
    connectors: () => call("connectors", [], (v) => (Array.isArray(v) ? { v: parseConnectors(v) } : null)),
    onActivities: (cb) => on("activities", parseActivities, cb),
    onPlugins: (cb) => on("plugins", (v) => parsePlugins(v), cb),
    onConnectors: (cb) => on("connectors", parseConnectors, cb),
  };
}

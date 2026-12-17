import { join } from "node:path";
import { validateManifest } from "../../core/la-manifest";
import { LA_CHANNELS, LA_CONNECTOR_IDS, LA_PERMISSIONS, type LaConnector, type LaConnectorId, type LaPermission, type LaPluginView, type LaResult, type LaSecretStore, type PluginManifest } from "../../core/m9-types";
import type { FeatureContext } from "../ipc-registry";
import type { MainModule } from "../modules/host";
import { createLaRuntime, type LaRuntime, type LaRuntimeDeps } from "../la/runtime";
import { handleIslandUrl, registerProtocol, type IslandUrlDeps, type ProtocolApp, type ProtocolRegistrar } from "../la/protocol";
import { createLaSecretStore, LaSecretError, type LaSecretBox } from "../la/secrets";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import laFragment from "../settings-fragments/la";

/**
 * Feature "la" (M9, Prompt mục 13: Live Activity API và plugin). TIỀN TỐ IPC `la:`, nhóm kênh LA_CHANNELS (core/m9-types.ts).
 * Tham số IPC luôn `unknown`, kiểm chặt (kiểu, độ dài, regex, whitelist). Lỗi người dùng → ném Error (renderer nhận reject);
 * `manifestPreview` trả LaResult. Token plugin chỉ có trong kết quả `pluginCreate`/`pluginImport`/`pluginRotate` (một lần), không bao giờ log.
 *
 * Người tích hợp cắm (TRƯỚC khi gọi register / getLaRuntime lần đầu): `setLaPaths`, `setLaSecretStore`/`setLaSecretBox`, `registerConnectors`,
 * rồi đăng ký `getLaRuntime().module` vào modules/index.ts; protocol: `attachLaProtocol(app, deps)`. Xem NOTES/la-server.md.
 */
export const CHANNELS = LA_CHANNELS;
export { createLaRuntime };
export type { LaRuntime, LaRuntimeDeps };

// ───────────────────────── Cắm từ bên ngoài ─────────────────────────
interface Plug { pluginsFile?: string; secretsFile?: string; secrets?: LaSecretStore; box?: LaSecretBox }
const plug: Plug = {};
let connectorList: LaConnector[] = [];
let runtime: LaRuntime | undefined;
let protocol: ProtocolRegistrar | undefined;
let islandDeps: IslandUrlDeps | undefined;
let logFn: (m: string) => void = () => {};

/** Đường dẫn tệp dữ liệu. Gọi TRƯỚC `getLaRuntime()` lần đầu (sau đó bị bỏ qua). Mặc định: `<DATA_DIR>/la-plugins.json`, `la-secrets.json`. */
export function setLaPaths(p: { pluginsFile?: string; secretsFile?: string }): void {
  if (runtime) { logFn("[la] setLaPaths gọi quá muộn: bỏ qua"); return; }
  if (p.pluginsFile) plug.pluginsFile = p.pluginsFile;
  if (p.secretsFile) plug.secretsFile = p.secretsFile;
}
/** Cắm kho bí mật. Dùng được cả sau khi runtime đã tạo. */
export function setLaSecretStore(store: LaSecretStore): void { plug.secrets = store; runtime?.setSecrets(store); }
/** Tiện: bọc SecretBox (safeStorage) thành kho bí mật ghi vào `secretsFile`. */
export function setLaSecretBox(box: LaSecretBox, file?: string): void {
  plug.box = box;
  setLaSecretStore(createLaSecretStore(box, file ?? plug.secretsFile ?? join(DATA_DIR, "la-secrets.json")));
}
/** Đăng ký danh sách connector (createCiConnector… ). Dùng được cả sau khi runtime đã tạo. */
export function registerConnectors(list: LaConnector[]): void { connectorList = [...list]; runtime?.supervisor.setConnectors(connectorList); }

/** Runtime dùng chung (tạo lười). `modules/index.ts` lấy `getLaRuntime().module`. */
export function getLaRuntime(): LaRuntime {
  if (runtime) return runtime;
  const secretsFile = plug.secretsFile ?? join(DATA_DIR, "la-secrets.json");
  runtime = createLaRuntime({
    pluginsFile: plug.pluginsFile ?? join(DATA_DIR, "la-plugins.json"),
    secretsFile,
    ...(plug.secrets ? { secrets: plug.secrets } : plug.box ? { secretBox: plug.box } : {}),
    connectors: connectorList,
    log: (m) => logFn(`[la] ${m}`),
  });
  return runtime;
}
/** Chỉ cho test: hủy runtime singleton. */
export async function resetLaRuntimeForTests(): Promise<void> {
  const r = runtime;
  runtime = undefined; protocol = undefined; islandDeps = undefined; connectorList = [];
  for (const k of Object.keys(plug) as Array<keyof Plug>) delete plug[k];
  if (r) await r.dispose();
}

/**
 * Nối `island://`: `app` là Electron `app`. `deps` mở tab/hiện activity/hỏi xác nhận tập trung trong island.
 * Trả bộ đăng ký để index.ts gọi `handleArgv(process.argv)` lúc khởi động, `handleArgv(argv)` ở sự kiện `second-instance`, `handleUrl(url)` ở `open-url`.
 */
export function attachLaProtocol(app: ProtocolApp, deps: IslandUrlDeps, opts: { execPath?: string; args?: string[] } = {}): ProtocolRegistrar {
  islandDeps = deps;
  protocol = registerProtocol(app, (url) => { handleIslandUrl(url, deps); }, { ...opts, log: (m) => logFn(`[la] ${m}`) });
  try { protocol.apply(getLaRuntime().settings().protocol); } catch { /* bỏ qua */ }
  return protocol;
}

/**
 * Module `liveactivity` dạng LƯỜI: an toàn để import trong modules/index.ts dù chưa gọi setLaPaths/setLaSecretStore
 * (runtime chỉ được tạo khi module start hoặc feature register).
 */
export const laModule: MainModule = {
  id: "liveactivity",
  requiredPermissions: [],
  start: (c) => getLaRuntime().module.start(c),
  stop: () => (runtime ? runtime.module.stop() : undefined),
};

// ───────────────────────── Kiểm tham số ─────────────────────────
const bad = (what: string): never => { throw new Error(`Tham số không hợp lệ: ${what}`); };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const PLUGIN_ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
const SECRET_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;
const pluginId = (v: unknown): string => (typeof v === "string" && PLUGIN_ID_RE.test(v) ? v : bad("id plugin"));
const perms = (v: unknown): LaPermission[] => {
  if (!Array.isArray(v) || v.length > LA_PERMISSIONS.length) return bad("permissions");
  const out: LaPermission[] = [];
  for (const p of v) { if (typeof p !== "string" || !(LA_PERMISSIONS as readonly string[]).includes(p)) return bad("permissions"); if (!out.includes(p as LaPermission)) out.push(p as LaPermission); }
  return out;
};
const hosts = (v: unknown): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 8) return bad("networkHosts");
  return v.map((h) => (typeof h === "string" && h.length <= 253 ? h : bad("networkHosts")));
};
const fail = (e: { message: string }): never => { throw new Error(e.message); };
const secretKey = (v: unknown): { connector: LaConnectorId; name: string; key: string } => {
  if (!isObj(v)) return bad("secret");
  const c = v["connector"], n = v["name"];
  if (typeof c !== "string" || !(LA_CONNECTOR_IDS as readonly string[]).includes(c)) return bad("connector");
  if (typeof n !== "string" || !SECRET_NAME_RE.test(n)) return bad("name");
  return { connector: c as LaConnectorId, name: n, key: `la.${c}.${n}` };
};

export function register(f: FeatureContext): void {
  logFn = (m) => f.log(m.replace(/^\[la\] /, ""));
  const rt = getLaRuntime();
  const cfg = () => fragmentOf(f.settings(), laFragment);
  const view = (id: string): LaPluginView => rt.registry.view(id, rt.service.store.countBySource(id)) ?? fail({ message: "Không có plugin này" });

  // ── Sự kiện main → renderer ──
  rt.onPluginsChange(() => f.broadcast("la:plugins", rt.pluginViews()));
  rt.service.onChange(() => f.send("la:activities", rt.activityViews()));
  rt.supervisor.onChange(() => f.broadcast("la:connectors", rt.supervisor.views()));

  // ── Cài đặt đổi → áp ──
  f.onSettings((next, prev) => {
    const a = fragmentOf(next, laFragment), b = fragmentOf(prev, laFragment);
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    protocol?.apply(a.protocol);
    void rt.reconfigure(a).catch((e: unknown) => f.log(`lỗi khi áp cài đặt Live Activity: ${(e as Error)?.message ?? String(e)}`));
  });
  protocol?.apply(cfg().protocol);

  f.handle("la:status", () => rt.status());
  f.handle("la:plugins", () => rt.pluginViews());
  f.handle("la:connectors", () => rt.supervisor.views());
  f.handle("la:activities", () => rt.activityViews());

  f.handle("la:pluginCreate", (_e, p) => {
    if (!isObj(p) || typeof p["name"] !== "string" || p["name"].length > 200) return bad("name");
    const r = rt.registry.create({ name: p["name"], permissions: perms(p["permissions"] ?? []), networkHosts: hosts(p["networkHosts"]) });
    if (!r.ok) return fail(r.error);
    return { plugin: view(r.value.record.id), token: r.value.token };
  });

  f.handle("la:manifestPreview", (_e, text): LaResult<PluginManifest> => {
    if (typeof text !== "string") return { ok: false, error: { code: "bad_schema", message: "Manifest phải là chuỗi JSON" } };
    return validateManifest(text);
  });

  /** Nhận chuỗi JSON (quyền nhạy cảm KHÔNG tự bật) hoặc { json, approved } với `approved` = danh sách quyền người dùng đã duyệt. */
  f.handle("la:pluginImport", (_e, p) => {
    let json: unknown = p;
    let approved: LaPermission[] = [];
    if (isObj(p)) { json = p["json"] ?? p["jsonText"]; approved = perms(p["approved"] ?? p["permissions"] ?? []); }
    if (typeof json !== "string") return bad("manifest");
    const m = validateManifest(json);
    if (!m.ok) return fail(m.error);
    const r = rt.registry.importManifest(m.value, approved);
    if (!r.ok) return fail(r.error);
    return { plugin: view(r.value.record.id), token: r.value.token };
  });

  f.handle("la:pluginSetPermissions", (_e, p) => {
    if (!isObj(p)) return bad("params");
    const id = pluginId(p["id"]);
    const r = rt.registry.setPermissions(id, perms(p["permissions"]));
    if (!r.ok) return fail(r.error);
    return view(id);
  });
  f.handle("la:pluginSetEnabled", (_e, p) => {
    if (!isObj(p) || typeof p["enabled"] !== "boolean") return bad("params");
    const id = pluginId(p["id"]);
    const r = rt.registry.setEnabled(id, p["enabled"]);
    if (!r.ok) return fail(r.error);
    return view(id);
  });
  f.handle("la:pluginRevoke", (_e, id) => { const r = rt.registry.revoke(pluginId(id)); if (!r.ok) fail(r.error); });
  f.handle("la:pluginRotate", (_e, id) => { const r = rt.registry.rotate(pluginId(id)); return r.ok ? { token: r.value.token } : fail(r.error); });

  f.handle("la:action", (_e, p) => {
    if (!isObj(p) || typeof p["activityId"] !== "string" || p["activityId"].length > 200 || typeof p["actionId"] !== "string" || p["actionId"].length > 64) return bad("action");
    return rt.service.action(p["activityId"], p["actionId"]);
  });
  f.handle("la:dismiss", (_e, id) => {
    if (typeof id !== "string" || id.length === 0 || id.length > 200) return bad("activityId");
    rt.service.dismiss(id);
  });

  f.handle("la:setSecret", (_e, p) => {
    const k = secretKey(p);
    const v = (p as Record<string, unknown>)["value"];
    if (typeof v !== "string" || v.length === 0 || v.length > 4096) return bad("value");
    try { rt.secrets.set(k.key, v); } catch (e) { return fail(e instanceof LaSecretError ? e : { message: "Không lưu được bí mật" }); }
    void rt.supervisor.retry(k.connector);
  });
  f.handle("la:hasSecret", (_e, p) => rt.secrets.get(secretKey(p).key) !== undefined);
  f.handle("la:clearSecret", (_e, p) => { const k = secretKey(p); try { rt.secrets.delete(k.key); } catch { fail({ message: "Không xóa được bí mật" }); } });
}

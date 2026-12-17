/**
 * Lắp ráp runtime Live Activity: registry + dịch vụ + supervisor + module + kho bí mật. Không import electron.
 * Người tích hợp dùng qua `features/la.ts` (`getLaRuntime()`); test dựng thẳng bằng `createLaRuntime(deps)`.
 */
import { randomBytes } from "node:crypto";
import type { LaActivityView, LaConnector, LaPluginView, LaSecretStore, LaSettings, LaStatus } from "../../core/m9-types";
import { createLaModule, type LaModule } from "./module";
import { createLaRegistry, type LaRegistry } from "./registry";
import { createLaSecretStore, type LaSecretBox, unavailableSecretStore } from "./secrets";
import { createLaServer, type LaServerDeps } from "./server";
import { createLaService, wireRegistry, type LaService } from "./service";
import { createSupervisor, type LaSupervisor } from "./supervisor";

export interface LaRuntimeDeps {
  pluginsFile?: string;
  secretsFile?: string;
  /** Mã hóa thật (safeStorage). Vắng → kho bí mật "không khả dụng" (không lưu được). */
  secretBox?: LaSecretBox;
  /** Hoặc đưa thẳng một LaSecretStore. */
  secrets?: LaSecretStore;
  fetch?: typeof fetch;
  WebSocket?: typeof WebSocket;
  now?: () => number;
  rand?: (n: number) => Uint8Array;
  log?: (msg: string) => void;
  connectors?: readonly LaConnector[];
  /** Ghi đè tham số máy chủ (test: timeout ngắn, giới hạn nhỏ). */
  serverOverrides?: Partial<Omit<LaServerDeps, "port" | "registry" | "service" | "secrets" | "findWebhook">>;
}
export interface LaRuntime {
  module: LaModule;
  supervisor: LaSupervisor;
  service: LaService;
  registry: LaRegistry;
  /** Kho bí mật hiện tại (có thể đổi bằng setSecrets). */
  secrets: LaSecretStore;
  setSecrets(s: LaSecretStore): void;
  status(): LaStatus;
  pluginViews(): LaPluginView[];
  activityViews(): LaActivityView[];
  /** Áp cài đặt (gọi khi cài đặt đổi). Không có tác dụng nếu module chưa start. */
  reconfigure(cfg: LaSettings): Promise<void>;
  settings(): LaSettings;
  onPluginsChange(cb: () => void): () => void;
  /** Gọi từ test/tắt app: dọn timer, ghi lastSeenAt còn đệm. */
  dispose(): Promise<void>;
}

export function createLaRuntime(d: LaRuntimeDeps = {}): LaRuntime {
  const log = d.log ?? (() => {});
  const now = d.now ?? (() => Date.now());
  const rand = d.rand ?? ((n: number) => randomBytes(n));
  const registry = createLaRegistry({ ...(d.pluginsFile ? { file: d.pluginsFile } : {}), now, rand, log });
  const service = createLaService({ registry, now, log });
  let secretsImpl: LaSecretStore = d.secrets ?? (d.secretBox ? createLaSecretStore(d.secretBox, d.secretsFile) : d.secretsFile ? createLaSecretStore({ available: () => false, encrypt: () => "", decrypt: () => "" }, d.secretsFile) : unavailableSecretStore);
  const secrets: LaSecretStore = {
    available: () => secretsImpl.available(),
    get: (k) => secretsImpl.get(k),
    set: (k, v) => secretsImpl.set(k, v),
    delete: (k) => secretsImpl.delete(k),
  };
  const plugListeners = new Set<() => void>();
  const notifyPlugins = (): void => { for (const cb of [...plugListeners]) { try { cb(); } catch { /* bỏ qua */ } } };
  wireRegistry(registry, service, notifyPlugins);
  service.onChange(notifyPlugins);

  const supervisor = createSupervisor({
    service, secrets, now, log,
    fetch: d.fetch ?? ((...a) => fetch(...a)),
    ...(d.WebSocket ? { WebSocket: d.WebSocket } : typeof WebSocket !== "undefined" ? { WebSocket } : {}),
  });
  if (d.connectors) supervisor.setConnectors(d.connectors);

  const module: LaModule = createLaModule({
    service, supervisor, log,
    createServer: (port) => createLaServer({
      port, registry, service, secrets, now, log,
      findWebhook: (p) => supervisor.findWebhook(p),
      ...(d.serverOverrides ?? {}),
    }),
  });

  return {
    module, supervisor, service, registry, secrets,
    setSecrets(s) { secretsImpl = s; },
    status() {
      const st = module.serverStatus();
      return {
        enabled: module.config().enabled,
        listening: st.listening,
        ...(st.port !== undefined ? { port: st.port } : {}),
        ...(st.error !== undefined ? { error: st.error } : {}),
        activityCount: service.store.size(),
        pluginCount: registry.list().filter((r) => r.revokedAt === undefined).length,
        protocol: module.config().protocol,
      };
    },
    pluginViews: () => registry.views((id) => service.store.countBySource(id)),
    activityViews: () => service.views(),
    reconfigure(cfg) { return module.reconfigure(cfg); },
    settings: () => module.config(),
    onPluginsChange(cb) { plugListeners.add(cb); return () => { plugListeners.delete(cb); }; },
    async dispose() { await module.stop(); registry.flush(); service.dispose(); },
  };
}

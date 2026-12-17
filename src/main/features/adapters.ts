import type { FeatureContext } from "../ipc-registry";
import { hub } from "../app/agents-hub";

/** Feature "adapters" (M6, 10.3): trạng thái, cài/gỡ hook từng agent. Kênh: status · install(id) · uninstall(id) · refresh. */
export function register(f: FeatureContext): void {
  const none = Promise.resolve([] as unknown[]);
  f.handle("adapters:status", () => hub.adapters?.status() ?? none);
  f.handle("adapters:refresh", () => hub.adapters?.refresh() ?? none);
  f.handle("adapters:install", (_e, id: unknown) => hub.adapters?.install(id) ?? { ok: false, error: "unsupported" });
  f.handle("adapters:uninstall", (_e, id: unknown) => hub.adapters?.uninstall(id) ?? { ok: false, error: "unsupported" });
}

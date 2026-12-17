import type { FeatureContext } from "../ipc-registry";
import { hub } from "../app/agents-hub";

/**
 * Feature "remote" (M6, 10.4): môi trường WSL2/SSH/container. Kênh: list · status · create({kind,label}) · revoke(id) · script({envId?,kind?,label?}).
 * KHÔNG ghi log kết quả của create/script (chứa token hiện một lần).
 */
export function register(f: FeatureContext): void {
  f.handle("remote:list", () => hub.remote?.list() ?? []);
  f.handle("remote:status", () => hub.remote?.status() ?? null);
  f.handle("remote:create", (_e, a: unknown) => {
    const r = hub.remote?.create((a && typeof a === "object" ? a : {}) as { kind: unknown; label?: unknown });
    void hub.remote?.sync();
    return r ?? { ok: false, error: "unavailable" };
  });
  f.handle("remote:revoke", (_e, id: unknown) => {
    const r = hub.remote?.revoke(id) ?? false;
    void hub.remote?.sync();
    return r;
  });
  f.handle("remote:script", (_e, a: unknown) => hub.remote?.setupScript((a && typeof a === "object" ? a : {}) as { envId?: unknown; kind?: unknown; label?: unknown }) ?? { ok: false, error: "unavailable" });
}

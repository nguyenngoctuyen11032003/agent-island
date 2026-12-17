import { app } from "electron";
import { PAIR_CHANNELS } from "../../core/m7-types";
import { createPairingCore, PairingError } from "../../core/pairing";
import { broker, ctx, modOn } from "../app/context";
import { applySettings } from "../app/settings-apply";
import type { FeatureContext } from "../ipc-registry";
import { DATA_DIR } from "../paths";
import { createPairController, pairHandlers, type PairController } from "../phone/controller";
import { createFilePairingStore, systemRandomBytes } from "../phone/store";
import { fileSecretFiles } from "../phone/tls";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import pairing from "../settings-fragments/pairing";

/**
 * Feature "pair" (M7, 14.3): ghép đôi điện thoại qua HTTPS tự ký. Thay `PhoneLink` (HTTP, token trong URL) của M6.
 * Kênh `pair:*` = PAIR_CHANNELS. Máy chủ chỉ nghe khi: bật + có TLS + giao diện người dùng đã chọn + (có thiết bị hoặc đang ghép).
 * Điện thoại chỉ thấy yêu cầu quyền khi "Allow/Deny trên island" đang bật (cùng điều kiện cũ).
 */
let controller: PairController | null = null;
export const pairController = () => controller;

export function register(f: FeatureContext): void {
  const settings = () => fragmentOf(f.settings(), pairing);
  const core = createPairingCore({
    store: createFilePairingStore({ dir: DATA_DIR }),
    randomBytes: systemRandomBytes,
    logKeepDays: () => settings().logKeepDays,
  });
  const permsOn = () => ctx.settings.approveFromIsland && modOn("agents");
  const ctrl = createPairController({
    core,
    perms: {
      list: () => (permsOn() ? broker.list() : []),
      decide: (id, d, o) => (permsOn() ? broker.decide(id, d, o) : false),
    },
    settings,
    saveSettings: (patch) => { void applySettings({ ...ctx.settings, features: mergeFeatures(ctx.settings.features, { pairing: patch }) }); },
    files: fileSecretFiles(DATA_DIR),
    onChange: () => f.broadcast("pair:status", ctrl.status()),
  });
  controller = ctrl;

  const h = pairHandlers(ctrl);
  for (const ch of PAIR_CHANNELS) f.handle(`pair:${ch}`, (_e, ...args) => {
    const a = args[0];
    switch (ch) {
      case "start": {
        if (!core.canPair()) return { ok: false, reason: "device-limit", status: ctrl.status() };
        return Promise.resolve(h.start()).then(
          (r) => { const x = r as { ok: boolean; status: unknown; reason?: string }; return x.ok ? x.status : { ok: false, reason: x.reason, status: x.status }; },
          (e) => ({ ok: false, reason: e instanceof PairingError ? e.code : "error", status: ctrl.status() }),
        );
      }
      // Client gọi rename(id, name) (hai đối số); chấp nhận cả { id, name }.
      case "rename": return h.rename(typeof a === "string" ? { id: a, name: args[1] } : a);
      case "setIface": return Promise.resolve(h.setIface(a)).then((r) => (r as { ok: boolean }).ok);
      default: return h[ch](a);
    }
  });

  f.onSettings((next, prev) => { if (fragmentOf(next, pairing) !== fragmentOf(prev, pairing)) void ctrl.refresh(); });
  app.on("before-quit", () => { void ctrl.dispose(); });
  void ctrl.refresh();
}

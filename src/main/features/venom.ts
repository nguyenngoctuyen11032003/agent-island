import { app, BrowserWindow, powerMonitor, screen } from "electron";
import { join } from "node:path";
import { parseVenomReport } from "../../core/venom-scene";
import type { FeatureContext } from "../ipc-registry";
import { fragmentOf } from "../settings-fragments";
import uiFragment from "../settings-fragments/ui";
import { ctx as appCtx } from "../app/context";
import { rendererUrl } from "../app/windows";
import { createVenomController } from "../venom/controller";
import { createVenomWindow } from "../venom/overlay-window";

/**
 * Feature "venom" — sợi nhớt vươn theo con trỏ quanh đảo thu nhỏ và bóng trợ lý. Kênh:
 *  - venom:body(VenomReport | null)  → { ok }  đảo báo hình thân, màu, điều kiện
 *  - sự kiện venom:ask                        main hỏi đảo gửi lại báo cáo
 * MẶC ĐỊNH TẮT (settings.features.ui.venom). Tắt = không cửa sổ, không hẹn giờ.
 */
export function register(ctx: FeatureContext): void {
  const island = (): BrowserWindow | null => (appCtx.island && !appCtx.island.isDestroyed() ? appCtx.island : null);
  const preload = join(__dirname, "../preload.js");
  const enabled = () => fragmentOf(ctx.settings(), uiFragment).venom;
  let locked = false;
  const controller = createVenomController({
    open: () => createVenomWindow({ url: rendererUrl("venom-overlay.html"), preload, below: island, stack: "below" }),
    cursor: () => screen.getCursorScreenPoint(),
    island: () => { const w = island(); return w?.isVisible() ? w.getContentBounds() : null; },
    display: (r) => screen.getDisplayMatching(r).bounds,
    locked: () => locked,
    keepShown: true, // cửa sổ trống gần như không tốn CPU, và không phải lo nháy khi hiện
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
  });

  ctx.handle("venom:body", (_e, raw: unknown) => {
    if (raw === null) { controller.report(null); return { ok: true } as const; }
    const r = parseVenomReport(raw);
    if (!r) return { ok: false, error: "bad-args" } as const;
    controller.report(r);
    return { ok: true } as const;
  });

  const setLocked = (v: boolean) => () => { locked = v; controller.refresh(); };
  const power = powerMonitor as unknown as { on(e: string, f: () => void): void };
  for (const ev of ["lock-screen", "suspend"]) power.on(ev, setLocked(true));
  for (const ev of ["unlock-screen", "resume"]) power.on(ev, setLocked(false));

  const w = island();
  if (w) for (const ev of ["show", "hide", "move", "resize"]) w.on(ev as "show", () => controller.refresh());

  const apply = () => {
    const on = enabled();
    controller.setEnabled(on);
    if (on) ctx.send("venom:ask");
  };
  ctx.onSettings((next, prev) => { if (fragmentOf(next, uiFragment).venom !== fragmentOf(prev, uiFragment).venom) apply(); });
  apply();
  app.once("before-quit", () => controller.dispose());
}

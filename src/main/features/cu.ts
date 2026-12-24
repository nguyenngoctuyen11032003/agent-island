import { app, BrowserWindow } from "electron";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { FeatureContext } from "../ipc-registry";
import { fragmentOf } from "../settings-fragments";
import cuFragment from "../settings-fragments/cu";
import workFragment from "../settings-fragments/work";
import { computerBudgetLimits } from "../../core/cu";
import { ctx as appCtx } from "../app/context";
import { rendererUrl } from "../app/windows";
import { createAuditStore } from "../cu/audit-store";
import { notifyCuState, setCuService } from "../cu";
import { openRealHelper, protectWindows, realHotkeys, realMakeExecutor, realOnPower, releaseLeftHeld } from "../cu/native";
import { createOverlayPort } from "../cu/overlay";
import { createPointerWindowPort } from "../cu/pointer-window";
import { createCuService, type CuService } from "../cu/service";
import { startCuServer } from "../cu/server";

/**
 * Feature "cu" — Điều khiển máy an toàn (gói H-cu). Kênh:
 *  - cu:status                       → CuStatusView (có phiên/thẻ chờ/lý do dừng gần nhất)
 *  - cu:session-start({level?,minutes?}) → CuStartResult; CHỈ do người dùng bấm (nút ở Cài đặt/overlay). Đơn trực tiếp của họ mở phiên qua startForUser (cu/index.ts), không qua IPC.
 *  - cu:session-stop                 → CuStatusView
 *  - cu:session-extend({minutes})    → CuStatusView (gia hạn do người dùng)
 *  - cu:approve({id,decision})       → boolean (thẻ duyệt hành động / tiếp tục / đề xuất; hết giờ = từ chối)
 *  - cu:voice-hint({id,on})          → boolean (chỉ hiện/ẩn dòng "nói đồng ý hoặc thôi" trên đúng thẻ đang chờ)
 *  - cu:audit-list({limit?}) / cu:audit-clear
 *  - sự kiện cu:state                → CuStatusView
 * Tính năng MẶC ĐỊNH TẮT (settings.features.cu.enabled). Hành động của trợ lý đi vào qua máy chủ HTTP cục bộ của phiên (cu/server.ts), KHÔNG qua IPC.
 */
export function register(ctx: FeatureContext): void {
  const audit = createAuditStore(undefined, (m) => ctx.log(m));
  const cfg = () => fragmentOf(ctx.settings(), cuFragment);
  /** Thời gian chờ duyệt cấu hình chung của chế độ làm việc (dùng cho thẻ đề xuất phiên). */
  const settingsWithApproval = () => ({ ...cfg(), approvalSec: fragmentOf(ctx.settings(), workFragment).approvalSec });
  const lang = () => (ctx.settings().language === "en" ? "en" : "vi") as "vi" | "en";
  const ui = () => (ctx.settings().features as { ui?: { textScale?: unknown; scheme?: unknown } } | undefined)?.ui;
  const textScale = () => { const t = ui()?.textScale; return typeof t === "number" ? t / 100 : 1; };
  const preload = join(__dirname, "../preload.js");
  const overlay = createOverlayPort({ url: rendererUrl("cu-overlay.html"), preload, textScale });
  const pointer = createPointerWindowPort({
    url: rendererUrl("cu-pointer.html"), preload, enabled: () => cfg().showPointer,
    look: () => { const s = ui()?.scheme; return { lang: lang(), scheme: s === "dark" || s === "light" ? s : "system", motion: ctx.settings().motion, textScale: textScale() }; },
  });
  const restore = (w: BrowserWindow): boolean => w === appCtx.island && ctx.settings().hideFromCapture === true;
  const protect = (on: boolean): number => protectWindows(on, restore);
  const settle = () => new Promise<void>((r) => setTimeout(r, 90));

  let svc: CuService;
  svc = createCuService({
    platform: process.platform,
    settings: settingsWithApproval,
    // Trần báo cho model còn bao nhiêu: khớp trần chế độ máy tính của chế độ làm việc (MAX(cấu hình, 200/150)).
    budget: () => { const w = fragmentOf(ctx.settings(), workFragment); return computerBudgetLimits(w.maxSteps, w.maxScreenshots); },
    lang,
    now: Date.now,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    newId: () => randomBytes(6).toString("hex"),
    setTimeout, clearTimeout, setInterval, clearInterval,
    openHelper: openRealHelper,
    releaseLeftHeld,
    makeExecutor: (h, alive, avoid) => realMakeExecutor(h, alive, avoid, async () => { if (protect(true) > 0) await settle(); }),
    startServer: (handle, info) => startCuServer({ handle, info, log: (m) => ctx.log(m) }),
    registerHotkey: realHotkeys.registerHotkey,
    unregisterHotkey: realHotkeys.unregisterHotkey,
    overlay,
    pointer,
    audit: (r) => audit.append(r),
    onPower: realOnPower,
    protect,
    emit: (s) => { notifyCuState(s); ctx.broadcast("cu:state", s); },
    log: (m) => ctx.log(m),
  });
  setCuService(svc);

  ctx.handle("cu:status", () => svc.status());
  ctx.handle("cu:session-start", async (_e, o) => {
    svc.absorbUserInput();
    const arg = o && typeof o === "object" && !Array.isArray(o) ? (o as { level?: unknown; minutes?: unknown }) : {};
    return svc.start({ level: arg.level, minutes: arg.minutes });
  });
  ctx.handle("cu:session-stop", () => svc.stop("user"));
  ctx.handle("cu:session-extend", (_e, o) => { svc.absorbUserInput(); return svc.extend(o && typeof o === "object" ? (o as { minutes?: unknown }).minutes : undefined); });
  ctx.handle("cu:approve", (_e, o) => {
    const a = o && typeof o === "object" ? (o as { id?: unknown; decision?: unknown }) : {};
    return svc.approve(a.id, a.decision);
  });
  ctx.handle("cu:voice-hint", (_e, o) => {
    const a = o && typeof o === "object" ? (o as { id?: unknown; on?: unknown }) : {};
    return svc.voiceHint(a.id, a.on);
  });
  ctx.handle("cu:audit-list", (_e, o) => {
    const n = o && typeof o === "object" ? (o as { limit?: unknown }).limit : undefined;
    return audit.list(typeof n === "number" && Number.isFinite(n) ? Math.min(500, Math.max(1, Math.floor(n))) : 100);
  });
  ctx.handle("cu:audit-clear", () => { audit.clear(); return true; });

  // Tắt tính năng / đổi cài đặt giữa phiên: tắt → dừng ngay; còn lại → làm mới giao diện.
  ctx.onSettings((next, prev) => {
    const a = fragmentOf(next, cuFragment), b = fragmentOf(prev, cuFragment);
    if (a.enabled !== b.enabled && !a.enabled) svc.stop("disabled");
    if (a.showPointer !== b.showPointer) pointer.refresh();
    if (a !== b) ctx.broadcast("cu:state", svc.status());
  });
  app.once("before-quit", () => { svc.dispose(); setCuService(null); });
}

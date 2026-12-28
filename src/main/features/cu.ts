import { app, BrowserWindow, screen } from "electron";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { FeatureContext } from "../ipc-registry";
import { fragmentOf } from "../settings-fragments";
import cuFragment from "../settings-fragments/cu";
import workFragment from "../settings-fragments/work";
import { computerBudgetLimits, physicalToDip } from "../../core/cu";
import { ctx as appCtx } from "../app/context";
import { onStoppedAll, registerStopper, stopEverything } from "../app/stop-all";
import { rendererUrl } from "../app/windows";
import { createAuditStore } from "../cu/audit-store";
import { notifyCuState, setCuService } from "../cu";
import { controlView, onControlChange } from "../cu/control";
import { displayMaps } from "../cu/display-maps";
import { openRealHelper, protectWindows, realHotkeys, realMakeExecutor, realOnPower, releaseLeftHeld } from "../cu/native";
import { createPointerWindowPort } from "../cu/pointer-window";
import { createCuService, type CuService } from "../cu/service";
import { startCuServer } from "../cu/server";
import { createShield } from "../cu/shield";
import { dropKeyboard, islandHitBounds, islandUnderPointer, shieldIsland } from "../window";

/**
 * Feature "cu" — Điều khiển máy an toàn (gói H-cu). Kênh:
 *  - cu:status                       → CuStatusView (phiên, thẻ duyệt đang chờ, lý do dừng gần nhất)
 *  - cu:session-start({level?})      → CuStartResult; CHỈ do người dùng bấm (Cài đặt). Đơn trực tiếp của họ mở phiên qua startForUser (cu/index.ts), không qua IPC.
 *  - cu:session-stop                 → CuStatusView (chỉ phiên điều khiển máy)
 *  - cu:stop-all                     → CuStatusView; DỪNG HẾT: phiên (nhả chuột/phím), việc của trợ lý và hàng đợi, câu trả lời chat (bong bóng chat)
 *  - cu:approve({id,decision})       → boolean (thẻ duyệt việc rủi ro cao; hết giờ = từ chối)
 *  - cu:voice-hint({id,on})          → boolean (chỉ hiện/ẩn dòng "nói đồng ý hoặc thôi" trên đúng thẻ đang chờ)
 *  - cu:control-status               → CuControlView {phase: idle|working|paused}
 *  - cu:audit-list({limit?}) / cu:audit-clear
 *  - sự kiện cu:state (CuStatusView), cu:control (CuControlView), cu:stopped-all ({at}: ngắt đọc to và mic)
 * Tính năng MẶC ĐỊNH TẮT (settings.features.cu.enabled). Hành động của trợ lý đi vào qua máy chủ HTTP cục bộ của phiên (cu/server.ts), KHÔNG qua IPC.
 */
export function register(ctx: FeatureContext): void {
  const audit = createAuditStore(undefined, (m) => ctx.log(m));
  const cfg = () => fragmentOf(ctx.settings(), cuFragment);
  const lang = () => (ctx.settings().language === "en" ? "en" : "vi") as "vi" | "en";
  const ui = () => (ctx.settings().features as { ui?: { textScale?: unknown; scheme?: unknown } } | undefined)?.ui;
  const textScale = () => { const t = ui()?.textScale; return typeof t === "number" ? t / 100 : 1; };
  const preload = join(__dirname, "../preload.js");
  const pointer = createPointerWindowPort({
    url: rendererUrl("cu-pointer.html"), preload, enabled: () => cfg().showPointer,
    look: () => { const s = ui()?.scheme; return { lang: lang(), scheme: s === "dark" || s === "light" ? s : "system", motion: ctx.settings().motion, textScale: textScale() }; },
  });
  const island = (): BrowserWindow | null => (appCtx.island && !appCtx.island.isDestroyed() ? appCtx.island : null);
  const shield = createShield({
    bounds: () => { const w = island(); return w?.isVisible() ? islandHitBounds(w) : null; },
    toDip: (p) => physicalToDip(p, displayMaps()),
    cursor: () => screen.getCursorScreenPoint(),
    set: (on) => { const w = island(); if (w) shieldIsland(w, on); },
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
  });
  const restore = (w: BrowserWindow): boolean => w === appCtx.island && ctx.settings().hideFromCapture === true;
  const protect = (on: boolean): number => protectWindows(on, restore);
  const settle = () => new Promise<void>((r) => setTimeout(r, 90));

  let svc: CuService;
  svc = createCuService({
    platform: process.platform,
    settings: cfg,
    // Trần báo cho model còn bao nhiêu: khớp trần chế độ máy tính của chế độ làm việc (MAX(cấu hình, 200/150)).
    budget: () => { const w = fragmentOf(ctx.settings(), workFragment); return computerBudgetLimits(w.maxSteps, w.maxScreenshots); },
    lang,
    now: Date.now,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    newId: () => randomBytes(6).toString("hex"),
    setTimeout, clearTimeout, setInterval, clearInterval,
    openHelper: openRealHelper,
    releaseLeftHeld,
    makeExecutor: (h, alive, avoid, sent, yields) => realMakeExecutor(h, alive, avoid, async () => { if (protect(true) > 0) await settle(); }, sent, yields),
    startServer: (handle, info) => startCuServer({ handle, info, log: (m) => ctx.log(m) }),
    registerHotkey: realHotkeys.registerHotkey,
    unregisterHotkey: realHotkeys.unregisterHotkey,
    pointer,
    shield,
    pointerOnBubble: () => { const w = island(); return !!w && islandUnderPointer(w, screen.getCursorScreenPoint()); },
    dropKeyboard: () => { const w = island(); if (w) dropKeyboard(w); },
    onUserStop: stopEverything,
    controlling: () => controlView().phase !== "idle",
    audit: (r) => audit.append(r),
    onPower: realOnPower,
    protect,
    emit: (s) => { notifyCuState(s); ctx.broadcast("cu:state", s); },
    log: (m) => ctx.log(m),
  });
  setCuService(svc);
  registerStopper("cu", () => { svc.stop("user"); });
  const offStopped = onStoppedAll(() => ctx.broadcast("cu:stopped-all", { at: Date.now() }));
  const offControl = onControlChange((v) => {
    if (v.phase === "working") { const w = island(); if (w) { dropKeyboard(w); if (!w.isVisible()) w.showInactive(); } }
    ctx.broadcast("cu:control", v);
  });

  ctx.handle("cu:status", () => svc.status());
  ctx.handle("cu:control-status", () => controlView());
  ctx.handle("cu:session-start", async (_e, o) => {
    svc.absorbUserInput();
    const arg = o && typeof o === "object" && !Array.isArray(o) ? (o as { level?: unknown }) : {};
    return svc.start({ level: arg.level });
  });
  ctx.handle("cu:session-stop", () => svc.stop("user"));
  ctx.handle("cu:stop-all", () => { stopEverything(); return svc.status(); });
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
    else if (a !== b) svc.reconfigure();
    if (a.showPointer !== b.showPointer) pointer.refresh();
    if (a !== b) ctx.broadcast("cu:state", svc.status());
  });
  app.once("before-quit", () => { svc.dispose(); setCuService(null); offStopped(); offControl(); });
}

import { app, powerMonitor, screen, systemPreferences } from "electron";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FeatureContext } from "../ipc-registry";
import { rendererUrl } from "../app/windows";
import { controlView, onControlChange } from "../cu/control";
import { createFullscreenWatch } from "../modules/fullscreen-watch";
import { runPs, writeScript } from "../modules/ps";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import symbiFragment from "../settings-fragments/symbi";
import { createSymbiController } from "../symbi/controller";
import { ensureCursors } from "../symbi/cursor-store";
import { createSymbiInput } from "../symbi/input";
import { RESTORE_SCRIPT } from "../symbi/input-script";
import { createSymbiWindow } from "../symbi/window";

/**
 * Feature "symbi": thú cưng theo chuột (Venom / mèo đen / chó con) và bộ con trỏ mực. MẶC ĐỊNH TẮT; tắt = không cửa sổ, không hẹn giờ,
 * không tiến trình nền. Lớp phủ nhận symbi:look, symbi:frame và gọi symbi:beat() sau mỗi khung để giữ đúng nhịp màn hình.
 */
export function register(ctx: FeatureContext): void {
  const settings = () => fragmentOf(ctx.settings(), symbiFragment);
  /** có tệp này = đang đổi con trỏ; còn sót lúc khởi động nghĩa là lần trước chết giữa chừng */
  const marker = join(DATA_DIR, "symbi-cursor.on");
  let locked = false, asleep = false, fullscreen = false;

  const controller = createSymbiController({
    open: (size) => createSymbiWindow({ url: rendererUrl("symbi-overlay.html"), preload: join(__dirname, "../preload.js"), size }),
    cursor: () => screen.getCursorScreenPoint(),
    display: (p) => screen.getDisplayNearestPoint(p).bounds,
    blocked: () => locked || asleep || (fullscreen && settings().hideFullscreen) || controlView().phase !== "idle",
    calm: () => { const m = ctx.settings().motion; return m === "reduced" || (m === "system" && systemPreferences.getAnimationSettings().prefersReducedMotion); },
    lang: () => (ctx.settings().language === "en" ? "en" : "vi"),
    now: () => performance.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
  });
  const restore = (): void => { void runPs(writeScript("symbi-restore.ps1", RESTORE_SCRIPT)).then(() => { if (!settings().cursor) rmSync(marker, { force: true }); }).catch(() => { /* lần khởi động sau thử lại */ }); };
  const input = createSymbiInput({
    restore,
    log: (m) => ctx.log(m),
    onSignal: (s) => {
      if (s.kind !== "cursors") { controller.signal(s); return; }
      try { if (s.on) writeFileSync(marker, ""); else rmSync(marker, { force: true }); } catch { /* không ghi được: chỉ mất phần tự khôi phục */ }
    },
  });
  // toàn màn hình: dùng chung một tiến trình dò cửa sổ trước mặt với các tính năng khác
  const fs = createFullscreenWatch({
    config: () => ({ enabled: true, exceptions: [], includeMedia: true }),
    islandMonitor: () => { const r = screen.dipToScreenRect(null, screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds); return { x: r.x, y: r.y, w: r.width, h: r.height }; },
    onChange: (v) => { fullscreen = v; controller.refresh(); },
    log: (m) => ctx.log(m),
  });

  ctx.handle("symbi:beat", () => { controller.beat(); });

  let drawing = 0;
  const applyCursors = async (): Promise<void> => {
    const s = settings(), turn = ++drawing;
    if (!s.cursor || process.platform !== "win32") { input.cursors(null); return; }
    const size = Math.min(128, Math.max(32, Math.round((32 * screen.getPrimaryDisplay().scaleFactor) / 8) * 8));
    try { const dir = await ensureCursors(DATA_DIR, size, s.energy, () => turn !== drawing); if (dir && turn === drawing) input.cursors({ dir, size }); } catch (e) { ctx.log(`symbi: không tạo được bộ con trỏ (${(e as Error).message})`); }
  };
  const apply = (): void => {
    const s = settings();
    controller.apply(s);
    input.watch(s.pet);
    if (s.pet && s.hideFullscreen) fs.start(); else fs.stop();
    void applyCursors();
  };

  // hai cờ riêng: máy thức dậy vẫn có thể đang ở màn hình khóa
  const back = (): void => { controller.refresh(); setTimeout(() => { void applyCursors().then(() => input.reapply()); }, 1500); };
  const power = powerMonitor as unknown as { on(e: string, f: () => void): void };
  power.on("lock-screen", () => { locked = true; controller.refresh(); });
  power.on("suspend", () => { asleep = true; controller.refresh(); });
  power.on("unlock-screen", () => { locked = false; back(); });
  power.on("resume", () => { asleep = false; back(); });
  screen.on("display-metrics-changed", () => { void applyCursors().then(() => input.reapply()); });
  onControlChange(() => controller.refresh());
  ctx.onSettings((next, prev) => { if (fragmentOf(next, symbiFragment) !== fragmentOf(prev, symbiFragment) && JSON.stringify(fragmentOf(next, symbiFragment)) !== JSON.stringify(fragmentOf(prev, symbiFragment))) apply(); else if (next.motion !== prev.motion || next.language !== prev.language) controller.refresh(); });

  if (existsSync(marker) && !settings().cursor && process.platform === "win32") restore();
  apply();
  // tệp đánh dấu để nguyên: tiến trình phụ trả con trỏ sau khi app đã đóng, không kịp báo lại
  app.once("before-quit", () => { controller.dispose(); fs.stop(); input.dispose(); });
}

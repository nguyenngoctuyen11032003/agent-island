import { app, powerMonitor, screen, systemPreferences } from "electron";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FeatureContext } from "../ipc-registry";
import { rendererUrl } from "../app/windows";
import { controlView, onControlChange } from "../cu/control";
import { createFullscreenWatch } from "../modules/fullscreen-watch";
import { spawnLoose, writeScript } from "../modules/ps";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import symbiFragment from "../settings-fragments/symbi";
import { createSymbiController } from "../symbi/controller";
import { createSymbiInput } from "../symbi/input";
import { RESTORE_SCRIPT } from "../symbi/input-script";
import { createSymbiWindow } from "../symbi/window";

/**
 * Feature "symbi": thú cưng theo chuột (Venom / mèo đen / chó con), có thể giấu con trỏ Windows. MẶC ĐỊNH TẮT; tắt = không cửa sổ, không hẹn giờ,
 * không tiến trình nền. Lớp phủ nhận symbi:look, symbi:frame và gọi symbi:beat() sau mỗi khung để giữ đúng nhịp màn hình.
 */
export function register(ctx: FeatureContext): void {
  const settings = () => fragmentOf(ctx.settings(), symbiFragment);
  /** có tệp này = đang giấu con trỏ; còn sót lúc khởi động nghĩa là lần trước chết giữa chừng */
  const marker = join(DATA_DIR, "symbi-cursor.on");
  let locked = false, asleep = false, fullscreen = false, hiding = false;
  /** ô con trỏ theo tỉ lệ màn hình chính */
  const dotSize = () => Math.min(128, Math.max(32, Math.round((32 * screen.getPrimaryDisplay().scaleFactor) / 8) * 8));

  const controller = createSymbiController({
    open: (size) => createSymbiWindow({ url: rendererUrl("symbi-overlay.html"), preload: join(__dirname, "../preload.js"), size }),
    cursor: () => screen.getCursorScreenPoint(),
    display: (p) => screen.getDisplayNearestPoint(p).bounds,
    blocked: () => locked || asleep || (fullscreen && settings().hideFullscreen) || controlView().phase !== "idle",
    calm: () => { const m = ctx.settings().motion; return m === "reduced" || (m === "system" && systemPreferences.getAnimationSettings().prefersReducedMotion); },
    lang: () => (ctx.settings().language === "en" ? "en" : "vi"),
    cover: (c) => { hiding = c !== "off"; input.near(c === "here"); input.cursors(hiding ? dotSize() : null); },
    unride: () => { void input.picture(null); },
    now: () => performance.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
  });
  // tách khỏi app: app vừa thoát thì vẫn trả xong con trỏ. Trả xong mà lại đang giấu thì đặt lại chấm mờ
  const restore = (): void => {
    try {
      const p = spawnLoose(writeScript("symbi-restore.ps1", RESTORE_SCRIPT)); p.stdin.on("error", () => { /* đã thoát */ }); p.stdin.end(); p.stdout.resume(); p.stderr.resume();
      p.on("error", () => { /* lần khởi động sau thử lại */ });
      p.on("exit", (code) => { if (hiding) input.reapply(); else if (code === 0) rmSync(marker, { force: true }); });
    } catch { /* lần khởi động sau thử lại */ }
  };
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
  // một khung hình thú cưng để vẽ bằng con trỏ; trả lời khi Windows đã nhận, nên lớp phủ không gửi dồn
  ctx.handle("symbi:ride", (_e, n, hx, hy, px) => {
    const int = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
    if (!controller.riding || !int(n, 32, 256) || !int(hx, 0, n - 1) || !int(hy, 0, n - 1) || !(px instanceof Uint8Array) || px.length !== n * n * 4) return;
    return input.picture({ n, hx, hy, px });
  });

  const apply = (): void => {
    const s = settings();
    controller.apply(s);
    input.watch(s.pet);
    if (s.pet && s.hideFullscreen) fs.start(); else fs.stop();
  };

  // hai cờ riêng: máy thức dậy vẫn có thể đang ở màn hình khóa
  const back = (): void => { controller.refresh(); setTimeout(() => input.reapply(), 1500); };
  const power = powerMonitor as unknown as { on(e: string, f: () => void): void };
  power.on("lock-screen", () => { locked = true; controller.refresh(); });
  power.on("suspend", () => { asleep = true; controller.refresh(); });
  power.on("unlock-screen", () => { locked = false; back(); });
  power.on("resume", () => { asleep = false; back(); });
  screen.on("display-metrics-changed", () => { if (hiding) { input.cursors(dotSize()); input.reapply(); } });
  onControlChange(() => controller.refresh());
  ctx.onSettings((next, prev) => { if (fragmentOf(next, symbiFragment) !== fragmentOf(prev, symbiFragment) && JSON.stringify(fragmentOf(next, symbiFragment)) !== JSON.stringify(fragmentOf(prev, symbiFragment))) apply(); else if (next.motion !== prev.motion || next.language !== prev.language) controller.refresh(); });

  if (existsSync(marker) && !(settings().pet && settings().hideCursor) && process.platform === "win32") restore();
  apply();
  // tệp đánh dấu để nguyên: tiến trình phụ trả con trỏ sau khi app đã đóng, không kịp báo lại
  app.once("before-quit", () => { controller.dispose(); fs.stop(); input.dispose(); });
}

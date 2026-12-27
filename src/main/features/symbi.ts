import { app, powerMonitor, screen, systemPreferences } from "electron";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { petAsCursor, petScale, type Rgb } from "../../core/symbi/types";
import { themeOf } from "../../core/themes";
import type { FeatureContext } from "../ipc-registry";
import { rendererUrl } from "../app/windows";
import { controlView, onControlChange } from "../cu/control";
import { createFullscreenWatch } from "../modules/fullscreen-watch";
import { spawnLoose, writeScript } from "../modules/ps";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import symbiFragment from "../settings-fragments/symbi";
import { createSymbiController, type SymbiScreen } from "../symbi/controller";
import { createSymbiInput } from "../symbi/input";
import { RESTORE_SCRIPT } from "../symbi/input-script";
import { createSymbiWindow } from "../symbi/window";

/**
 * Feature "symbi": thú cưng theo chuột (Umbra / mèo đen / chó con), có thể thay con trỏ Windows bằng bóng nhỏ. MẶC ĐỊNH TẮT; tắt = không cửa sổ, không hẹn giờ,
 * không tiến trình nền. Lớp phủ nhận symbi:look, symbi:frame; lúc thú đang cử động thì mỗi nhịp
 * màn hình nó gọi symbi:beat(dấu giờ, x, y) và nhận khung ngay trong câu trả lời; vẽ xong khung nào thì báo
 * chỗ của khung đó để main dời cửa sổ theo, nhờ vậy hình và cửa sổ không lệch nhau.
 */
export function register(ctx: FeatureContext): void {
  const settings = () => fragmentOf(ctx.settings(), symbiFragment);
  /** có tệp này = con trỏ đang bị thay bằng bóng; còn sót lúc khởi động nghĩa là lần trước chết giữa chừng */
  const marker = join(DATA_DIR, "symbi-cursor.on");
  let locked = false, asleep = false, fullscreen = false;
  const hidden = () => (fullscreen && settings().hideFullscreen) || controlView().phase !== "idle";
  /** thú cưng đang ẩn (toàn màn hình, trợ lý điều khiển máy) thì con trỏ cũ phải trở lại, không để người dùng chỉ còn cái bóng */
  const dotted = () => { const s = settings(); return petAsCursor(s) && !hidden(); };

  // hỏi mỗi khung nên nhớ sẵn các màn hình; quên khi Windows báo có thay đổi
  let screens: SymbiScreen[] | null = null;
  const display = (p: { x: number; y: number }): SymbiScreen => {
    screens ??= screen.getAllDisplays().map((d) => ({ ...d.bounds, hz: d.displayFrequency, k: d.scaleFactor }));
    const hit = screens.find((b) => p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height);
    if (hit) return hit;
    const near = screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) }); return { ...near.bounds, hz: near.displayFrequency, k: near.scaleFactor };
  };

  const controller = createSymbiController({
    open: (at) => createSymbiWindow({ url: rendererUrl("symbi-overlay.html"), preload: join(__dirname, "../preload.js"), at }),
    cursor: () => screen.getCursorScreenPoint(),
    display,
    blocked: () => locked || asleep || hidden(),
    calm: () => { const m = ctx.settings().motion; return m === "reduced" || (m === "system" && systemPreferences.getAnimationSettings().prefersReducedMotion); },
    lang: () => (ctx.settings().language === "en" ? "en" : "vi"),
    skin: (): Rgb => { const n = parseInt(themeOf(ctx.settings().theme).bg.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; },
    now: () => performance.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
  });
  const mark = (on: boolean): void => { try { if (on) writeFileSync(marker, ""); else rmSync(marker, { force: true }); } catch { /* không ghi được: chỉ mất phần tự khôi phục */ } };
  // tách khỏi app: app vừa thoát thì vẫn trả xong con trỏ. Trả xong mà công tắc vẫn bật thì đặt bóng lại
  const restore = (): void => {
    try {
      const p = spawnLoose(writeScript("symbi-restore.ps1", RESTORE_SCRIPT)); p.stdin.on("error", () => { /* đã thoát */ }); p.stdin.end(); p.stdout.resume(); p.stderr.resume();
      p.on("error", () => { /* lần khởi động sau thử lại */ });
      p.on("exit", (code) => { if (dotted()) input.reapply(); else if (code === 0) rmSync(marker, { force: true }); });
    } catch { /* lần khởi động sau thử lại */ }
  };
  const input = createSymbiInput({
    restore,
    log: (m) => ctx.log(m),
    onSignal: (s) => {
      if (s.kind !== "cursors") { controller.signal(s); return; }
      mark(s.on);
    },
  });
  // đánh dấu trước khi đổi: chết giữa lúc đang đặt thì lần mở sau vẫn biết mà trả
  const point = (): void => { if (dotted()) mark(true); input.cursors(dotted()); };
  // toàn màn hình: dùng chung một tiến trình dò cửa sổ trước mặt với các tính năng khác
  const fs = createFullscreenWatch({
    config: () => ({ enabled: true, exceptions: [], includeMedia: true }),
    islandMonitor: () => { const r = screen.dipToScreenRect(null, screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds); return { x: r.x, y: r.y, w: r.width, h: r.height }; },
    onChange: (v) => { fullscreen = v; controller.refresh(); point(); },
    log: (m) => ctx.log(m),
  });

  /** x, y: góc cửa sổ của khung vừa vẽ, vắng nếu nhịp này không vẽ gì */
  const placed = (x: unknown, y: unknown): void => { if (typeof x === "number" && typeof y === "number") controller.place(x, y); };
  ctx.handle("symbi:beat", (_e, stamp, x, y) => { placed(x, y); return controller.beat(typeof stamp === "number" ? stamp : undefined); });
  ctx.handle("symbi:place", (_e, x, y) => { placed(x, y); });

  // nhiều màn hình: con trỏ sang màn hình khác thì tính lại, dù cửa sổ trước mặt không đổi
  let roam: ReturnType<typeof setInterval> | null = null;
  const rest = (): void => { fs.stop(); if (roam) clearInterval(roam); roam = null; };
  const apply = (): void => {
    const s = settings();
    controller.apply(s);
    input.pad(90 * petScale(s));
    input.watch(s.pet); point();
    if (!s.pet || !s.hideFullscreen) { rest(); return; }
    fs.start(); roam ??= setInterval(() => { if ((screens ?? screen.getAllDisplays()).length > 1) fs.refresh(); }, 500);
  };

  // hai cờ riêng: máy thức dậy vẫn có thể đang ở màn hình khóa
  const back = (): void => { controller.refresh(); setTimeout(() => input.reapply(true), 1500); };
  const power = powerMonitor as unknown as { on(e: string, f: () => void): void };
  power.on("lock-screen", () => { locked = true; controller.refresh(); });
  power.on("suspend", () => { asleep = true; controller.refresh(); });
  power.on("unlock-screen", () => { locked = false; back(); });
  power.on("resume", () => { asleep = false; back(); });
  const moved = (): void => { screens = null; fs.refresh(); controller.refresh(); };
  screen.on("display-added", moved); screen.on("display-removed", moved);
  screen.on("display-metrics-changed", () => { moved(); input.reapply(true); });
  onControlChange(() => { controller.refresh(); point(); });
  ctx.onSettings((next, prev) => { if (fragmentOf(next, symbiFragment) !== fragmentOf(prev, symbiFragment) && JSON.stringify(fragmentOf(next, symbiFragment)) !== JSON.stringify(fragmentOf(prev, symbiFragment))) apply(); else if (next.motion !== prev.motion || next.language !== prev.language || next.theme !== prev.theme) controller.refresh(); });

  if (existsSync(marker) && !dotted() && process.platform === "win32") restore();
  apply();
  // app đóng hẳn trước khi tiến trình phụ kịp báo đã trả thì tệp đánh dấu còn lại: lần mở sau chỉ trả thừa một lần
  app.once("before-quit", () => { controller.dispose(); rest(); input.dispose(); });
}

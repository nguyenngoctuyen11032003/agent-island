import { BrowserWindow, globalShortcut } from "electron";
import type { FeatureContext } from "../ipc-registry";
import { DATA_DIR } from "../paths";
import { alive } from "../integrate";
import { ctx } from "../app/context";
import { createFocusMode, type FocusMode } from "../input/focus-mode";
import { createForegroundTracker } from "../input/foreground-win";
import { createInputService, type InputService } from "../input/input-service";

/**
 * Feature "input" (M7, Prompt 11.5/11.7): chế độ "tập trung vào island" bằng phím tắt toàn cục.
 * Kênh (INPUT_CHANNELS trong core/m7-types.ts): focusIsland · releaseFocus · status. Sự kiện main → island: `input:focus` { on: boolean }.
 * Phím tắt lấy từ settings.features.ui.focusHotkey (fragment `ui` do người tích hợp thêm); trống = tắt hoàn toàn (không tiến trình phụ).
 *
 * LƯU Ý CHO NGƯỜI TÍCH HỢP: src/main/app/hotkeys.ts gọi globalShortcut.unregisterAll() mỗi lần đăng ký lại phím tắt,
 * sẽ gỡ cả phím tắt của feature này. Cuối registerHotkeys() hãy gọi `applyFocusHotkey()` (xuất từ file này); hàm idempotent.
 * Ngoài ra feature tự đăng ký lại sau mỗi lần lưu cài đặt (trễ 150 ms để chạy SAU registerHotkeys).
 */
let service: InputService | null = null;

/** Đăng ký lại phím tắt focus theo cài đặt hiện tại (idempotent). Gọi cuối registerHotkeys(). */
export function applyFocusHotkey(): void { service?.applyHotkey(); }

const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function register(f: FeatureContext): void {
  const win = () => (alive(ctx.island) ? ctx.island : null);
  const foreground = createForegroundTracker({ dir: DATA_DIR });
  const focus: FocusMode = createFocusMode({
    now: () => Date.now(),
    island: {
      alive: () => win() !== null,
      visible: () => !!win()?.isVisible(),
      focused: () => !!win()?.isFocused(),
      allowFocus: () => { const w = win(); if (!w) return; w.setFocusable(true); w.focus(); },
      lock: () => { win()?.setFocusable(false); },
      handle: () => { const w = win(); if (!w) return null; try { const b = w.getNativeWindowHandle(); return b.length >= 4 ? b.readUInt32LE(0) : null; } catch { return null; } },
    },
    foreground,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
    notify: (on) => f.send("input:focus", { on }),
    log: (m) => f.log(m),
  });

  service = createInputService({
    focus,
    foreground,
    getHotkey: () => asRecord(f.settings().features?.ui).focusHotkey,
    hotkey: {
      register: (acc, cb) => globalShortcut.register(acc, cb),
      unregister: (acc) => globalShortcut.unregister(acc),
      isRegistered: (acc) => globalShortcut.isRegistered(acc),
    },
    trustedSender: (e) => {
      const id = (e as { sender?: { id?: number } } | null)?.sender?.id;
      if (typeof id !== "number") return false;
      return [ctx.island, ctx.settingsWin].some((w) => !!w && !w.isDestroyed() && w.webContents.id === id);
    },
    platform: process.platform,
    log: (m) => f.log(m),
  });
  const svc = service;

  // Gắn vào cửa sổ island: phím bấm (làm mới nhàn rỗi, Esc = thoát), mất focus, ẩn, đóng. Chỉ tốn công khi đang trong chế độ.
  let attached: BrowserWindow | null = null;
  const attach = () => {
    const w = win();
    if (!w || attached === w) return;
    attached = w;
    w.webContents.on("before-input-event", (_e, input) => {
      if (focus.phase() === "idle" || input.type !== "keyDown") return;
      if (input.key === "Escape") void focus.release("escape");
      else focus.activity();
    });
    w.on("blur", () => focus.blur());
    w.on("hide", () => { void focus.release("hidden"); });
    w.on("closed", () => { focus.gone(); attached = null; });
  };
  attach();

  f.handle("input:focusIsland", (e, ...args) => { attach(); return svc.focusIsland(e, args); });
  f.handle("input:releaseFocus", (e, ...args) => svc.releaseFocus(e, args));
  f.handle("input:status", () => svc.status());

  svc.applyHotkey();
  f.onSettings((next, prev) => {
    const a = asRecord(next.features?.ui).focusHotkey, b = asRecord(prev.features?.ui).focusHotkey;
    if (a !== b) setTimeout(() => svc.applyHotkey(), 150);
  });
}

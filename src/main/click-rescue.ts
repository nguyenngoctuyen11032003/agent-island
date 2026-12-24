import { screen, type BrowserWindow } from "electron";
import { createClickRescue, type RescueButton } from "../core/click-rescue";

const WM_MOUSEACTIVATE = 0x21, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, WM_RBUTTONDOWN = 0x204, WM_RBUTTONUP = 0x205;
/** Cú nhấn thật tới trong vài ms; chờ dư để không bao giờ gửi trùng. */
const WAIT_MS = 50;

/** Gắn vào cửa sổ `focusable:false` (chỉ Windows). Xem core/click-rescue. */
export function attachClickRescue(win: BrowserWindow): void {
  if (process.platform !== "win32" || typeof win.hookWindowMessage !== "function") return;
  const rescue = createClickRescue({
    at: () => {
      if (win.isDestroyed()) return null;
      const p = screen.getCursorScreenPoint(), b = win.getContentBounds();
      return { x: p.x - b.x, y: p.y - b.y };
    },
    // globalX/globalY: thiếu thì pointerdown mang screenX = 0 và cú nhích chuột kế tiếp trên Orb bị tính là kéo.
    send: (type, p, button) => { if (win.isDestroyed()) return; const b = win.getContentBounds(); win.webContents.sendInputEvent({ type, x: p.x, y: p.y, globalX: Math.round(b.x + p.x), globalY: Math.round(b.y + p.y), button, clickCount: 1 }); },
    defer: (fn) => { setTimeout(fn, WAIT_MS); },
  });
  win.hookWindowMessage(WM_MOUSEACTIVATE, (_wParam, lParam) => {
    // Cửa sổ đang nhận focus được (chế độ bàn phím) thì Windows không nuốt.
    if (win.isDestroyed() || win.isFocusable()) return;
    const message = (lParam as Buffer).readUInt32LE(0) >>> 16;
    const button: RescueButton | null = message === WM_LBUTTONDOWN ? "left" : message === WM_RBUTTONDOWN ? "right" : null;
    if (button) rescue.mouseActivate(button);
  });
  for (const m of [WM_LBUTTONUP, WM_RBUTTONUP]) win.hookWindowMessage(m, () => rescue.nativeUp());
  win.webContents.on("input-event", (_e, input) => { if (input.type === "mouseDown") rescue.nativeDown(); });
}

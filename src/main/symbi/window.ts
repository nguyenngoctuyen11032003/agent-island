/** Cửa sổ của thú cưng: nhỏ, trong suốt, luôn trên cùng, không nhận tiêu điểm, chuột xuyên hẳn qua. Vòng đời: controller.ts.
 *
 *  Vì sao không phủ cả màn hình cho khỏi phải dời: app vẽ bằng phần mềm nên Windows ghép lại cả diện tích cửa sổ mỗi khung. Đo bằng scripts/symbi/window-lab.mjs:
 *  phủ màn hình 1080p thì phần ghép hình tốn GPU gấp đôi cửa sổ nhỏ, diện tích cỡ 4K thì còn dưới 90 khung/giây và trễ 60 ms. */
import { BrowserWindow } from "electron";
import { secureWebPreferences } from "../security/web-prefs";
import { keepTransparent } from "../transparent-window";
import type { Box } from "../../core/symbi/brain";
import type { SymbiLook, SymbiShot, SymbiWin } from "./controller";

/** đợi trang vẽ khung đầu rồi mới cho hiện, không thì lóe một ô trắng */
const REVEAL_MS = 120;
const RAISE_MS = 250;

export function createSymbiWindow(o: { url: string; preload: string; at: Box }): SymbiWin {
  let loaded = false, wanted = false, look: SymbiLook | null = null, last: SymbiShot | null = null, reveal: ReturnType<typeof setTimeout> | null = null, raised = 0;
  const w = new BrowserWindow({
    ...o.at, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, fullscreenable: false,
    hasShadow: false, focusable: false, backgroundColor: "#00000000", title: "Agent Island — Pet overlay", webPreferences: secureWebPreferences({ preload: o.preload, backgroundThrottling: false }),
  });
  w.setAlwaysOnTop(true, "screen-saver");
  w.setIgnoreMouseEvents(true);
  keepTransparent(w);
  w.setOpacity(0);
  const cancel = (): void => { if (reveal !== null) clearTimeout(reveal); reveal = null; };
  const send = (ch: string, v: unknown): void => { if (loaded && !w.isDestroyed()) w.webContents.send(ch, v); };
  const present = (): void => {
    if (!wanted || !loaded || w.isDestroyed()) return;
    w.showInactive();
    cancel();
    reveal = setTimeout(() => { reveal = null; if (wanted && !w.isDestroyed()) w.setOpacity(1); }, REVEAL_MS);
  };
  w.webContents.on("did-finish-load", () => { loaded = true; if (look) send("symbi:look", look); if (last) send("symbi:frame", last); present(); });
  w.webContents.on("render-process-gone", () => { if (!w.isDestroyed()) w.destroy(); });
  void w.loadURL(o.url).catch(() => { /* cửa sổ bị hủy giữa chừng */ });
  return {
    alive: () => !w.isDestroyed(),
    destroy: () => { wanted = false; cancel(); if (!w.isDestroyed()) { w.hide(); w.destroy(); } },
    show: () => { wanted = true; present(); },
    hide: () => { wanted = false; cancel(); if (!w.isDestroyed()) { w.setOpacity(0); w.hide(); } },
    bounds: (b) => { if (!w.isDestroyed()) w.setBounds(b); },
    look: (l) => { look = l; send("symbi:look", l); },
    press: () => send("symbi:press", null),
    frame: (f) => { last = f; send("symbi:frame", f); },
    // thanh tác vụ, cửa sổ luôn trên cùng khác vừa được bấm thì nhảy lên trước: giành lại chỗ
    raise: () => { if (wanted && performance.now() - raised > RAISE_MS && !w.isDestroyed()) { raised = performance.now(); w.moveTop(); } },
  };
}

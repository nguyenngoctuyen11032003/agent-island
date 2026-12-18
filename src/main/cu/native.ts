/**
 * Các bộ nối Electron/Windows cho dịch vụ điều khiển máy: màn hình (đổi DIP → pixel vật lý), chụp bằng desktopCapturer Ở MAIN
 * (renderer KHÔNG được cấp display-capture), phím tắt toàn cục, sự kiện khóa/ngủ, bảo vệ chụp màn hình cho cửa sổ app, mở helper PowerShell.
 */
import { BrowserWindow, desktopCapturer, globalShortcut, powerMonitor, screen, shell } from "electron";
import { spawn } from "node:child_process";
import type { DisplayGeom, Frame } from "../../core/cu";
import { launcherIndex } from "../app/context";
import { writeScript, spawnPs } from "../modules/ps";
import { findApp } from "./apps";
import { createExecutor, type ExecutorDeps } from "./executor";
import { CU_HELPER_SCRIPT } from "./helper-script";
import { openHelper, type Transport } from "./helper";
import type { CuExecutor } from "./guard";
import type { ServiceDeps } from "./service";

/** Màn hình theo PIXEL VẬT LÝ trên desktop ảo (cùng hệ toạ độ với helper DPI-aware). */
export function physicalDisplays(): DisplayGeom[] {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => {
    const r = screen.dipToScreenRect(null, d.bounds);
    return { id: d.id, x: r.x, y: r.y, width: r.width, height: r.height, scaleFactor: d.scaleFactor, primary: d.id === primary };
  });
}

/** Chụp một màn hình rồi thu về đúng kích thước khung (cạnh dài ≤ 1280). PNG base64. */
export async function captureDisplay(d: DisplayGeom, f: Frame): Promise<string> {
  const srcs = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: d.width, height: d.height }, fetchWindowIcons: false });
  const src = srcs.find((s) => s.display_id === String(d.id)) ?? (srcs.length === 1 ? srcs[0] : undefined) ?? srcs[d.primary ? 0 : Math.min(srcs.length - 1, 1)];
  if (!src) throw new Error("không có nguồn màn hình");
  let img = src.thumbnail;
  if (img.isEmpty()) throw new Error("ảnh chụp rỗng");
  const sz = img.getSize();
  if (sz.width !== f.imageWidth || sz.height !== f.imageHeight) img = img.resize({ width: f.imageWidth, height: f.imageHeight, quality: "best" });
  return img.toPNG().toString("base64");
}

/** Cửa sổ nào của app (island, Cài đặt, launcher…) đều bị loại khỏi ảnh chụp trong lúc phiên chạy; trả về hàm khôi phục theo cài đặt người dùng. */
export function protectWindows(on: boolean, restore: (w: BrowserWindow) => boolean): void {
  for (const w of BrowserWindow.getAllWindows()) { if (w.isDestroyed()) continue; try { w.setContentProtection(on ? true : restore(w)); } catch { /* cửa sổ đang đóng */ } }
}

function helperTransport(selfPid: number): Transport {
  const path = writeScript("cu-helper.ps1", CU_HELPER_SCRIPT);
  const lines: Array<(l: string) => void> = [];
  const exits: Array<() => void> = [];
  const p = spawnPs(path, (l) => { for (const cb of lines) cb(l); });
  void selfPid;
  p.on("exit", () => { for (const cb of exits) cb(); });
  return {
    write: (l) => { p.stdin.write(l); },
    onLine: (cb) => lines.push(cb),
    onExit: (cb) => exits.push(cb),
    kill: () => { try { p.stdin.end(); } catch { /* đã đóng */ } try { p.kill(); } catch { /* đã thoát */ } },
  };
}

export async function openRealHelper() {
  const h = await openHelper({ transport: helperTransport(process.pid), readyTimeoutMs: 25_000 });
  const r = await h.call("init", [process.pid], 5000);
  if (!r.ok) { h.close(); throw new Error("helper init lỗi"); }
  return h;
}

export function realExecutorDeps(helper: ExecutorDepsHelper, alive: () => boolean, avoid: (x: number, y: number) => void, beforeCapture: () => Promise<void>): ExecutorDeps {
  return {
    helper, alive, beforePoint: avoid,
    displays: physicalDisplays,
    capture: async (d, f) => { await beforeCapture(); return captureDisplay(d, f); },
    findApp: (name) => findApp(name, launcherIndex.apps),
    openShortcut: (p) => shell.openPath(p),
    spawnBuiltin: (exe) => { const c = spawn(exe, [], { detached: true, stdio: "ignore", windowsHide: false }); c.on("error", () => { /* không có ứng dụng */ }); c.unref(); },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}
type ExecutorDepsHelper = ExecutorDeps["helper"];

export function realMakeExecutor(helper: ExecutorDepsHelper, alive: () => boolean, avoid: (x: number, y: number) => void, protect: () => Promise<void>): CuExecutor {
  return createExecutor(realExecutorDeps(helper, alive, avoid, protect));
}

export const realHotkeys: Pick<ServiceDeps, "registerHotkey" | "unregisterHotkey"> = {
  registerHotkey(acc, onPress) {
    try {
      if (globalShortcut.isRegistered(acc)) return false; // đã có người (app khác trong tiến trình này) giữ: không giành
      return globalShortcut.register(acc, onPress) && globalShortcut.isRegistered(acc);
    } catch { return false; }
  },
  unregisterHotkey(acc) { try { globalShortcut.unregister(acc); } catch { /* bỏ qua */ } },
};

export function realOnPower(cb: (why: "lock" | "suspend" | "shutdown") => void): () => void {
  const lock = () => cb("lock"), sus = () => cb("suspend"), shut = () => cb("shutdown");
  powerMonitor.on("lock-screen", lock); powerMonitor.on("suspend", sus); powerMonitor.on("shutdown", shut);
  return () => { powerMonitor.removeListener("lock-screen", lock); powerMonitor.removeListener("suspend", sus); powerMonitor.removeListener("shutdown", shut); };
}

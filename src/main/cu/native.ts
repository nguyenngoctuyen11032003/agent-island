/**
 * Các bộ nối Electron/Windows cho dịch vụ điều khiển máy: màn hình (đổi DIP → pixel vật lý), chụp bằng desktopCapturer Ở MAIN
 * (renderer KHÔNG được cấp display-capture), phím tắt toàn cục, sự kiện khóa/ngủ, bảo vệ chụp màn hình cho cửa sổ app, mở helper PowerShell.
 */
import { BrowserWindow, clipboard, desktopCapturer, powerMonitor, screen, shell } from "electron";
import { spawn } from "node:child_process";
import { isPrivateClip } from "../../core/clip-private";
import { fitSize, type DisplayGeom, type Frame } from "../../core/cu";
import { snapshotPrivateFormats } from "../clip/watcher";
import { launcherIndex } from "../app/context";
import { writeScript, spawnPs } from "../modules/ps";
import { findApp } from "./apps";
import { createExecutor, type ExecutorDeps, type RegionShot, type Shot } from "./executor";
import { makeFastCapture } from "./fastcap";
import { CU_HELPER_SCRIPT } from "./helper-script";
import { closeHelperProcess, openHelper, type Transport } from "./helper";
import type { CuExecutor } from "./guard";
import { holdHotkey, releaseHotkey } from "./held-hotkeys";
import type { ServiceDeps } from "./service";

/** Màn hình theo PIXEL VẬT LÝ trên desktop ảo (cùng hệ toạ độ với helper DPI-aware). */
export function physicalDisplays(): DisplayGeom[] {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => {
    const r = screen.dipToScreenRect(null, d.bounds);
    return { id: d.id, x: r.x, y: r.y, width: r.width, height: r.height, scaleFactor: d.scaleFactor, primary: d.id === primary };
  });
}

/** Chất lượng JPEG của ảnh gửi model: đủ nét cho chữ nhỏ, nhỏ và mã hoá nhanh hơn PNG nhiều. */
const JPEG_QUALITY = 90;

/** Băm nhanh toàn bộ điểm ảnh (FNV-1a trên từ 32 bit): chỉ để so hai lần chụp liên tiếp có giống hệt nhau không. */
function bitmapHash(bm: Buffer): number {
  const u = new Uint32Array(bm.buffer.slice(bm.byteOffset, bm.byteOffset + (bm.length & ~3)));
  let h = 0x811c9dc5 | 0;
  for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i]!, 0x01000193);
  return h;
}

async function thumbnailOf(d: DisplayGeom): Promise<Electron.NativeImage> {
  const srcs = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: d.width, height: d.height }, fetchWindowIcons: false });
  const src = srcs.find((s) => s.display_id === String(d.id)) ?? (srcs.length === 1 ? srcs[0] : undefined) ?? srcs[d.primary ? 0 : Math.min(srcs.length - 1, 1)];
  if (!src) throw new Error("không có nguồn màn hình");
  if (src.thumbnail.isEmpty()) throw new Error("ảnh chụp rỗng");
  return src.thumbnail;
}

/** [dự phòng] Chụp bằng desktopCapturer: sàn ~450 ms trên máy thử nên chỉ dùng khi đường GDI của helper lỗi. */
export async function captureDisplay(d: DisplayGeom, f: Frame): Promise<Shot> {
  let img = await thumbnailOf(d);
  const sz = img.getSize();
  if (sz.width !== f.imageWidth || sz.height !== f.imageHeight) img = img.resize({ width: f.imageWidth, height: f.imageHeight, quality: "best" });
  const hash = bitmapHash(img.toBitmap());
  return { hash, encode: () => ({ data: img.toJPEG(JPEG_QUALITY).toString("base64"), mimeType: "image/jpeg" as const }) };
}

/** [dự phòng] Một vùng bằng desktopCapturer (độ phân giải gốc, thu nhỏ nếu vượt giới hạn ảnh). */
export async function captureRegion(d: DisplayGeom, r: { x: number; y: number; width: number; height: number }): Promise<RegionShot> {
  let img = await thumbnailOf(d);
  const sz = img.getSize();
  // Thumbnail có thể không đúng kích thước vật lý (hiếm): quy đổi theo tỉ lệ.
  const kx = sz.width / d.width, ky = sz.height / d.height;
  img = img.crop({ x: Math.round((r.x - d.x) * kx), y: Math.round((r.y - d.y) * ky), width: Math.max(1, Math.round(r.width * kx)), height: Math.max(1, Math.round(r.height * ky)) });
  const cs = img.getSize();
  const fit = fitSize(cs.width, cs.height);
  if (fit.scale < 1) img = img.resize({ width: fit.width, height: fit.height, quality: "best" });
  const out = img.getSize();
  return { data: img.toJPEG(JPEG_QUALITY).toString("base64"), mimeType: "image/jpeg", width: out.width, height: out.height };
}

const protectedWins = new WeakMap<BrowserWindow, boolean>();
/**
 * Cửa sổ nào của app (island, Cài đặt, launcher, overlay…) đều bị loại khỏi ảnh chụp trong lúc phiên chạy; `restore` cho biết giá trị theo cài đặt người dùng khi tắt.
 * Trả số cửa sổ vừa ĐỔI trạng thái (chụp nên đợi một nhịp để hệ thống áp dụng nếu > 0).
 */
export function protectWindows(on: boolean, restore: (w: BrowserWindow) => boolean): number {
  let changed = 0;
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue;
    const want = on ? true : restore(w);
    if (protectedWins.get(w) === want) continue;
    try { w.setContentProtection(want); protectedWins.set(w, want); changed++; } catch { /* cửa sổ đang đóng */ }
  }
  return changed;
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
    kill: () => closeHelperProcess(p),
  };
}

export async function openRealHelper() {
  const h = await openHelper({ transport: helperTransport(process.pid), readyTimeoutMs: 25_000 });
  const r = await h.call("init", [process.pid], 5000);
  if (!r.ok) { h.close(); throw new Error("helper init lỗi"); }
  return h;
}

/** Helper chết đột ngột khi đang giữ phím/chuột: mở một helper mới chỉ để nhả đúng những thứ đó rồi đóng. */
export async function releaseLeftHeld(vks: number[]): Promise<void> {
  const h = await openRealHelper();
  try { await h.call("unstick", [vks.join(",") || "-"], 5000); } finally { h.close(); }
}

export function realExecutorDeps(helper: ExecutorDepsHelper, alive: () => boolean, avoid: (x: number, y: number) => void, beforeCapture: () => Promise<void>, sent?: () => void): ExecutorDeps {
  const fast = makeFastCapture({ helper, fallback: { capture: captureDisplay, captureRegion }, quality: JPEG_QUALITY });
  // Phiên đã dừng mà hành động dở còn chụp ảnh đợi ổn định: không bật lại bảo vệ chụp mà việc dọn vừa tắt.
  const prepare = async (): Promise<void> => { if (alive()) await beforeCapture(); };
  return {
    helper, alive, beforePoint: avoid, ...(sent ? { afterInput: sent } : {}),
    displays: physicalDisplays,
    capture: async (d, f) => { await prepare(); return fast.capture(d, f); },
    captureRegion: async (d, r) => { await prepare(); return fast.captureRegion(d, r); },
    now: Date.now,
    findApp: (name) => findApp(name, launcherIndex.apps),
    openShortcut: (p) => shell.openPath(p),
    spawnBuiltin: (exe, args) => { const c = spawn(exe, [...(args ?? [])], { detached: true, stdio: "ignore", windowsHide: false }); c.on("error", () => { /* không có ứng dụng */ }); c.unref(); },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    clipboard: {
      // Bản copy mà nguồn đánh dấu riêng tư (trình quản lý mật khẩu) hoặc không xác định được → KHÔNG đọc nội dung.
      read: async () => {
        if (isPrivateClip(await snapshotPrivateFormats(clipboard))) return { private: true as const };
        return { text: (await Promise.resolve(clipboard.readText())) ?? "" };
      },
      write: (t) => { clipboard.writeText(t); },
    },
  };
}
type ExecutorDepsHelper = ExecutorDeps["helper"];

export function realMakeExecutor(helper: ExecutorDepsHelper, alive: () => boolean, avoid: (x: number, y: number) => void, protect: () => Promise<void>, sent?: () => void, yields?: () => boolean): CuExecutor {
  return createExecutor({ ...realExecutorDeps(helper, alive, avoid, protect, sent), ...(yields ? { yields } : {}) });
}

export const realHotkeys: Pick<ServiceDeps, "registerHotkey" | "unregisterHotkey"> = {
  registerHotkey: holdHotkey,
  unregisterHotkey: releaseHotkey,
};

export function realOnPower(cb: (why: "lock" | "suspend" | "shutdown") => void): () => void {
  const lock = () => cb("lock"), sus = () => cb("suspend"), shut = () => cb("shutdown");
  powerMonitor.on("lock-screen", lock); powerMonitor.on("suspend", sus); powerMonitor.on("shutdown", shut);
  return () => { powerMonitor.removeListener("lock-screen", lock); powerMonitor.removeListener("suspend", sus); powerMonitor.removeListener("shutdown", shut); };
}

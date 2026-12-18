/** Phần QuickDeps chạm Electron/hệ thống (M8). Mọi thứ chỉ chạy khi người dùng bấm; không timer, không nền. */
import { app, BrowserWindow, desktopCapturer, dialog, screen } from "electron";
import { sysClip } from "../clip-api";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { clampRegion } from "../../core/quick-shot";
import { ctx } from "../app/context";
import { alive } from "../integrate";
import { skipClipHistory } from "../modules/clipboard";
import { store } from "../app/context";
import type { QuickRepo } from "../../core/quick-types";
import type { QuickDeps, RawShot } from "./service";

const isDir = (p: string): boolean => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** Repo gần đây: thư mục làm việc của các phiên agent đã thấy, mới nhất trước, không trùng. Chỉ ĐỌC kho phiên. */
export function recentRepos(max = 8): QuickRepo[] {
  const out: QuickRepo[] = [];
  const seen = new Set<string>();
  for (const s of [...store.all()].sort((a, b) => b.lastEventAt - a.lastEventAt)) {
    const dir = s.cwd;
    if (!dir || seen.has(dir.toLowerCase())) continue;
    seen.add(dir.toLowerCase());
    out.push({ name: s.projectName || dir.split(/[\\/]/).filter(Boolean).pop() || dir, dir });
    if (out.length >= max) break;
  }
  return out;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Chụp màn hình bằng desktopCapturer. Tạm làm island/Cài đặt trong suốt để ảnh không dính chính cửa sổ của app. */
async function grab(opts: { display: "cursor" | "primary"; region?: unknown }): Promise<RawShot | null> {
  const d = opts.display === "primary" ? screen.getPrimaryDisplay() : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const px = { width: Math.max(1, Math.round(d.size.width * d.scaleFactor)), height: Math.max(1, Math.round(d.size.height * d.scaleFactor)) };
  const wins = [ctx.island, ctx.settingsWin].filter((w): w is BrowserWindow => alive(w) && w.isVisible());
  for (const w of wins) w.setOpacity(0);
  try {
    if (wins.length) await sleep(160); // chờ trình ghép hình (DWM) vẽ lại khung không có island
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: px });
    const src = sources.find((s) => s.display_id === String(d.id)) ?? sources[0];
    if (!src || src.thumbnail.isEmpty()) return null;
    let img = src.thumbnail;
    const size = img.getSize();
    if (opts.region !== undefined) {
      const box = clampRegion(opts.region, size.width, size.height);
      if (!box) return null;
      img = img.crop(box);
    }
    const s = img.getSize();
    return { png: img.toPNG(), width: s.width, height: s.height };
  } finally {
    for (const w of wins) if (!w.isDestroyed()) w.setOpacity(1);
  }
}

function hasWt(): Promise<boolean> {
  return new Promise((resolve) => execFile("where.exe", ["wt.exe"], { windowsHide: true, timeout: 3000 }, (err) => resolve(!err)));
}

export function createElectronDeps(log: (m: string) => void): QuickDeps {
  return {
    now: () => Date.now(),
    platform: process.platform,
    localZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    homeDir: () => homedir(),
    picturesDir: () => app.getPath("pictures"),
    recentRepos: () => recentRepos(),
    clipboardWrite: (t) => sysClip.writeText(t),
    skipClipHistory,
    isDir,
    exists: existsSync,
    mkdirp: (p) => { mkdirSync(p, { recursive: true }); },
    writeFile: (p, data) => writeFileSync(p, data),
    join,
    grab,
    hasWt,
    spawnTerm: (plan) => {
      try {
        const child = spawn(plan.file, plan.args, { cwd: plan.cwd, detached: true, stdio: "ignore", windowsHide: false });
        child.on("error", () => {});
        child.unref();
        return { ok: true };
      } catch (e) { return { ok: false, error: (e as Error).message }; }
    },
    chooseDir: async () => {
      const parent = BrowserWindow.getFocusedWindow() ?? (alive(ctx.settingsWin) ? ctx.settingsWin : null);
      const opts = { properties: ["openDirectory", "createDirectory"] as Array<"openDirectory" | "createDirectory"> };
      const r = parent ? await dialog.showOpenDialog(parent, opts) : await dialog.showOpenDialog(opts);
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
    },
    log,
  };
}

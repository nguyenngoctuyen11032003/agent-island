import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LAUNCHER_SETTINGS } from "../../src/core/m8-types";
import lnc from "../../src/main/settings-fragments/lnc";
import { createLauncherEngine } from "../../src/main/launcher/engine";
import { Frecency } from "../../src/core/lnc-frecency";
import { makeEntry, LauncherIndex } from "../../src/main/launcher-index";
import type { LauncherDeps } from "../../src/main/launcher/types";

describe("mảnh cài đặt lnc", () => {
  it("mặc định an toàn: không quét ổ, thư mục rỗng, bật frecency", () => {
    const s = lnc.validate(undefined, DEFAULT_LAUNCHER_SETTINGS);
    expect(s.scanDrives).toBe(false);
    expect(s.folders).toEqual([]);
    expect(Object.values(s.sources).every(Boolean)).toBe(true);
  });
});

describe("không tốn CPU khi rảnh", () => {
  it("dựng engine + chỉ mục + frecency rồi để yên: không còn timer nào", async () => {
    vi.useFakeTimers();
    try {
      const fre = new Frecency({ path: "p", fs: { readFile: async () => { throw new Error("x"); }, writeFile: async () => {}, rename: async () => {}, unlink: async () => {} }, now: () => Date.now() });
      await fre.load();
      const idx = new LauncherIndex({ scanApps: async () => [makeEntry("C:\\S\\A.lnk", 0)], drives: async () => [], exists: () => false, home: "H" });
      await idx.refresh(true);
      const deps: LauncherDeps = { now: () => Date.now(), vi: () => true, settings: () => DEFAULT_LAUNCHER_SETTINGS, focusMinutes: () => 25, localZone: () => "UTC", apps: () => idx.apps, files: () => idx.files, indexReady: () => idx.ready(), indexing: () => idx.indexing, openPath: async () => "", showInFolder: () => {}, openExternal: () => {}, copyText: () => {}, frecency: fre };
      const e = createLauncherEngine(deps);
      e.warm();
      await e.query("a");
      expect(vi.getTimerCount()).toBe(0);
      fre.record("x");
      expect(vi.getTimerCount()).toBe(1); // hẹn ghi MỘT lần
      await fre.flush();
      expect(vi.getTimerCount()).toBe(0);
      expect(fre.pending).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it("mã nguồn Launcher không có setInterval (không poll)", () => {
    for (const f of ["src/main/launcher.ts", "src/main/launcher-index.ts", "src/main/launcher/engine.ts", "src/main/launcher/recent.ts", "src/main/launcher/channels.ts", "src/main/features/lnc.ts", "src/core/lnc-frecency.ts"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/setInterval\s*\(/);
    }
  });
});

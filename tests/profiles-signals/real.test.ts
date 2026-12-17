import { describe, expect, it } from "vitest";
import { readCapture } from "../../src/main/profiles/capture";
import { createGameLibrary } from "../../src/main/profiles/game-library";
import { createForegroundWatch } from "../../src/main/profiles/foreground";
import { createProbeIdleSource, powershellBatterySource } from "../../src/main/profiles/system";

const win = process.platform === "win32";
const full = win && process.env.PROFILE_REAL === "1";

describe("máy thật (chỉ đọc, chỉ kiểm không ném lỗi)", () => {
  it.skipIf(!win)("đọc registry chụp màn hình", async () => {
    const r = await readCapture();
    expect(["yes", "maybe", "no"]).toContain(r.screenShare);
    expect(Array.isArray(r.apps)).toBe(true);
  }, 15_000);
  it.skipIf(!win)("quét thư viện game", async () => {
    const libs = await createGameLibrary().get();
    expect(Array.isArray(libs)).toBe(true);
    for (const l of libs) expect(l).toBe(l.toLowerCase().replace(/\\/g, "/"));
  }, 30_000);

  // Chạy thật PowerShell (mất vài giây, tốn CPU): bật bằng PROFILE_REAL=1.
  it.skipIf(!full)("probe tiền cảnh thật phát một mẫu hợp lệ rồi dừng êm", async () => {
    const got = await new Promise<{ exe: string; path: string; qns: number } | null>((resolve) => {
      const w = createForegroundWatch({ intervalMs: 200, onChange: (f, q) => { if (f) { w.stop(); resolve({ exe: f.exe, path: f.path, qns: q }); } } });
      w.start();
      setTimeout(() => { w.stop(); resolve(null); }, 20_000);
    });
    console.log("foreground thật:", JSON.stringify(got));
    expect(got).not.toBeNull();
    expect(got!.qns).toBeGreaterThanOrEqual(0);
  }, 30_000);
  it.skipIf(!full)("probe idle thật", async () => {
    const src = createProbeIdleSource({ intervalMs: 500 });
    src.start();
    let v: number | null = null;
    for (let i = 0; i < 40 && v === null; i++) { await new Promise((r) => setTimeout(r, 500)); v = src.read() as number | null; }
    src.stop();
    console.log("idle thật (giây):", v);
    expect(v).not.toBeNull();
  }, 30_000);
  it.skipIf(!full)("pin thật", async () => {
    const b = await powershellBatterySource().read();
    console.log("pin thật:", JSON.stringify(b));
    expect(b === null || (b.percent >= 0 && b.percent <= 100)).toBe(true);
  }, 30_000);
});

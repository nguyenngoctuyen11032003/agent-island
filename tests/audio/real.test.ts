import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseAudioLine } from "../../src/main/audio/audio";
import { createRealLauncher } from "../../src/main/audio/helper";

/** Chạy helper PowerShell THẬT (chỉ đọc). Bật bằng AUDIO_REAL=1 trên Windows. Không đổi âm lượng/mute/thiết bị. */
const run = process.platform === "win32" && process.env.AUDIO_REAL === "1";
const dir = mkdtempSync(join(tmpdir(), "ai-audio-"));
afterAll(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* script có thể còn bị khóa */ } });

describe.skipIf(!run)("helper thật (Core Audio)", () => {
  it("list thật, không có peak khi meter tắt, từ chối đổi thiết bị, thoát êm khi stdin đóng", async () => {
    const h = createRealLauncher(dir)({ allowSwitch: false });
    const lines: string[] = [];
    let exit: number | null | undefined;
    h.onLine((l) => lines.push(l));
    h.onExit((c) => { exit = c; });
    const waitFor = async (pred: () => boolean, ms: number) => { const t = Date.now(); while (!pred() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 50)); };
    await waitFor(() => lines.some((l) => l.includes("\"ready\"")), 20_000);
    h.send("list");
    await waitFor(() => lines.some((l) => l.includes("\"t\":\"list\"")), 10_000);
    const list = parseAudioLine(lines.find((l) => l.includes("\"t\":\"list\""))!);
    expect(list?.kind).toBe("list");
    if (list?.kind === "list") {
      expect(list.master.volume).toBeGreaterThanOrEqual(0);
      expect(list.master.volume).toBeLessThanOrEqual(1);
      expect(Array.isArray(list.apps)).toBe(true);
      for (const a of list.apps) expect(a.id).toMatch(/\|[0-9a-f]{8}$/);
      expect(list.devices.filter((d) => d.isDefault).length).toBeLessThanOrEqual(1);
      expect(list.devices.every((d) => d.name.length > 0)).toBe(true);
    }
    // meter tắt: 2 giây không có dòng peak nào
    await new Promise((r) => setTimeout(r, 2000));
    expect(lines.some((l) => l.includes("\"t\":\"peak\""))).toBe(false);
    // allowSwitch=false: helper tự từ chối (ranh giới thứ hai)
    h.send("device:{0.0.0.00000000}.{00000000-0000-0000-0000-000000000000}");
    await waitFor(() => lines.some((l) => l.includes("\"cmd\":\"device\"")), 5000);
    expect(lines.find((l) => l.includes("\"cmd\":\"device\""))).toContain("switch-disabled");
    h.kill(); // đóng stdin
    await waitFor(() => exit !== undefined, 8000);
    expect(exit).toBe(0);
  }, 60_000);
});

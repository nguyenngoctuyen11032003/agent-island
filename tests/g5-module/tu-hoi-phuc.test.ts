import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pauseCbs = vi.hoisted(() => new Set<(p: boolean) => void>());
const cpu = vi.hoisted(() => ({ t: { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 } }));
vi.mock("../../src/main/power", () => ({ isPowerSaving: () => false, onPowerSaving: () => () => {}, isSystemPaused: () => false, onSystemPause: (f: (p: boolean) => void) => { pauseCbs.add(f); return () => { pauseCbs.delete(f); }; } }));
vi.mock("electron", () => ({ app: { getFileIcon: async () => ({ isEmpty: () => true }) }, powerMonitor: { on() {}, removeListener() {} } }));
vi.mock("../../src/main/modules/ps", () => ({ writeScript: (n: string) => n, runPs: async () => "{}" }));
vi.mock("node:os", async (o) => ({ ...(await o<typeof import("node:os")>()), cpus: () => [{ model: "", speed: 0, times: { ...cpu.t } }] }));

import { ModuleHost } from "../../src/main/modules/host";
import { createSystem } from "../../src/main/modules/system";

const settings = () => ({ language: "vi", cpuThreshold: 90, ramThreshold: 101, systemAlertSnoozeUntil: 0, dndUntil: 0, features: {} }) as never;
beforeEach(() => { vi.useFakeTimers(); cpu.t = { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 }; });
afterEach(() => { vi.useRealTimers(); pauseCbs.clear(); });

describe("module hỏng ngay lúc khởi động", () => {
  it("lần chạy lại đầu tiên cũng hỏng (phần mềm diệt virus chặn spawn): vẫn thử tiếp, giãn cách tăng dần, rồi sống lại", async () => {
    const host = new ModuleHost(settings);
    const at: number[] = [];
    let broken = false, crash!: () => void;
    host.register({ id: "m", requiredPermissions: [], start: () => { at.push(Date.now()); if (broken) throw new Error("spawn UNKNOWN"); crash = () => host.fail("m", new Error("chết"), true); }, stop: () => {} });
    await host.startModule("m");
    broken = true; crash();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(at.length).toBe(3); // đầu, +2 s, +10 s
    broken = false;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(host.status().m!.status).toBe("running");
  });
  it("hỏng mãi: thử có hạn rồi thôi; tắt module giữa chừng thì không chạy lại nữa", async () => {
    const host = new ModuleHost(settings);
    let n = 0;
    host.register({ id: "m", requiredPermissions: [], start: () => { n++; throw new Error("x"); }, stop: () => {} });
    await host.startModule("m");
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(n).toBeGreaterThan(2);
    expect(n).toBeLessThanOrEqual(6);
    n = 0;
    await host.sync({ m: true });
    await host.sync({ m: false });
    n = 0;
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(n).toBe(0);
  });
  it("stop() bất đồng bộ của module hỏng ném lỗi: không thành lỗi chưa bắt", async () => {
    vi.useRealTimers();
    const seen: unknown[] = [];
    const on = (e: unknown) => { seen.push(e); };
    const old = process.listeners("unhandledRejection"); process.removeAllListeners("unhandledRejection"); process.on("unhandledRejection", on);
    try {
      const host = new ModuleHost(settings);
      host.register({ id: "m", requiredPermissions: [], start: () => {}, stop: async () => { throw new Error("đĩa đầy"); } });
      await host.startModule("m");
      host.fail("m", new Error("x"));
      await new Promise((r) => setTimeout(r, 30));
    } finally { process.off("unhandledRejection", on); for (const l of old) process.on("unhandledRejection", l); }
    expect(seen).toEqual([]);
  });
});

describe("cảnh báo CPU qua lúc máy ngủ", () => {
  it("CPU cao vài giây rồi gập máy; mở lại sau 8 giờ không báo 'liên tục 30 giây'", async () => {
    const host = new ModuleHost(settings);
    host.register(createSystem(host, () => []));
    await host.startModule("system");
    const busy = (ms: number) => { cpu.t.user += ms; };
    for (let i = 0; i < 20; i++) { busy(2000); await vi.advanceTimersByTimeAsync(2000); } // trung bình ba lượt vừa vượt ngưỡng
    expect(host.allActivities().some((a) => a.key === "alert")).toBe(false);
    for (const f of [...pauseCbs]) f(true);
    vi.setSystemTime(Date.now() + 8 * 3_600_000);
    busy(1000);
    for (const f of [...pauseCbs]) f(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(host.allActivities().some((a) => a.key === "alert")).toBe(false);
    // CPU vẫn cao đủ 30 giây sau khi mở máy thì báo thật.
    let told = false;
    for (let i = 0; i < 40; i++) { busy(2000); await vi.advanceTimersByTimeAsync(2000); told ||= host.allActivities().some((a) => a.key === "alert"); } // thẻ tự hết sau 20 giây
    expect(told).toBe(true);
    await host.stopAll();
  });
});

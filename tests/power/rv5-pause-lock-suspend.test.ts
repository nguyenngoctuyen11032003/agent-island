import { beforeEach, describe, expect, it, vi } from "vitest";

const handlers = new Map<string, Set<() => void>>();
vi.mock("electron", () => ({
  powerMonitor: {
    on: (e: string, f: () => void) => { (handlers.get(e) ?? handlers.set(e, new Set()).get(e)!).add(f); },
    removeListener: (e: string, f: () => void) => { handlers.get(e)?.delete(f); },
    isOnBatteryPower: () => false,
  },
}));
const fire = (e: string) => handlers.get(e)?.forEach((f) => f());

describe("rv5: tạm dừng nền khi khóa + ngủ", () => {
  beforeEach(() => { handlers.clear(); vi.resetModules(); });

  it("khóa màn hình rồi ngủ rồi thức dậy: vẫn đang khóa thì chưa được chạy lại", async () => {
    const { createPowerModule, isSystemPaused } = await import("../../src/main/power");
    const m = createPowerModule(() => undefined);
    m.start({ settings: () => ({ powerSaver: "auto" }), setData: () => {} } as never);
    fire("lock-screen");
    expect(isSystemPaused()).toBe(true);
    fire("suspend");
    fire("resume"); // máy thức dậy nhưng vẫn ở màn hình khóa
    expect(isSystemPaused()).toBe(true);
    fire("unlock-screen");
    expect(isSystemPaused()).toBe(false);
    m.stop();
  });

  it("ngủ rồi thức dậy (không khóa) thì chạy lại; mở khóa khi còn ngủ không chạy lại", async () => {
    const { createPowerModule, isSystemPaused } = await import("../../src/main/power");
    const m = createPowerModule(() => undefined);
    m.start({ settings: () => ({ powerSaver: "auto" }), setData: () => {} } as never);
    fire("suspend");
    expect(isSystemPaused()).toBe(true);
    fire("resume");
    expect(isSystemPaused()).toBe(false);
    fire("lock-screen");
    fire("suspend");
    fire("unlock-screen");
    expect(isSystemPaused()).toBe(true);
    fire("resume");
    expect(isSystemPaused()).toBe(false);
    m.stop();
  });
});

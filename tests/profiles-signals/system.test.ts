import { describe, expect, it } from "vitest";
import { createProbeIdleSource, parseBatteryJson, parseIdleLine, powershellBatterySource, readBattery, readIdleSeconds, readLocked } from "../../src/main/profiles/system";

describe("readIdleSeconds / readLocked / readBattery (giao diện cắm)", () => {
  it("không có nguồn → null/false", async () => {
    expect(await readIdleSeconds(undefined)).toBeNull();
    expect(readLocked(undefined)).toBe(false);
    expect(await readBattery(undefined)).toBeNull();
  });
  it("idle: làm tròn xuống, âm/NaN/ném lỗi → null; chấp nhận Promise", async () => {
    expect(await readIdleSeconds({ read: () => 12.9 })).toBe(12);
    expect(await readIdleSeconds({ read: async () => 5 })).toBe(5);
    expect(await readIdleSeconds({ read: () => -1 })).toBeNull();
    expect(await readIdleSeconds({ read: () => NaN })).toBeNull();
    expect(await readIdleSeconds({ read: () => { throw new Error("x"); } })).toBeNull();
  });
  it("khóa máy: lỗi → false", () => {
    expect(readLocked({ isLocked: () => true })).toBe(true);
    expect(readLocked({ isLocked: () => { throw new Error("x"); } })).toBe(false);
  });
  it("pin: kẹp 0..100, làm tròn, lỗi → null", async () => {
    expect(await readBattery({ read: () => ({ percent: 42.6, charging: true }) })).toEqual({ percent: 43, charging: true });
    expect(await readBattery({ read: () => ({ percent: 180, charging: false }) })).toEqual({ percent: 100, charging: false });
    expect(await readBattery({ read: () => null })).toBeNull();
    expect(await readBattery({ read: () => ({ percent: NaN, charging: true }) })).toBeNull();
    expect(await readBattery({ read: async () => { throw new Error("x"); } })).toBeNull();
  });
});

describe("parseBatteryJson / powershellBatterySource", () => {
  it("một pin xả", () => expect(parseBatteryJson('{"EstimatedChargeRemaining":55,"BatteryStatus":1}')).toEqual({ percent: 55, charging: false }));
  it("đang sạc / cắm điện", () => {
    expect(parseBatteryJson('{"EstimatedChargeRemaining":55,"BatteryStatus":2}')!.charging).toBe(true);
    expect(parseBatteryJson('{"EstimatedChargeRemaining":55,"BatteryStatus":6}')!.charging).toBe(true);
  });
  it("hai pin: trung bình; sạc nếu một trong hai sạc", () => {
    expect(parseBatteryJson('[{"EstimatedChargeRemaining":40,"BatteryStatus":1},{"EstimatedChargeRemaining":60,"BatteryStatus":6}]')).toEqual({ percent: 50, charging: true });
  });
  it("không có pin / rác → null", () => {
    for (const s of ["", "  ", "null", "[]", "rác", '{"BatteryStatus":2}']) expect(parseBatteryJson(s)).toBeNull();
  });
  it("powershellBatterySource dùng lệnh tiêm", async () => {
    const cmds: string[] = [];
    const src = powershellBatterySource(async (c) => { cmds.push(c); return '{"EstimatedChargeRemaining":19,"BatteryStatus":1}'; });
    expect(await src.read()).toEqual({ percent: 19, charging: false });
    expect(cmds[0]).toContain("Win32_Battery");
  });
});

describe("idle probe", () => {
  it("parseIdleLine", () => {
    expect(parseIdleLine('{"idle":7}')).toBe(7);
    expect(parseIdleLine('{"idle":null}')).toBeNull();
    expect(parseIdleLine("rác")).toBeUndefined();
    expect(parseIdleLine('{"x":1}')).toBeUndefined();
  });
  it("createProbeIdleSource: đọc dòng mới nhất, quá cũ thì null, dừng thì null", () => {
    let t = 0;
    let onLine!: (l: string) => void;
    const writes: string[] = [];
    const src = createProbeIdleSource({
      now: () => t, intervalMs: 1000, writeScript: (n) => { writes.push(n); return "C:\\x.ps1"; },
      spawnFn: (() => { const { EventEmitter } = require("node:events"); const { PassThrough } = require("node:stream"); const p = new EventEmitter(); p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin = new PassThrough(); p.kill = () => {}; onLine = (l) => p.stdout.write(l + "\n"); return p; }) as never,
    });
    expect(src.read()).toBeNull();
    src.start();
    expect(writes).toEqual(["profile-idle.ps1"]);
    onLine('{"idle":42}');
    expect(src.read()).toBe(42);
    t = 4000; expect(src.read()).toBe(42); // 3 × 1000 + 2000 = 5000 ms còn hạn
    t = 6000; expect(src.read()).toBeNull();
    src.stop();
    expect(src.read()).toBeNull();
  });
});

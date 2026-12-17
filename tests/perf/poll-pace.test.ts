import { describe, expect, it } from "vitest";
import { batteryIntervalMs, callsIntervalMs, foregroundIntervalMs, systemTickMs } from "../../src/core/poll-pace";

describe("poll-pace", () => {
  it("cuộc gọi: 10 s thường, 30 s tiết kiệm pin, dừng khi khóa/ngủ", () => {
    expect(callsIntervalMs({ saving: false, paused: false })).toBe(10_000);
    expect(callsIntervalMs({ saving: true, paused: false })).toBe(30_000);
    expect(callsIntervalMs({ saving: false, paused: true })).toBeNull();
  });
  it("hệ thống: 2 s khi bung, tối thiểu 12 s khi thu gọn, 36 s khi tiết kiệm pin", () => {
    expect(systemTickMs({ expanded: true, saving: false, paused: false })).toBe(2000);
    expect(systemTickMs({ expanded: true, saving: true, paused: false })).toBe(2000);
    expect(systemTickMs({ expanded: false, saving: false, paused: false })).toBe(12_000);
    expect(systemTickMs({ expanded: false, saving: true, paused: false })).toBe(36_000);
    expect(systemTickMs({ expanded: true, saving: false, paused: true })).toBeNull();
  });
  it("pin: 5 phút thường, 15 phút tiết kiệm", () => {
    expect(batteryIntervalMs(false)).toBe(300_000);
    expect(batteryIntervalMs(true)).toBe(900_000);
  });
  it("tiền cảnh: 500 ms thường, nới khi tiết kiệm/rảnh/khóa, dừng khi ngủ", () => {
    const b = { saving: false, locked: false, idleSec: 0, suspended: false };
    expect(foregroundIntervalMs(b)).toBe(500);
    expect(foregroundIntervalMs({ ...b, saving: true })).toBe(1000);
    expect(foregroundIntervalMs({ ...b, idleSec: 120 })).toBe(2000);
    expect(foregroundIntervalMs({ ...b, locked: true })).toBe(5000);
    expect(foregroundIntervalMs({ ...b, suspended: true })).toBeNull();
  });
});

import { createForegroundWatch, type ForegroundProbe } from "../../src/main/profiles/foreground";
describe("ForegroundWatch.setPace", () => {
  it("đổi nhịp thì khởi động lại probe với nhịp mới; null thì dừng, không tự bật lại", () => {
    const starts: number[] = []; let stops = 0;
    const probe: ForegroundProbe = { start(o) { starts.push(o.intervalMs); return () => { stops++; }; } };
    const w = createForegroundWatch({ probe, onChange() {} });
    w.start();
    w.setPace(5000);
    w.setPace(5000);
    w.setPace(null);
    expect(starts).toEqual([500, 5000]);
    expect(stops).toBe(2);
    w.setPace(500);
    expect(starts).toEqual([500, 5000, 500]);
    w.stop();
  });
});

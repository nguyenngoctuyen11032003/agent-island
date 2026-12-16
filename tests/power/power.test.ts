import { describe, expect, it } from "vitest";
import { ECO_FACTOR, ecoInterval, LOW_BATTERY_PCT, powerOf, sanitizePowerMode, shouldSave } from "../../src/core/power";

describe("tiết kiệm pin: quyết định", () => {
  it("auto: bật khi rút sạc", () => {
    expect(shouldSave("auto", { onBattery: true, pct: 90 })).toBe(true);
    expect(shouldSave("auto", { onBattery: false, pct: 90 })).toBe(false);
  });
  it("auto: bật khi pin dưới 30 % kể cả đang cắm sạc", () => {
    expect(shouldSave("auto", { onBattery: false, pct: LOW_BATTERY_PCT - 1 })).toBe(true);
    expect(shouldSave("auto", { onBattery: false, pct: LOW_BATTERY_PCT })).toBe(false);
  });
  it("auto: không có pin / số liệu hỏng thì chỉ theo nguồn điện", () => {
    expect(shouldSave("auto", { onBattery: false })).toBe(false);
    expect(shouldSave("auto", { onBattery: false, pct: Number.NaN })).toBe(false);
    expect(shouldSave("auto", { onBattery: false, pct: -1 })).toBe(false);
  });
  it("on / off bỏ qua trạng thái pin", () => {
    expect(shouldSave("on", { onBattery: false, pct: 100 })).toBe(true);
    expect(shouldSave("off", { onBattery: true, pct: 5 })).toBe(false);
  });
});

describe("tiết kiệm pin: dữ liệu chưa tin cậy", () => {
  it("sanitizePowerMode chỉ nhận auto/on/off", () => {
    expect(sanitizePowerMode("on")).toBe("on");
    expect(sanitizePowerMode("off", "auto")).toBe("off");
    expect(sanitizePowerMode("ON")).toBe("auto");
    expect(sanitizePowerMode(undefined, "off")).toBe("off");
    expect(sanitizePowerMode({ toString: () => "on" })).toBe("auto");
  });
  it("powerOf đọc snapshot an toàn", () => {
    expect(powerOf(undefined)).toBeUndefined();
    expect(powerOf({ saving: "yes" })).toBeUndefined();
    expect(powerOf({ saving: true, mode: "weird", onBattery: 1, pct: 40 })).toEqual({ mode: "auto", saving: true, onBattery: false, pct: 40 });
  });
});

describe("tiết kiệm pin: chu kỳ poll", () => {
  it("giữ nguyên khi bình thường, nhân hệ số khi tiết kiệm", () => {
    expect(ecoInterval(5000, false)).toBe(5000);
    expect(ecoInterval(5000, true)).toBe(5000 * ECO_FACTOR);
    expect(ecoInterval(5000, true, 2, 8000)).toBe(8000);
  });
});

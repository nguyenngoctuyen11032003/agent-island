// Tắt "Ẩn island khỏi ảnh chụp" thì island phải có trong ảnh: không mặc định ẩn nào khác được bật sẵn.
import { describe, expect, it } from "vitest";
import { DEFAULTS, migrateCaptureOptIn1 } from "../src/main/settings";
import { loadFeatures } from "../src/main/settings-fragments";

describe("island trong ảnh chụp theo mặc định", () => {
  it("cài mới: không bật che khỏi ảnh chụp ở đâu cả", () => {
    expect(DEFAULTS.hideFromCapture).toBe(false);
    expect((loadFeatures(undefined) as { smart: { hideOnCapture: boolean } }).smart.hideOnCapture).toBe(false);
  });
  it("config cũ còn true mặc định → tắt một lần; tự bật lại thì giữ", () => {
    const old = { features: { smart: { hideOnCapture: true } } };
    migrateCaptureOptIn1(old);
    expect(old.features.smart.hideOnCapture).toBe(false);
    const again = { captureOptIn1: true, features: { smart: { hideOnCapture: true } } };
    migrateCaptureOptIn1(again);
    expect(again.features.smart.hideOnCapture).toBe(true);
  });
});

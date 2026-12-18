import { describe, expect, it } from "vitest";
import { DEFAULT_SMART_SETTINGS } from "../../src/core/smart-settings";
import { FRAGMENTS, fragmentOf, loadFeatures, mergeFeatures } from "../../src/main/settings-fragments";
import smart from "../../src/main/settings-fragments/smart";

describe("mảnh cài đặt smart", () => {
  it("đã đăng ký đúng một lần, mặc định an toàn", () => {
    expect(FRAGMENTS.filter((f) => f.ns === "smart")).toHaveLength(1);
    expect(smart.defaults).toEqual(DEFAULT_SMART_SETTINGS);
    expect(fragmentOf({ features: loadFeatures(undefined) }, smart)).toEqual(DEFAULT_SMART_SETTINGS);
  });
  it("dữ liệu hỏng/độc → về mặc định từng trường, không ném lỗi", () => {
    for (const raw of [null, 5, "x", [], { enabled: "yes", captureAction: "explode", overrides: "no" }, { overrides: [{ app: "a\u0000b", mode: "orb" }, null, 3] }]) {
      expect(smart.validate(raw, DEFAULT_SMART_SETTINGS)).toEqual(DEFAULT_SMART_SETTINGS);
    }
  });
  it("giữ cài đặt hợp lệ của người dùng, ghi đè được kiểm chặt", () => {
    const v = smart.validate({ enabled: false, hideOnCapture: false, captureAction: "hide", orbOnGame: false, overrides: [{ app: "Code.exe", mode: "orb" }, { app: "x", mode: "nope" }] }, DEFAULT_SMART_SETTINGS);
    expect(v).toMatchObject({ enabled: false, hideOnCapture: false, captureAction: "hide", orbOnGame: false, orbOnAssistantUnpinned: true, overrides: [{ app: "code", mode: "orb" }] });
  });
  it("mergeFeatures vá từng trường và vẫn kiểm", () => {
    const f0 = loadFeatures(undefined);
    const f1 = mergeFeatures(f0, { smart: { orbOnGame: false, captureAction: "bad", overrides: [{ app: "obs64", mode: "normal" }] } });
    expect(fragmentOf({ features: f1 }, smart)).toMatchObject({ orbOnGame: false, captureAction: "protect", overrides: [{ app: "obs64", mode: "normal" }] });
  });
  it("có dataNotice vi + en cho trang Riêng tư & dữ liệu", () => {
    expect(smart.dataNotice?.vi.length).toBeGreaterThan(20);
    expect(smart.dataNotice?.en.length).toBeGreaterThan(20);
  });
});

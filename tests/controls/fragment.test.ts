import { describe, expect, it } from "vitest";
import controls from "../../src/main/settings-fragments/controls";

describe("fragment cài đặt controls", () => {
  it("mặc định", () => {
    expect(controls.validate(undefined, controls.defaults)).toEqual({ mirrorFlip: true, wifiScan: true, appVolumes: true });
  });
  it("giữ trường hợp lệ, trường sai lấy fallback, bỏ khóa lạ", () => {
    const fb = { mirrorFlip: true, wifiScan: false, appVolumes: true };
    expect(controls.validate({ mirrorFlip: false, wifiScan: "yes", junk: 1 }, fb)).toEqual({ mirrorFlip: false, wifiScan: false, appVolumes: true });
  });
});

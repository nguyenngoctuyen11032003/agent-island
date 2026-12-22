import { describe, expect, it } from "vitest";
import controls from "../../src/main/settings-fragments/controls";

describe("fragment cài đặt controls", () => {
  it("mặc định", () => {
    expect(controls.validate(undefined, controls.defaults)).toEqual({ wifiScan: true, appVolumes: true });
  });
  it("giữ trường hợp lệ, trường sai lấy fallback, bỏ khóa lạ", () => {
    const fb = { wifiScan: false, appVolumes: true };
    expect(controls.validate({ wifiScan: "yes", junk: 1 }, fb)).toEqual({ wifiScan: false, appVolumes: true });
  });
});

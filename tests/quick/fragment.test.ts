import { describe, expect, it } from "vitest";
import { QUICK_TOOLS } from "../../src/core/m8-types";
import quick, { DEFAULT_QUICK_X } from "../../src/main/settings-fragments/quick";

describe("mảnh cài đặt quick", () => {
  it("mặc định: không bật gì, không nhóm, hai đồng hồ, thư mục chụp rỗng", () => {
    expect(DEFAULT_QUICK_X.enabled).toEqual([]);
    expect(DEFAULT_QUICK_X.groups).toEqual([]);
    expect(DEFAULT_QUICK_X.clocks).toEqual(["Asia/Ho_Chi_Minh", "UTC"]);
    expect(DEFAULT_QUICK_X.shotDir).toBe("");
  });
  it("kiểm: id lạ bị bỏ, nhóm lạ bị bỏ, trùng gộp", () => {
    const v = quick.validate({ enabled: ["clocks", "clocks", "hack", 3], groups: ["dev", "x"] }, DEFAULT_QUICK_X);
    expect(v.enabled).toEqual(["clocks"]);
    expect(v.groups).toEqual(["dev"]);
    for (const t of v.enabled) expect(QUICK_TOOLS).toContain(t);
  });
  it("múi giờ sai bị bỏ, chuẩn hóa chữ, không quá 12", () => {
    const v = quick.validate({ clocks: ["asia/tokyo", "Mars/Base", "UTC", "utc", ...Array.from({ length: 20 }, (_, i) => `Etc/GMT+${(i % 12) + 1}`)] }, DEFAULT_QUICK_X);
    expect(v.clocks.slice(0, 2)).toEqual(["Asia/Tokyo", "UTC"]);
    expect(v.clocks.length).toBeLessThanOrEqual(12);
    expect(v.clocks).not.toContain("Mars/Base");
  });
  it("shotDir: tuyệt đối thì giữ, tương đối/rác thì giữ giá trị đang dùng, rỗng = mặc định", () => {
    const cur = { ...DEFAULT_QUICK_X, shotDir: "D:\\Old" };
    expect(quick.validate({ shotDir: "E:\\Shots" }, cur).shotDir).toBe("E:\\Shots");
    expect(quick.validate({ shotDir: "..\\x" }, cur).shotDir).toBe("D:\\Old");
    expect(quick.validate({ shotDir: 5 }, cur).shotDir).toBe("D:\\Old");
    expect(quick.validate({ shotDir: "" }, cur).shotDir).toBe("");
    expect(quick.validate({}, cur).shotDir).toBe("D:\\Old");
  });
  it("dữ liệu hỏng → mặc định, không ném", () => {
    for (const raw of [null, undefined, 5, "x", [], { enabled: "no", clocks: 3 }]) expect(() => quick.validate(raw, DEFAULT_QUICK_X)).not.toThrow();
    expect(quick.validate(null, DEFAULT_QUICK_X)).toEqual(DEFAULT_QUICK_X);
  });
});

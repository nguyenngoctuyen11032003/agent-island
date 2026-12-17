import { describe, expect, it } from "vitest";
import { describeColor, hexToRgb, hslToRgb, normalizeHex, pushRecent, quickPalette, RECENT_COLORS_MAX, rgbToHex, rgbToHsl } from "../../src/core/quick-color";

describe("định dạng màu", () => {
  it("normalizeHex: #abc, abc, chữ hoa; sai → null", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("ff8800")).toBe("#ff8800");
    expect(normalizeHex(" #FF8800 ")).toBe("#ff8800");
    for (const bad of ["", "#12", "#12345", "#gggggg", "#1234567", 5, null, undefined, "rgb(1,2,3)"]) expect(normalizeHex(bad)).toBeNull();
  });
  it("hex ↔ rgb ↔ hsl với các màu đã biết", () => {
    expect(hexToRgb("#ff0000")).toEqual({ r: 255, g: 0, b: 0 });
    expect(rgbToHsl({ r: 255, g: 0, b: 0 })).toEqual({ h: 0, s: 100, l: 50 });
    expect(rgbToHsl({ r: 0, g: 128, b: 0 })).toEqual({ h: 120, s: 100, l: 25 });
    expect(rgbToHsl({ r: 255, g: 255, b: 255 })).toEqual({ h: 0, s: 0, l: 100 });
    expect(rgbToHsl({ r: 0, g: 0, b: 0 })).toEqual({ h: 0, s: 0, l: 0 });
    expect(rgbToHsl({ r: 0, g: 0, b: 255 })).toEqual({ h: 240, s: 100, l: 50 });
    expect(hslToRgb({ h: 210, s: 50, l: 50 })).toEqual({ r: 64, g: 128, b: 191 });
    expect(rgbToHex({ r: 64, g: 128, b: 191 })).toBe("#4080bf");
    expect(rgbToHex({ r: 300, g: -5, b: 0.4 })).toBe("#ff0000");
  });
  it("describeColor trả {hex, rgb, hsl}", () => {
    expect(describeColor("#4080BF")).toEqual({ hex: "#4080bf", rgb: "rgb(64, 128, 191)", hsl: "hsl(210, 50%, 50%)" });
    expect(describeColor("zzz")).toBeNull();
  });
});

describe("màu gần đây", () => {
  it("mới nhất trước, bỏ trùng (không phân biệt hoa/thường), tối đa 10", () => {
    let l: string[] = [];
    for (let i = 0; i < 14; i++) l = pushRecent(l, rgbToHex({ r: i * 10, g: 0, b: 0 }));
    expect(l).toHaveLength(RECENT_COLORS_MAX);
    expect(l[0]).toBe("#820000");
    l = pushRecent(l, "#000000"); // đã bị đẩy ra: vào lại ở đầu
    expect(l[0]).toBe("#000000");
    const again = pushRecent(l, "#820000".toUpperCase());
    expect(again[0]).toBe("#820000");
    expect(again.filter((c) => c === "#820000")).toHaveLength(1);
  });
  it("màu sai bị bỏ qua, không đổi danh sách", () => {
    expect(pushRecent(["#111111"], "oops")).toEqual(["#111111"]);
  });
});

describe("bảng màu nhanh", () => {
  it("16 màu hợp lệ, không trùng, ổn định giữa các lần gọi", () => {
    const p = quickPalette();
    expect(p).toHaveLength(16);
    expect(new Set(p).size).toBe(16);
    for (const c of p) expect(normalizeHex(c)).toBe(c);
    expect(quickPalette()).toEqual(p);
  });
});

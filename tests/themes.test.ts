import { describe, expect, it } from "vitest";
import { THEMES, themeOf } from "../src/core/themes";

describe("giao diện của đảo", () => {
  it("mã lạ rơi về giao diện cổ điển", () => {
    expect(themeOf("khong-co").id).toBe("classic");
    expect(themeOf("forest").id).toBe("forest");
  });
  // Umbra đọc thẳng `bg` làm màu da: phải đúng dạng #rrggbb và rất tối
  it("nền giao diện nào cũng là #rrggbb rất tối", () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    for (const t of THEMES) {
      expect(t.bg, t.id).toMatch(/^#[0-9a-f]{6}$/);
      const n = parseInt(t.bg.slice(1), 16);
      expect(Math.max(n >> 16, (n >> 8) & 255, n & 255), t.id).toBeLessThan(24);
    }
  });
});

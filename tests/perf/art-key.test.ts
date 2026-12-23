import { describe, expect, it } from "vitest";
import { artKey } from "../../src/renderer/art";

// Bộ nhớ màu ảnh bìa giữ 31 bài gần nhất. Khóa từng là CẢ data URL (ảnh tới 1,5 MB = 2 triệu ký tự) nên nghe nhạc lâu là giữ lại hàng chục MB trong giao diện.
describe("khóa màu ảnh bìa", () => {
  const url = (seed: number, n = 400_000) => "data:image/jpeg;base64," + Array.from({ length: n / 8 }, (_, i) => ((Math.imul(i + seed, 2654435761) >>> 0).toString(36) + "00000000").slice(0, 8)).join("");
  it("ngắn dù ảnh lớn; cùng ảnh cùng khóa; ảnh khác (kể cả cùng độ dài) khác khóa", () => {
    const keys = Array.from({ length: 40 }, (_, i) => artKey(url(i * 7919)));
    expect(Math.max(...keys.map((k) => k.length))).toBeLessThan(40);
    expect(new Set(keys).size).toBe(40);
    expect(artKey(url(1))).toBe(artKey(url(1)));
  });
  it("URL ngắn giữ nguyên", () => expect(artKey("https://x/y.png")).toBe("https://x/y.png"));
});

import { describe, expect, it } from "vitest";
import { placeOverlay, cornerRect, scaledSize, AVOID_PAD } from "../../src/core/cu";
import { prng } from "./core-helpers";

const area = { x: 0, y: 0, width: 1920, height: 1040 };
const size = { width: 380, height: 72 };
describe("vị trí overlay", () => {
  it("mặc định góc trên-phải, trong vùng làm việc", () => {
    const r = placeOverlay(area, size, "top-right"); expect(r.corner).toBe("top-right"); expect(r.rect).toEqual({ x: 1920 - 380 - 12, y: 12, width: 380, height: 72 });
  });
  it("điểm sắp thao tác gần overlay → chuyển sang góc khác, không chồng lên điểm", () => {
    const p = { x: 1800, y: 40 }; const r = placeOverlay(area, size, "top-right", p);
    expect(r.corner).not.toBe("top-right"); const q = r.rect; expect(p.x < q.x - AVOID_PAD || p.x >= q.x + q.width + AVOID_PAD || p.y < q.y - AVOID_PAD || p.y >= q.y + q.height + AVOID_PAD).toBe(true);
  });
  it("điểm xa overlay → giữ nguyên góc (không nhảy lung tung)", () => { expect(placeOverlay(area, size, "bottom-left", { x: 900, y: 500 }).corner).toBe("bottom-left"); });
  it("thuộc tính: kết quả luôn nằm trọn trong vùng làm việc và không che điểm (khi còn góc trống)", () => {
    const r = prng(77);
    for (let i = 0; i < 500; i++) {
      const a = { x: r.int(-2000, 2000), y: r.int(-500, 500), width: r.int(1000, 3000), height: r.int(700, 1600) }; const sz = { width: 380, height: r.pick([72, 190, 230]) };
      const p = { x: a.x + r.int(0, a.width), y: a.y + r.int(0, a.height) }; const res = placeOverlay(a, sz, r.pick(["top-right", "bottom-right", "bottom-left", "top-left"] as const), p);
      expect(res.rect.x).toBeGreaterThanOrEqual(a.x); expect(res.rect.y).toBeGreaterThanOrEqual(a.y); expect(res.rect.x + res.rect.width).toBeLessThanOrEqual(a.x + a.width); expect(res.rect.y + res.rect.height).toBeLessThanOrEqual(a.y + a.height);
      const hit = p.x >= res.rect.x - AVOID_PAD && p.x < res.rect.x + res.rect.width + AVOID_PAD && p.y >= res.rect.y - AVOID_PAD && p.y < res.rect.y + res.rect.height + AVOID_PAD;
      const anyFree = (["top-right", "bottom-right", "bottom-left", "top-left"] as const).some((c) => { const q = cornerRect(a, sz, c); return !(p.x >= q.x - AVOID_PAD && p.x < q.x + q.width + AVOID_PAD && p.y >= q.y - AVOID_PAD && p.y < q.y + q.height + AVOID_PAD); });
      if (anyFree) expect(hit).toBe(false);
    }
  });
});

describe("kích thước overlay theo cỡ chữ", () => {
  const base = { width: 380, height: 230 };
  it("100% giữ nguyên; 150% nhân 1,5", () => {
    expect(scaledSize(base, 1, area)).toEqual(base);
    expect(scaledSize(base, 1.5, area)).toEqual({ width: 570, height: 345 });
  });
  it("kẹp trong 1–2 lần và không vượt 90% vùng làm việc; giá trị lạ về 1", () => {
    expect(scaledSize(base, 5, area)).toEqual({ width: 760, height: 460 });
    expect(scaledSize(base, 0.2, area)).toEqual(base);
    expect(scaledSize(base, Number.NaN, area)).toEqual(base);
    expect(scaledSize(base, 2, { width: 600, height: 400 })).toEqual({ width: 540, height: 360 });
  });
});

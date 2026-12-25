import { describe, expect, it } from "vitest";
import { inRects, loopDiff, nearest, nearestBody, perimeter, pointAt, type VenomBody } from "../../src/core/venom-geometry";

const PILL: VenomBody = { x: 100, y: 8, w: 112, h: 36, r: 18 };
const ORB: VenomBody = { x: 0, y: 0, w: 60, h: 60, r: 30 };
const TALL: VenomBody = { x: 0, y: 0, w: 200, h: 48, r: 18 }; // cỡ chữ 200%: r < h/2

describe("hình học thân venom", () => {
  it("chu vi: viên thuốc = 2*(w-2r) + 2*pi*r; tròn = 2*pi*r; bo góc nhỏ có thêm hai cạnh đứng", () => {
    expect(perimeter(PILL)).toBeCloseTo(2 * 76 + 2 * Math.PI * 18, 6);
    expect(perimeter(ORB)).toBeCloseTo(2 * Math.PI * 30, 6);
    expect(perimeter(TALL)).toBeCloseTo(2 * 164 + 2 * 12 + 2 * Math.PI * 18, 6);
  });
  it("pointAt(0) là đầu cạnh trên, pháp tuyến hướng lên; nửa chu vi là điểm đối xứng", () => {
    expect(pointAt(PILL, 0)).toMatchObject({ x: 118, y: 8, nx: 0, ny: -1 });
    const half = pointAt(PILL, perimeter(PILL) / 2);
    expect(half.x).toBeCloseTo(194, 6); expect(half.y).toBeCloseTo(44, 6); expect(half.ny).toBeCloseTo(1, 6);
  });
  it("pointAt cuộn vòng với s âm và s lớn hơn chu vi", () => {
    const P = perimeter(PILL);
    expect(pointAt(PILL, -10).x).toBeCloseTo(pointAt(PILL, P - 10).x, 6);
    expect(pointAt(PILL, P + 5).y).toBeCloseTo(pointAt(PILL, 5).y, 6);
  });
  it("nearest: dưới giữa viên thuốc 50 px cho dist 50; trong thân cho dist âm; ngoài góc đo theo cung", () => {
    expect(nearest(PILL, { x: 156, y: 94 }).dist).toBeCloseTo(50, 6);
    expect(nearest(PILL, { x: 156, y: 26 }).dist).toBeLessThan(0);
    expect(nearest(ORB, { x: 30 + 80, y: 30 }).dist).toBeCloseTo(50, 6);
  });
  it("nearest().s khớp với pointAt: điểm trả về cách p đúng bằng dist", () => {
    for (const p of [{ x: 300, y: 100 }, { x: 60, y: 0 }, { x: 156, y: 200 }, { x: -40, y: 30 }]) {
      for (const b of [PILL, ORB, TALL]) {
        const n = nearest(b, p), q = pointAt(b, n.s);
        expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(Math.abs(n.dist), 4);
      }
    }
  });
  it("loopDiff đi đường ngắn qua điểm nối 0/P", () => {
    const P = perimeter(PILL);
    expect(loopDiff(PILL, P - 5, 5)).toBeCloseTo(10, 6);
    expect(loopDiff(PILL, 5, P - 5)).toBeCloseTo(-10, 6);
  });
  it("r lớn hơn nửa cạnh ngắn được kẹp lại, không ra NaN", () => {
    const b = { x: 0, y: 0, w: 40, h: 20, r: 99 };
    expect(Number.isFinite(perimeter(b))).toBe(true);
    expect(perimeter(b)).toBeCloseTo(2 * 20 + 2 * Math.PI * 10, 6);
  });
  it("nearestBody chọn bong bóng gần hơn; mảng rỗng trả -1", () => {
    const a: VenomBody = { x: 0, y: 0, w: 128, h: 36, r: 18 }, b: VenomBody = { x: 136, y: 0, w: 36, h: 36, r: 18 };
    expect(nearestBody([a, b], { x: 160, y: 80 })).toBe(1);
    expect(nearestBody([], { x: 0, y: 0 })).toBe(-1);
  });
  it("inRects: mép tính là trong", () => {
    expect(inRects([{ x: 0, y: 0, w: 10, h: 10 }], { x: 10, y: 10 })).toBe(true);
    expect(inRects([{ x: 0, y: 0, w: 10, h: 10 }], { x: 11, y: 5 })).toBe(false);
  });
});

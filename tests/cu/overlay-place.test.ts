import { describe, expect, it } from "vitest";
import { displayAtPhys, physicalToDip, type DisplayMap } from "../../src/core/cu";
import { prng } from "./core-helpers";

// Toạ độ của executor là VẬT LÝ (pixel), còn bounds cửa sổ Electron tính bằng DIP. Ở DPI khác 100% phải quy đổi, nếu không lá chắn
// xuyên chuột của island so nhầm điểm sắp nhấp.

const mapFor = (scale: number, w = 1920, h = 1080): DisplayMap[] => [{ phys: { x: 0, y: 0, width: w, height: h }, dip: { x: 0, y: 0, width: Math.round(w / scale), height: Math.round(h / scale) } }];

describe("physicalToDip (D-F4)", () => {
  it.each([[1, 1800, 40], [1.25, 1800, 40], [1.5, 1800, 40], [2, 1800, 40]])("tỉ lệ %s: điểm vật lý (%i,%i) → DIP = vật lý / tỉ lệ", (scale, x, y) => {
    const p = physicalToDip({ x, y }, mapFor(scale)); expect(p.x).toBeCloseTo(x / scale, 0); expect(p.y).toBeCloseTo(y / scale, 0);
  });
  it("hai màn hình khác tỉ lệ: màn thứ hai bên phải (vật lý x từ 1920, DIP x từ 1536): quy đổi theo màn chứa điểm", () => {
    const maps: DisplayMap[] = [
      { phys: { x: 0, y: 0, width: 1920, height: 1080 }, dip: { x: 0, y: 0, width: 1536, height: 864 } },
      { phys: { x: 1920, y: 0, width: 3840, height: 2160 }, dip: { x: 1536, y: 0, width: 1920, height: 1080 } },
    ];
    expect(physicalToDip({ x: 1920 + 400, y: 200 }, maps)).toEqual({ x: 1536 + 200, y: 100 });
    expect(physicalToDip({ x: 960, y: 540 }, maps)).toEqual({ x: 768, y: 432 });
  });
  it("điểm ngoài mọi màn hình → dùng màn gần nhất (không ném); không có màn hình → giữ nguyên", () => {
    const m = mapFor(1.5); expect(physicalToDip({ x: 5000, y: 10 }, m).x).toBeGreaterThan(1280 - 1);
    expect(physicalToDip({ x: 7, y: 9 }, [])).toEqual({ x: 7, y: 9 });
  });
  it("thuộc tính: khứ hồi DIP → vật lý → DIP lệch ≤ 1 DIP ở mọi tỉ lệ", () => {
    const r = prng(5);
    for (let i = 0; i < 300; i++) {
      const scale = r.pick([1, 1.25, 1.5, 1.75, 2, 2.5]); const m = mapFor(scale); const dx = r.int(0, m[0]!.dip.width - 1), dy = r.int(0, m[0]!.dip.height - 1);
      const back = physicalToDip({ x: Math.round(dx * scale), y: Math.round(dy * scale) }, m); expect(Math.abs(back.x - dx)).toBeLessThanOrEqual(1); expect(Math.abs(back.y - dy)).toBeLessThanOrEqual(1);
    }
  });
  it("displayAtPhys: màn chứa điểm, điểm ngoài thì màn gần nhất, không có màn thì null/undefined", () => {
    const m = mapFor(1.5);
    expect(displayAtPhys({ x: 10, y: 10 }, m)).toBe(m[0]);
    expect(displayAtPhys({ x: -50, y: 10 }, m)).toBe(m[0]);
    expect(displayAtPhys({ x: 1, y: 1 }, [])).toBeFalsy();
  });
});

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

// D-F4: executor đưa toạ độ VẬT LÝ (pixel) cho overlay.avoid, trong khi cửa sổ overlay/workArea tính bằng DIP. Ở DPI ≠ 100% phải quy đổi,
// nếu không điểm sắp nhấp rơi vào overlay mà overlay không né ("nhấp xuyên" vào nút Cho phép/Dừng).
import { physicalToDip, type DisplayMap } from "../../src/core/cu";

const mapFor = (scale: number, w = 1920, h = 1080): DisplayMap[] => [{ phys: { x: 0, y: 0, width: w, height: h }, dip: { x: 0, y: 0, width: Math.round(w / scale), height: Math.round(h / scale) } }];

describe("physicalToDip (D-F4)", () => {
  it.each([[1, 1800, 40], [1.25, 1800, 40], [1.5, 1800, 40], [2, 1800, 40]])("tỉ lệ %s: điểm vật lý (%i,%i) → DIP = vật lý / tỉ lệ", (scale, x, y) => {
    const p = physicalToDip({ x, y }, mapFor(scale)); expect(p.x).toBeCloseTo(x / scale, 0); expect(p.y).toBeCloseTo(y / scale, 0);
  });
  it.each([1.25, 1.5, 2])("tỉ lệ %s: điểm đúng chỗ overlay (góc trên-phải) → overlay NÉ sang góc khác; trước khi quy đổi thì không né (lỗi cũ)", (scale) => {
    const dispW = Math.round(1920 / scale), dispH = Math.round(1080 / scale); const workArea = { x: 0, y: 0, width: dispW, height: dispH - 40 };
    const cur = cornerRect(workArea, size, "top-right"); const physPoint = { x: Math.round((cur.x + cur.width / 2) * scale), y: Math.round((cur.y + cur.height / 2) * scale) };
    const wrong = placeOverlay(workArea, size, "top-right", physPoint); // lỗi cũ: đưa thẳng pixel vật lý
    const right = placeOverlay(workArea, size, "top-right", physicalToDip(physPoint, mapFor(scale)));
    expect(right.corner).not.toBe("top-right");
    expect(wrong.corner).toBe("top-right"); // chứng minh test bắt đúng lỗi cũ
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
});

import { describe, expect, it } from "vitest";
import { displayAtPhys, glides, physicalToDip, placePointer, pointerSize, pointerVerb, slideAt, slideMs, startSlide, type CuAction, type DisplayMap, type Rect } from "../../src/core/cu";
import { prng } from "./core-helpers";

/** Điểm nóng (đầu mũi tên, tâm vòng khoanh) = tâm cửa sổ. */
const hotOf = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const inside = (r: Rect, p: { x: number; y: number }) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
const one = (scale: number, x = 0, y = 0, w = 1920, h = 1080, dx = Math.round(x / scale), dy = Math.round(y / scale)): DisplayMap => ({ phys: { x, y, width: w, height: h }, dip: { x: dx, y: dy, width: Math.round(w / scale), height: Math.round(h / scale) } });

describe("dấu chỉ vị trí: đặt cửa sổ nhỏ đúng điểm", () => {
  it.each([1, 1.25, 1.5, 1.75, 2])("DPI %s: đầu mũi tên trùng điểm sắp bấm, lệch không quá nửa DIP, ở mọi chỗ trên màn hình", (scale) => {
    const m = one(scale), r = prng(5), size = pointerSize(1);
    for (let i = 0; i < 400; i++) {
      const phys = { x: r.int(0, 1919), y: r.int(0, 1079) }, p = physicalToDip(phys, [m]), h = hotOf(placePointer(p, m.dip, size).rect), r2 = placePointer(p, m.dip, size).rect;
      expect(Math.abs(h.x - p.x)).toBeLessThanOrEqual(0.5); expect(Math.abs(h.y - p.y)).toBeLessThanOrEqual(0.5);
      expect(Number.isInteger(r2.x) && Number.isInteger(r2.y)).toBe(true);
      expect(Math.abs(h.x * scale - phys.x)).toBeLessThanOrEqual(scale); // quay lại pixel vật lý: lệch dưới một DIP
    }
  });
  it("nhãn nằm phải/dưới; sát mép phải hoặc đáy thì lật sang trái/lên trên, nhãn không ra ngoài màn hình", () => {
    const d = { x: 0, y: 0, width: 1536, height: 864 }, size = pointerSize(1);
    expect(placePointer({ x: 400, y: 300 }, d, size)).toMatchObject({ right: true, below: true });
    expect(placePointer({ x: 1530, y: 300 }, d, size)).toMatchObject({ right: false, below: true }); expect(placePointer({ x: 400, y: 860 }, d, size)).toMatchObject({ right: true, below: false }); expect(placePointer({ x: 1530, y: 860 }, d, size)).toMatchObject({ right: false, below: false });
    expect(hotOf(placePointer({ x: 1530, y: 860 }, d, size).rect)).toEqual({ x: 1530, y: 860 }); // lật nhãn không làm vòng khoanh xê dịch
  });
  it("thuộc tính: TÂM cửa sổ luôn trong màn hình chứa điểm (Windows chọn DPI theo màn chứa phần lớn cửa sổ), nhãn luôn nằm trọn trong màn hình đó, kể cả toạ độ âm và chữ 200%", () => {
    const r = prng(9);
    for (let i = 0; i < 600; i++) {
      const d = { x: r.int(-4000, 3000), y: r.int(-2000, 1500), width: r.int(900, 3840), height: r.int(600, 2160) }, size = pointerSize(r.pick([1, 1.25, 1.5, 2]));
      const p = { x: d.x + r.int(0, d.width - 1), y: d.y + r.int(0, d.height - 1) }, s = placePointer(p, d, size), h = hotOf(s.rect);
      expect(inside(d, h)).toBe(true);
      if (s.right) expect(s.rect.x + size.width).toBeLessThanOrEqual(d.x + d.width + 1); else expect(s.rect.x).toBeGreaterThanOrEqual(d.x - 1);
      if (s.below) expect(s.rect.y + size.height).toBeLessThanOrEqual(d.y + d.height + 1); else expect(s.rect.y).toBeGreaterThanOrEqual(d.y - 1);
    }
  });
  it("cửa sổ nhỏ: dưới 3% màn 1080p ở chữ 100%, dưới 6% ở chữ 200%; cạnh chẵn để tâm rơi đúng điểm; giá trị lạ về 100%", () => {
    const a = pointerSize(1), b = pointerSize(2), px = 1920 * 1080; expect((a.width * a.height) / px).toBeLessThan(0.03); expect((b.width * b.height) / px).toBeLessThan(0.06);
    for (const f of [1, 1.1, 1.25, 1.37, 1.5, 1.75, 2]) { const s = pointerSize(f); expect(s.width % 2 + s.height % 2).toBe(0); }
    expect(pointerSize(Number.NaN)).toEqual(a); expect(pointerSize(0.2)).toEqual(a); expect(pointerSize(9)).toEqual(b);
  });
});

describe("dấu chỉ vị trí: màn hình chứa điểm", () => {
  const maps = [one(1.25), one(1, -1920, -200, 1920, 1080, -1920, -200), one(2, 1920, 0, 3840, 2160, 1536, 0)];
  it("chọn đúng màn, kể cả màn bên trái có toạ độ âm; điểm ngoài mọi màn lấy màn gần nhất; không có màn thì null", () => {
    expect(displayAtPhys({ x: 10, y: 10 }, maps)).toBe(maps[0]); expect(displayAtPhys({ x: -1, y: -150 }, maps)).toBe(maps[1]); expect(displayAtPhys({ x: 5000, y: 2000 }, maps)).toBe(maps[2]);
    expect(displayAtPhys({ x: -9000, y: 0 }, maps)).toBe(maps[1]); expect(displayAtPhys({ x: 1, y: 1 }, [])).toBeNull();
  });
  it("đổi toạ độ trên màn toạ độ âm và màn 200%", () => {
    expect(physicalToDip({ x: -960, y: 340 }, maps)).toEqual({ x: -960, y: 340 }); expect(physicalToDip({ x: 1920 + 1000, y: 500 }, maps)).toEqual({ x: 1536 + 500, y: 250 });
  });
});

describe("dấu chỉ vị trí: đường trượt", () => {
  it("trượt trong một màn, hoặc giữa hai màn cùng tỉ lệ; sang màn khác tỉ lệ thì nhảy thẳng (trượt qua ranh giới sẽ bị Windows đổi cỡ giữa đường)", () => {
    const a = one(1.25), b = one(1.25, 1920, 0), c = one(2, 1920, 0, 3840, 2160, 1536, 0);
    expect(glides(a, a)).toBe(true); expect(glides(a, b)).toBe(true); expect(glides(a, c)).toBe(false); expect(glides(null, a)).toBe(false);
  });
  it("thời gian theo quãng đường, trong khoảng 110–220 ms; gần như đứng yên thì không trượt", () => {
    expect(slideMs(0)).toBe(0); expect(slideMs(1.5)).toBe(0); expect(slideMs(20)).toBeGreaterThanOrEqual(110); expect(slideMs(20)).toBeLessThan(slideMs(600)); expect(slideMs(99_999)).toBe(220);
  });
  it("bắt đầu đúng điểm trước, kết thúc CHÍNH XÁC ở điểm mới, tiến đều một chiều, không vọt quá", () => {
    const s = startSlide({ x: 10, y: 500 }, { x: 910, y: 20 }, 1000); expect(slideAt(s, 1000)).toMatchObject({ x: 10, y: 500, done: false });
    let last = 10;
    for (let t = 1000; t <= 1000 + s.ms; t += 8) { const p = slideAt(s, t); expect(p.x).toBeGreaterThanOrEqual(last); expect(p.x).toBeLessThanOrEqual(910); expect(p.y).toBeGreaterThanOrEqual(20); last = p.x; }
    expect(slideAt(s, 1000 + s.ms)).toEqual({ x: 910, y: 20, done: true }); expect(slideAt(s, 99_999)).toEqual({ x: 910, y: 20, done: true });
  });
  it("mốc giờ lùi hoặc thời gian 0 không làm hỏng: đứng ở đầu, hoặc tới nơi luôn", () => {
    const s = startSlide({ x: 0, y: 0 }, { x: 100, y: 0 }, 1000); expect(slideAt(s, 0)).toMatchObject({ x: 0, y: 0, done: false });
    expect(slideAt(startSlide({ x: 0, y: 0 }, { x: 100, y: 0 }, 1000, 0), 1000)).toEqual({ x: 100, y: 0, done: true });
  });
});

describe("dấu chỉ vị trí: tên việc", () => {
  it("chỉ thao tác chuột và ô/nút có vị trí mới có dấu chỉ; gõ chữ, phím, đọc màn hình thì không", () => {
    const click = (o: object): CuAction => ({ type: "click", x: 1, y: 1, button: "left", count: 1, mods: [], ...o }) as CuAction;
    expect(pointerVerb(click({}))).toBe("click"); expect(pointerVerb(click({ count: 2 }))).toBe("double"); expect(pointerVerb(click({ count: 3 }))).toBe("triple"); expect(pointerVerb(click({ button: "right" }))).toBe("right"); expect(pointerVerb(click({ button: "middle" }))).toBe("middle");
    const scroll = (dx: number, dy: number): CuAction => ({ type: "scroll", x: 1, y: 1, dx, dy, mods: [] });
    expect([scroll(0, -3), scroll(0, 3), scroll(3, 0), scroll(-3, 0)].map(pointerVerb)).toEqual(["up", "down", "side", "side"]);
    expect(pointerVerb({ type: "drag", fromX: 1, fromY: 1, toX: 2, toY: 2, mods: [] })).toBe("drag"); expect(pointerVerb({ type: "move", x: 1, y: 1 })).toBe("move"); expect(pointerVerb({ type: "mouse_button", down: true, x: 1, y: 1 })).toBe("hold"); expect(pointerVerb({ type: "mouse_button", down: false, x: 1, y: 1 })).toBe("drop");
    expect(pointerVerb({ type: "draw", strokes: [] })).toBe("draw"); expect(pointerVerb({ type: "ui_invoke", target: { n: 1 } })).toBe("click"); expect(pointerVerb({ type: "ui_set_value", target: { n: 1 }, value: "x" })).toBe("fill");
    for (const a of [{ type: "type_text", text: "a" }, { type: "key", keys: ["a"], then: [] }, { type: "screenshot", display: 0 }, { type: "wait", ms: 1 }, { type: "open_app", name: "x" }, { type: "list_windows" }] as CuAction[]) expect(pointerVerb(a)).toBeNull();
  });
});

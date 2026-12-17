import { describe, expect, it } from "vitest";
import {
  BOTTOM_MARGIN, DEFAULT_WINDOW, EDGE_MARGIN, NOTCH_DROP, OFFSET_X_MAX, OFFSET_Y_MAX, computePlacement, nearestDisplay, normalizePrefs, primaryOf, resolveDisplay, snapDip,
  type PlaceAlign, type PlaceDisplay, type PlaceInput, type PlacementPrefs,
} from "../../src/core/placement";

const disp = (id: number, x: number, y: number, w: number, h: number, scale = 1, over: Partial<PlaceDisplay> = {}): PlaceDisplay => ({
  id, bounds: { x, y, width: w, height: h }, workArea: { x, y, width: w, height: h - 40 }, scaleFactor: scale, internal: false, ...over,
});
const P: PlacementPrefs = { align: "center", offsetX: 0, offsetY: 0, avoidNotch: false };
const run = (over: Partial<PlaceInput> & Pick<PlaceInput, "displays">) => computePlacement({ choice: "primary", prefs: P, ...over })!;

// PRNG có hạt giống để test thuộc tính lặp lại được.
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SCALES = [1, 1.25, 1.5, 1.75, 2, 2.5, 3];

function randomLayout(r: () => number): PlaceDisplay[] {
  const n = 1 + Math.floor(r() * 3);
  const out: PlaceDisplay[] = [];
  let x = -Math.floor(r() * 3000);
  for (let i = 0; i < n; i++) {
    const s = SCALES[Math.floor(r() * SCALES.length)]!;
    const w = 800 + Math.floor(r() * 2400), h = 500 + Math.floor(r() * 1500);
    out.push(disp(i + 1, x, Math.floor((r() - 0.5) * 1200), w, h, s, { internal: i === 0 && r() < 0.5, primary: i === 0 }));
    x += w + Math.floor(r() * 40);
  }
  return out;
}

describe("snapDip", () => {
  it("điểm vật lý nguyên ở 100/125/150/175/250/300%", () => {
    for (const s of SCALES) for (let v = -50; v < 200; v += 0.37) {
      const c = snapDip(v, s);
      expect(Math.abs(c * s - Math.round(c * s))).toBeLessThan(1e-6);
      expect(Math.abs(c - v)).toBeLessThanOrEqual(3.5);
    }
  });
  it("down/up đúng hướng; tỷ lệ lẻ thì làm tròn thường", () => {
    expect(snapDip(7, 1.25, "down")).toBe(4);
    expect(snapDip(5, 1.25, "up")).toBe(8);
    expect(snapDip(7.4, 1.13)).toBe(7);
    expect(snapDip(10, 1)).toBe(10);
    expect(snapDip(-3, 1.5)).toBe(-4);
  });
  it("tỷ lệ hỏng (NaN, 0, âm) coi là 100%", () => {
    expect(snapDip(5.4, Number.NaN)).toBe(5);
    expect(snapDip(5.6, 0)).toBe(6);
  });
});

describe("chọn màn hình", () => {
  const a = disp(1, 0, 0, 1920, 1080, 1.25, { primary: true, internal: true });
  const b = disp(2, 1920, -200, 2560, 1440, 1.5);
  const c = disp(3, -1600, 100, 1600, 900, 1);
  const all = [a, b, c];
  it("primary / id cố định / cursor", () => {
    expect(resolveDisplay(all, "primary")!.display.id).toBe(1);
    expect(resolveDisplay(all, 2)).toMatchObject({ fellBack: false, display: { id: 2 } });
    expect(resolveDisplay(all, "cursor", { x: -10, y: 500 })!.display.id).toBe(3);
    expect(resolveDisplay(all, "cursor", { x: 2000, y: -150 })!.display.id).toBe(2);
  });
  it("cursor ngoài mọi màn hình → màn gần nhất; thiếu cursor → màn chính", () => {
    expect(nearestDisplay(all, { x: 5000, y: 0 })!.id).toBe(2);
    expect(resolveDisplay(all, "cursor")!.display.id).toBe(1);
    expect(resolveDisplay(all, "cursor", { x: Number.NaN, y: 0 })!.display.id).toBe(1);
  });
  it("màn cố định bị rút → màn chính và fellBack", () => {
    expect(resolveDisplay([a, c], 2)).toMatchObject({ fellBack: true, display: { id: 1 } });
  });
  it("không có cờ primary → màn chứa (0,0), rồi phần tử đầu", () => {
    expect(primaryOf([disp(5, 100, 0, 800, 600), disp(6, 0, 0, 100, 100)])!.id).toBe(6);
    expect(primaryOf([disp(5, 100, 0, 800, 600), disp(6, 900, 0, 100, 100)])!.id).toBe(5);
    expect(primaryOf([])).toBeNull();
    expect(computePlacement({ displays: [], choice: "primary", prefs: P })).toBeNull();
  });
  it("kết quả không phụ thuộc thứ tự danh sách, kể cả khi điểm cách đều hai màn", () => {
    const l = disp(7, 0, 0, 100, 100), r = disp(8, 200, 0, 100, 100);
    expect(nearestDisplay([l, r], { x: 150, y: 50 })!.id).toBe(nearestDisplay([r, l], { x: 150, y: 50 })!.id);
  });
});

describe("tính bounds", () => {
  it("mặc định: giữa, sát mép trên, cùng cỡ cũ (660 rộng, cao tới đáy vùng làm việc trừ 16)", () => {
    const d = disp(1, 0, 0, 1920, 1080, 1, { primary: true });
    const r = run({ displays: [d] });
    expect(r.bounds).toEqual({ x: 630, y: 0, width: 660, height: Math.min(820, 1040 - BOTTOM_MARGIN) });
    expect(r.contentAlign).toBe("center");
    expect(r.fellBack).toBe(false);
  });
  it("màn thấp: chiều cao không nhỏ hơn minHeight nếu màn đủ cao, và không vượt màn hình", () => {
    const d = disp(1, 0, 0, 1366, 520, 1);
    const r = run({ displays: [d] });
    expect(r.bounds.height).toBeLessThanOrEqual(520);
    expect(r.bounds.height).toBeGreaterThanOrEqual(DEFAULT_WINDOW.minHeight);
  });
  it("căn trái/phải sát mép với lề, cộng độ lệch, kẹp trong màn hình", () => {
    const d = disp(1, 0, 0, 1920, 1080, 1);
    expect(run({ displays: [d], prefs: { ...P, align: "left" } }).bounds.x).toBe(EDGE_MARGIN);
    expect(run({ displays: [d], prefs: { ...P, align: "right" } }).bounds.x).toBe(1920 - 660 - EDGE_MARGIN);
    expect(run({ displays: [d], prefs: { ...P, align: "left", offsetX: -50 } }).bounds.x).toBe(0);
    expect(run({ displays: [d], prefs: { ...P, align: "right", offsetX: 500 } }).bounds.x).toBe(1920 - 660);
    expect(run({ displays: [d], prefs: { ...P, offsetX: 100 } }).bounds.x).toBe(730);
    expect(run({ displays: [d], prefs: { ...P, align: "left" } }).contentAlign).toBe("start");
    expect(run({ displays: [d], prefs: { ...P, align: "right" } }).contentAlign).toBe("end");
  });
  it("offsetY hạ cửa sổ xuống, đáy vẫn trong màn hình", () => {
    const d = disp(1, 0, 0, 1920, 1080, 1);
    const a = run({ displays: [d] }), b = run({ displays: [d], prefs: { ...P, offsetY: 60 } });
    expect(b.bounds.y).toBe(60);
    expect(a.bounds.y + a.bounds.height).toBeLessThanOrEqual(1080 - BOTTOM_MARGIN + 40);
    expect(b.bounds.y + b.bounds.height).toBeLessThanOrEqual(1080);
  });
  it("né notch: chỉ hạ khi màn tích hợp + căn giữa + bật tùy chọn", () => {
    const internal = disp(1, 0, 0, 1920, 1080, 1, { primary: true, internal: true });
    const ext = disp(2, 1920, 0, 1920, 1080, 1);
    const on: PlacementPrefs = { ...P, avoidNotch: true };
    expect(run({ displays: [internal], prefs: on }).bounds.y).toBe(NOTCH_DROP);
    expect(run({ displays: [internal], prefs: on }).notchDrop).toBe(NOTCH_DROP);
    expect(run({ displays: [internal], prefs: P }).bounds.y).toBe(0);
    expect(run({ displays: [internal], prefs: { ...on, align: "left" } }).bounds.y).toBe(0);
    expect(run({ displays: [internal, ext], choice: 2, prefs: on }).bounds.y).toBe(0);
    // cộng dồn với offsetY
    expect(run({ displays: [internal], prefs: { ...on, offsetY: 10 } }).bounds.y).toBe(NOTCH_DROP + 10);
  });
  it("vùng làm việc đã chừa chỗ trên (notch/thanh menu >30 DIP): không hạ thêm", () => {
    const d = disp(1, 0, 0, 1920, 1080, 1, { primary: true, internal: true, workArea: { x: 0, y: 37, width: 1920, height: 1043 } });
    expect(run({ displays: [d], prefs: { ...P, avoidNotch: true } }).notchDrop).toBe(0);
  });
  it("màn đặt bên trái/trên (tọa độ âm): cửa sổ nằm trong bounds màn đó", () => {
    const d = disp(2, -2560, -1440, 2560, 1440, 1.5);
    const r = run({ displays: [disp(1, 0, 0, 1920, 1080, 1.25, { primary: true }), d], choice: 2 });
    expect(r.bounds.x).toBeGreaterThanOrEqual(-2560);
    expect(r.bounds.x + r.bounds.width).toBeLessThanOrEqual(0);
    expect(r.bounds.y).toBe(-1440);
    expect(r.displayId).toBe(2);
  });
  it("vùng nóng: sát mép trên màn hình, đi theo căn chỉnh, kẹp trong màn hình", () => {
    const d = disp(1, 100, 50, 1920, 1080, 1);
    const c = run({ displays: [d], hotZone: { widthPx: 320, heightPx: 6 } });
    expect(c.hotZone).toEqual({ x: 100 + 960 - 160, y: 50, width: 320, height: 6 });
    const l = run({ displays: [d], prefs: { ...P, align: "left" }, hotZone: { widthPx: 320, heightPx: 6 } });
    expect(l.hotZone.x).toBeLessThan(c.hotZone.x);
    expect(l.hotZone.x).toBeGreaterThanOrEqual(100);
    const huge = run({ displays: [d], hotZone: { widthPx: 99999, heightPx: 999 } });
    expect(huge.hotZone.width).toBeLessThanOrEqual(1920);
    expect(huge.hotZone.height).toBeLessThanOrEqual(40);
  });
  it("tham số số học hỏng không làm ra NaN", () => {
    const d = disp(1, 0, 0, 1920, 1080, Number.NaN);
    const r = run({ displays: [d], prefs: { align: "center", offsetX: Number.NaN, offsetY: Infinity, avoidNotch: true } });
    for (const v of [...Object.values(r.bounds), ...Object.values(r.hotZone), ...Object.values(r.devicePx)]) expect(Number.isFinite(v)).toBe(true);
  });
  it("màn nhỏ hơn cửa sổ: thu cửa sổ lại, không tràn", () => {
    const d = disp(1, 0, 0, 500, 700, 1);
    const r = run({ displays: [d] });
    expect(r.bounds.width).toBeLessThanOrEqual(500);
    expect(r.bounds.x).toBeGreaterThanOrEqual(0);
  });
});

describe("DPI 125/150/175/250 và mix DPI", () => {
  for (const s of [1.25, 1.5, 1.75, 2.5]) {
    it(`${s * 100}%: vị trí và cỡ rơi đúng điểm vật lý`, () => {
      const d = disp(1, 0, 0, 1707, 960, s, { primary: true });
      for (const align of ["center", "left", "right"] as PlaceAlign[]) {
        const r = run({ displays: [d], prefs: { align, offsetX: 13, offsetY: 7, avoidNotch: false } });
        for (const v of [r.bounds.x * s, r.bounds.y * s, r.bounds.width * s, r.bounds.height * s]) expect(Math.abs(v - Math.round(v))).toBeLessThan(1e-6);
        expect(r.devicePx.width).toBe(Math.round(r.bounds.width * s));
      }
    });
  }
  it("mix DPI: cùng tùy chọn, mỗi màn tính theo tỷ lệ của nó và nằm trong màn đó", () => {
    const a = disp(1, 0, 0, 1536, 864, 1.25, { primary: true, internal: true });
    const b = disp(2, 1536, -300, 1280, 720, 1.5);
    const prefs: PlacementPrefs = { align: "center", offsetX: 5, offsetY: 3, avoidNotch: true };
    const ra = run({ displays: [a, b], prefs, choice: 1 }), rb = run({ displays: [a, b], prefs, choice: 2 });
    expect(ra.scaleFactor).toBe(1.25); expect(rb.scaleFactor).toBe(1.5);
    expect(rb.bounds.x).toBeGreaterThanOrEqual(1536);
    expect(rb.bounds.y).toBeGreaterThanOrEqual(-300);
    expect(rb.bounds.x + rb.bounds.width).toBeLessThanOrEqual(1536 + 1280);
  });
});

describe("thuộc tính ngẫu nhiên (300 bố cục)", () => {
  const r = rng(20260101);
  it("luôn nằm trong màn hình được chọn, nguyên, đúng điểm vật lý, không đổi theo thứ tự danh sách", () => {
    for (let i = 0; i < 300; i++) {
      const displays = randomLayout(r);
      const prefs: PlacementPrefs = { align: (["center", "left", "right"] as const)[Math.floor(r() * 3)]!, offsetX: Math.round((r() - 0.5) * 2400), offsetY: Math.round(r() * 400 - 50), avoidNotch: r() < 0.5 };
      const choice = r() < 0.3 ? "primary" : r() < 0.5 ? "cursor" : Math.floor(r() * 5);
      const cursor = { x: (r() - 0.5) * 8000, y: (r() - 0.5) * 4000 };
      const res = computePlacement({ displays, choice, cursor, prefs })!;
      const d = displays.find((x) => x.id === res.displayId)!;
      const { bounds: b, hotZone: h } = res;
      expect(b.x).toBeGreaterThanOrEqual(d.bounds.x);
      expect(b.y).toBeGreaterThanOrEqual(d.bounds.y);
      expect(b.x + b.width).toBeLessThanOrEqual(d.bounds.x + d.bounds.width);
      expect(b.y + b.height).toBeLessThanOrEqual(d.bounds.y + d.bounds.height);
      expect(b.width).toBeGreaterThan(0); expect(b.height).toBeGreaterThan(0);
      for (const v of [b.x, b.y, b.width, b.height, h.x, h.y, h.width, h.height]) expect(Number.isInteger(v)).toBe(true);
      const s = d.scaleFactor;
      for (const v of [(b.x - d.bounds.x) * s, (b.y - d.bounds.y) * s, b.width * s, b.height * s]) expect(Math.abs(v - Math.round(v))).toBeLessThan(1e-6);
      expect(h.y).toBe(d.bounds.y);
      expect(h.x).toBeGreaterThanOrEqual(d.bounds.x);
      expect(h.x + h.width).toBeLessThanOrEqual(d.bounds.x + d.bounds.width);
      const shuffled = [...displays].reverse();
      expect(computePlacement({ displays: shuffled, choice, cursor, prefs })).toEqual(res);
      if (typeof choice === "number") expect(res.fellBack).toBe(!displays.some((x) => x.id === choice));
    }
  });
  it("idempotent: tính lại với cùng đầu vào cho đúng cùng bounds (không rung giữa các lần làm mới)", () => {
    for (let i = 0; i < 50; i++) {
      const displays = randomLayout(r);
      const input: PlaceInput = { displays, choice: "primary", prefs: normalizePrefs({ align: "right", offsetX: 31, offsetY: 9 }) };
      expect(computePlacement(input)).toEqual(computePlacement(input));
    }
  });
  it("offsetX đơn điệu: tăng offsetX không bao giờ làm cửa sổ dịch sang trái", () => {
    for (let i = 0; i < 100; i++) {
      const displays = randomLayout(r);
      let last = -Infinity;
      for (const ox of [-600, -200, -40, 0, 40, 200, 600]) {
        const x = computePlacement({ displays, choice: "primary", prefs: { align: "center", offsetX: ox, offsetY: 0, avoidNotch: false } })!.bounds.x;
        expect(x).toBeGreaterThanOrEqual(last);
        last = x;
      }
    }
  });
});

describe("normalizePrefs", () => {
  it("kẹp và thay giá trị lạ bằng mặc định", () => {
    expect(normalizePrefs(null)).toEqual({ align: "center", offsetX: 0, offsetY: 0, avoidNotch: false });
    expect(normalizePrefs({ align: "top", offsetX: 99999, offsetY: -5, avoidNotch: "yes" })).toEqual({ align: "center", offsetX: OFFSET_X_MAX, offsetY: 0, avoidNotch: false });
    expect(normalizePrefs({ align: "left", offsetX: -99999, offsetY: 99999, avoidNotch: true })).toEqual({ align: "left", offsetX: -OFFSET_X_MAX, offsetY: OFFSET_Y_MAX, avoidNotch: true });
    expect(normalizePrefs({ offsetX: 12.6 }).offsetX).toBe(13);
    expect(normalizePrefs({ offsetX: Number.NaN }).offsetX).toBe(0);
  });
});

describe("A1-06: taskbar ở mép trên", () => {
  const top = disp(1, 0, 0, 1920, 1080, 1, { primary: true, workArea: { x: 0, y: 48, width: 1920, height: 1032 } });
  it("respectWorkAreaTop: island và vùng nóng nằm dưới taskbar", () => {
    const r = run({ displays: [top], respectWorkAreaTop: true });
    expect(r.bounds.y).toBe(48);
    expect(r.hotZone.y).toBe(48);
  });
  it("mặc định (Mac) giữ mép màn hình", () => {
    expect(run({ displays: [top] }).bounds.y).toBe(0);
  });
  it("taskbar ở đáy: không đổi y", () => {
    expect(run({ displays: [disp(1, 0, 0, 1920, 1080, 1, { primary: true })], respectWorkAreaTop: true }).bounds.y).toBe(0);
  });
});

describe("A1-05: contentAlignOf", () => {
  it("ánh xạ căn lề sang vị trí island trong cửa sổ", async () => {
    const { contentAlignOf } = await import("../../src/core/placement");
    expect([contentAlignOf("left"), contentAlignOf("center"), contentAlignOf("right")]).toEqual(["start", "center", "end"]);
  });
});

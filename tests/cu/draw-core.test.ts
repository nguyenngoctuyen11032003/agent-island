/** Công cụ `draw`: kiểm đầu vào, dựng đường (gấp khúc, cong mượt, elip/cung) và nhịp di chuột — thuần, không máy thật. */
import { describe, expect, it } from "vitest";
import { drawCost, drawExtent, flattenStroke, imageToScreen, LIMITS, makeFrame, parseToolCall, planDrawing, type CuAction, type DisplayGeom, type DrawStroke } from "../../src/core/cu";

const D125: DisplayGeom = { id: 1, x: 0, y: 0, width: 1920, height: 1080, scaleFactor: 1.25, primary: true }; // ảnh 1430x804
const DNEG: DisplayGeom = { id: 2, x: -2560, y: -300, width: 2560, height: 1440, scaleFactor: 1.5, primary: false };
const parse = (strokes: unknown) => parseToolCall("draw", { strokes });
const okStrokes = (strokes: unknown): DrawStroke[] => { const r = parse(strokes); if (!r.ok) throw new Error(r.message); return (r.action as Extract<CuAction, { type: "draw" }>).strokes; };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("draw: kiểm đầu vào", () => {
  it("nhận đường gấp khúc, đường cong, hình khép kín, elip và cung", () => {
    expect(okStrokes([{ points: [[1, 2], [3, 4.5]] }])).toEqual([{ kind: "path", points: [{ x: 1, y: 2 }, { x: 3, y: 4.5 }], smooth: false, closed: false }]);
    expect(okStrokes([{ points: [[1, 2], [30, 4], [9, 9]], smooth: true, closed: true }])[0]).toMatchObject({ smooth: true, closed: true });
    expect(okStrokes([{ ellipse: [100, 100, 40, 20] }])).toEqual([{ kind: "ellipse", cx: 100, cy: 100, rx: 40, ry: 20, from: 0, to: 360, rotate: 0 }]);
    expect(okStrokes([{ ellipse: [100, 100, 40, 20], from: 180, to: 360, rotate: 15 }])[0]).toMatchObject({ from: 180, to: 360, rotate: 15 });
  });
  it.each([
    ["không có nét", [], /strokes/], ["không phải mảng", "x", /strokes/], ["nét trống", [{}], /points.*ellipse/], ["cả hai", [{ points: [[1, 1], [2, 2]], ellipse: [1, 1, 1, 1] }], /points.*ellipse/],
    ["trường lạ", [{ points: [[1, 1], [9, 9]], fill: true }], /unknown field "fill"/], ["một điểm", [{ points: [[1, 1]] }], /at least 2/], ["các điểm trùng nhau (nhấp trá hình)", [{ points: [[5, 5], [5, 5]] }], /left_click/],
    ["số âm", [{ points: [[-1, 1], [2, 2]] }], /strokes\[0\]\.points\[0\]/], ["NaN", [{ points: [[Number.NaN, 1], [2, 2]] }], /number/], ["bán kính 0", [{ ellipse: [10, 10, 0, 5] }], /rx/], ["cung rỗng", [{ ellipse: [10, 10, 5, 5], from: 10, to: 10 }], /from/],
    ["quá nhiều nét", Array.from({ length: LIMITS.maxStrokes + 1 }, () => ({ points: [[1, 1], [9, 9]] })), /at most/],
    ["quá nhiều điểm", [{ points: Array.from({ length: LIMITS.maxDrawPoints + 1 }, (_, i) => [i % 50, 1]) }], /at most/],
  ])("từ chối: %s", (_n, strokes, re) => { const r = parse(strokes); expect(r.ok).toBe(false); expect(r.ok ? "" : r.message).toMatch(re as RegExp); });
  it("dùng được trong batch như một bước {action:'draw'} (chọn màu rồi vẽ trong một lời gọi); lỗi nêu đúng bước", () => {
    const r = parseToolCall("batch", { actions: [{ action: "left_click", coordinate: [5, 5] }, { action: "draw", strokes: [{ points: [[1, 1], [50, 50]] }] }] });
    expect(r.ok && r.action.type === "batch" && r.action.steps.map((s) => s.type)).toEqual(["click", "draw"]);
    const bad = parseToolCall("batch", { actions: [{ action: "draw", strokes: [{ points: [[1, 1]] }] }] });
    expect(bad.ok ? "" : bad.message).toMatch(/actions\[0\].*strokes\[0\]/);
  });
});

describe("draw: hình học", () => {
  it("đường cong mượt đi QUA mọi điểm đã cho và không gãy khúc", () => {
    const pts = [{ x: 100, y: 300 }, { x: 200, y: 100 }, { x: 320, y: 280 }, { x: 420, y: 120 }];
    const c = flattenStroke({ kind: "path", points: pts, smooth: true, closed: false });
    for (const p of pts) expect(Math.min(...c.map((q) => dist(p, q)))).toBeLessThan(0.01);
    for (let i = 1; i < c.length - 1; i++) {
      const a1 = Math.atan2(c[i]!.y - c[i - 1]!.y, c[i]!.x - c[i - 1]!.x), a2 = Math.atan2(c[i + 1]!.y - c[i]!.y, c[i + 1]!.x - c[i]!.x);
      expect(Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)))).toBeLessThan(0.5);
    }
  });
  it("hình khép kín kết thúc ĐÚNG điểm đầu (tô màu không bị tràn), cả gấp khúc, cong và elip trọn vòng", () => {
    const pts = [{ x: 10, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 60 }];
    for (const s of [{ kind: "path", points: pts, smooth: false, closed: true }, { kind: "path", points: pts, smooth: true, closed: true }, { kind: "ellipse", cx: 50, cy: 50, rx: 30, ry: 10, from: 0, to: 360, rotate: 20 }] as DrawStroke[]) {
      const f = flattenStroke(s); expect(f.at(-1)).toEqual(f[0]);
    }
  });
  it("cung: 0° bên phải, 90° bên DƯỚI (trục y hướng xuống như ảnh)", () => {
    const f = flattenStroke({ kind: "ellipse", cx: 100, cy: 100, rx: 40, ry: 20, from: 0, to: 90, rotate: 0 });
    expect(dist(f[0]!, { x: 140, y: 100 })).toBeLessThan(0.01); expect(dist(f.at(-1)!, { x: 100, y: 120 })).toBeLessThan(0.01);
  });
});

describe("draw: kế hoạch di chuột", () => {
  const f = makeFrame(D125);
  const line: DrawStroke = { kind: "path", points: [{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 400 }], smooth: false, closed: false };
  it("đầu, góc và cuối nét trúng pixel vật lý như phép ánh xạ của cú nhấp (DPI 125% và màn hình phụ gốc âm)", () => {
    for (const d of [D125, DNEG]) {
      const fr = makeFrame(d); const p = planDrawing(fr, [line]); if (!p.ok) throw new Error(p.message);
      const pts = p.strokes[0]!; const near = (q: { x: number; y: number }) => Math.min(...pts.map((s) => dist(s, q)));
      expect(dist(pts[0]!, imageToScreen(fr, 100, 100)!)).toBeLessThanOrEqual(1.5);
      expect(near(imageToScreen(fr, 500, 100)!)).toBeLessThanOrEqual(1.5);
      expect(dist(pts.at(-1)!, imageToScreen(fr, 500, 400)!)).toBeLessThanOrEqual(1.5);
    }
  });
  it("chuyển động LIÊN TỤC như tay người: nhiều bước nhỏ ~8 ms, không nhảy cóc; dừng một nhịp khung hình ở góc nhọn", () => {
    const p = planDrawing(f, [line]); if (!p.ok) throw new Error(p.message); const s = p.strokes[0]!;
    for (let i = 1; i < s.length; i++) { expect(dist(s[i]!, s[i - 1]!)).toBeLessThanOrEqual(30); expect(s[i]!.dt).toBeGreaterThan(0); expect(s[i]!.dt).toBeLessThanOrEqual(40); }
    const corner = imageToScreen(f, 500, 100)!; const k = s.findIndex((q) => dist(q, corner) <= 1.5); expect(s[k + 1]!.dt).toBeGreaterThanOrEqual(16);
    expect(p.ms).toBeLessThan(1500); // ~940 px
  });
  it("vòng tròn nhỏ đi chậm lại: canvas web chỉ nhận một điểm mỗi khung hình 60 Hz vẫn ra hình tròn (lệch < 2,5 px gồm cả làm tròn)", () => {
    for (const r of [6, 20, 60, 150]) {
      const p = planDrawing(f, [{ kind: "ellipse", cx: 400, cy: 400, rx: r, ry: r, from: 0, to: 360, rotate: 0 }]); if (!p.ok) throw new Error(p.message);
      let t = 0, last = -99; const seen: Array<{ x: number; y: number }> = []; // mẫu mỗi 16,7 ms
      for (const q of p.strokes[0]!) { t += q.dt; if (t - last >= 16.7) { seen.push(q); last = t; } }
      const c = imageToScreen(f, 400, 400)!, R = r * (1920 / 1430);
      for (let i = 1; i < seen.length; i++) { const m = { x: (seen[i]!.x + seen[i - 1]!.x) / 2, y: (seen[i]!.y + seen[i - 1]!.y) / 2 }; expect(Math.abs(dist(m, c) - R), `r=${r}`).toBeLessThan(2.5); }
    }
  });
  /** Trang web nhận mỗi khung hình 60 Hz vị trí chuột MỚI NHẤT (trình duyệt gộp mousemove); lệch pha bất kỳ. */
  const frames = (st: ReadonlyArray<{ x: number; y: number; dt: number }>, phase: number) => {
    const out = [st[0]!]; let t = 0, tick = phase;
    st.forEach((q, i) => { t += q.dt; while (tick < t) { out.push(st[i - 1]!); tick += 1000 / 60; } });
    out.push(st.at(-1)!); return out.filter((q, i) => i === 0 || dist(q, out[i - 1]!) > 0);
  };
  it("canvas web 60 Hz: mắt không thấy hình tròn thành đa giác (mỗi khung hình xoay ≤ 14° với đầu mèo, ≤ 9° với thân lớn)", () => {
    for (const [r, deg] of [[60, 14], [150, 9]] as const) for (const phase of [0.5, 5, 9, 14]) {
      const p = planDrawing(f, [{ kind: "ellipse", cx: 400, cy: 400, rx: r, ry: r, from: 0, to: 360, rotate: 0 }]); if (!p.ok) throw new Error(p.message);
      const s = frames(p.strokes[0]!, phase), R = r * (1920 / 1430);
      expect(Math.max(...s.slice(1).map((q, i) => (dist(q, s[i]!) / R) * (180 / Math.PI))), `r=${r} pha=${phase}`).toBeLessThanOrEqual(deg);
    }
  });
  it("canvas web 60 Hz: góc nhọn (tai mèo) luôn được thấy, không bị cắt cụt, ở mọi pha khung hình", () => {
    const ear: DrawStroke = { kind: "path", smooth: false, closed: false, points: [{ x: 300, y: 300 }, { x: 350, y: 225 }, { x: 354, y: 300 }] };
    const p = planDrawing(f, [ear]); if (!p.ok) throw new Error(p.message); const tip = imageToScreen(f, 350, 225)!;
    for (let phase = 0.5; phase < 16.7; phase += 1) expect(Math.min(...frames(p.strokes[0]!, phase).map((q) => dist(q, tip))), `pha ${phase}`).toBeLessThanOrEqual(1.5);
  });
  it("hình mẫu mèo + gà (32 nét, scripts/cu): hai lời gọi hợp lệ, tổng dưới 10 s", async () => {
    const { CAT, HEN, place } = await import("../../scripts/cu/lib/cat-hen.mjs");
    const ms = [CAT, HEN].map((s: unknown[]) => { const p = planDrawing(f, okStrokes(place(s, 100, 100, 1.6))); if (!p.ok) throw new Error(p.message); return p.ms; });
    expect(CAT.length + HEN.length).toBe(32); expect(ms[0]! + ms[1]!).toBeLessThan(10_000);
  });
  it("ra ngoài ảnh → từ chối, nêu nét và kích thước; đường cong hơi vượt mép thì kẹp lại", () => {
    const bad = planDrawing(f, [line, { kind: "ellipse", cx: 1420, cy: 100, rx: 40, ry: 40, from: 0, to: 360, rotate: 0 }]);
    expect(bad.ok ? "" : bad.message).toMatch(/strokes\[1\].*outside the screen \(1430x804\)/);
    const c = planDrawing(f, [{ kind: "path", points: [{ x: 300, y: 3 }, { x: 350, y: 0 }, { x: 420, y: 0 }, { x: 500, y: 60 }], smooth: true, closed: false }]); if (!c.ok) throw new Error(c.message);
    expect(Math.min(...c.strokes[0]!.map((q) => q.y))).toBeGreaterThanOrEqual(0);
  });
  it("bản vẽ quá dài → từ chối kèm gợi ý tách, không khóa chuột hàng phút", () => {
    const zig: DrawStroke = { kind: "path", smooth: false, closed: false, points: Array.from({ length: 400 }, (_, i) => ({ x: i % 2 ? 1400 : 5, y: 5 + i })) };
    const p = planDrawing(f, [zig]); expect(p.ok ? "" : p.message).toMatch(/split/);
  });
  it("chi phí tần suất tăng theo số nét (mỗi nét là một lần nhấn chuột); vùng bao để hiện trên thẻ duyệt", () => {
    const n = (k: number) => drawCost({ type: "draw", strokes: Array.from({ length: k }, () => line) });
    expect([n(1), n(5), n(6), n(60)]).toEqual([1, 1, 2, 12]); expect(drawCost({ type: "wait", ms: 1 })).toBe(1);
    expect(drawExtent([line, { kind: "ellipse", cx: 50, cy: 50, rx: 10, ry: 20, from: 0, to: 360, rotate: 0 }])).toEqual({ x1: 40, y1: 30, x2: 500, y2: 400 });
  });
});

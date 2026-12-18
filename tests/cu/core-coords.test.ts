import { describe, expect, it } from "vitest";
import { displayAt, fitSize, imageToScreen, insideImage, makeFrame, pickDisplay, rectToImage, screenToImage, toAbsolute, virtualDesktop, type DisplayGeom } from "../../src/core/cu";
import { prng } from "./core-helpers";

const disp = (id: number, x: number, y: number, width: number, height: number, scaleFactor = 1, primary = false): DisplayGeom => ({ id, x, y, width, height, scaleFactor, primary });

describe("fitSize", () => {
  it("không phóng to; thu cạnh dài về ≤ 1280 giữ tỉ lệ", () => {
    expect(fitSize(800, 600)).toMatchObject({ width: 800, height: 600, scale: 1 });
    expect(fitSize(1920, 1080)).toMatchObject({ width: 1280, height: 720 });
    expect(fitSize(3840, 2160)).toMatchObject({ width: 1280, height: 720 });
    expect(fitSize(1080, 1920)).toMatchObject({ width: 720, height: 1280 });
    expect(fitSize(5120, 1440)).toMatchObject({ width: 1280, height: 360 });
    expect(fitSize(0, 0)).toMatchObject({ width: 1, height: 1 });
  });
  it("thuộc tính: cạnh dài ≤ 1280, mỗi chiều lệch ≤ 0,5 px, ≥ 1 px", () => {
    const r = prng(11);
    for (let i = 0; i < 1000; i++) {
      const w = r.int(1, 8000), h = r.int(1, 8000);
      const f = fitSize(w, h);
      expect(Math.max(f.width, f.height)).toBeLessThanOrEqual(1280);
      expect(f.width).toBeGreaterThanOrEqual(1); expect(f.height).toBeGreaterThanOrEqual(1);
      if (Math.max(w, h) > 1280) { expect(Math.abs(f.width - w * f.scale)).toBeLessThanOrEqual(0.5 + 1e-9 + (f.width === 1 ? 1 : 0)); expect(Math.abs(f.height - h * f.scale)).toBeLessThanOrEqual(0.5 + 1e-9 + (f.height === 1 ? 1 : 0)); }
    }
  });
});

describe("imageToScreen / screenToImage", () => {
  const d = disp(1, 0, 0, 2880, 1800, 1.5, true); // 1920x1200 DIP ở 150%
  const f = makeFrame(d);
  it("kích thước ảnh theo màn hình", () => expect([f.imageWidth, f.imageHeight]).toEqual([1280, 800]));
  it("góc và tâm", () => {
    expect(imageToScreen(f, 0, 0)).toEqual({ x: 1, y: 1 });
    expect(imageToScreen(f, 1279, 799)).toEqual({ x: 2878, y: 1798 });
    expect(imageToScreen(f, 640, 400)).toEqual({ x: 1440 + 1, y: 900 + 1 });
  });
  it("ngoài ảnh → null", () => { expect(imageToScreen(f, 1280, 0)).toBeNull(); expect(imageToScreen(f, 0, 800)).toBeNull(); expect(imageToScreen(f, -1, 0)).toBeNull(); expect(imageToScreen(f, NaN, 0)).toBeNull(); expect(insideImage(f, 5, 5)).toBe(true); });
  it("nhiều màn hình: gốc âm (màn hình phụ bên trái) và màn hình đặt lệch", () => {
    const left = disp(2, -1920, -200, 1920, 1080, 1);
    const fl = makeFrame(left);
    expect(imageToScreen(fl, 0, 0)).toEqual({ x: -1920 + 0, y: -200 + 0 });
    const p = imageToScreen(fl, 1000, 500)!;
    expect(p.x).toBeGreaterThanOrEqual(-1920); expect(p.x).toBeLessThan(0); expect(displayAt([left, d], p.x, p.y)?.id).toBe(2);
    expect(screenToImage(fl, p.x, p.y)).toEqual({ x: 1000, y: 500 });
    expect(screenToImage(f, -5, 0)).toBeNull();
  });
  it("thuộc tính: mọi điểm ảnh → điểm nằm trong màn hình đó; khứ hồi về đúng ô ảnh; đơn điệu", () => {
    const r = prng(23);
    for (let i = 0; i < 1500; i++) {
      const dpi = r.pick([1, 1.25, 1.5, 1.75, 2, 2.5, 3]);
      const w = Math.round(r.pick([1366, 1536, 1920, 2560, 3840, 1280, 800]) * 1), h = Math.round(r.pick([768, 864, 1080, 1440, 2160, 800, 600]) * 1);
      const g = disp(r.int(1, 5), r.int(-4000, 4000), r.int(-2000, 2000), w, h, dpi);
      const fr = makeFrame(g);
      const x = r.int(0, fr.imageWidth - 1), y = r.int(0, fr.imageHeight - 1);
      const s = imageToScreen(fr, x, y)!;
      expect(s.x).toBeGreaterThanOrEqual(g.x); expect(s.x).toBeLessThan(g.x + g.width);
      expect(s.y).toBeGreaterThanOrEqual(g.y); expect(s.y).toBeLessThan(g.y + g.height);
      expect(screenToImage(fr, s.x, s.y)).toEqual({ x, y });
      if (x + 1 < fr.imageWidth) expect(imageToScreen(fr, x + 1, y)!.x).toBeGreaterThanOrEqual(s.x);
    }
  });
});

describe("desktop ảo, SendInput tuyệt đối, chọn màn hình", () => {
  const a = disp(1, 0, 0, 1920, 1080, 1, true), b = disp(2, 1920, -300, 1280, 1024, 1), c = disp(3, -1280, 100, 1280, 720, 1);
  it("virtualDesktop bao quanh tất cả", () => expect(virtualDesktop([a, b, c])).toEqual({ x: -1280, y: -300, width: 4480, height: 1380 }));
  it("toAbsolute: góc trên-trái = 0, góc dưới-phải = 65535", () => {
    const vd = virtualDesktop([a, b, c]);
    expect(toAbsolute(vd, vd.x, vd.y)).toEqual({ x: 0, y: 0 });
    expect(toAbsolute(vd, vd.x + vd.width - 1, vd.y + vd.height - 1)).toEqual({ x: 65535, y: 65535 });
    expect(toAbsolute(vd, vd.x - 50, vd.y - 50)).toEqual({ x: 0, y: 0 });
  });
  it("thuộc tính: toAbsolute đơn điệu và nằm trong 0..65535", () => {
    const vd = virtualDesktop([a, b, c]); const r = prng(5);
    for (let i = 0; i < 500; i++) { const x = r.int(vd.x, vd.x + vd.width - 2); const p = toAbsolute(vd, x, 0), q = toAbsolute(vd, x + 1, 0); expect(q.x).toBeGreaterThanOrEqual(p.x); expect(p.x).toBeGreaterThanOrEqual(0); expect(q.x).toBeLessThanOrEqual(65535); }
  });
  it("pickDisplay: 0 = màn hình chính, rồi trái → phải", () => {
    expect(pickDisplay([b, c, a], 0)?.id).toBe(1); expect(pickDisplay([b, c, a], 1)?.id).toBe(3); expect(pickDisplay([b, c, a], 2)?.id).toBe(2); expect(pickDisplay([a], 1)).toBeNull();
  });
  it("rectToImage cắt theo ảnh", () => {
    const fr = makeFrame(disp(1, 0, 0, 2560, 1440, 2, true)); // ảnh 1280x720, tỉ lệ 0.5
    expect(rectToImage(fr, { x: 100, y: 100, width: 200, height: 100 })).toEqual({ x: 50, y: 50, width: 100, height: 50 });
    expect(rectToImage(fr, { x: -100, y: -100, width: 200, height: 200 })).toEqual({ x: 0, y: 0, width: 50, height: 50 });
    expect(rectToImage(fr, { x: 5000, y: 0, width: 10, height: 10 })).toBeNull();
  });
});

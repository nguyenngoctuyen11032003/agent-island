import { describe, expect, it } from "vitest";
import { displayAt, fitSize, imageRectToScreen, LIMITS, imageToScreen, insideImage, makeFrame, pickDisplay, rectToImage, screenToImage, toAbsolute, virtualDesktop, type DisplayGeom } from "../../src/core/cu";
import { prng } from "./core-helpers";

const disp = (id: number, x: number, y: number, width: number, height: number, scaleFactor = 1, primary = false): DisplayGeom => ({ id, x, y, width, height, scaleFactor, primary });

describe("fitSize", () => {
  it("không phóng to; thu về cạnh dài ≤ 1568 và ≤ 1,15 megapixel, giữ tỉ lệ", () => {
    expect(fitSize(800, 600)).toMatchObject({ width: 800, height: 600, scale: 1 });
    expect(fitSize(1366, 768)).toMatchObject({ width: 1366, height: 768, scale: 1 }); // 1,05 MP: giữ nguyên
    expect(fitSize(1920, 1080)).toMatchObject({ width: 1430, height: 804 });
    expect(fitSize(3840, 2160)).toMatchObject({ width: 1430, height: 804 });
    expect(fitSize(1080, 1920)).toMatchObject({ width: 804, height: 1430 });
    expect(fitSize(5120, 1440)).toMatchObject({ width: 1568, height: 441 }); // bị cạnh dài giới hạn trước
    expect(fitSize(1280, 800)).toMatchObject({ width: 1280, height: 800, scale: 1 }); // 1,02 MP
    expect(fitSize(1600, 900)).toMatchObject({ width: 1430, height: 804 }); // 1,44 MP → thu
    expect(fitSize(0, 0)).toMatchObject({ width: 1, height: 1 });
  });
  it("tham số tuỳ chọn (cạnh/điểm ảnh)", () => {
    expect(fitSize(1920, 1080, 1280, 10_000_000)).toMatchObject({ width: 1280, height: 720 });
    expect(fitSize(1000, 1000, 5000, 250_000)).toMatchObject({ width: 500, height: 500 });
  });
  it("thuộc tính: cạnh dài ≤ 1568, ≤ 1,15 MP, giữ tỉ lệ (mỗi chiều lệch ≤ 1 px), ≥ 1 px, không phóng to", () => {
    const r = prng(11);
    for (let i = 0; i < 2000; i++) {
      const w = r.int(1, 8000), h = r.int(1, 8000);
      const f = fitSize(w, h);
      expect(Math.max(f.width, f.height)).toBeLessThanOrEqual(LIMITS.maxImageEdge);
      expect(f.width * f.height).toBeLessThanOrEqual(LIMITS.maxImagePixels);
      expect(f.width).toBeGreaterThanOrEqual(1); expect(f.height).toBeGreaterThanOrEqual(1);
      expect(f.width).toBeLessThanOrEqual(w); expect(f.height).toBeLessThanOrEqual(h);
      if (f.scale < 1 && f.width > 4 && f.height > 4) { expect(Math.abs(f.width - w * f.scale)).toBeLessThanOrEqual(2); expect(Math.abs(f.height - h * f.scale)).toBeLessThanOrEqual(2); }
      // "Không nhỏ hơn mức cần thiết": nếu chưa chạm ngưỡng thì giữ nguyên kích thước.
      if (Math.max(w, h) <= LIMITS.maxImageEdge && w * h <= LIMITS.maxImagePixels) expect([f.width, f.height]).toEqual([w, h]);
    }
  });
});

describe("imageToScreen / screenToImage", () => {
  const d = disp(1, 0, 0, 2880, 1800, 1.5, true); // 1920x1200 DIP ở 150%
  const f = makeFrame(d);
  it("kích thước ảnh theo màn hình (≤ 1,15 MP)", () => { expect([f.imageWidth, f.imageHeight]).toEqual([1356, 848]); expect(f.imageWidth * f.imageHeight).toBeLessThanOrEqual(LIMITS.maxImagePixels); });
  it("góc và tâm", () => {
    expect(imageToScreen(f, 0, 0)).toEqual({ x: 1, y: 1 });
    const br = imageToScreen(f, f.imageWidth - 1, f.imageHeight - 1)!;
    expect(br.x).toBeGreaterThan(2870); expect(br.x).toBeLessThan(2880); expect(br.y).toBeGreaterThan(1790); expect(br.y).toBeLessThan(1800);
    const c = imageToScreen(f, f.imageWidth / 2, f.imageHeight / 2)!;
    expect(Math.abs(c.x - 1440)).toBeLessThanOrEqual(2); expect(Math.abs(c.y - 900)).toBeLessThanOrEqual(2);
  });
  it("ngoài ảnh → null", () => { expect(imageToScreen(f, f.imageWidth, 0)).toBeNull(); expect(imageToScreen(f, 0, f.imageHeight)).toBeNull(); expect(imageToScreen(f, -1, 0)).toBeNull(); expect(imageToScreen(f, NaN, 0)).toBeNull(); expect(insideImage(f, 5, 5)).toBe(true); });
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
    const fr = makeFrame(disp(1, 0, 0, 2560, 1440, 2, true), 1280, 1_000_000_000); // ép ảnh 1280x720, tỉ lệ 0.5
    expect(rectToImage(fr, { x: 100, y: 100, width: 200, height: 100 })).toEqual({ x: 50, y: 50, width: 100, height: 50 });
    expect(rectToImage(fr, { x: -100, y: -100, width: 200, height: 200 })).toEqual({ x: 0, y: 0, width: 50, height: 50 });
    expect(rectToImage(fr, { x: 5000, y: 0, width: 10, height: 10 })).toBeNull();
  });
  it("imageRectToScreen (zoom): chứa trọn vùng ảnh, nằm trong màn hình; vùng sai → null", () => {
    const fr = makeFrame(disp(1, 0, 0, 2560, 1440, 2, true), 1280, 1_000_000_000);
    expect(imageRectToScreen(fr, 10, 20, 110, 70)).toEqual({ x: 20, y: 40, width: 200, height: 100 });
    expect(imageRectToScreen(fr, 0, 0, 1280, 720)).toEqual({ x: 0, y: 0, width: 2560, height: 1440 });
    for (const r of [[5, 5, 5, 9], [5, 5, 9, 5], [-1, 0, 5, 5], [0, 0, 1281, 5], [0, 0, 5, 721]] as const) expect(imageRectToScreen(fr, ...r)).toBeNull();
    const r = prng(31);
    for (let i = 0; i < 300; i++) {
      const g = disp(1, r.int(-500, 500), r.int(-500, 500), r.pick([1366, 1920, 2560, 3840]), r.pick([768, 1080, 1440, 2160]), 1, true); const f2 = makeFrame(g);
      const x1 = r.int(0, f2.imageWidth - 2), y1 = r.int(0, f2.imageHeight - 2), x2 = r.int(x1 + 1, f2.imageWidth), y2 = r.int(y1 + 1, f2.imageHeight);
      const sr = imageRectToScreen(f2, x1, y1, x2, y2)!;
      expect(sr.x).toBeGreaterThanOrEqual(0); expect(sr.y).toBeGreaterThanOrEqual(0); expect(sr.x + sr.width).toBeLessThanOrEqual(g.width); expect(sr.y + sr.height).toBeLessThanOrEqual(g.height);
      // Điểm ảnh (x1,y1) ánh xạ vào trong vùng.
      const p = imageToScreen(f2, x1, y1)!; expect(p.x - g.x).toBeGreaterThanOrEqual(sr.x); expect(p.y - g.y).toBeGreaterThanOrEqual(sr.y);
    }
  });
});

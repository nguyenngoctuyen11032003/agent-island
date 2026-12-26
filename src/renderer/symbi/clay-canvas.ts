// Đưa ảnh của bộ nặn khối lên canvas. Môi trường không có DOM (test) thì bỏ qua, phần vẽ nét vẫn chạy.
import type { Clay } from "../../core/symbi/clay";
import type { C2 } from "./kit";

export interface ClayCanvas { paint(g: C2, c: Clay, alpha?: number): void }
export function createClayCanvas(): ClayCanvas {
  let cv: HTMLCanvasElement | null = null, q: C2 | null = null, img: ImageData | null = null;
  return {
    paint(g, c, alpha = 1) {
      if (typeof document === "undefined") return;
      if (!cv) { cv = document.createElement("canvas"); q = cv.getContext("2d", { willReadFrequently: true }); }
      if (!q) return;
      // canvas chỉ nới chứ không co: đổi cỡ mỗi khung là cấp phát lại bộ nhớ
      if (cv.width < c.w || cv.height < c.h) { cv.width = Math.max(cv.width, Math.ceil(c.w * 1.15)); cv.height = Math.max(cv.height, Math.ceil(c.h * 1.15)); }
      if (!img || img.data !== c.px || img.width !== c.w || img.height !== c.h) img = new ImageData(c.px as Uint8ClampedArray<ArrayBuffer>, c.w, c.h);
      // ảnh khung trước còn nằm ngoài ô mới: lấy mẫu mềm ở mép sẽ kéo nó vào thành vệt kẻ
      q.putImageData(img, 0, 0); q.clearRect(c.w, 0, 4, c.h + 4); q.clearRect(0, c.h, c.w, 4);
      const was = g.globalAlpha; g.globalAlpha = was * alpha; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "medium";
      g.drawImage(cv, 0, 0, c.w, c.h, c.x0 - 0.5 / c.res, c.y0 - 0.5 / c.res, c.w / c.res, c.h / c.res); g.globalAlpha = was;
    },
  };
}

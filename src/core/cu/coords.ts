/**
 * Ánh xạ toạ độ ảnh đã thu nhỏ ↔ màn hình thật. THUẦN, mọi đơn vị là PIXEL VẬT LÝ trên "desktop ảo" (gốc có thể âm khi có màn hình
 * đặt bên trái/trên màn hình chính). DPI 100–300% chỉ ảnh hưởng kích thước vật lý của màn hình (width/height), không cần đổi công thức.
 */
import { LIMITS } from "./types";

export interface DisplayGeom {
  id: number;
  /** Góc trên-trái và kích thước, pixel vật lý trên desktop ảo. */
  x: number; y: number; width: number; height: number;
  scaleFactor: number;
  primary: boolean;
}

/** Khung của ảnh chụp gần nhất: toạ độ model đưa luôn tính theo khung này. */
export interface Frame { display: DisplayGeom; imageWidth: number; imageHeight: number }

/**
 * Kích thước ảnh gửi model: cạnh dài ≤ maxEdge VÀ tổng điểm ảnh ≤ maxPixels, giữ tỉ lệ, không phóng to.
 * (1920×1080 → 1430×804; 1366×768 giữ nguyên vì nhỏ hơn ngưỡng.) Càng nét model càng chính xác nên không thu nhỏ hơn mức cần thiết.
 */
export function fitSize(w: number, h: number, maxEdge: number = LIMITS.maxImageEdge, maxPixels: number = LIMITS.maxImagePixels): { width: number; height: number; scale: number } {
  if (!(w > 0) || !(h > 0)) return { width: 1, height: 1, scale: 1 };
  const long = Math.max(w, h);
  const scale = Math.min(1, maxEdge / long, Math.sqrt(maxPixels / (w * h)));
  if (scale >= 1) return { width: Math.round(w), height: Math.round(h), scale: 1 };
  let width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  // Làm tròn có thể vượt ngưỡng điểm ảnh một chút: lùi 1 px ở cạnh dài nếu cần.
  while (width * height > maxPixels && (width > 1 || height > 1)) { if (width >= height) width--; else height--; }
  return { width, height, scale };
}

export function makeFrame(display: DisplayGeom, maxEdge: number = LIMITS.maxImageEdge, maxPixels: number = LIMITS.maxImagePixels): Frame {
  const { width, height } = fitSize(display.width, display.height, maxEdge, maxPixels);
  return { display, imageWidth: width, imageHeight: height };
}

export const insideImage = (f: Frame, x: number, y: number): boolean => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x < f.imageWidth && y < f.imageHeight;

/** Toạ độ ảnh → pixel vật lý trên desktop ảo (tâm ô ảnh); null nếu ngoài ảnh. */
export function imageToScreen(f: Frame, x: number, y: number): { x: number; y: number } | null {
  if (!insideImage(f, x, y)) return null;
  const d = f.display;
  // Tâm ô ảnh; nếu ánh xạ ngược (làm tròn xuống) không về đúng ô (tỉ lệ thu nhỏ < 2) thì nhích 1 pixel vào trong ô.
  const pick = (c: number, size: number, img: number): number => {
    let s = Math.floor(((c + 0.5) * size) / img);
    const back = (v: number) => Math.floor((v * img) / size);
    if (back(s) < c) s++; else if (back(s) > c) s--;
    return Math.min(size - 1, Math.max(0, s));
  };
  return { x: d.x + pick(x, d.width, f.imageWidth), y: d.y + pick(y, d.height, f.imageHeight) };
}

/** Pixel vật lý → toạ độ ảnh (làm tròn xuống); null nếu nằm ngoài màn hình của khung. */
export function screenToImage(f: Frame, sx: number, sy: number): { x: number; y: number } | null {
  const d = f.display;
  if (sx < d.x || sy < d.y || sx >= d.x + d.width || sy >= d.y + d.height) return null;
  return {
    x: Math.min(f.imageWidth - 1, Math.floor(((sx - d.x) * f.imageWidth) / d.width)),
    y: Math.min(f.imageHeight - 1, Math.floor(((sy - d.y) * f.imageHeight) / d.height)),
  };
}

/** Hình chữ nhật vật lý → toạ độ ảnh, cắt theo ảnh; null nếu không giao. */
export function rectToImage(f: Frame, r: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } | null {
  const d = f.display;
  const x0 = Math.max(r.x, d.x), y0 = Math.max(r.y, d.y), x1 = Math.min(r.x + r.width, d.x + d.width), y1 = Math.min(r.y + r.height, d.y + d.height);
  if (x1 <= x0 || y1 <= y0) return null;
  const kx = f.imageWidth / d.width, ky = f.imageHeight / d.height;
  return { x: Math.round((x0 - d.x) * kx), y: Math.round((y0 - d.y) * ky), width: Math.max(1, Math.round((x1 - x0) * kx)), height: Math.max(1, Math.round((y1 - y0) * ky)) };
}

/** Vùng ảnh [x1,x2)×[y1,y2) → hình chữ nhật vật lý (làm tròn ra ngoài để chứa trọn vùng); cho zoom. */
export function imageRectToScreen(f: Frame, x1: number, y1: number, x2: number, y2: number): { x: number; y: number; width: number; height: number } | null {
  if (!(x1 >= 0 && y1 >= 0 && x2 > x1 && y2 > y1 && x2 <= f.imageWidth && y2 <= f.imageHeight)) return null;
  const d = f.display;
  const sx0 = Math.floor((x1 * d.width) / f.imageWidth), sx1 = Math.min(d.width, Math.ceil((x2 * d.width) / f.imageWidth));
  const sy0 = Math.floor((y1 * d.height) / f.imageHeight), sy1 = Math.min(d.height, Math.ceil((y2 * d.height) / f.imageHeight));
  return { x: sx0, y: sy0, width: Math.max(1, sx1 - sx0), height: Math.max(1, sy1 - sy0) };
}

/** Bao quanh mọi màn hình (desktop ảo). */
export function virtualDesktop(displays: readonly DisplayGeom[]): { x: number; y: number; width: number; height: number } {
  if (displays.length === 0) return { x: 0, y: 0, width: 1, height: 1 };
  const x0 = Math.min(...displays.map((d) => d.x)), y0 = Math.min(...displays.map((d) => d.y));
  const x1 = Math.max(...displays.map((d) => d.x + d.width)), y1 = Math.max(...displays.map((d) => d.y + d.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Chuẩn hoá về 0..65535 cho SendInput MOUSEEVENTF_ABSOLUTE|VIRTUALDESK (giống công thức Windows dùng khi quy đổi ngược). */
export function toAbsolute(vd: { x: number; y: number; width: number; height: number }, sx: number, sy: number): { x: number; y: number } {
  const nx = vd.width <= 1 ? 0 : Math.round(((sx - vd.x) * 65535) / (vd.width - 1));
  const ny = vd.height <= 1 ? 0 : Math.round(((sy - vd.y) * 65535) / (vd.height - 1));
  return { x: Math.min(65535, Math.max(0, nx)), y: Math.min(65535, Math.max(0, ny)) };
}

export function displayAt(displays: readonly DisplayGeom[], sx: number, sy: number): DisplayGeom | null {
  return displays.find((d) => sx >= d.x && sy >= d.y && sx < d.x + d.width && sy < d.y + d.height) ?? null;
}

/** Chọn màn hình theo chỉ số (0 = màn hình chính, rồi theo thứ tự trái→phải, trên→dưới). */
export function pickDisplay(displays: readonly DisplayGeom[], index: number): DisplayGeom | null {
  const ordered = [...displays].sort((a, b) => Number(b.primary) - Number(a.primary) || a.x - b.x || a.y - b.y);
  return ordered[index] ?? null;
}

import { useEffect, useState } from "react";

/** Màu chủ đạo của ảnh bìa: `accent` (sáng, dùng cho sóng âm/chữ) và `deep` (tối, dùng làm nền). */
export interface ArtColor { accent: string; deep: string; glow: string }

const cache = new Map<string, ArtColor | null>();
/** Khóa ngắn cho data URL: giữ cả chuỗi ảnh (tới 2 MB) làm khóa thì nghe 30 bài là giữ lại vài chục MB. Lấy mẫu đều toàn chuỗi + độ dài. */
export function artKey(url: string): string {
  if (url.length <= 512) return url;
  let a = 0x811c9dc5, b = 5381;
  const step = Math.max(1, Math.floor(url.length / 4096));
  for (let i = 0; i < url.length; i += step) { const c = url.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0; }
  return `${url.length}:${a >>> 0}:${b >>> 0}`;
}

function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

/** Lấy mẫu 32×32, chia theo 12 dải màu, chọn dải có "độ nổi" (bão hòa × số điểm) cao nhất. */
function analyse(img: HTMLImageElement): ArtColor | null {
  const N = 32, c = document.createElement("canvas");
  c.width = N; c.height = N;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data;
  const bins = Array.from({ length: 12 }, () => ({ w: 0, h: 0, s: 0, l: 0 }));
  let grayW = 0, grayL = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3]! < 128) continue;
    const [h, s, l] = hsl(px[i]!, px[i + 1]!, px[i + 2]!);
    if (l < 0.08 || l > 0.95) continue;
    if (s < 0.18) { grayW++; grayL += l; continue; }
    const w = s * (1 - Math.abs(l - 0.5));
    const b = bins[Math.floor(h / 30) % 12]!;
    b.w += w; b.h += h * w; b.s += s * w; b.l += l * w;
  }
  const best = bins.reduce((a, b) => (b.w > a.w ? b : a));
  if (best.w < 6) {
    // Ảnh gần như đơn sắc: dùng xám ấm nhẹ.
    const l = grayW ? grayL / grayW : 0.5;
    return { accent: `hsl(220 8% ${Math.round(Math.max(70, l * 100))}%)`, deep: `hsl(220 8% 12%)`, glow: `hsl(220 8% 50% / .35)` };
  }
  const h = Math.round(best.h / best.w), s = Math.min(1, best.s / best.w);
  const sat = Math.round(Math.max(55, s * 100));
  return { accent: `hsl(${h} ${sat}% 68%)`, deep: `hsl(${h} ${Math.round(sat * 0.7)}% 14%)`, glow: `hsl(${h} ${sat}% 55% / .45)` };
}

/** Màu theo ảnh bìa (có bộ nhớ đệm theo URL). Trả null khi không có ảnh hoặc chưa phân tích xong. */
export function useArtColor(url: string | undefined): ArtColor | null {
  const [col, setCol] = useState<ArtColor | null>(() => (url ? cache.get(artKey(url)) ?? null : null));
  useEffect(() => {
    if (!url) { setCol(null); return; }
    const key = artKey(url);
    if (cache.has(key)) { setCol(cache.get(key) ?? null); return; }
    let alive = true;
    const img = new Image();
    img.onload = () => {
      let r: ArtColor | null = null;
      try { r = analyse(img); } catch { r = null; }
      if (cache.size > 30) cache.delete(cache.keys().next().value as string);
      cache.set(key, r);
      if (alive) setCol(r);
    };
    img.onerror = () => { cache.set(key, null); if (alive) setCol(null); };
    img.src = url;
    return () => { alive = false; };
  }, [url]);
  return col;
}

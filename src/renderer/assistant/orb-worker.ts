// Vẽ quả cầu trò chuyện ở LUỒNG RIÊNG (OffscreenCanvas): app không tăng tốc phần cứng nên mỗi khung tốn vài mili-giây CPU;
// vẽ trên luồng giao diện làm chữ, nút bấm và thu âm phải chờ (giật, trễ, nhất là máy yếu).
import { drawOrb, type OrbPalette } from "./orb-draw";
import type { OrbParams } from "../../core/orb-model";

export type OrbWorkerIn =
  | { type: "attach"; id: number; canvas: OffscreenCanvas }
  | { type: "draw"; id: number; size: number; p: OrbParams; pal: OrbPalette; t: number; px: number }
  | { type: "drop"; id: number };
export type OrbWorkerOut = { type: "ready" } | { type: "drawn"; id: number };

const scope = self as unknown as { postMessage(m: OrbWorkerOut): void; onmessage: ((e: MessageEvent<OrbWorkerIn>) => void) | null };
const surfaces = new Map<number, { cv: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D }>();

scope.onmessage = ({ data: m }) => {
  if (m.type === "attach") { const ctx = m.canvas.getContext("2d", { alpha: true }); if (ctx) surfaces.set(m.id, { cv: m.canvas, ctx }); return; }
  if (m.type === "drop") { surfaces.delete(m.id); return; }
  const s = surfaces.get(m.id);
  try {
    if (!s) return;
    if (s.cv.width !== m.px) { s.cv.width = m.px; s.cv.height = m.px; }
    const k = m.px / m.size;
    s.ctx.setTransform(k, 0, 0, k, 0, 0);
    drawOrb(s.ctx as unknown as CanvasRenderingContext2D, m.size, m.p, m.pal, m.t);
  } finally { scope.postMessage({ type: "drawn", id: m.id }); }
};
scope.postMessage({ type: "ready" });

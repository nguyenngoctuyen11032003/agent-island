// Lớp da sơn mài ướt của Umbra, theo ảnh nút Venom: cả khối (thân, tua, sợi) tô liền một mảng rồi phủ ánh sáng lên mảng đó, nên chỗ nối tan vào nhau.
// Ánh sáng lấy bằng cách trừ mảng với chính nó dịch đi vài điểm ảnh: viền sáng sắc ở mép trên-trái, vệt đèn hộp dài ngay dưới mép trên,
// ánh sàn hắt nhẹ lên mép dưới. Chỉ dùng canvas 2D vì app tắt tăng tốc đồ hoạ; các lớp mềm tính ở nửa cỡ cho nhẹ.
import type { C2 } from "./kit";

type Pad = [HTMLCanvasElement, CanvasRenderingContext2D];
const pads: Pad[] = [];
/** không có trang để tạo canvas phụ (chạy kiểm thử) thì vẽ kiểu cũ */
export const canWet = (): boolean => typeof document !== "undefined";

function pad(i: number, w: number, h: number): Pad {
  let p = pads[i];
  if (!p) { const c = document.createElement("canvas"); p = pads[i] = [c, c.getContext("2d")!]; }
  const [c, g] = p;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  else g.clearRect(0, 0, w, h);
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over";
  return p;
}
/** phần của `src` không bị chính nó (dịch đi dx, dy) che: dy > 0 còn lại mép trên, dy < 0 mép dưới */
function edge(i: number, src: HTMLCanvasElement, color: string, dx: number, dy: number): Pad {
  const p = pad(i, src.width, src.height), g = p[1];
  g.fillStyle = color; g.fillRect(0, 0, src.width, src.height);
  g.globalCompositeOperation = "destination-in"; g.drawImage(src, 0, 0);
  g.globalCompositeOperation = "destination-out"; g.drawImage(src, dx, dy);
  return p;
}

/** Tô `paint` thành một mảng da ướt. (x, y, w, h) là khung chứa, theo hệ toạ độ đang vẽ của `g` (không xoay); `u` là một điểm của con vật. */
export function wet(g: C2, x: number, y: number, w: number, h: number, u: number, paint: (m: C2) => void): void {
  const t = g.getTransform(), left = Math.floor(x * t.a + t.e), top = Math.floor(y * t.d + t.f), W = Math.max(48, Math.ceil((w * t.a) / 48) * 48), H = Math.max(48, Math.ceil((h * t.d) / 48) * 48), k = u * t.a;
  const [mask, m] = pad(0, W, H);
  m.setTransform(t.a, 0, 0, t.d, t.e - left, t.f - top); m.lineCap = "round"; m.lineJoin = "round"; paint(m);
  const [small, sm] = pad(1, W >> 1, H >> 1);
  sm.drawImage(mask, 0, 0, W >> 1, H >> 1);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(mask, left, top);
  // đèn hộp: dải sáng mềm chạy dài ngay dưới mép trên
  const [band, bg] = edge(2, small, "#e4e9f4", 0, 1.3 * k), drop = 2 * k;
  bg.globalCompositeOperation = "destination-in"; bg.drawImage(small, 0, -drop / 2);
  g.globalAlpha = 0.3; g.drawImage(band, left, top + drop, W, H);
  // ánh sàn hắt lên đáy
  g.globalAlpha = 0.24; g.drawImage(edge(3, small, "#9aa4bb", 0, -0.9 * k)[0], left, top, W, H);
  // viền bóng sắc ở mép trên-trái
  g.globalAlpha = 0.72; g.drawImage(edge(4, mask, "#ffffff", 0.45 * k, 0.8 * k)[0], left, top);
  g.restore();
}

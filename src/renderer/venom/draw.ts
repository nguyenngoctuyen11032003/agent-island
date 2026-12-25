// Vẽ sợi, gai, tơ và chỗ phồng bằng canvas 2D. Màu do đảo gửi; không bộ lọc, không bóng nhòe.
import { VENOM_POINTS, type VenomSim, type VenomStrand } from "../../core/venom-sim";

const N = VENOM_POINTS;

/** Đường mượt qua các điểm (cong bậc hai qua trung điểm), nối tiếp từ vị trí bút hiện tại. */
function smooth(c: CanvasRenderingContext2D, pts: ArrayLike<number>): void {
  const n = pts.length / 2;
  for (let i = 1; i < n - 1; i++) c.quadraticCurveTo(pts[2 * i]!, pts[2 * i + 1]!, (pts[2 * i]! + pts[2 * i + 2]!) / 2, (pts[2 * i + 1]! + pts[2 * i + 3]!) / 2);
  c.lineTo(pts[2 * n - 2]!, pts[2 * n - 1]!);
}

const left = new Float32Array(2 * N), right = new Float32Array(2 * N);

function thick(c: CanvasRenderingContext2D, st: VenomStrand, color: string, gloss: string): void {
  const p = st.pts;
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
    const dx = p[2 * b]! - p[2 * a]!, dy = p[2 * b + 1]! - p[2 * a + 1]!, len = Math.hypot(dx, dy) || 1, r = st.rad[i]!;
    left[2 * i] = p[2 * i]! - (dy / len) * r; left[2 * i + 1] = p[2 * i + 1]! + (dx / len) * r;
    const j = 2 * (N - 1 - i);
    right[j] = p[2 * i]! + (dy / len) * r; right[j + 1] = p[2 * i + 1]! - (dx / len) * r;
  }
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(left[0]!, left[1]!);
  smooth(c, left);
  c.lineTo(right[0]!, right[1]!);
  smooth(c, right);
  c.closePath();
  c.fill();
  if (!gloss) return;
  c.globalAlpha = 0.14;
  c.strokeStyle = gloss;
  c.lineWidth = 0.6;
  c.beginPath();
  c.moveTo(p[0]!, p[1]!);
  smooth(c, p);
  c.stroke();
  c.globalAlpha = 1;
}

export function drawVenom(c: CanvasRenderingContext2D, sim: VenomSim, color: string, gloss: string): void {
  c.fillStyle = color;
  c.strokeStyle = color;
  c.lineCap = "round";
  c.lineJoin = "round";
  const m = sim.mound;
  if (m && m.height > 0.3) {
    // chỗ phồng nằm ngoài mép thân, chân đặt ngay trên mép
    const tx = -m.ny, ty = m.nx, half = m.width / 2;
    c.beginPath();
    c.moveTo(m.x - tx * half, m.y - ty * half);
    c.quadraticCurveTo(m.x + m.nx * m.height * 2, m.y + m.ny * m.height * 2, m.x + tx * half, m.y + ty * half);
    c.closePath();
    c.fill();
  }
  for (const st of sim.strands) if (!st.hair) thick(c, st, color, gloss);
  c.fillStyle = color;
  for (const k of sim.spikes) {
    if (k.len <= 0.5) continue;
    const tx = -k.ny * k.base, ty = k.nx * k.base;
    c.beginPath();
    c.moveTo(k.x - tx, k.y - ty);
    c.lineTo(k.x + k.nx * k.len, k.y + k.ny * k.len);
    c.lineTo(k.x + tx, k.y + ty);
    c.closePath();
    c.fill();
  }
  c.strokeStyle = color;
  c.lineWidth = 0.7;
  for (const st of sim.strands) {
    if (!st.hair) continue;
    c.beginPath();
    c.moveTo(st.pts[0]!, st.pts[1]!);
    smooth(c, st.pts);
    c.stroke();
  }
  c.lineWidth = 0.5;
  for (const w of sim.webs) {
    c.beginPath();
    c.moveTo(w.ax, w.ay);
    c.lineTo((w.ax + w.bx) / 2, (w.ay + w.by) / 2 + 2);
    c.lineTo(w.bx, w.by);
    c.stroke();
  }
}

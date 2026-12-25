// Vẽ sợi, vòng quấn, khối bọc, thang tơ, gai và gợn bằng canvas 2D. Màu do đảo gửi; không bộ lọc, không bóng nhòe, không cấp phát.
import { VENOM_COIL, VENOM_POINTS, type VenomSim, type VenomStrand } from "../../core/venom-sim";

const N = VENOM_POINTS;
const left = new Float32Array(2 * N), right = new Float32Array(2 * N), shine = new Float32Array(2 * N);

/** Đường mượt qua các điểm (cong bậc hai qua trung điểm), nối tiếp từ vị trí bút hiện tại. */
function smooth(c: CanvasRenderingContext2D, pts: Float32Array): void {
  const n = pts.length / 2;
  for (let i = 1; i < n - 1; i++) c.quadraticCurveTo(pts[2 * i]!, pts[2 * i + 1]!, (pts[2 * i]! + pts[2 * i + 2]!) / 2, (pts[2 * i + 1]! + pts[2 * i + 3]!) / 2);
  c.lineTo(pts[2 * n - 2]!, pts[2 * n - 1]!);
}

/** hai lớp bóng: quầng rộng mờ và vệt hẹp sáng, dùng chung đường đang mở */
function shineStroke(c: CanvasRenderingContext2D, color: string, gloss: string, width: number): void {
  c.strokeStyle = gloss;
  c.globalAlpha = 0.22;
  c.lineWidth = width;
  c.stroke();
  c.globalAlpha = 0.75;
  c.lineWidth = Math.max(0.6, width * 0.3);
  c.stroke();
  c.globalAlpha = 1;
  c.strokeStyle = color;
}

/** Thân sợi thuôn theo bán kính, cộng vệt sáng lệch về phía trên-trái làm độ bóng. */
function body(c: CanvasRenderingContext2D, st: VenomStrand, color: string, gloss: string): void {
  const p = st.pts;
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
    const dx = p[2 * b]! - p[2 * a]!, dy = p[2 * b + 1]! - p[2 * a + 1]!, len = Math.hypot(dx, dy) || 1, r = st.rad[i]!;
    const nx = -dy / len, ny = dx / len;
    left[2 * i] = p[2 * i]! + nx * r; left[2 * i + 1] = p[2 * i + 1]! + ny * r;
    const j = 2 * (N - 1 - i);
    right[j] = p[2 * i]! - nx * r; right[j + 1] = p[2 * i + 1]! - ny * r;
    const k = (nx + ny > 0 ? -1 : 1) * r * 0.4;
    shine[2 * i] = p[2 * i]! + nx * k; shine[2 * i + 1] = p[2 * i + 1]! + ny * k;
  }
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(left[0]!, left[1]!);
  smooth(c, left);
  c.lineTo(right[0]!, right[1]!);
  smooth(c, right);
  c.closePath();
  c.fill();
  const mid = st.rad[N >> 1]!;
  if (!gloss || mid < 0.9) return;
  c.beginPath();
  c.moveTo(shine[2]!, shine[3]!);
  for (let i = 2; i < N - 2; i++) c.quadraticCurveTo(shine[2 * i]!, shine[2 * i + 1]!, (shine[2 * i]! + shine[2 * i + 2]!) / 2, (shine[2 * i + 1]! + shine[2 * i + 3]!) / 2);
  shineStroke(c, color, gloss, mid * 0.75);
}

/** chỗ gốc: bề mặt bị kéo thành hình nón về phía sợi */
function flare(c: CanvasRenderingContext2D, st: VenomStrand): void {
  const e = st.edge, tx = -e.ny * 9, ty = e.nx * 9;
  const dx = st.pts[6]! - st.pts[0]!, dy = st.pts[7]! - st.pts[1]!, len = Math.hypot(dx, dy) || 1;
  const x = e.x + (dx / len) * st.flare * 1.3, y = e.y + (dy / len) * st.flare * 1.3;
  c.beginPath();
  c.moveTo(e.x - tx, e.y - ty);
  c.quadraticCurveTo(e.x, e.y, x, y);
  c.quadraticCurveTo(e.x, e.y, e.x + tx, e.y + ty);
  c.closePath();
  c.fill();
}

/** tơ mảnh tách khỏi sợi đang bị kéo rồi nhập lại ở hai đầu */
function fibres(c: CanvasRenderingContext2D, st: VenomStrand): void {
  const p = st.pts;
  for (let side = -1; side <= 1; side += 2) {
    c.moveTo(p[0]!, p[1]!);
    for (let i = 1; i < N; i++) {
      const dx = p[2 * i]! - p[2 * i - 2]!, dy = p[2 * i + 1]! - p[2 * i - 1]!, len = Math.hypot(dx, dy) || 1;
      const off = side * st.fray * Math.sin((Math.PI * i) / (N - 1)) * (side > 0 ? 1 : 0.6);
      c.lineTo(p[2 * i]! - (dy / len) * off, p[2 * i + 1]! + (dx / len) * off);
    }
  }
}

/** thang tơ: mỗi cầu là một màng, loe ở hai đầu bám vào sợi và mảnh ở giữa */
function webs(c: CanvasRenderingContext2D, sim: VenomSim): void {
  const w = sim.webs;
  c.beginPath();
  for (let i = 0; i < sim.webCount; i++) {
    const o = 6 * i, ax = w[o]!, ay = w[o + 1]!, mx = w[o + 2]!, my = w[o + 3]!, bx = w[o + 4]!, by = w[o + 5]!;
    // hướng dọc sợi: vuông góc với dây cung
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    c.moveTo(ax + nx * 3, ay + ny * 3);
    c.quadraticCurveTo(mx + nx * 0.8, my + ny * 0.8, bx + nx * 3, by + ny * 3);
    c.lineTo(bx - nx * 3, by - ny * 3);
    c.quadraticCurveTo(mx - nx * 0.8, my - ny * 0.8, ax - nx * 3, ay - ny * 3);
    c.closePath();
  }
  c.fill();
}

/** khối nhớt méo nhẹ bọc đuôi mũi tên (dài theo trục mũi tên); con trỏ của hệ điều hành nằm trên nó */
function knot(c: CanvasRenderingContext2D, sim: VenomSim, color: string, gloss: string): void {
  const k = sim.knot;
  if (k.r < 1) return;
  const K = 9;
  for (let i = 0; i < K; i++) {
    const a = (i / K) * 2 * Math.PI, r = k.r * (1 + 0.22 * Math.sin(i * 2.4 + k.wob * 4));
    const u = Math.cos(a) * r * 1.3, v = Math.sin(a) * r * 0.9;
    left[2 * i] = k.x + 0.42 * u - 0.91 * v; left[2 * i + 1] = k.y + 0.91 * u + 0.42 * v;
  }
  c.beginPath();
  c.moveTo((left[0]! + left[2 * K - 2]!) / 2, (left[1]! + left[2 * K - 1]!) / 2);
  for (let i = 0; i < K; i++) {
    const j = (i + 1) % K;
    c.quadraticCurveTo(left[2 * i]!, left[2 * i + 1]!, (left[2 * i]! + left[2 * j]!) / 2, (left[2 * i + 1]! + left[2 * j + 1]!) / 2);
  }
  c.fill();
  if (!gloss) return;
  c.beginPath();
  c.arc(k.x, k.y, k.r * 0.62, Math.PI * 0.85, Math.PI * 1.4);
  shineStroke(c, color, gloss, k.r * 0.3);
}

/** đoạn [from, to) của mọi vòng quấn cùng một mặt (trước hoặc sau) trong một đường, dịch (dx, dy) */
function loops(c: CanvasRenderingContext2D, sim: VenomSim, front: number, from: number, to: number, dx = 0, dy = 0): void {
  c.beginPath();
  for (const st of sim.strands) {
    if (!st.on || !st.coilN) continue;
    let down = false;
    for (let i = Math.max(1, from); i < Math.min(st.coilN, to); i++) {
      if (st.front[i] !== front) { down = false; continue; }
      if (!down) c.moveTo(st.coil[2 * i - 2]! + dx, st.coil[2 * i - 1]! + dy);
      c.lineTo(st.coil[2 * i]! + dx, st.coil[2 * i + 1]! + dy);
      down = true;
    }
  }
}

/** vòng quấn dày, thuôn dần về ngọn; vòng trước có vệt bóng */
function wraps(c: CanvasRenderingContext2D, sim: VenomSim, color: string, gloss: string): void {
  c.lineWidth = 2.4;
  loops(c, sim, 0, 1, VENOM_COIL); c.stroke();
  for (let k = 0; k < 3; k++) {
    c.lineWidth = 4.6 - 1.3 * k;
    loops(c, sim, 1, 1 + 8 * k, 9 + 8 * k); c.stroke();
  }
  if (!gloss) return;
  loops(c, sim, 1, 2, 15, -0.7, -1);
  shineStroke(c, color, gloss, 1.8);
}

/** gai nhọn: hai cạnh lõm vào, đỉnh nhọn */
function spikes(c: CanvasRenderingContext2D, sim: VenomSim): void {
  c.beginPath();
  for (const k of sim.spikes) {
    if (!k.on) continue;
    const qx = k.x + (k.tx - k.x) * 0.3, qy = k.y + (k.ty - k.y) * 0.3;
    c.moveTo(k.x - k.bx, k.y - k.by);
    c.quadraticCurveTo(qx - k.bx * 0.3, qy - k.by * 0.3, k.tx, k.ty);
    c.quadraticCurveTo(qx + k.bx * 0.3, qy + k.by * 0.3, k.x + k.bx, k.y + k.by);
    c.closePath();
  }
  c.fill();
}

export function drawVenom(c: CanvasRenderingContext2D, sim: VenomSim, color: string, gloss: string): void {
  c.fillStyle = color;
  c.strokeStyle = color;
  c.lineCap = "round";
  c.lineJoin = "round";
  for (const r of sim.ripples) {
    if (!r.on || r.height <= 0.3) continue;
    for (let k = 0; k < 2; k++) {
      const e = k ? r.b : r.a, tx = -e.ny * 7, ty = e.nx * 7;
      c.beginPath();
      c.moveTo(e.x - tx, e.y - ty);
      c.quadraticCurveTo(e.x + e.nx * r.height * 2, e.y + e.ny * r.height * 2, e.x + tx, e.y + ty);
      c.closePath();
      c.fill();
    }
  }
  spikes(c, sim);
  webs(c, sim);
  knot(c, sim, color, gloss);
  for (const st of sim.strands) {
    if (!st.on) continue;
    c.fillStyle = color;
    if (st.flare > 0.3) flare(c, st);
    body(c, st, color, gloss);
  }
  c.lineWidth = 0.7;
  c.beginPath();
  for (const st of sim.strands) if (st.on && st.fray > 0.5) fibres(c, st);
  c.stroke();
  wraps(c, sim, color, gloss);
}

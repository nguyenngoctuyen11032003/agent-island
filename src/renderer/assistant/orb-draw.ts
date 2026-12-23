import { ORB_BARS, rimRadius, type OrbParams } from "../../core/orb-model";

/** Màu cực quang của thương hiệu (lam ngọc → xanh dương → tím → hồng), lấy từ token CSS của chủ đề hiện hành. */
export type Rgb = [number, number, number];
export interface OrbPalette { c1: Rgb; c2: Rgb; c3: Rgb; c4: Rgb; ink: Rgb }
export const FALLBACK_PALETTE: OrbPalette = { c1: [79, 240, 255], c2: [74, 163, 255], c3: [123, 91, 240], c4: [255, 106, 200], ink: [166, 166, 176] };

/** Phân tích chuỗi màu đã tính của trình duyệt: rgb()/rgba() hoặc color(srgb r g b). */
export function parseCssColor(s: string): Rgb | null {
  const m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i.exec(s.trim());
  if (m) return [+m[1]!, +m[2]!, +m[3]!];
  const c = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i.exec(s.trim());
  if (c) return [+c[1]! * 255, +c[2]! * 255, +c[3]! * 255];
  return null;
}

/** Đọc palette tại phần tử `host` (token theo chủ đề của .stage). Chạy khi đổi trạng thái, không mỗi khung. */
export function resolvePalette(host: HTMLElement): OrbPalette {
  const probe = document.createElement("i");
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;width:0;height:0";
  // Mỗi màu một phần tử con: ghi hết rồi mới đọc, trình duyệt chỉ tính kiểu MỘT lần (đọc xen kẽ ghi là 5 lần, ~15 ms mỗi lần đổi trạng thái).
  const vars = ["--ai-hue-cyan", "--accent", "--ai-hue-violet", "--ai-hue-pink", "--ai-fg-muted"].map((v) => { const e = document.createElement("i"); e.style.color = `var(${v})`; probe.appendChild(e); return e; });
  host.appendChild(probe);
  const read = (k: number, fb: Rgb): Rgb => parseCssColor(getComputedStyle(vars[k]!).color) ?? fb;
  const pal: OrbPalette = {
    c1: read(0, FALLBACK_PALETTE.c1), c2: read(1, FALLBACK_PALETTE.c2), c3: read(2, FALLBACK_PALETTE.c3),
    c4: read(3, FALLBACK_PALETTE.c4), ink: read(4, FALLBACK_PALETTE.ink),
  };
  probe.remove();
  return pal;
}

const rgba = (c: Rgb, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a < 0 ? 0 : a > 1 ? 1 : a.toFixed(3)})`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Mất màu về xám khi lỗi/không mic. */
const desat = (c: Rgb, ink: Rgb, vivid: number): Rgb => mix(ink, c, vivid);

/** Hạt cố định (xác định) — vị trí tính từ pha tích lũy của OrbDynamics. */
const NP = 30;
const PA = new Float32Array(NP), PS = new Float32Array(NP), PH = new Float32Array(NP), PZ = new Float32Array(NP);
for (let i = 0; i < NP; i++) { const r = (n: number) => { const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); }; PA[i] = r(1) * Math.PI * 2; PS[i] = 0.5 + r(2) * 0.9; PH[i] = r(3); PZ[i] = 0.6 + r(4) * 1.5; }
const TAU = Math.PI * 2, RIM_N = 72;
const frac = (x: number) => x - Math.floor(x);

/**
 * Vẽ MỘT khung của quả cầu vào canvas logic `S`×`S` (gốc tọa độ đã scale theo dpr bởi người gọi). Chỉ 2D canvas, không cấp phát lớn.
 * Lớp: quầng sáng → vòng sóng lan → vòng phổ âm → thân cầu thể tích (xoáy + lõi + viền sáng + bóng) → hạt → nháy sáng.
 */
export function drawOrb(ctx: CanvasRenderingContext2D, S: number, p: OrbParams, pal: OrbPalette, t: number): void {
  const U = S / 2, bodyU = U * 0.86;
  const bodyR = p.radius * bodyU;
  const v = p.vivid;
  const c1 = desat(pal.c1, pal.ink, v), c2 = desat(pal.c2, pal.ink, v), c3 = desat(pal.c3, pal.ink, v), c4 = desat(pal.c4, pal.ink, v);
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.translate(U, U);
  ctx.globalAlpha = p.alpha;
  ctx.globalCompositeOperation = "lighter";

  // 1) quầng sáng
  const halo = ctx.createRadialGradient(0, 0, bodyR * 0.55, 0, 0, U);
  halo.addColorStop(0, rgba(c2, 0.5 * p.glow)); halo.addColorStop(0.45, rgba(c3, 0.2 * p.glow)); halo.addColorStop(1, rgba(c3, 0));
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 0, U, 0, TAU); ctx.fill();

  // 2) vòng sóng lan
  ctx.lineWidth = 1.6;
  for (const r of p.rings) {
    const rr = bodyR * 1.03 + r.age * (U * 0.97 - bodyR * 1.03);
    const a = Math.pow(1 - r.age, 1.6) * (0.25 + 0.55 * r.power);
    ctx.strokeStyle = rgba(mix(c1, c4, r.age), a);
    ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
  }

  // 3) vòng phổ âm (đối xứng trái/phải, trầm ở đáy)
  if (p.barGain > 0.02) {
    const half = ORB_BARS / 2, inner = bodyR * 1.07, maxLen = (U - inner) * 0.78;
    ctx.lineWidth = 2.2; ctx.lineCap = "round";
    for (let q = 0; q < 4; q++) {
      ctx.strokeStyle = rgba(q === 0 ? c1 : q === 1 ? c2 : q === 2 ? c3 : c4, 0.85 * p.barGain);
      ctx.beginPath();
      for (let j = q * (half / 4); j < (q + 1) * (half / 4); j++) {
        const len = 1.5 + (p.bars[j * 2]! * 0.7 + p.bars[j * 2 + 1]! * 0.3) * maxLen * p.barGain;
        const off = ((j + 0.5) / half) * Math.PI;
        for (const a of [Math.PI / 2 + off, Math.PI / 2 - off]) {
          const cx = Math.cos(a), cy = Math.sin(a);
          ctx.moveTo(cx * inner, cy * inner); ctx.lineTo(cx * (inner + len), cy * (inner + len));
        }
      }
      ctx.stroke();
    }
  }

  // 4) thân cầu: đường viền méo theo âm
  const body = new Path2D();
  for (let i = 0; i <= RIM_N; i++) {
    const a = (i / RIM_N) * TAU, r = rimRadius(p, a) * bodyU;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) body.moveTo(x, y); else body.lineTo(x, y);
  }
  body.closePath();
  ctx.globalCompositeOperation = "source-over";
  const fill = ctx.createRadialGradient(-bodyR * 0.3, -bodyR * 0.38, bodyR * 0.05, 0, 0, bodyR * 1.15);
  fill.addColorStop(0, rgba(mix(c1, [255, 255, 255], 0.2), 0.98)); fill.addColorStop(0.22, rgba(c1, 0.92)); fill.addColorStop(0.5, rgba(c2, 0.96)); fill.addColorStop(0.78, rgba(c3, 0.98)); fill.addColorStop(1, rgba(mix(c3, [10, 6, 30], 0.55), 1));
  ctx.fillStyle = fill; ctx.fill(body);
  ctx.save(); ctx.clip(body);
  ctx.globalCompositeOperation = "lighter";
  // xoáy cực quang bên trong
  for (let k = 0; k < 3; k++) {
    const a = p.swirl * (k % 2 ? -0.8 : 1) + k * 2.094, d = bodyR * (0.38 + 0.08 * Math.sin(t * 0.7 + k));
    const bx = Math.cos(a) * d, by = Math.sin(a) * d, br = bodyR * (0.78 + 0.2 * p.core);
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    const col = k === 0 ? c4 : k === 1 ? c1 : c3;
    g.addColorStop(0, rgba(col, 0.55 * (0.5 + 0.5 * p.core))); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, bodyR * 1.3, 0, TAU); ctx.fill();
  }
  // lõi phát sáng
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, bodyR * (0.5 + 0.25 * p.core));
  core.addColorStop(0, rgba([255, 255, 255], 0.24 * p.core)); core.addColorStop(0.4, rgba(mix(c1, c4, 0.4), 0.34 * p.core)); core.addColorStop(1, rgba(c2, 0));
  ctx.fillStyle = core; ctx.beginPath(); ctx.arc(0, 0, bodyR * 0.8, 0, TAU); ctx.fill();
  // bóng rìa (tạo cảm giác thể tích) + điểm sáng phản chiếu
  ctx.globalCompositeOperation = "source-over";
  const limb = ctx.createRadialGradient(0, 0, bodyR * 0.62, 0, 0, bodyR * 1.18);
  limb.addColorStop(0, "rgba(6,4,24,0)"); limb.addColorStop(1, "rgba(6,4,24,0.5)");
  ctx.fillStyle = limb; ctx.beginPath(); ctx.arc(0, 0, bodyR * 1.3, 0, TAU); ctx.fill();
  ctx.save(); ctx.rotate(-0.6); ctx.scale(1, 0.55);
  const spec = ctx.createRadialGradient(0, -bodyR * 0.55, 0, 0, -bodyR * 0.55, bodyR * 0.5);
  spec.addColorStop(0, "rgba(255,255,255,0.32)"); spec.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = spec; ctx.fillRect(-bodyR, -bodyR * 1.3, bodyR * 2, bodyR);
  ctx.restore();
  ctx.restore(); // clip

  // viền sáng gradient + quầng viền
  ctx.globalCompositeOperation = "lighter";
  const rim = ctx.createLinearGradient(-bodyR, -bodyR, bodyR, bodyR);
  rim.addColorStop(0, rgba(c1, 0.9)); rim.addColorStop(0.5, rgba(c3, 0.8)); rim.addColorStop(1, rgba(c4, 0.9));
  ctx.strokeStyle = rim; ctx.lineWidth = 6; ctx.globalAlpha = p.alpha * 0.16 * (0.6 + p.glow); ctx.stroke(body);
  ctx.lineWidth = 1.5; ctx.globalAlpha = p.alpha * (0.6 + 0.4 * p.glow); ctx.stroke(body);
  ctx.globalAlpha = p.alpha;

  // 4b) nghĩ: các cung sáng quay quanh thân (như vệ tinh), mờ dần khi rời trạng thái
  const th = p.w.thinking;
  if (th > 0.03) {
    ctx.lineCap = "round";
    for (let k = 0; k < 3; k++) {
      const a0 = p.swirl * (1.4 + k * 0.35) + k * 2.094, ar = bodyR * (1.16 + 0.07 * k), len = 0.9 - k * 0.15;
      const g = ctx.createLinearGradient(Math.cos(a0) * ar, Math.sin(a0) * ar, Math.cos(a0 + len) * ar, Math.sin(a0 + len) * ar);
      const col = k === 0 ? c1 : k === 1 ? c4 : c3;
      g.addColorStop(0, rgba(col, 0)); g.addColorStop(1, rgba(col, 0.95 * th));
      ctx.strokeStyle = g; ctx.lineWidth = 2.4 - k * 0.4;
      ctx.beginPath(); ctx.arc(0, 0, ar, a0, a0 + len); ctx.stroke();
    }
  }

  // 5) hạt: quỹ đạo quanh thân; khi nói bung ra theo âm
  for (let i = 0; i < NP; i++) {
    const f = frac(PH[i]! + p.particleDrift * PS[i]!);
    const out = p.particleOut * f;
    const dist = bodyR * (1.1 + 0.28 * PH[i]!) + out * U * 0.4;
    const a = PA[i]! + p.particleSpin * PS[i]!;
    const al = (0.25 + 0.5 * PH[i]!) * (1 - out * 0.9) * (0.5 + 0.5 * Math.min(1, p.glow + 0.2));
    ctx.fillStyle = rgba(i % 3 === 0 ? c1 : i % 3 === 1 ? c4 : c2, al);
    ctx.beginPath(); ctx.arc(Math.cos(a) * dist, Math.sin(a) * dist, PZ[i]! * (0.8 + 0.5 * p.level), 0, TAU); ctx.fill();
  }

  // 6) nháy sáng
  if (p.flash > 0.01) {
    const f = ctx.createRadialGradient(0, 0, 0, 0, 0, bodyR * 1.5);
    f.addColorStop(0, rgba([255, 255, 255], 0.35 * p.flash)); f.addColorStop(1, rgba(c1, 0));
    ctx.fillStyle = f; ctx.beginPath(); ctx.arc(0, 0, bodyR * 1.5, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

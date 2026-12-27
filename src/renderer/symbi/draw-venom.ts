// Vẽ Umbra bằng nét mực: một khối đen tuyền liền viền (metaball) cộng các chi thuôn, rồi đặt lên những mảng bóng có hình hẳn hoi.
// Mọi vệt sáng tính từ một nguồn sáng ở trên-trái nên trượt trên da khi tua cuộn hay đầu quay; viền xám mảnh tách khỏi nền tối.
import { Blob } from "../../core/symbi/blob";
import { SYMBI_ENERGY, VENOM_BLACK, VENOM_FACET, VENOM_GLOSS, VENOM_MAW, VENOM_NOTE, VENOM_RIM, type Rgb } from "../../core/symbi/types";
import { NODES, type Arm, type V3, type VenomPet } from "../../core/symbi/venom-pet";
import { lick, limb, mark, sliver, spur, strand, web, type Rope } from "./ink";
import { css, outline, pats, TAU, ticks, type C2, type DrawOptions } from "./kit";

const trunk = new Blob(62), dome = new Blob(44), RAD = Math.PI / 180, N1 = NODES - 1;
const A: V3 = { x: 0, y: 0, z: 0 }, B: V3 = { ...A }, C: V3 = { ...A }, O: V3 = { ...A };
/** hướng tới nguồn sáng trên màn hình */
const LX = -0.55, LY = -0.835;
/** khối đầu: từ (trước, lên, bán kính) tới (trước, lên, bán kính), độ chảy */
const SKULL: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [-0.12, 0.1, 0.9, 0.08, 0.06, 0.95, 0.1], [0.2, -0.12, 0.84, 0.5, -0.5, 0.48, 0.2],
];
/** Lọn trên đỉnh đầu, viết như nhìn thấy trên màn hình, đơn vị = bán kính đầu: gốc, bụng, ngọn (lùi về sau gáy, lên cao) rồi nửa bề rộng. Một lọn cao như vây, hai lọn nhỏ; cả ba cùng ngả ra sau nên không thành đôi tai. */
const CREST: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [0.6, 0.62, 0.98, 1.04, 1.5, 1.16, 0.27], [-0.2, 0.74, 0.02, 1.62, 1.04, 1.84, 0.44], [-0.72, 0.5, -0.74, 1.08, -0.2, 1.36, 0.2],
];
/** lúc ngủ: lọn nằm bẹp ra gáy */
const FLAT: readonly (readonly [number, number, number, number])[] = [[1.2, 0.72, 1.75, 0.2], [0.5, 1.12, 1.35, 0.8], [-0.4, 1, 0.1, 1.04]];
const NEUTRAL = { light: [255, 255, 255] as Rgb, deep: [222, 222, 222] as Rgb };

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

/** nửa bề dày tại từng đốt của từng chi, tính một lần mỗi khung */
const GIRTH = Array.from({ length: 14 }, () => new Float32Array(NODES));
/** sống lưng, làm chỗ bám cho màng khi không có sừng gáy */
const SPINE = { px: new Float32Array(NODES), py: new Float32Array(NODES), w: new Float32Array(NODES) };
/** độ mở của lỗ màng từng tua */
const HOLE = new Float32Array(14), /** chi còn thấy tới đâu: mảnh hay ngắn dưới mức thì ruột và viền cùng tan, không để lại sợi chỉ */ SEEN = new Float32Array(14), RIFT = new Float32Array(NODES);
/** đang quật thì gai và màng lặn xuống, thu về gần xong mới mọc lại */
const idle = (a: Arm) => (1 - a.hold) * (a.strike < 0 ? 1 : 1 - smooth(0, 0.14, a.strike) * smooth(1, 0.7, a.strike));
/** màng và lỗ chỉ căng ra khi tua giữ dáng yên; đang quật, phóng, xoay người hay nằm rạp thì khép dần lại */
const taut = (a: Arm, c: VenomPet, run: number) => (1 - run) * idle(a) * smooth(0.55, 0.9, a.w) * (1 - 0.9 * a.lie) * smooth(0.7, 1, Math.abs(a.sd)) * (1 - 0.6 * c.melt) * (1 - 0.85 * c.spike) * (1 - c.twist);
/** đang nhìn dọc theo thân tới đâu: tua lưng thót lại lúc xoay cho khỏi dính với mông thành một tấm áo choàng */
const q0 = (a: Arm) => (a.lash && a.lash.len > 90 ? Math.max(0, 1 - a.sd * a.sd) * a.pose : 0);
/** Tua: loe ở gốc cho liền thân, phồng quanh lỗ màng, ngọn đọng thành giọt; dựng gai hay lúc chạy thì ngọn nhọn. Chân: đùi dày, cổ chân thắt, bàn loe. Gợn cơ chạy từ gốc ra ngọn. */
function girth(W: Float32Array, a: Arm, c: VenomPet, s: number, n: number): void {
  const mid = q0(a), w = a.thick * s * a.w * (1 - 0.4 * mid), t = c.time * 2.3 + a.phase, k = c.frame!.calm ? 0.06 : 0.22, rp = c.ripple, wave = 0.36 * (1 - c.melt) * (1 - c.crouch), run = smooth(0.1, 0.8, c.stretch), sharp = Math.max(run, 0.85 * c.spike), q = a.lash, leg = a.leg && !run ? 1 : a.leg ? 1 - run : 0;
  SEEN[n] = smooth(2, 3.5, a.thick * a.w) * smooth(5, 13, Math.hypot(a.px[N1]! - a.px[8]!, a.py[N1]! - a.py[8]!) / s + Math.hypot(a.px[8]! - a.px[0]!, a.py[8]! - a.py[0]!) / s);
  const open = q && q.eye[1] ? taut(a, c, run) : 0; HOLE[n] = open;
  for (let i = 0; i < NODES; i++) {
    const u = i / N1, x = (u - rp) / 0.13; let v = 0.05 + 0.95 * (1 - u) ** (q ? 1.3 - 0.08 * sharp : 0.88 + 0.35 * sharp) + 0.3 * Math.exp(-u * 11);
    if (q) { const b = (u - 0.97) / 0.055, e = open ? (u - q.eye[0]) / (q.eye[1] * 1.15) : 9; const m = (u - 0.36) / 0.26; v += (1 - sharp) * (((1.7 * s) / Math.max(w, 1)) * Math.exp(-b * b) + 0.17 * Math.exp(-m * m)) + open * q.eye[2] * 0.62 * Math.exp(-e * e); }
    if (leg > 0) { const f = u < 0.8 ? 1.12 - 0.86 * smooth(0, 0.86, u) + 0.12 * Math.exp(-(((u - 0.36) / 0.16) ** 2)) : 0.27 + 0.1 * Math.sin(((u - 0.8) / 0.2) * Math.PI) - 0.13 * ((u - 0.8) / 0.2); v = lerp(v, f, leg); }
    W[i] = w * v * (1 + k * Math.sin(t - u * 7) * u * (1 - u)) * (1 + (rp >= -0.2 ? wave * Math.exp(-x * x) * (1 - u) : 0));
  }
}

const hx = new Float32Array(NODES), hy = new Float32Array(NODES), hw = new Float32Array(NODES), dl = new Float32Array(NODES), nx = new Float32Array(NODES), ny = new Float32Array(NODES), show = new Float32Array(NODES);
/** một dải trên da của chi, từ đốt `from` tới `to`: lệch `off` bề dày về phía sáng (âm = phía khuất). run: dải lụa lúc phóng thì nét liền suốt, hướng nào cũng sáng như nhau; flat: mức sáng tối thiểu, để tua lớn chĩa thẳng về nguồn sáng vẫn còn một sống sáng tách nó khỏi lưng */
function streak(p: Path2D, a: Arm, W: Float32Array, from: number, to: number, off: number, wide: number, least: number, lo: number, hi: number, run = 0, flat = 0): void {
  const n = to - from + 1;
  for (let j = 0; j < n; j++) { const i = from + j, r = W[i]!, d = dl[i]!, z = RIFT[i]!, o = r * off * clamp(d * 1.8, -1, 1); hx[j] = a.px[i]! + nx[i]! * o; hy[j] = a.py[i]! + ny[i]! * o; hw[j] = (r * wide + least) * lerp(smooth(lo, hi, Math.abs(d)), 1, Math.max(run, flat)) * Math.sin(Math.PI * (j / (n - 1)) ** 0.75) * show[i]! * (1 - z); }
  sliver(p, hx, hy, hw, n);
}
/** Da bóng của một chi. Đứng: mảng khuất hắt sáng, nét phản quang mảnh ở mép dưới, nét trắng thuôn dọc sống lưng. Phóng: một sợi trắng mảnh nằm trong một vệt mờ rộng hơn, chạy liền từ gáy ra ngọn, cùng nét với chùm tua dưới đảo. */
function gloss(g: C2, a: Arm, W: Float32Array, k: number, c: VenomPet, q: number, open: number, far: boolean): void {
  // bóng chỉ hiện từ chỗ tua rời thân
  const { px, py } = a, run = smooth(0.35, 0.8, c.stretch), still = 1 - run, from0 = a.leg && run < 0.5 ? -0.16 : 0.1 - 0.06 * run + 0.18 * a.lie, least = 0.26 * Math.sqrt(c.s);
  for (let i = 0; i < NODES; i++) { const p = Math.max(0, i - 1), q = Math.min(N1, i + 1), dx = px[q]! - px[p]!, dy = py[q]! - py[p]!, l = Math.hypot(dx, dy) || 1; nx[i] = -dy / l; ny[i] = dx / l; dl[i] = nx[i]! * LX + ny[i]! * LY; const e = open && a.lash ? Math.abs(i / N1 - a.lash.eye[0]) / a.lash.eye[1] : 9; RIFT[i] = Math.min(1, open * 3) * (1 - smooth(1.25, 1.9, e)); show[i] = smooth(from0, from0 + 0.2, i / N1); }
  if (still > 0.02) {
    if (q > 1 && !far) { const p = new Path2D(); streak(p, a, W, 0, 13, 0.24, 0.42, 0, 0.1, 0.8); g.fillStyle = css(VENOM_FACET, 0.85 * k * still); g.fill(p); const dim = 0.34 * k * still * (1 - (a.leg ? Math.max(c.melt, c.crouch) : a.lie)); if (dim > 0.02) { const e = new Path2D(); streak(e, a, W, 2, 12, -0.66, 0.05, least * 0.8, 0.2, 0.8); g.fillStyle = css(VENOM_GLOSS, dim); g.fill(e); } }
    const p = new Path2D(); streak(p, a, W, 1, 12, 0.52, 0.1, least, 0.18, 0.75, 0, a.thick > 12 && a.lash ? 0.5 * (1 - open) : 0); g.fillStyle = css(VENOM_GLOSS, 0.92 * k * still); g.fill(p);
  }
  if (run > 0.02) {
    if (q > 1) { const e = new Path2D(); streak(e, a, W, 1, 14, 0.3, 0.05, least * 3.2, 0, 1, 1); g.fillStyle = css(VENOM_GLOSS, 0.22 * k * run); g.fill(e); }
    const p = new Path2D(); streak(p, a, W, 1, 14, 0.3, 0, least * 1.35, 0, 1, 1); g.fillStyle = css(VENOM_GLOSS, 0.75 * k * run); g.fill(p);
  }
}

/** gai nhỏ trên sống hai tua lớn, luôn ở phía lưng cong; tua duỗi thẳng thì gai lặn dần chứ không nhảy bên */
function thorn(p: Path2D, a: Arm, W: Float32Array, k: number): void {
  if (k < 0.05) return; const i = 9, x = a.px[i]!, y = a.py[i]!, ax = x - a.px[i - 3]!, ay = y - a.py[i - 3]!, bx = a.px[i + 3]! - x, by = a.py[i + 3]! - y, bend = (ax * by - ay * bx) / ((Math.hypot(ax, ay) || 1) * (Math.hypot(bx, by) || 1));
  const h = -5 * k * clamp(bend * 2.2, -1, 1); if (Math.abs(h) > 0.3) spur(p, a.px, a.py, W, i, h);
}

/** bàn chân: vũng nhớt dẹt với ba ngón tròn, hướng theo ngón */
function paw(p: Path2D, a: Arm, s: number, k: number, flat: number): void {
  const i = 12, x = a.px[i]!, y = a.py[i]!, d = a.px[N1]! >= x ? 1 : -1; if (k < 0.05) return;
  const long = (6 + 4 * flat) * s * k, h = 2.1 * s * k; p.moveTo(x + d * 1.2 * s * k + long, y + 0.6 * s); p.ellipse(x + d * 1.2 * s * k, y + 0.6 * s, long, h, 0, 0, TAU, true); // cùng chiều với thân chi, kẻo chỗ chồng nhau bị thủng
  for (let t = 0; t < 3; t++) { const f = [1, 0.45, -0.8][t]!, x1 = x + d * (1.2 * s * k + f * long * 0.86), y1 = y + [0.5, 1.9, 0.6][t]! * s, r = [1.75, 1.6, 1.4][t]! * s * k; p.moveTo(x1 + r, y1); p.arc(x1, y1, r, 0, TAU, true); }
}

/** điểm trên mặt theo góc (sang bên, lên); khuất ra sau thì ép về mép đầu cho mắt mỏng dần chứ không cụt */
function onFace(c: VenomPet, az: number, el: number, out: V3, k = 1): V3 {
  const ce = Math.cos(el);
  c.onHead(0.07 + 0.99 * k * ce * Math.cos(az), 0.97 * k * ce * Math.sin(az), 0.99 * k * Math.sin(el), out);
  if (out.z < 0) { c.onHead(0.07, 0, 0, O); const dx = out.x - O.x, dy = out.y - O.y, l = Math.hypot(dx, dy) || 1, R = c.r * 0.99; out.x = O.x + (dx / l) * R; out.y = O.y + (dy / l) * R; }
  return out;
}

/** mắt hình lá: khoé trong thấp, ngọn ngoài hất cao, bụng lá phình xuống má. Lấy mẫu sẵn: 0..E là mép trên, E..2E là mép dưới. */
const E = 9, EYE = ((): readonly (readonly [number, number])[] => {
  const cub = (t: number, a: number, b: number, c: number, d: number) => { const v = 1 - t; return v * v * v * a + 3 * v * v * t * b + 3 * v * t * t * c + t * t * t * d; };
  return Array.from({ length: 2 * E }, (_, i) => (i <= E ? [cub(i / E, 8, 17, 34, 56), cub(i / E, -11, 5, 18, 35)] : [cub((i - E) / E, 56, 74, 54, 8), cub((i - E) / E, 35, 5, -25, -11)]) as [number, number]);
})();
/** hai miếng khuyết ở mép sau của mắt lúc phóng: góc trên mặt, bán kính */
const NICK = [[72, 27, 0.17], [62, -3, 0.15]] as const;
const arcX = new Float32Array(16), arcY = new Float32Array(16), arcH = new Float32Array(16);
const eyeX = new Float32Array(2 * E), eyeY = new Float32Array(2 * E);
function eyes(g: C2, c: VenomPet, light: Rgb, deep: Rgb, detail: number): void {
  const s = c.r / 20, happy = smooth(0.15, 0.85, c.happy);
  for (const q of [-1, 1]) {
    onFace(c, q * 38 * RAD, 4 * RAD, C); c.onHead(0.76, q * 0.64, 0.05, A);
    const run = smooth(0.3, 0.9, c.stretch), seen = smooth(lerp(-0.3, 0.05, run), lerp(0.1, 0.4, run), A.z); // phóng: mắt bên kia chỉ còn một vệt ở mép mặt thì bỏ hẳn
    if (seen <= 0) continue;
    // choáng: mắt khép lại rồi vòng xoáy mới nở ra từ đường khép ấy, và ngược lại
    const whirl = smooth(0.42, 0.95, c.dizzy), o = c.open * (1 - smooth(0, 0.42, c.dizzy));
    if (whirl > 0) {
      g.strokeStyle = css(light, seen * smooth(0.02, 0.34, whirl)); g.lineWidth = 1.8 * s; g.lineCap = "round"; g.beginPath();
      const flat = clamp(0.35 + A.z, 0.35, 1);
      for (let i = 0; i <= 22; i++) { const a = i * 0.55 + c.time * 7 * q, r = (0.3 + i * 0.3) * s * (0.5 + 0.5 * whirl); g.lineTo(C.x + Math.cos(a) * r * flat, C.y + Math.sin(a) * r); } g.stroke();
      if (whirl > 0.6) continue; // vòng xoáy còn nhỏ, chưa đọc ra hình thì vẫn giữ đường mắt khép
    }
    // nhắm: ép về đường nối hai khoé (ngủ thì thành một đôi vệt ngắn hơi xếch, tách hẳn nhau cho khỏi giống miệng cười); vui: cả lá uốn thành vành trăng úp
    const lidded = seen * smooth(0.6, 0.3, whirl), doze = c.melt * (1 - smooth(0, 0.35, c.open)), n = EYE.length, big = 1 + 0.1 * c.jaw * (1 - c.angry), p = new Path2D();
    for (let i = 0; i < n; i++) {
      const [a0, e0] = EYE[i]!, line = -13 + (a0 - 8) * 0.6, up = i > 0 && i < E, lid = up ? 1 - 0.28 * c.angry : 1; let az = 38 + (a0 - 38) * big, e = line + (e0 - line) * (0.09 + 0.91 * o) * lid * big;
      if (doze > 0) { const t = i <= E ? i / E : 2 - i / E; const m = Math.sin(t * Math.PI); az += (17 + 38 * t - az) * doze; e += (4 + 15 * t - 9 * m + (i <= E ? 3.6 : -3.6) * m ** 0.7 - e) * doze; }
      if (run > 0) { const k = run * Math.max(0, 1 - Math.abs(i - E) / 3.5); az += 15 * k; e += 11 * k; }
      if (happy > 0) { const t = i <= E ? i / E : 2 - i / E, hump = Math.sin(t * Math.PI) ** 0.8, w = 5.2 * Math.sin(Math.PI * clamp(t, 0.02, 0.98)) ** 0.5; az += (13 + 52 * t - az) * happy; e += (-8 + 22 * hump + (i <= E ? w : -w) - e) * happy; }
      onFace(c, q * az * RAD, e * RAD, B); eyeX[i] = B.x; eyeY[i] = B.y;
    }
    // hai khoé nhọn, hai mép trơn
    p.moveTo(eyeX[0]!, eyeY[0]!); for (const [from, to] of [[1, E], [E + 1, n]] as const) { for (let i = from; i < to - 1; i++) p.quadraticCurveTo(eyeX[i]!, eyeY[i]!, (eyeX[i]! + eyeX[i + 1]!) / 2, (eyeY[i]! + eyeY[i + 1]!) / 2); const z = to === n ? 0 : E; p.quadraticCurveTo(eyeX[to - 1]!, eyeY[to - 1]!, eyeX[z]!, eyeY[z]!); }
    p.closePath();
    if (detail > 0 && c.glow > 0.05) { g.strokeStyle = css(deep, 0.2 * c.glow * lidded); g.lineWidth = 3 * s; g.lineJoin = "round"; g.stroke(p); }
    const m = g.createLinearGradient(eyeX[0]!, eyeY[0]!, eyeX[E]!, eyeY[E]!); m.addColorStop(0, css(light, lidded)); m.addColorStop(0.7, css(light, lidded)); m.addColorStop(1, css(deep, lidded)); g.fillStyle = m; g.fill(p);
    // phóng: mép sau khuyết hai miếng thành ba gai, đúng khuôn mặt lúc lao đi của Umbra
    if (run > 0.02) { g.fillStyle = css(VENOM_BLACK); for (const [az, el, k] of NICK) { onFace(c, q * az * RAD, el * RAD, B); g.beginPath(); g.arc(B.x, B.y, k * c.r * run, 0, TAU); g.fill(); } }
  }
}

/** Miệng cười toác tới mang tai. Khép: hai hàm răng cài vào nhau, chỉ hở một đường dích dắc đen; há to: hai hàm răng ngắn viền quanh họng đen kịt có lưỡi. Yên lặng hay vui: một nét cười khép. */
const M = 14, UX = new Float32Array(M + 1), UY = new Float32Array(M + 1), DX = new Float32Array(M + 1), DY = new Float32Array(M + 1), TX = new Float32Array(NODES), TY = new Float32Array(NODES);
/** chân răng hàm trên theo bề ngang miệng: to nhỏ không đều; ngọn lệch khỏi giữa chừng nào, dài chừng nào */
const BITE = [0.03, 0.15, 0.27, 0.43, 0.56, 0.71, 0.86, 0.97], /** miệng hẹp lúc phóng ngược lên: răng xen kẽ khép lại, còn bốn nanh to */ FANG = [0.02, 0.2, 0.22, 0.48, 0.5, 0.76, 0.78, 0.98], SKEW = [0.1, -0.06, 0.05, -0.05, 0.07, 0.03, -0.1], LONG = [0.86, 1.18, 0.92, 1.06, 0.88, 1.2, 0.84];
function maw(g: C2, c: VenomPet, head: Path2D): void {
  const s = c.r / 20; c.onHead(0.88, 0, -0.45, A); // quay lưng thì không thấy miệng
  const seen = smooth(-0.25, 0.2, A.z), glad = smooth(0.3, 0.8, c.happy), calm = 1 - smooth(0.24, 0.4, c.jaw), drowse = smooth(0.12, 0.4, c.melt) * calm, shut = Math.max(glad, smooth(0.45, 0.9, c.crouch) * calm, drowse * (1 - smooth(0.45, 0.8, c.melt))), m = c.jaw * seen * (1 - Math.max(0.95 * shut, drowse)); // thiu thiu thì ngậm miệng trước, rồi nét cười tan nốt
  if (shut > 0.02 && seen > 0.02) {
    const half = lerp(34, 46, glad), sag = lerp(11, 21, glad); for (let i = 0; i < 12; i++) { const t = (2 * i) / 11 - 1; onFace(c, t * half * RAD, (-37 + sag * t * t) * RAD, A); arcX[i] = A.x; arcY[i] = A.y; arcH[i] = (0.35 + lerp(0.5, 0.75, glad) * Math.sqrt(1 - t * t)) * s; }
    const p = new Path2D(); sliver(p, arcX, arcY, arcH, 12); g.fillStyle = css(VENOM_GLOSS, shut * seen); g.fill(p);
  }
  if (m < 0.03) { g.restore(); return; }
  const wide = 68 + 5 * Math.min(1, m), drop = c.r * (0.15 + 0.92 * m) * smooth(0.02, 0.14, m), p = new Path2D();
  c.onHead(-0.12 * m, 0, -1, B); c.onHead(0, 0, 0, C); const dl = Math.hypot(B.x - C.x, B.y - C.y) || 1, dx = (B.x - C.x) / dl, dy = (B.y - C.y) / dl; // hàm dưới xoay quanh khớp: hạ xuống và hơi lùi
  for (let i = 0; i <= M; i++) { const t = (2 * i) / M - 1, t2 = t * t; onFace(c, t * wide * RAD, (-35 + 15 * t2 + 11 * t2 * t2 * t2) * RAD, A); const k = (1 - t2) ** 0.6 * drop; UX[i] = A.x; UY[i] = A.y; DX[i] = A.x + dx * k; DY[i] = A.y + dy * k; }
  p.moveTo(UX[0]!, UY[0]!); for (let i = 1; i <= M; i++) p.lineTo(UX[i]!, UY[i]!); for (let i = M - 1; i > 0; i--) p.lineTo(DX[i]!, DY[i]!); p.closePath();
  const white = css(VENOM_GLOSS), under = new Path2D(), over = new Path2D(), gape = smooth(0.3, 0.75, m), fangs = smooth(0.4, 0.9, c.stretch) * smooth(0.3, 0.6, c.pitch), out = c.tongue > 0.03;
  g.fillStyle = css(VENOM_MAW); g.fill(p); teeth(under, DX, DY, UX, UY, true, lerp(0.95, 0.26, gape), fangs); teeth(over, UX, UY, DX, DY, false, lerp(0.95, 0.32, gape), fangs);
  if (gape > 0.02) { for (let i = 0; i <= M; i++) { arcX[i] = i % M ? DX[i]! : UX[i]!; arcY[i] = i % M ? DY[i]! : UY[i]!; arcH[i] = Math.sin((Math.PI * i) / M) * 0.8 * s + 0.01; } const lip = new Path2D(); sliver(lip, arcX, arcY, arcH, M + 1); g.fillStyle = css(VENOM_RIM, 0.85 * gape); g.fill(lip); }
  g.fillStyle = white; if (out) { g.fill(under); g.restore(); tongue(g, c, s); g.save(); g.clip(head); g.fillStyle = white; } else over.addPath(under);
  g.fill(over); g.restore();
}
/** một hàm răng mọc từ mép (X, Y) về phía mép kia, dài `k` lần khoảng cách hai mép; low: hàm dưới, mỗi răng chen đúng kẽ hai răng trên */
function teeth(p: Path2D, X: Float32Array, Y: Float32Array, Q: Float32Array, W: Float32Array, low: boolean, k: number, fangs: number): void {
  const bite = (i: number) => lerp(BITE[i]!, FANG[i]!, fangs), at = (V: Float32Array, u: number) => { const z = clamp(u, 0, 0.9999) * M, j = Math.floor(z); return V[j]! + (V[j + 1]! - V[j]!) * (z - j); }, tip = (i: number) => lerp(bite(i), bite(i + 1), 0.5 + SKEW[i]!), gap = 0.012;
  for (let i = 0; i < 7 - (low ? 1 : 0); i++) {
    const u0 = low ? tip(i) : bite(i), u1 = low ? tip(i + 1) : bite(i + 1), um = low ? bite(i + 1) : tip(i); if (u1 - u0 < 0.05) continue; const x = at(X, um), y = at(Y, um), l = Math.min(0.97, k * (k > 0.9 ? 1 : LONG[i]!));
    p.moveTo(at(X, u0 + gap), at(Y, u0 + gap)); p.lineTo(x + (at(Q, um) - x) * l, y + (at(W, um) - y) * l); p.lineTo(at(X, u1 - gap), at(Y, u1 - gap)); p.closePath();
  }
}
/** lưỡi (ngáp hay gầm thì nằm gọn trong hàm, đánh hơi mới thè dài): một xúc tua đen bóng thò khỏi hàm, võng xuống rồi hếch về phía con trỏ, uốn sóng như rắn */
function tongue(g: C2, c: VenomPet, s: number): void {
  const k = c.tongue, mid = M / 2, gap = Math.hypot(DX[mid]! - UX[mid]!, DY[mid]! - UY[mid]!), seg = (20 * s * k ** 1.7 + 0.35 * gap) / N1, calm = c.frame!.calm ? 0.3 : 1;
  let x = (UX[mid]! + DX[mid]!) / 2, y = UY[mid]! * 0.66 + DY[mid]! * 0.34; const down = Math.PI / 2 - (Math.PI / 2 - 0.95) * clamp(c.side, -1, 1); let to = c.tongueA - down; to -= TAU * Math.round(to / TAU);
  for (let i = 0; i < NODES; i++) { TX[i] = x; TY[i] = y; const u = i / N1, a = down + to * smooth(0.1, 0.75, u) + Math.sin(c.time * 11 - u * 5) * 0.55 * u * calm; x += Math.cos(a) * seg; y = Math.min(y + Math.sin(a) * seg, c.ground - 1.5 * s); hw[i] = ((2.9 + 1.3 * k) * (1 - u) ** 0.65 * smooth(-0.06, 0.24, u) + 0.5) * s * Math.min(1, 0.4 + k); }
  const p = limb(TX, TY, hw); g.strokeStyle = css(VENOM_RIM, 0.85); g.lineWidth = 1.4 * s; g.stroke(p); g.fillStyle = css(VENOM_BLACK); g.fill(p);
  for (let j = 0; j < 11; j++) { const i = j + 2, dx = TX[i + 1]! - TX[i - 1]!, dy = TY[i + 1]! - TY[i - 1]!, l = Math.hypot(dx, dy) || 1, o = hw[i]! * 0.5 * clamp(((-dy * LX + dx * LY) / l) * 1.8, -1, 1); arcX[j] = TX[i]! - (dy / l) * o; arcY[j] = TY[i]! + (dx / l) * o; arcH[j] = 0.65 * s * Math.sin((Math.PI * j) / 10) + 0.01; }
  const lit = new Path2D(); sliver(lit, arcX, arcY, arcH, 11); g.fillStyle = css(VENOM_GLOSS, 0.9); g.fill(lit);
}

/** vành sáng cong thuôn hai đầu trên một mặt tròn (rx, ry); fat < 0 dồn bụng về đầu kia */
function crescent(p: Path2D, x: number, y: number, rx: number, ry: number, a0: number, a1: number, w: number, lean = 1): void {
  for (let i = 0; i < 14; i++) { const t = i / 13, a = a0 + (a1 - a0) * t; arcX[i] = x + Math.cos(a) * rx; arcY[i] = y + Math.sin(a) * ry; arcH[i] = Math.sin(Math.PI * t ** lean) ** 1.2 * w + 0.01; }
  sliver(p, arcX, arcY, arcH, 14);
}

/** Đầu: khối đen ướt liền với cổ, không có viền ngăn. Một đốm loá bầu dục trên trán, một nét thuôn đi tiếp về gáy, mảng khuất mờ phía sau nét ấy. */
function shine(g: C2, c: VenomPet, head: Path2D, s: number, q: number): void {
  const r = c.r, rx = r * (1 + 0.5 * c.squash), ry = r * (1 - 0.5 * c.squash), slide = Math.cos(c.yaw) * 0.3, a0 = Math.atan2(LY, LX) + 0.16 - slide, x = c.hx, y = c.hy;
  g.fillStyle = css(VENOM_BLACK); g.fill(head); if (q < 1) return;
  if (q > 1 && c.stretch < 0.85) { const f = new Path2D(); crescent(f, x + r * 0.06, y + r * 0.05, rx * 0.8, ry * 0.8, a0 - 0.8, a0 + 0.95, r * 0.075); g.fillStyle = css(VENOM_FACET, 0.9 * smooth(0.85, 0.25, c.stretch)); g.fill(f); }
}
/** đốm loá và nét thuôn trên trán: vẽ sau mắt nên miếng khuyết ở mép mắt lúc phóng không gặm vào nó */
function glint(g: C2, c: VenomPet): void {
  const r = c.r, rx = r * (1 + 0.5 * c.squash), ry = r * (1 - 0.5 * c.squash), a0 = Math.atan2(LY, LX) + 0.16 - Math.cos(c.yaw) * 0.3, x = c.hx, y = c.hy;
  const fast = smooth(0.25, 0.85, c.stretch), a1 = Math.atan2(LY, LX) + 0.16 * Math.cos(c.yaw), p = new Path2D(); // phóng: vệt loá dày nằm gọn trên chân mày, kèm một chấm nhỏ
  crescent(p, x, y, rx * lerp(0.84, 0.8, fast), ry * lerp(0.84, 0.78, fast), lerp(a0 - 0.95, a1 - 0.6 + 0.42 * smooth(0.25, -0.15, Math.cos(c.yaw)) * smooth(0.3, 0.55, c.pitch), fast), lerp(a0 - 0.2, a1 + 0.6, fast), r * lerp(0.045, 0.085, fast), lerp(0.75, 1, fast));
  if (fast > 0.3) { const d = a1 + 0.86, k = smooth(0.3, 1, fast) * smooth(0.7, 0.45, c.pitch); /* chúi lên thì mắt dâng tới đỉnh đầu, chấm sẽ dính vào mép mắt thành cục u: rút đi */ p.moveTo(x + Math.cos(d) * r * 0.8 + r * 0.08 * k, y + Math.sin(d) * r * 0.78); p.arc(x + Math.cos(d) * r * 0.8, y + Math.sin(d) * r * 0.78, r * 0.065 * k, 0, TAU); }
  if (c.stretch < 0.5) p.ellipse(x + Math.cos(a0 + 0.12) * rx * 0.79, y + Math.sin(a0 + 0.12) * ry * 0.79, r * 0.125 * (1 - 2 * c.stretch), r * 0.07 * (1 - 2 * c.stretch), a0 + 0.12 + Math.PI / 2, 0, TAU); g.fillStyle = css(VENOM_GLOSS, 0.95); g.fill(p);
}

/** các lọn trên đỉnh đầu, lắc theo lò xo; edge: chỉ lấy nét sáng dọc sống */
function crest(p: Path2D, c: VenomPet, edge: boolean): void {
  const r = c.r, t = c.time, calm = c.frame!.calm ? 0.2 : 1, bl = Math.hypot(c.x - c.hx, c.y - c.hy) || 1, bx = ((c.x - c.hx) / bl) * r, by = ((c.y - c.hy) / bl) * r, lie = Math.max(smooth(0.1, 0.9, c.melt), 0.8 * c.crouch), run = smooth(0.05, 0.9, c.stretch);
  const v = 0.75 * Math.cos(c.yaw) + 0.7 * c.side, L = (1.06 * v) / Math.sqrt(v * v + 0.12), wide = r * (1 + 0.5 * c.squash), tall = r * (1 - 0.5 * c.squash), tilt = c.pitch - 0.24 + c.roll * L, ct = Math.cos(tilt), st = Math.sin(tilt), up = (1 + 0.16 * c.spike) * (1 - 0.14 * c.halo) * (0.68 + 0.32 * smooth(0, 0.75, Math.abs(L))); // ngả về phía thân; xoay người thì cả mào thấp xuống lật qua phía trên đầu, không dựng thành đôi tai, còn liếc ngang thì vẫn xuôi về sau
  const put = (o: V3, b: number, u: number) => { const f = b * ct + u * st, h = u * ct - b * st; o.x = c.hx - (f * L + 0.16 * (1 - L * L) * f) * wide; o.y = c.hy - h * tall; };
  for (let i = 0; i < 3; i++) {
    const h = CREST[i]!, z = FLAT[i]!, w = h[6]! * r * (1 - 0.35 * run) * (1 - (i === 2 ? 0.95 : 0.2) * lie) * (i === 1 ? 0.8 + 0.2 * Math.abs(L) : 0.25 + 0.75 * Math.abs(L)), o = (i - 1) * 0.62, sway = Math.sin(t * 1.9 + i * 1.7) * 0.05 * calm; put(A, h[0]!, h[1]!); put(B, lerp(h[2]!, z[0]!, lie), lerp(h[3]! * up, z[1]!, lie)); put(C, lerp(h[4]!, z[2]!, lie) + sway * (1 - lie), lerp(h[5]! * up, z[3]!, lie));
    { const f = Math.max((i === 1 ? 0.42 : 0.9) * (1 - smooth(0.25, 0.95, Math.abs(L))) * (1 - run), 0.75 * Math.sin(Math.PI * run)); B.x = lerp(B.x, A.x, f); B.y = lerp(B.y, A.y, f); C.x = lerp(C.x, A.x, f); C.y = lerp(C.y, A.y, f); } // giữa lúc xoay chỉ còn một lọn thấp, hai lọn nhỏ rút vào; đang đổi giữa đứng và phóng thì cả mào nằm xuống rồi mới mọc lại
    if (run > 0.01) { const y = o + sway; A.x = lerp(A.x, c.hx + bx * 0.35 - by * o, run); A.y = lerp(A.y, c.hy + by * 0.35 + bx * o, run); B.x = lerp(B.x, c.hx + bx * 1.1 - by * y, run); B.y = lerp(B.y, c.hy + by * 1.1 + bx * y, run); C.x = lerp(C.x, c.hx + bx * 2.1 - by * y * 0.62, run); C.y = lerp(C.y, c.hy + by * 2.1 + bx * y * 0.62, run); }
    const loose = 1 - 0.7 * lie; B.x += c.hornX * 0.35 * loose; B.y += c.hornY * 0.35 * loose; C.x += c.hornX * loose; C.y += c.hornY * loose;
    if (!edge) lick(p, A.x, A.y, B.x, B.y, C.x, C.y, w);
    else for (let j = 0; j < 8; j++) { const u = 0.2 + (0.66 * j) / 7, v = 1 - u; arcX[j] = v * v * A.x + 2 * v * u * B.x + u * u * C.x + LX * w * 0.4 * v; arcY[j] = v * v * A.y + 2 * v * u * B.y + u * u * C.y + LY * w * 0.3 * v; arcH[j] = Math.sin((j / 7) * Math.PI) * r * 0.034 + 0.01; if (j === 7) sliver(p, arcX, arcY, arcH, 8); }
  }
}

/** Cuộn chuột: trụ xoắn ốc. Mỗi vành là một nét tròn đầu ôm nửa trước, trôi theo chiều lăn; ra khỏi mép trên thì khuất sau đầu, tới đất thì tan. */
function coil(g: C2, c: VenomPet, s: number): void {
  const t = c.twist; if (t < 0.05) return;
  const n = clamp(c.arms.length, 5, 7), y0 = c.hy + 11 * s, y1 = c.ground - 2 * s, off = (((c.orbit * n) % 1) + 1) % 1;
  for (let i = n - 1; i >= 0; i--) {
    const b = (i + off) / n, k = smooth(0, 0.7, t * 1.7 - (1 - b) * 0.7) * smooth(1, 0.86, b); if (k < 0.04) continue; // quấn dần từ dưới lên
    const id = i - Math.floor(c.orbit * n), v = Math.sin(id * 2.4), z = Math.sin(id * 4.1 + 1); // mỗi vành một cỡ, một độ lệch riêng và mang theo khi trôi: khối nhớt chứ không phải tổ ong
    const R = (11 + 15 * b ** 0.9 + 1.2 * z) * s * (0.8 + 0.2 * k), y = y0 + (y1 - y0) * b, w = (4.6 + 3.2 * b) * (1 + 0.36 * v) * s * k, x = c.x + (c.hx - c.x) * (1 - b) * 0.6 + (Math.sin(c.time * 3 - b * 5) * 0.8 + 1.7 * v) * s;
    const arc = (r: number, dy: number, q0: number, q1: number) => { const p = new Path2D(); for (let j = 0; j <= 12; j++) { const q = q0 + ((q1 - q0) * j) / 12, X = x - Math.cos(q) * r, Y = y + dy + Math.sin(q) * r * 0.26 - Math.cos(q) * (2.4 + 1.6 * z) * s; if (j === 0) p.moveTo(X, Y); else p.lineTo(X, Y); } return p; };
    const band = arc(R, 0, 0.1, Math.PI - 0.1);
    g.strokeStyle = css(VENOM_RIM, 0.55 * k); g.lineWidth = w + 1.5 * Math.sqrt(s); g.stroke(band); g.strokeStyle = css(VENOM_BLACK); g.lineWidth = w; g.stroke(band);
    const lit = new Path2D(); for (let j = 0; j < 12; j++) { const q = 0.35 + (1.9 * j) / 11; arcX[j] = x - Math.cos(q) * R; arcY[j] = y - w * 0.22 + Math.sin(q) * R * 0.26 - Math.cos(q) * (2.4 + 1.6 * z) * s; arcH[j] = w * 0.13 * Math.sin((Math.PI * j) / 11) ** 0.8 + 0.01; } sliver(lit, arcX, arcY, arcH, 12); g.fillStyle = css(VENOM_GLOSS, 0.88 * k); g.fill(lit); // thuôn hai đầu, không cụt giữa chừng
  }
}

/** vòng chờ: tám giọt nhớt nối đuôi nhau trên đầu, giọt dẫn đầu to nhất */
function beads(g: C2, c: VenomPet, s: number, light: Rgb): void {
  const k = c.halo; if (k < 0.03) return;
  const x = c.hx, y = c.hy - 49 * s, p = new Path2D(), top = new Path2D(), lead = c.orbit * 1.15;
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU - Math.PI / 2, t = (((lead - i / 8) % 1) + 1) % 1, r = (1.1 + 2.1 * (1 - t) ** 1.6) * s * k, X = x + Math.cos(a) * 9.5 * s * k, Y = y + Math.sin(a) * 9.5 * s * k; p.moveTo(X + r, Y); p.arc(X, Y, r, 0, TAU); if (t < 0.5) { const q = r * 0.55 * (1 - 2 * t); top.moveTo(X + q, Y); top.arc(X, Y, q, 0, TAU); } }
  g.strokeStyle = css(VENOM_RIM, 0.8 * k); g.lineWidth = 1.5 * s; g.stroke(p); g.fillStyle = css(VENOM_BLACK, k); g.fill(p); g.fillStyle = css(light, k); g.fill(top);
}

/** đang rung vui: hai vạch cong ngoài tầm tua trước, chỉ một phía cho khỏi gạch ngang tua đuôi */
function shiver(g: C2, c: VenomPet, s: number): void {
  const p = new Path2D(), a = c.happy * smooth(0.5, 0.9, Math.abs(c.side)), d = Math.PI / 2 - Math.sign(c.side) * (Math.PI / 2 - 0.1), w = (f: number) => Math.sin(c.time * 9) * f * s; if (a < 0.02) return;
  for (let i = 0; i < 2; i++) { const R = (70 + i * 5.5) * s + w(1.4), h = 0.2 - i * 0.05; p.moveTo(c.x + Math.cos(d - h) * R, c.y - 6 * s + Math.sin(d - h) * R); p.arc(c.x, c.y - 6 * s, R, d - h, d + h); }
  g.strokeStyle = css(VENOM_GLOSS, a * 0.8); g.lineWidth = 3.2 * s; g.stroke(p); g.strokeStyle = css(VENOM_BLACK, a * 0.85); g.lineWidth = 1.4 * s; g.stroke(p);
}

/** bóng tiếp đất: vệt dẹt, đậm ở giữa */
function ground(g: C2, x: number, y: number, r: number, a: number): void {
  g.save(); g.translate(x, y); g.scale(1, 0.15); const m = g.createRadialGradient(0, 0, 0, 0, 0, r); m.addColorStop(0, css(VENOM_BLACK, a)); m.addColorStop(0.55, css(VENOM_BLACK, a * 0.6)); m.addColorStop(1, css(VENOM_BLACK, 0)); g.fillStyle = m; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.restore();
}

/** Vẽ ở hệ toạ độ màn hình; người gọi đã dịch gốc và xóa khung cũ. */
export function drawVenomPet(g: C2, c: VenomPet, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = c.s, q = o.detail ?? 2, { light, deep } = o.energy === "white" ? NEUTRAL : SYMBI_ENERGY[o.energy], solid = Math.min(1, f.life * 1.5), melt = c.melt, r = c.r, run = c.stretch, still = 1 - run, side = c.side, low = Math.max(melt, 0.75 * c.crouch), line = Math.sqrt(s), n = c.limbs.length, fine = 0.3 + 0.7 * smooth(0.25, 0.8, s * (o.dpr ?? 1)); // fine: thú quá nhỏ thì bớt nét sáng cho khỏi rối
  g.save(); g.globalAlpha = solid; g.lineCap = "round"; g.lineJoin = "round";
  ground(g, c.x - side * 6 * s * still, c.ground + (3 + 4 * still * smooth(20, 110, Math.abs(f.vy))) * s, 46 * s * (1 + 0.16 * low), 0.3 - 0.12 * run);
  // tua đang quấn quanh điểm bấm thì vạch toé nằm hẳn ngoài vòng cuộn; quật thì chỉ bắn ra phía xa mặt, ngoài bàn chân, cho khỏi lẫn với hàm răng
  const coiled = (x: number, y: number) => { for (const a of c.arms) if (a.coil && a.strike >= 0 && a.hx === x && a.hy === y) return true; return false; };
  for (const o of c.rings) if (o.on) { if (o.big || coiled(o.x, o.y)) ticks(g, o.x, o.y, o.age / (o.big ? 0.6 : 0.34), s, o.big, VENOM_BLACK, VENOM_GLOSS, o.big ? 0 : 12); else pats(g, o.x, o.y, Math.atan2(o.y - c.hy, o.x - c.hx), o.age / 0.34, s * 1.15, VENOM_BLACK, VENOM_GLOSS); }

  for (let i = 0; i < n; i++) girth(GIRTH[i]!, c.limbs[i]!, c, s, i);
  const skull = (blob: Blob) => { for (const [f0, u0, r0, f1, u1, r1, m] of SKULL) { c.onHead(f0, 0, u0, A); c.onHead(f1, 0, u1, B); blob.add(A.x, A.y, r0 * r, B.x, B.y, r1 * r, (m + 0.25 * run) * r); } if (c.jaw > 0.25) { const j = c.jaw - 0.2; c.onHead(0.2, 0, -0.45, A); c.onHead(0.46 - 0.1 * j, 0, -0.52 - 0.86 * j, B); blob.add(A.x, A.y, 0.62 * r, B.x, B.y, (0.46 - 0.08 * j) * r, 0.2 * r); } };
  // thân + đầu + gốc chi + giọt đang bay sát mình: một khối liền
  const blob = trunk, whole = 1 - c.split, pad = Math.max(0, c.squash) * 6 * s; blob.begin(c.x, c.y - 6 * s, 1.86 * s);
  if (whole > 0.04) {
    const k = whole, rt = (12.5 - 2 * low - 4 * run) * s * (1 - 0.45 * c.squash) * k, slim = 1 - 0.24 * still * (1 - low) * (1 - c.twist) * smooth(12 * s, 3 * s, Math.abs(c.bx - c.x)), hip = (11.5 - 1.5 * low - 2.5 * run) * s * (1 - 0.35 * c.squash) * k * slim, /* nhìn chính diện thì mông thót lại cho chân và tua tách khỏi thân */ fx = side * 5 * s * still;
    blob.add(c.x + fx - pad, c.y + 1 * s, rt * slim, c.x + fx + pad, c.y + 1 * s, rt * slim, 0.1); blob.add(c.x + fx, c.y - 2 * s * still, 11 * s * k * (1 - 0.2 * run), c.bx, c.by, hip, 6 * s);
    blob.add(c.x, c.y, 9.5 * s * k, c.hx, c.hy, r * 0.6 * k, 5 * s);
    if (run > 0.05) { const dx = c.x - c.hx, dy = c.y - c.hy, l = Math.hypot(dx, dy) || 1; blob.add(c.x, c.y, 9 * s, c.x + (dx / l) * 27 * s * run, c.y + (dy / l) * 27 * s * run, 3 * s, 4 * s); }
    if (low > 0.05) blob.add(c.x - 34 * s * low, c.ground - 2.5 * s, 3.2 * s * low, c.x + 32 * s * low, c.ground - 2.5 * s, 3.2 * s * low, 10 * s);
    if (c.twist > 0.05) blob.add(c.hx, c.hy + 8 * s, 10 * s * c.twist, c.x, c.ground - 12 * s, 16 * s * c.twist, 5 * s);
  }
  skull(blob);
  for (let i = 0; i < n; i++) { const a = c.limbs[i]!, W = GIRTH[i]!; if (a.w < 0.1) continue; let k = 0, left = 13 * s, l = 1; while (k < 4 && left > (l = Math.hypot(a.px[k + 1]! - a.px[k]!, a.py[k + 1]! - a.py[k]!) || 1)) { left -= l; k++; } const e = k < 4 ? left / l : 0; blob.add(a.px[0]!, a.py[0]!, W[0]!, a.px[k]! + (a.px[k + 1]! - a.px[k]!) * e, a.py[k]! + (a.py[k + 1]! - a.py[k]!) * e, W[k]! + (W[k + 1]! - W[k]!) * e, 5 * s); }
  if (c.split > 0.03) for (const b of c.bits) if (b.r > 0.5) { // sợi nhớt nối cục với thân: thắt giữa, mảnh dần rồi đứt
    const t = 1 - smooth(0.2, 0.8, c.split), ox = lerp(c.x, c.hx, c.split), mx = (ox + b.x) / 2, my = (c.y + b.y) / 2 + 2 * s; if (t > 0.22) { blob.add(ox, c.y, 9 * s * t ** 1.4, mx, my, 4.6 * s * t ** 1.4, 3 * s); blob.add(mx, my, 4.6 * s * t ** 1.4, b.x, b.y, b.r * 0.85, 3 * s); }
    blob.dot(b.x, b.y, b.r, (9 - 5 * c.split) * s);
  }
  // sợi nhớt mảnh hơn ô lưới của khối: vẽ riêng bằng nét
  const lace = new Path2D(); if (c.split > 0.3 && c.split < 0.985) for (let i = 0; i < 3; i++) { const b = c.bits[i]!, a = i === 1 ? c.bits[0]! : null, k = c.split; strand(lace, a ? a.x : c.hx, a ? a.y : c.hy + 7 * s, a ? a.r : 11 * s, b.x, b.y, b.r, 2.6 * s * (1 - smooth(0.4, 0.82, k)), 1 - 0.8 * smooth(0.8, 0.98, k), 0, 2 * s); }
  const drops = new Path2D();
  // máy yếu: bớt nửa số giọt, bỏ lớp bóng phụ
  for (let i = 0; i < c.drops.length; i += q < 2 ? 2 : 1) { const d = c.drops[i]!; if (!d.on) continue; if (Math.hypot(d.x - c.x, d.y - c.y) < 34 * s) blob.dot(d.x, d.y, d.r, 5 * s); else { drops.moveTo(d.x + d.r, d.y); drops.arc(d.x, d.y, d.r, 0, TAU); } }
  const body = outline(blob), limbs: Path2D[] = [];
  for (let i = 0; i < n; i++) { const a = c.limbs[i]!, e = a.lash?.eye, p = limb(a.px, a.py, GIRTH[i]!, e ? e[0] * N1 : 0, e ? e[1] * N1 : 0, HOLE[i]! * (a.thick > 13 ? 0.42 : 0.5)); if (a.leg) paw(p, a, s, still * smooth(0.3, 0.9, a.w), low); else if (a.thick > 12) thorn(p, a, GIRTH[i]!, s * Math.min(1, a.w) * smooth(0.5, 0.05, run) * whole * (1 - a.lie) * smooth(0.7, 1, Math.abs(a.sd)) * idle(a)); limbs.push(p); }
  // màng giữa tua cả và sừng gáy; đặt ít tua, không có sừng gáy, thì căng xuống lưng
  let big = 0, nape = -1; for (let i = 0; i < n; i++) { const l = c.limbs[i]!.lash; if (l && l.len > c.limbs[big]!.len) big = i; if (l && !l.far && l.len < 45) nape = i; }
  const skin = taut(c.limbs[big]!, c, smooth(0.05, 0.36, run)) * whole, film = new Path2D(); let mate: Rope = SPINE, wide: Float32Array = SPINE.w, far = 6;
  if (nape >= 0) { mate = c.limbs[nape]!; wide = GIRTH[nape]!; far = 7; } else for (let i = 0; i <= 6; i++) { SPINE.px[i] = lerp(c.limbs[big]!.px[0]!, c.x + side * 5 * s, i / 6); SPINE.py[i] = c.y - 9 * s; SPINE.w[i] = 6 * s; }
  if (skin > 0.05) web(film, c.limbs[big]!, GIRTH[big]!, 8, mate, wide, far, s, skin);
  const horns = new Path2D(); crest(horns, c, false);

  // viền sáng mảnh nằm dưới cùng: tách khỏi nền tối, không thấy trên nền sáng
  // gộp thành một nét: chỗ các chi đè nhau không bị viền chồng viền
  const rim = new Path2D(body); rim.addPath(horns); rim.addPath(film); rim.addPath(lace); g.strokeStyle = css(VENOM_RIM, 0.74);
  for (let i = 0; i < n; i++) { const v = SEEN[i]!; if (v > 0.98) rim.addPath(limbs[i]!); else if (v > 0.02) { g.lineWidth = 1.6 * line * v; g.stroke(limbs[i]!); } }
  g.lineWidth = 1.6 * line; g.stroke(rim); g.lineWidth = 1; g.stroke(drops); g.fillStyle = css(VENOM_BLACK); g.fill(drops); g.fill(lace);
  const arm = (i: number, k: number) => { const a = c.limbs[i]!; const v = SEEN[i]!; if (v < 0.02) return; k *= fine * v; g.fillStyle = css(VENOM_BLACK, v); g.fill(limbs[i]!); if (q > 0) gloss(g, a, GIRTH[i]!, k * smooth(0.2, 0.7, a.w) * (1 - run * (i % 2 ? 0.3 : 0)), c, q, HOLE[i]!, (a.lash ?? a.leg)!.far); };
  // sắp phóng thì tua chuyển ra trước thân dần dần: chồng thêm một lớp hiện từ từ chứ không đổi lớp trong một khung
  const front = smooth(0.38, 0.62, run);
  if (front < 1) { for (let i = 0; i < n; i++) if ((c.limbs[i]!.lash ?? c.limbs[i]!.leg)!.far) arm(i, 0.6);
    if (skin > 0.05) { g.fillStyle = css(VENOM_BLACK); g.fill(film); }
    for (let i = 0; i < n; i++) if (c.limbs[i]!.lash && !c.limbs[i]!.lash!.far) arm(i, 1); }
  g.fillStyle = css(VENOM_BLACK); g.fill(body);
  // lưng ướt: nét sáng dài theo sống lưng từ vai xuống mông
  if (q > 0 && c.twist < 0.6 && run < 0.8 && whole > 0.4) {
    const k = (1 - c.twist) * still * whole, x0 = c.x + side * 3 * s, y0 = c.y - 10.5 * s, x2 = c.bx - side * 12 * s, y2 = c.by - 2.5 * s, x1 = c.bx + side * 3 * s, y1 = c.by - 14.5 * s;
    const p = new Path2D(); for (let j = 0; j < 12; j++) { const t = j / 11, v = 1 - t; arcX[j] = v * v * x0 + 2 * v * t * x1 + t * t * x2; arcY[j] = v * v * y0 + 2 * v * t * y1 + t * t * y2; arcH[j] = Math.sin(Math.PI * t ** 0.8) * 1.05 * s + 0.01; } sliver(p, arcX, arcY, arcH, 12); g.fillStyle = css(VENOM_GLOSS, 0.88 * k); g.fill(p);
  }
  if (c.split > 0.12) for (const b of c.bits) { const p = new Path2D(); crescent(p, b.x, b.y, b.r * 0.66, b.r * 0.66, -2.9, -1.5, b.r * 0.12); p.ellipse(b.x + b.r * 0.16, b.y - b.r * 0.66, b.r * 0.09, b.r * 0.07, 0, 0, TAU); g.fillStyle = css(VENOM_GLOSS, 0.9 * smooth(0.12, 0.4, c.split)); g.fill(p); }
  if (front < 1) for (let i = 0; i < n; i++) { const a = c.limbs[i]!; if (!a.leg || a.leg.far) continue; arm(i, 1); }
  if (front > 0) { const was = g.globalAlpha; g.globalAlpha = was * front; for (let i = 0; i < n; i++) arm(i, 1); g.globalAlpha = was; }
  coil(g, c, s);
  beads(g, c, s, light);

  // đầu nằm trên các tua
  dome.begin(c.hx, c.hy + 5 * s, 2 * s); skull(dome);
  const head = outline(dome); g.fillStyle = css(VENOM_BLACK); g.fill(horns);
  if (q > 0 && run < 0.75) { const p = new Path2D(); crest(p, c, true); g.fillStyle = css(VENOM_GLOSS, 0.8 * smooth(0.75, 0.3, run)); g.fill(p); }
  shine(g, c, head, s, q);
  if (f.life > 0.45) { g.save(); g.clip(head); eyes(g, c, light, deep, q); g.strokeStyle = css(VENOM_BLACK); g.lineWidth = 3.6 * s; g.stroke(head); maw(g, c, head); }
  if (q > 0) glint(g, c);
  if (c.happy > 0.05 && f.act === "purr") shiver(g, c, s);
  if (c.jaw > 0.1 && f.act === "roar") { // sóng âm phía trước miệng
    const d = Math.PI / 2 - c.side * (Math.PI / 2 - 0.3), p = new Path2D();
    for (let i = 0; i < 2; i++) { const R = (56 + i * 7 + ((f.at * 26) % 7)) * s, h = 0.34 - i * 0.03; p.moveTo(c.hx + Math.cos(d - h) * R, c.hy + Math.sin(d - h) * R); p.arc(c.hx, c.hy, R, d - h, d + h); }
    g.strokeStyle = css(VENOM_GLOSS, 0.7 * c.jaw); g.lineWidth = 4 * s; g.stroke(p); g.strokeStyle = css(VENOM_BLACK, c.jaw); g.lineWidth = 2 * s; g.stroke(p);
  }
  // dấu nhỏ cạnh đầu: có tua vươn tới thì nhích lên trên nó, không đè lên tua
  if (c.ask + c.alarm + c.cross + c.snore > 0.02) { const x = c.hx + side * 27 * s, y0 = c.hy - 40 * s; let up = 0; for (const a of c.limbs) if (a.lash && a.w > 0.1) for (let i = 5; i < NODES; i++) { const px = a.px[i]!, py = a.py[i]!; up = Math.max(up, smooth(15 * s, 8 * s, Math.abs(px - x)) * smooth(y0 - 24 * s, y0 - 12 * s, py) * (y0 + 15 * s - py)); }
    const y = Math.max(y0 - up, c.y - 106 * s), t = f.calm ? 0 : c.time, S = Math.max(s, 0.36 + 0.4 * s); /* thú rất nhỏ thì dấu nhỏ chậm hơn, kẻo thành ô vuông rỗng */ g.globalAlpha *= smooth(0.25, 0.8, Math.abs(side)); mark(g, "?", x, y, S, c.ask, VENOM_NOTE, VENOM_BLACK); mark(g, "!", x, y, S, c.alarm, VENOM_NOTE, VENOM_BLACK); mark(g, "x", x, y, S, c.cross, VENOM_NOTE, VENOM_BLACK);
    if (c.snore > 0.02) for (let i = 0; i < 3; i++) { const u = (t * 0.28 + i / 3) % 1, k = f.calm ? (i ? 0 : 1) : Math.min(1, u * 5) * Math.min(1, (1 - u) * 3); mark(g, "z", x + side * (-8 + 24 * u) * S + Math.sin(u * 7) * 1.5 * S, y + (16 - 34 * u) * S, S * (0.95 + 0.6 * u), c.snore * k, VENOM_NOTE, VENOM_BLACK); } }
  g.restore();
  if (o.bones) bones(g, c, light, deep);
}

/** khung xương và vận tốc: cho khung thử trong Cài đặt */
function bones(g: C2, c: VenomPet, light: Rgb, deep: Rgb): void {
  const f = c.frame!;
  g.lineWidth = 1; g.strokeStyle = css(light, 0.9); g.fillStyle = css(deep);
  for (const t of c.limbs) {
    g.beginPath(); for (let i = 0; i < NODES; i++) g.lineTo(t.px[i]!, t.py[i]!); g.stroke();
    for (let i = 0; i < NODES; i++) { g.beginPath(); g.arc(t.px[i]!, t.py[i]!, 1.5, 0, TAU); g.fill(); }
  }
  g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(c.x + f.vx * 0.12, c.y + f.vy * 0.12); g.strokeStyle = css(deep); g.lineWidth = 2; g.stroke();
}

// Cơ thể Umbra: thú bốn chân bằng nhớt, đầu to đưa ra trước, lưng vồng, tua lớn mọc từ lưng. Mỗi chân, mỗi tua là chuỗi đốt giữ nguyên chiều dài,
// trạng thái là góc gốc và độ cong từng đốt: đổi dáng là cuộn hay duỗi cơ, nên không gãy, không rời thân; gốc đi trước, ngọn theo sau.
// Dáng vẽ sẵn ở venom-pose.ts trong hệ của thân rồi chiếu ra màn hình theo hướng quay. Thuần: ngẫu nhiên nhận từ ngoài, step() không cấp phát.
import { POUNCE_AT, type SymbiButton, type SymbiFrame } from "./types";
import { basis, KNOTS, LANES, LASHES, LEGS, place, type Lash, type Leg } from "./venom-pose";

export const NODES = 16;
/** mặt đất nhìn chếch: trục dọc bị ép lại */
export const TILT = 0.55;
/** tua không vươn quá xa thân (px, cỡ 100%) */
export const REACH = 124;
const TAU = Math.PI * 2, PI = Math.PI, N1 = NODES - 1, RAD = PI / 180;
/** đường dài nhất của một tua: cộng chỗ mọc vẫn không quá REACH */
const LONGEST = 106;

export interface Arm {
  /** tua lưng hay chân (bám đất) */
  readonly up: boolean;
  /** dáng vẽ sẵn: một trong hai */
  readonly lash: Lash | null; readonly leg: Leg | null;
  /** chiều quấn quanh con trỏ, chốt lúc bắt đầu vươn tới */
  way: number;
  /** làn của tua trong bó kéo sau lúc chạy (góc trên màn hình); hai bên đối xứng nên đổi hướng không tua nào phải chui qua tua khác */
  readonly base: number; readonly len: number; readonly thick: number; readonly phase: number;
  px: Float32Array; py: Float32Array;
  /** góc gốc, độ cong từng đốt, chiều dài từng đốt và vận tốc của chúng */
  h: number; vh: number; k: Float32Array; vk: Float32Array; l: Float32Array;
  /** bề dày 0..1 */
  w: number;
  /** chiều quay mà gốc và ngọn đang theo: gốc trễ hơn thân, ngọn trễ hơn gốc, nên xoay người là tua lật qua lần lượt chứ không quét cả cụm; kèm vận tốc */
  sd: number; sv: number; st: number; tv: number;
  /** dáng vẽ sẵn, sống trong hệ của thân nên quay mặt không làm nó duỗi ra: góc từng đốt, vận tốc, chiều dài, mức nằm rạp */
  ang: Float32Array; va: Float32Array; long: number; lie: number; lv: number;
  /** 0..1: phần dáng vẽ sẵn trong hình đang thấy, còn lại là dải lụa lúc phóng */
  pose: number; pv: number;
  /** chân đang là dải lụa kéo sau (true) hay chân chống đất: chỉ đổi lúc đã rút hết vào thân */
  fly: boolean;
  /** cú quật tới điểm bấm: 0..1, -1 = không */
  strike: number; hx: number; hy: number; coil: boolean;
  /** 0..1: đang quấn quanh con trỏ */
  hold: number;
}
/** cục nhớt tách ra lúc choáng */
export interface Bit { x: number; y: number; r: number }
export interface Drop { on: boolean; x: number; y: number; vx: number; vy: number; r: number; age: number }
export interface Ring { on: boolean; x: number; y: number; age: number; big: boolean; dir?: number }
export interface V3 { x: number; y: number; z: number }

export interface VenomPet {
  readonly arms: Arm[]; readonly drops: Drop[]; readonly rings: Ring[]; readonly bits: Bit[];
  /** mọi chi phải vẽ: các tua người dùng đặt, cộng chân phụ cho đủ bốn chân khi đặt ít tua */
  readonly limbs: Arm[];
  /** tâm thân, tâm đầu, bán kính đầu, cỡ chung */
  x: number; y: number; hx: number; hy: number; r: number; s: number;
  /** khối mông treo bằng lò xo, trễ hơn ngực; độ lắc của lọn trên đỉnh đầu */
  bx: number; by: number; hornX: number; hornY: number;
  /** hướng đầu: 0 = phải, π/2 = nhìn thẳng ra, π = trái; ngẩng; nghiêng */
  yaw: number; pitch: number; roll: number;
  /** 1 = quay phải, -1 = quay trái (đi qua 0 khi đang xoay người) */
  side: number;
  jaw: number; open: number; happy: number; dizzy: number; angry: number; glow: number; stretch: number; time: number; ground: number;
  /** 0..1: chảy thành vũng; xoắn lò xo; vòng chờ; co (+) hay giãn (-) dọc; gợn chạy từ gốc ra ngọn; dựng gai */
  melt: number; twist: number; halo: number; squash: number; ripple: number; spike: number;
  orbit: number; tongue: number; tongueA: number;
  /** 0..1: tách thành nhiều cục; thu mình thành vũng thấp; dấu nhỏ cạnh đầu (hỏi, chấm than, giận, ngủ) */
  split: number; crouch: number; ask: number; alarm: number; cross: number; snore: number;
  /** 0..1: độ mở miệng theo tiếng đang kêu */ say: number;
  frame: SymbiFrame | null;
  step(f: SymbiFrame, scale: number): void;
  /** đổi số tua */
  count(n: number): void;
  /** điểm trên đầu (trước, sang bên, lên; bán kính đầu = 1) → màn hình */
  onHead(f: number, side: number, up: number, out: V3): V3;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** như Math.hypot, nhưng dịch thẳng thành phép tính nên không đóng gói số ra bộ nhớ ở mỗi khung */
const span = (x: number, y: number) => Math.sqrt(x * x + y * y);
const ease = (u: number) => u * u * (3 - 2 * u);
const ramp = (a: number, b: number, v: number) => ease(clamp((v - a) / (b - a), 0, 1));
const toward = (v: number, to: number, rate: number, dt: number) => v + (to - v) * (1 - Math.exp(-rate * dt));
/** góc về khoảng -π..π */
const wrap = (a: number) => a - TAU * Math.round(a / TAU);
const arch = (u: number) => Math.sin(clamp(u, 0, 1) * PI);
/** phóng ra rất nhanh, giữ một nhịp, thu về mềm */
const punch = (u: number) => (u < HIT_AT ? 1 - (1 - u / HIT_AT) ** 3 : u < 0.44 ? 1 : 1 - ease((u - 0.44) / 0.56));
/** ba cục lúc choáng: bán kính, văng xa bao nhiêu, nảy cao bao nhiêu */
const BIT_R = [8.6, 6.6, 7.6], BIT_FAR = [-28, -47, 43], BIT_HOP = [13, 22, 17];
/** lúc ngọn tua chạm điểm bấm */
const HIT_AT = 0.16;

export function createVenomPet(count: number, rand: () => number): VenomPet {
  const make = (m: number, j: number, lash: Lash | null, leg: Leg | null): Arm => {
    const up = !!lash, q = m > 1 ? j / (m - 1) - 0.5 : 0, fan = (up ? [0, 0, 84, 122, 146, 158, 164] : [0, 0, 110, 128, 140])[m]! * RAD;
    return {
      up, lash, leg, base: up ? -PI / 2 + q * fan : PI / 2 - q * fan, len: lash ? lash.len : 46, thick: (lash ?? leg)!.thick, phase: (up ? 0 : 2) + j * 1.7,
      px: new Float32Array(NODES), py: new Float32Array(NODES), h: 0, vh: 0, k: new Float32Array(N1), vk: new Float32Array(N1), l: new Float32Array(N1),
      w: 1, sd: 1, sv: 0, st: 1, tv: 0, ang: new Float32Array(N1), va: new Float32Array(N1), long: 0, lie: 0, lv: 0, pose: 1, pv: 0, fly: false, strike: -1, hx: 0, hy: 0, coil: false, way: 1, hold: 0,
    };
  };
  const build = (n: number): Arm[] => { const legs = n < 6 ? 2 : n < 8 ? 3 : 4, up = n - legs; return Array.from({ length: n }, (_, i) => (i < up ? make(up, i, LASHES[LANES[up]![i]!]!, null) : make(legs, i - up, null, LEGS[i - up]!))); };
  /** chân phụ: đứng thì chống đất như thường, chạy thì rụt vào thân */
  const spare = (arms: Arm[]): Arm[] => LEGS.slice(arms.filter((a) => a.leg).length).map((q, j) => make(2, j, null, q));
  // dáng đang muốn có của tua hiện xét: góc gốc, độ cong, chiều dài đốt; và đường điểm tạm
  let H0 = 0, REF = 0; const B5 = basis(N1), P: V3 = { x: 0, y: 0, z: 0 }, Q: V3 = { x: 0, y: 0, z: 0 }, K = new Float32Array(N1), L = new Float32Array(N1), tx = new Float32Array(NODES), ty = new Float32Array(NODES);
  let ready = false, last = "", blinkIn = 2, blinkAt = 0, dripIn = 1, turned = 1, bob = 0, bobV = 0, pvx = 0, pvy = 0, runK = 0, chargeK = 0, roarK = 0, swayK = 0, sideV = 0, pullK = 0, gait = 0, walkK = 0, padX = 0, padY = 0, lean = 0, lowK = 0;
  let lookX = 1, lookY = 0, seeX = 1, seeY = 0, seeVX = 0, seeVY = 0, holdIn = 0, stalkK = 0, flexK = 0, clenchK = 0, groomK = 0, lashed = false, limpK = 0, dragX = 0, dragY = 0, snapK = 0, droopK = 0, beat = 0;

  let hipX = 0, hipY = 0, hipVX = 0, hipVY = 0, hornVX = 0, hornVY = 0, askK = 0, lieK = 0, meltV = 0, flank = 1, flankV = 0, look = 1, lookV = 0, veer = 1, veerV = 0, fleet = false, busyK = 0;

  const first = build(count);
  const c: VenomPet = {
    arms: first, limbs: [...first, ...spare(first)], bits: [{ x: 0, y: 0, r: 0 }, { x: 0, y: 0, r: 0 }, { x: 0, y: 0, r: 0 }],
    drops: Array.from({ length: 18 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 0, age: 0 })),
    rings: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, age: 0, big: false })),
    x: 0, y: 0, hx: 0, hy: 0, r: 20, s: 1, bx: 0, by: 0, hornX: 0, hornY: 0, yaw: 1, pitch: 0, roll: 0, side: 1, jaw: 0, open: 1, happy: 0, dizzy: 0, angry: 0, glow: 0.5, stretch: 0, time: 0, ground: 0,
    melt: 0, twist: 0, halo: 0, squash: 0, ripple: -1, spike: 0, orbit: 0, tongue: 0, tongueA: 0, split: 0, crouch: 0, ask: 0, alarm: 0, cross: 0, snore: 0, say: 0, frame: null,
    count(n) { if (n !== c.arms.length) { c.arms.splice(0, c.arms.length, ...build(n)); c.limbs.splice(0, c.limbs.length, ...c.arms, ...spare(c.arms)); ready = false; } },
    step, onHead,
  };

  function onHead(f: number, side: number, up: number, out: V3): V3 {
    const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), F = f * (1 + c.stretch * 0.34), f1 = F * cp - up * sp, u1 = F * sp + up * cp;
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), X = f1 * cy - side * sy, Z = f1 * sy + side * cy;
    const x = X * c.r * (1 + 0.5 * c.squash), y = (Z * 0.2 - u1 * 0.98) * c.r * (1 - 0.5 * c.squash), cr = Math.cos(c.roll), sr = Math.sin(c.roll);
    out.x = c.hx + x * cr - y * sr; out.y = c.hy + x * sr + y * cr; out.z = Z * 0.98 + u1 * 0.2;
    return out;
  }
  function splash(x: number, y: number, n: number, speed: number, s: number): void {
    for (const d of c.drops) {
      if (n <= 0) return;
      if (d.on) continue;
      const a = rand() * TAU, v = speed * (0.5 + rand() * 0.7);
      d.on = true; d.x = x; d.y = y; d.vx = Math.cos(a) * v; d.vy = Math.sin(a) * v * 0.8 - speed * 0.3; d.r = (1 + rand() * 1.6) * s; d.age = 0; n--;
    }
  }
  function ring(x: number, y: number, big: boolean): void {
    let g = c.rings[0]!; for (const q of c.rings) if (!q.on) { g = q; break; }
    g.on = true; g.x = x; g.y = y; g.age = 0; g.big = big;
  }
  /** chi đang quấn con trỏ: được ưu tiên giữ tiếp, không thì hai chi giành nhau mà rung */
  let held: Arm | null = null;
  /** tua thuận hướng (dx, dy) nhất và có ngọn ở gần đó nhất còn rảnh, bỏ qua `skip` tua đầu; legs: độ ngại dùng chân; tua cả giữ dáng, chỉ dùng khi không còn chi nào hợp hơn */
  function nearest(dx: number, dy: number, skip: number, legs: number): Arm | null {
    const to = Math.atan2(dy, dx); let a0 = -9, best: Arm | null = null, was: Arm | null = null;
    for (let n = 0; n <= skip; n++) {
      let low = 99; best = null;
      for (const a of c.arms) { const d = 0.2 * Math.abs(wrap(a.base - to)) + 0.8 * Math.abs(wrap(a.h - to)) + (a.up ? 0 : legs) + Math.min(1.6, span(a.px[N1]! - c.x - dx, a.py[N1]! - c.y - dy) / (60 * c.s)) - 0.4 * a.hold - (a === held ? 1 : 0) + (a.lash && a.lash.len > 105 ? 1.2 : 0) + (a.strike >= 0 && a.strike < 0.5 ? 9 : 0); if (d > a0 && d < low) { low = d; best = a; } }
      if (n > 0 && was && (!best || (best.lash && best.lash.f < -10))) return was; // chỉ còn tua lưng phía sau: dùng lại chi vừa chọn, đừng rút mất nửa dáng
      a0 = low; was = best;
    }
    return best;
  }
  /** bấm trái: một tua quật; phải: tua kế bên; giữa: một tua quấn trọn một vòng (hai tua cùng quấn thì rối thành cục) */
  function hit(b: SymbiButton, f: SymbiFrame, s: number, leap = false): void {
    const dx = f.cx - c.x, dy = f.cy - c.y, d = span(dx, dy) || 1, k = Math.min(1, (LONGEST * s) / d);
    const a = nearest(dx, dy, b === "right" ? 1 : 0, 0);
    if (a) { a.strike = 0; a.coil = b === "middle" && !leap; a.hx = c.x + dx * k; a.hy = c.y + dy * k; }
    bobV -= 46 * s; snapK = 1;
  }

  // --- các cách đặt dáng: mỗi cách trộn vào dáng đang có theo mức w
  /** xoay góc gốc tới h: luôn đi vòng qua phía tua mọc ra, không quẹt ngang qua thân */
  const swing = (h: number, w: number): void => { H0 += w >= 1 ? h - H0 : (wrap(h - REF) - wrap(H0 - REF)) * w; };
  /** từ đường điểm (tx, ty) */
  function fromPoints(w: number): void {
    let a0 = 0;
    for (let k = 0; k < N1; k++) {
      const dx = tx[k + 1]! - tx[k]!, dy = ty[k + 1]! - ty[k]!, l = span(dx, dy), a = l > 0.01 ? Math.atan2(dy, dx) : a0;
      if (k === 0) swing(a, w); else K[k] = lerp(K[k]!, wrap(a - a0), w);
      L[k] = lerp(L[k]!, l, w); a0 = a;
    }
  }
  /** cung: góc gốc, tổng độ cuộn (dồn về ngọn theo luỹ thừa p), dài; kèm sóng chạy từ gốc ra ngọn */
  function fromArc(w: number, h0: number, curl: number, p: number, len: number, amp: number, om: number, waves: number, ph: number): void {
    let o0 = 0;
    for (let k = 0; k < N1; k++) {
      const u = k / (N1 - 1), o = curl * u ** p + amp * Math.sin(c.time * om - u * waves + ph) * (0.18 + 0.82 * u);
      if (k === 0) swing(h0 + o, w); else K[k] = lerp(K[k]!, o - o0, w);
      L[k] = lerp(L[k]!, len / N1, w); o0 = o;
    }
  }
  /** vươn cong từ gốc tới (gx, gy); rad > 0 thì phần sau quấn quanh điểm đó */
  function reachTo(w: number, rx: number, ry: number, gx: number, gy: number, bow: number, rad: number, turn: number, part = 0.98): void {
    const a0 = Math.atan2(ry - gy, rx - gx) + turn * 0.5, ex = gx + Math.cos(a0) * rad, ey = gy + Math.sin(a0) * rad, dx = ex - rx, dy = ey - ry, d = span(dx, dy) || 1, nx = -dy / d, ny = dx / d;
    const cut = rad > 0 ? 0.42 : 1;
    for (let i = 0; i < NODES; i++) {
      const u = i / N1;
      if (u <= cut) { const q = u / cut, b = Math.sin(q * PI) * bow; tx[i] = lerp(rx, ex, q) + nx * b; ty[i] = lerp(ry, ey, q) + ny * b; }
      else { const q = (u - cut) / (1 - cut), a = a0 + turn * q * TAU * part, R = rad * (1 - 0.16 * q); tx[i] = gx + Math.cos(a) * R; ty[i] = gy + Math.sin(a) * R; }
    }
    fromPoints(w);
  }
  /** chân: rời vai rất dày, gập ở gối (kx, ky), đổ xuống rồi loe ra thành ngón nằm trên đất */
  function standOn(w: number, rx: number, ry: number, kx: number, ky: number, fx: number, fy: number, toe: number): void {
    const cut = 0.8, ax = kx + (kx - rx) * 0.34, ay = ky - Math.abs(fy - ky) * 0.12, bx = lerp(kx, fx, 0.5) - toe * 0.35, by = lerp(ky, fy, 0.94);
    for (let k = 0; k < NODES; k++) {
      const u = k / N1, q = Math.min(1, u / cut), v = 1 - q, e = Math.max(0, (u - cut) / (1 - cut)), c0 = v * v * v, c1 = 3 * v * v * q, c2 = 3 * v * q * q, c3 = q * q * q;
      tx[k] = c0 * rx + c1 * ax + c2 * bx + c3 * fx + toe * e; ty[k] = c0 * ry + c1 * ay + c2 * by + c3 * fy;
    }
    fromPoints(w);
  }

  const G = new Float32Array(KNOTS);
  /** đường điểm phải đi đúng theo (chân đang chống, tua đang giữ dáng) và mức theo; phần còn lại là chuỗi lò xo trên màn hình */
  const footX = new Float32Array(NODES), footY = new Float32Array(NODES); let rigid = 0;
  /** lò xo tới hạn: vị trí mới, vận tốc mới để ở SV (mảng để không cấp phát số) */
  const SV = new Float64Array(1); const glide = (x: number, vel: number, to: number, w: number, dt: number): number => { const e = Math.exp(-w * dt), j = x - to, q = (vel + j * w) * dt; SV[0] = (vel - q * w) * e; return to + (j + q) * e; };
  /** quay ngang gần hết thì coi như đã ngang hẳn: lướt nhanh qua lúc chính diện */
  const broad = (v: number) => clamp((1.08 * v) / Math.sqrt(v * v + 0.16), -1.05, 1.05);
  /** Tua theo năm mốc góc ở G (hệ của thân) rồi đưa ra màn hình: xoay người là xoay thật quanh trục đứng, bề ngang hẹp lại rồi mở ra bên kia còn chiều cao giữ nguyên, nên móc không lúc nào duỗi thẳng thành cái cần; độ lượn sang bên (front) cho nó vẫn có bề ngang lúc nhìn chính diện. Không chui xuống dưới mặt đất. */
  function sweep(a: Arm, rx: number, ry: number, len: number, amp: number, ph: number, floor: number, wind: number, dt: number): void {
    const q = a.lash!, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n; a.long = ready ? toward(a.long, len, 12 + 16 * busyK, dt) : len; let x = rx, y = ry; tx[0] = x; ty[0] = y;
    for (let k = 0; k < N1; k++) {
      let to = 0, mild = 0; const u = k / (N1 - 1), o = k * KNOTS; for (let m = 0; m < KNOTS; m++) { to += B5[o + m]! * G[m]!; mild += B5[o + m]! * q.front[m]!; }
      let an = a.ang[k]!, va = a.va[k]!; const w = lerp(17, 8.5, u), sd = lerp(a.sd, a.st, u), mid = Math.max(0, 1 - sd * sd);
      to += amp * Math.sin(beat - u * 3.3 + ph) * (0.12 + 0.88 * u) - (Math.cos(an) * dragY + Math.sin(an) * dragX * a.sd) * wind * (0.15 + 0.85 * u);
      if (ready) for (let i = 0; i < n; i++) { va += ((to - an) * w * w - va * 1.75 * w) * h; an += va * h; } else { an = to; va = 0; } a.ang[k] = an; a.va[k] = va;
      const seg = (a.long / N1) * (1 + q.fine * (0.5 - u)) * (1 - q.shy * mid);
      x += (Math.cos(an) * sd - Math.sin(mild) * mid * veer) * seg; y -= Math.sin(an) * seg; if (y > floor) y = lerp(y, floor, 0.8);
      tx[k + 1] = x; ty[k + 1] = y;
    }
    H0 = Math.atan2(ty[1]! - ry, tx[1]! - rx); fromPoints(1);
  }

  function step(f: SymbiFrame, scale: number): void {
    c.frame = f;
    const dt = Math.min(f.dt, 0.05), full = scale * (1 - 0.42 * f.small), s = full * (0.12 + 0.88 * ease(f.life)), base = f.y + 30 * (full - s), act = f.act, calm = f.calm, v = span(f.vx, f.vy), whim = f.whim, wu = f.wu;
    c.time += f.dt; c.s = s;
    const T = c.time, toX = f.cx - f.x, toY = f.cy - f.y, ld = span(toX, toY) || 1;
    if (act !== last) {
      if (act === "dizzy") splash(f.x, f.y, 9, 230 * s, s);
      if (last === "charge") { ring(f.cx, f.cy, true); splash(f.cx, f.cy, 5, 150 * s, s); }
      if (act === "roar") bobV -= 90 * s;
      last = act;
    }

    // --- mức độ của từng dáng, trộn mềm nên không giật khi đổi hành động hay khi bị cắt ngang
    // bị hãm kéo lùi thì vẫn là con vật bốn chân đang trượt: chỉ hoá dải lụa khi lao về phía mặt đang nhìn, nên tua và chân không bao giờ quét ngang mặt
    const skid = v > 60 ? ramp(0.35, 1, (Math.abs(f.vx) - f.vx * c.side) / v) : 0, dash = calm ? 0 : ramp(320, 580, v) * (1 - skid);
    runK = toward(runK, dash, dash < runK ? 14 : 11, dt);
    c.melt = glide(c.melt, meltV, act === "sleep" ? 1 : act === "rest" ? 0.3 : 0, act === "wake" ? 3.5 : 4, dt); meltV = SV[0]!; // êm ngay từ khung đầu, cả lúc thiếp đi lẫn lúc tỉnh
    lowK = toward(lowK, whim === "stalk" ? (wu < POUNCE_AT ? ramp(0, 0.2, wu) : wu < 0.86 ? -0.25 : 0) : act === "rest" ? 0.4 : act === "charge" ? 0.3 * f.charge : 0.45 * ramp(0.35, 0.05, f.energy) * (1 - runK), whim === "stalk" ? 12 : 6, dt);
    c.twist = toward(c.twist, act === "scroll" ? 1 : 0, 6, dt);
    chargeK = toward(chargeK, act === "charge" ? 0.35 + 0.65 * f.charge : 0, 12, dt);
    roarK = toward(roarK, act === "roar" ? arch(f.at / 1.25) ** 0.5 : 0, 15, dt);
    fleet = fleet ? dash > 0.2 : dash > 0.55; // chân chỉ đứng hoặc bay, có trễ: tốc độ lấp lửng thì không thập thò
    // choáng: người nhão ra, kéo thành sợi rồi đứt thành đầu và ba cục, lăn vài nhịp rồi hút nhau về một khối
    c.split = act === "dizzy" ? ramp(0.12, 1.15, f.at) * (1 - ramp(1.95, 2.85, f.at)) : toward(c.split, 0, 9, dt);
    limpK = toward(limpK, act === "dizzy" ? ramp(0, 0.5, f.at) * (1 - ramp(2.7, 3.4, f.at)) : 0, 6, dt); droopK = toward(droopK, ramp(0.35, 0.05, f.energy) * (1 - runK), 3, dt);
    swayK = toward(swayK, act === "purr" ? 1 : act === "idle" && !calm ? 0.3 * ramp(0.55, 1, f.bond) : 0, act === "purr" ? 6 : 3, dt); // thân thiết thì đung đưa khẽ cả lúc rảnh
    beat = (beat + (1.75 + 5 * roarK + 2.6 * swayK) * dt) % TAU; // cộng dồn pha: đổi nhịp sóng mà không giật, dù đã chạy hàng giờ
    c.halo = toward(c.halo, act === "load" ? 1 : 0, 6, dt);
    c.spike = toward(c.spike, Math.max(f.wary, 0.4 * f.huff) * (act === "idle" || act === "move" ? 1 : 0.3), 8, dt);
    stalkK = toward(stalkK, whim === "stalk" && wu < POUNCE_AT ? ramp(0, 0.2, wu) : 0, wu < POUNCE_AT ? 9 : 20, dt);
    // vươn mình: xoè hết cỡ, căng run nhẹ, nắm chặt lại rồi buông
    flexK = toward(flexK, whim === "stretch" ? ramp(0.02, 0.3, wu) * (1 - ramp(0.56, 0.68, wu)) : whim === "yawn" ? 0.4 * arch(wu) : 0, 10, dt);
    clenchK = toward(clenchK, whim === "stretch" ? ramp(0.58, 0.7, wu) * (1 - ramp(0.78, 1, wu)) : 0, 12, dt);
    groomK = toward(groomK, whim === "groom" ? ramp(0, 0.12, wu) * (1 - ramp(0.86, 1, wu)) : 0, 8, dt);
    snapK = toward(snapK, 0, 9, dt);
    c.crouch = toward(c.crouch, ramp(0.2, 0.8, Math.max(f.quiet, f.small)) * (act === "idle" || act === "rest" || act === "move" ? 1 : 0) * (1 - runK), 5, dt);
    askK = toward(askK, whim === "gaze" || whim === "sniff" ? ramp(0.04, 0.24, wu) * (1 - ramp(0.8, 1, wu)) : 0, 9, dt);
    lieK = Math.max(stalkK, 0.4 * droopK, 0.88 * c.crouch, ramp(0.2, 1, c.melt));
    // dấu nhỏ: ngưỡng xa nhau và phai chậm nên không nhấp nháy
    { const at = act === "idle" || act === "move" ? 1 : 0; c.alarm = toward(c.alarm, at * ramp(0.42, 0.62, f.wary), 7, dt); c.cross = toward(c.cross, at * ramp(0.42, 0.62, f.huff) * (1 - ramp(0.42, 0.62, f.wary)), 7, dt); c.ask = toward(c.ask, askK > 0.4 && Math.max(f.wary, f.huff) < 0.42 && c.alarm + c.cross < 0.1 ? 1 : 0, 8, dt); c.snore = toward(c.snore, act === "sleep" && c.melt > 0.6 ? 1 : 0, act === "sleep" ? 2.5 : 10, dt); }
    // gợn cơ: chải chuốt thì ba lượt liền, bình thường lâu lâu một lượt
    c.ripple = whim === "groom" ? ((wu * 3) % 1) * 1.5 - 0.2 : c.ripple > 1.3 || c.ripple < -0.2 ? (calm || rand() > dt * 0.22 ? -1 : -0.2) : c.ripple + dt * 1.1;
    c.orbit += dt * (act === "load" || c.halo > 0.05 ? 1 : 0) + (c.twist > 0.02 ? dt * clamp(f.spin, -2.6, 2.6) * 0.62 : 0);

    // --- mắt để vào đâu: lúc rảnh nhìn quanh thì liếc từng nhịp như thú săn mồi, còn lại bám liền
    holdIn -= dt;
    const gx = f.gx - f.x, gy = f.gy - f.y + 10 * s;
    if (whim !== "gaze" || calm) { lookX = gx; lookY = gy; holdIn = 0; } else if (holdIn <= 0 && span(gx - lookX, gy - lookY) > 9 * s) { const over = 1.08; lookX = lerp(lookX, gx, over) + (rand() - 0.5) * 26 * s; lookY = lerp(lookY, gy, over) + (rand() - 0.5) * 18 * s; holdIn = 0.2 + rand() * 0.3; }
    { const w = whim === "gaze" ? 34 : 19, e = Math.exp(-w * dt); let j = seeX - lookX, q = (seeVX + j * w) * dt; seeX = lookX + (j + q) * e; seeVX = (seeVX - q * w) * e; j = seeY - lookY; q = (seeVY + j * w) * dt; seeY = lookY + (j + q) * e; seeVY = (seeVY - q * w) * e; }
    const sd0 = span(seeX, seeY) || 1, ex = seeX / Math.max(sd0, 30 * s), ey = seeY / Math.max(sd0, 30 * s);

    // --- thân: nhún theo gia tốc, thở, lùi ra sau khi kéo, xẹp xuống khi rình hay ngủ
    const ax = (f.vx - pvx) / Math.max(dt, 0.004), ay = (f.vy - pvy) / Math.max(dt, 0.004); pvx = f.vx; pvy = f.vy;
    dragX = toward(dragX, clamp(-f.vx / 420 - ax / 9000, -1, 1), 14, dt); dragY = toward(dragY, clamp(-f.vy / 420 - ay / 9000, -1, 1), 14, dt);
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n, push = clamp((Math.abs(ax) + Math.abs(ay)) * 0.007, 0, 220) * s; for (let i = 0; i < n; i++) { bobV += (-bob * 240 - bobV * 15 + push) * h; bob = clamp(bob + bobV * h, -9 * s, 8 * s); } }
    const slow = act === "sleep" || act === "rest", breath = Math.sin(T * (slow ? 1.5 : 2.3)), melt = c.melt, low = clamp(lowK, -0.3, 1), stand = 1 - melt;
    c.r = 20 * s * (1 + 0.01 * breath + 0.08 * roarK - 0.1 * runK - 0.06 * c.split - 0.05 * melt);
    pullK = toward(pullK, act === "grip" ? 9 : act === "charge" ? 6 * f.charge : 0, 12, dt); const pull = pullK * s, quiver = act === "charge" ? Math.sin(T * 38) * 0.7 * s * f.charge : stalkK * Math.sin(T * 41) * 0.45 * s;
    if (v > 20) { let d = wrap(Math.atan2(f.vy, f.vx) - lean); if (Math.abs(d) > 2.2 && Math.sin(lean + d / 2) < 0) d -= Math.sign(d) * TAU; lean = wrap(lean + clamp(d * (1 - Math.exp(-(30 - 12 * runK) * dt)), -17 * dt, 17 * dt) * (f.vx * turned < -0.3 * v ? 1 - skid : 1)); } // xoay hướng kéo tua lúc còn chậm; quay đầu thì dải lụa lật qua phía trên, không quét dưới bụng
    const dirX0 = Math.cos(lean), dirY0 = Math.sin(lean);
    walkK = toward(walkK, act === "move" || act === "run" ? ramp(14, 70, v) * (1 - runK) * (1 - 0.8 * skid * ramp(120, 320, v)) : 0, 9, dt);
    const hz = 0.9 + Math.min(v, calm ? 210 : 330) / 120; gait = (gait + dt * hz) % 1;
    { const A = v > 1 ? Math.min(calm ? 11 : 16, v / hz / 4 / s) * walkK / v : 0; padX = toward(padX, f.vx * A, 10, dt); padY = toward(padY, f.vy * A, 10, dt); } // sải chân có dấu, đổi chiều thì thu ngắn qua 0 rồi mới dài ra bên kia: bàn chân không nhảy lúc hãm gấp
    // kéo mình tới: mỗi nhịp bám là thân dồn lên rồi chùng xuống
    const heave = Math.sin(gait * TAU * 2) * walkK;
    c.ground = base + 30 * s; // lúc hiện ra thì mọc lên từ mặt đất
    c.squash = clamp(bob / (30 * s) + 0.06 * heave + 0.05 * breath * (slow ? 1.9 : 0.35) + 0.28 * Math.max(0, low) - 0.1 * flexK + 0.2 * clenchK - 0.16 * roarK * arch(f.at * 2.4) - 0.1 * c.twist + 0.3 * melt + 0.12 * c.crouch * stand + 0.13 * limpK * Math.sin(T * 9) * (1 - c.split) * (calm ? 0.2 : 1), -0.28, 0.34 + 0.08 * melt); // mới choáng thì người nhão, lắc dẹt lắc dài
    c.x = f.x - (toX / ld) * pull + quiver + swayK * Math.sin(T * 4.4) * 3.5 * s + limpK * Math.sin(T * 3.1) * 2.5 * s;
    c.y = base + (10 - 2 * walkK + bob + 9 * (low + Math.max(0, c.crouch * stand - Math.max(0, low))) - 5 * flexK - 10 * runK + 1.6 * heave) * s + melt * 9 * s;

    // --- đầu: nhìn theo điểm để mắt, phóng nhanh thì lao theo hướng chạy
    if (Math.abs(seeX) > (whim === "gaze" && v < 120 ? 1e9 : 12 * s) && (v < 120 || f.vx * seeX > 0)) turned = seeX > 0 ? 1 : -1; // hãm quá đà thì lùi lại mà mặt vẫn hướng con trỏ, không quay lưng rồi quay lại
    const aimSide = turned * lerp(0.42 + 0.58 * ramp(4 * s, 40 * s, Math.abs(seeX)), 1, Math.max(runK, walkK * 0.7));
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n; for (let i = 0; i < n; i++) { sideV += ((aimSide - c.side) * 210 - sideV * 24) * h; c.side += sideV * h; } }
    // liếc quanh thì chỉ đầu và mắt quay, cùng lắm ngoái quá chính diện; thân xoay theo đầu, trễ một nhịp
    veer = glide(veer, veerV, turned, calm ? 11 : 17, dt); veerV = SV[0]!; // độ lượn của tua ngả sang phía sắp quay tới, đi trước thân: móc khép và mở lại thật nhanh
    look = glide(look, lookV, whim === "gaze" && v < 120 && seeX * turned < 0 ? -0.55 * turned * ramp(4 * s, 40 * s, Math.abs(seeX)) : c.side, whim === "gaze" ? 13 : 26, dt); lookV = SV[0]!; flank = glide(flank, flankV, broad(c.side), calm ? 11 : 15, dt); flankV = SV[0]!; const mid = Math.max(0, 1 - flank * flank);
    c.yaw = PI / 2 - (PI / 2 - (1.17 - 0.5 * runK - 0.1 * roarK + 0.36 * melt)) * look;
    const rise = v > 160 ? Math.atan2(-f.vy, Math.abs(f.vx) + 90) : Math.atan2(-seeY, Math.abs(seeX) + 38 * s);
    c.pitch = toward(c.pitch, act === "sleep" ? -0.16 : clamp(0.24 + rise * (rise < 0 ? 0.6 : 0.75), -0.12, 0.62) * (1 - 0.6 * melt) + 0.22 * roarK + 0.14 * runK + 0.3 * flexK + 0.28 * c.halo - 0.12 * stalkK, whim === "gaze" ? 24 : 13, dt);
    c.roll = toward(c.roll, swayK * Math.sin(T * 4.4 - 0.5) * 0.2 + limpK * Math.sin(T * 3.1 - 0.6) * 0.24 + groomK * Math.sin(wu * TAU * 2) * 0.16 * c.side + (whim === "nuzzle" ? 0.22 * arch(wu) * c.side : 0) + 0.1 * walkK * c.side, 11, dt);
    c.stretch = toward(c.stretch, runK + 0.3 * roarK, 12, dt);
    const down = Math.max(melt, 0.75 * c.crouch), neck = lerp(lerp(8.5 - 4 * Math.max(0, low) + 6 * flexK + 3 * roarK - 3 * clenchK + 5 * c.halo, 3, down), 23, c.twist) * (1 - runK) + 5.5 * runK, ahead = lerp(17 + 4 * roarK + 4 * Math.max(0, stalkK), 11, Math.max(clenchK, down * 0.6)) * (1 - c.twist) * (1 - 0.8 * c.split);
    c.hx = c.x + ((flank * ahead + ex * 3.5) * (1 - runK) + dirX0 * 13 * runK + snapK * (toX / Math.max(ld, 30 * s)) * 4) * s;
    c.hy = c.y - neck * s + (dirY0 * 12 * runK + 2.5 * mid * (1 - runK) + ey * 3 * stand * (1 - runK) + 0.8 * breath * stand) * s;
    // khối mềm: mông và lọn tóc treo bằng lò xo, thân hãm hay phóng thì chúng trôi quá đà rồi mới về
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n, k = calm ? 0.25 : 1, gx = clamp(-ax * 0.5, -900, 900) * k * s, gy = clamp(-ay * 0.5, -900, 900) * k * s;
      for (let i = 0; i < n; i++) {
        hipVX += (-hipX * 190 - hipVX * 9 + gx) * h; hipVY += (-(hipY - bob * 0.7) * 190 - hipVY * 9 + gy) * h; hipX = clamp(hipX + hipVX * h, -6 * s, 6 * s); hipY = clamp(hipY + hipVY * h, -7 * s, 7 * s);
        hornVX += (-(c.hornX - dragX * 5 * s) * 260 - hornVX * 10 + gx) * h; hornVY += (-(c.hornY - dragY * 4 * s) * 260 - hornVY * 10 + gy) * h; c.hornX = clamp(c.hornX + hornVX * h, -8 * s, 8 * s); c.hornY = clamp(c.hornY + hornVY * h, -7 * s, 7 * s);
      }
    }
    c.bx = c.x - flank * (17 + 5 * down) * s * (1 - runK) + hipX; c.by = c.y + (-3.5 - 3 * mid * (1 - runK) + 3 * down - 1.2 * Math.sin(T * 2.3 - 0.9) * (slow ? 1 : 0.5)) * s + hipY;
    // ba cục nhỏ văng ra sau lưng, nảy trên đất rồi bị hút về
    if (c.split < 0.002) for (let i = 0; i < 3; i++) c.bits[i]!.r = 0;
    else { const k = c.split; for (let i = 0; i < 3; i++) { const b = c.bits[i]!, t = Math.max(0, f.at - 0.8), r = BIT_R[i]! * s, far = BIT_FAR[i]!, hop = (calm ? 0.25 : 1) * Math.abs(Math.sin(t * (4.2 + i * 0.7) + i)) * BIT_HOP[i]! * ramp(0.7, 1, k) * Math.exp(-t * 0.7); b.r = r * ramp(0, 0.35, k); b.x = lerp(lerp(c.bx, c.x, i / 2), f.x + c.side * far * s, k); b.y = lerp(c.y, c.ground - r - hop * s, k); } const q = ramp(0.2, 0.75, k); c.bx = lerp(c.bx, c.hx, q); c.by = lerp(c.by, c.hy, q); } // phần thân còn sót rút hết vào đầu

    for (const b of f.hits) hit(b, f, s);
    if (whim === "stalk" && wu >= POUNCE_AT) { if (!lashed) { lashed = true; hit("middle", f, s, true); } } else lashed = false;

    // --- tua
    const back = Math.atan2(-dirY0, -dirX0), n = c.arms.length;
    const lead = nearest(toX, toY, 0, 0.9), thin = Math.min(1.35, (8 / n) ** 0.4); held = act === "grip" || act === "charge" ? lead : null;
    // thu xếp dây cho con trỏ: nằm trong tầm vươn
    const inReach = Math.min(1, ((LONGEST - 4) * s) / ld), px1 = f.x + toX * inReach, py1 = f.y + toY * inReach;
    const toA = Math.atan2(toY, toX); let hug: Arm | null = null; for (const a of c.arms) if (a.lash && (!hug || a.lash.f > hug.lash!.f)) hug = a; // cọ má: chỉ tua bên má khều con trỏ, và chỉ khi nó ở ngang mặt chứ không dưới chân
    const lazy = calm ? 0.68 : 1; // giảm chuyển động: xoay người thong thả hơn
    let busy = (act === "grip" || act === "charge") && lead && !lead.lash ? 1 : 0; for (const a of c.arms) if (a.leg && a.coil && a.strike >= 0 && a.strike < 0.82) busy = 1; busyK = toward(busyK, busy, busy ? 26 : 8, dt); // chân trước đang quấn thì tua trước rút sau đầu, mở vòng xong mới thò lại
    for (let i = 0; i < c.limbs.length; i++) {
      const a = c.limbs[i]!, ph = a.phase, cs = Math.cos(a.base), out = cs >= 0 ? 1 : -1, slow1 = a.lash ? 1 - 0.1 * Math.min(i, 5) : 1, flip = a.lash ? slow1 * a.lash.flip : 1;
      REF = a.up ? a.base : PI / 2;
      // đầu quay trước, thân rồi tới tua lật theo, tua này trễ hơn tua kia một chút
      if (!ready) { a.sd = a.st = broad(c.side); a.lie = lieK; a.pose = a.leg ? (fleet ? 0 : 1) : 1 - dash; a.fly = a.pose < 0.3; a.sv = a.tv = a.lv = a.pv = 0; } // vừa đổi số tua: vào thẳng dáng đang có, không quét ngang thân
      a.sd = glide(a.sd, a.sv, broad(c.side), (a.lash ? 16 * flip : 15.5) * lazy, dt); a.sv = SV[0]!; a.st = glide(a.st, a.tv, a.sd, 15 * flip * lazy, dt); a.tv = SV[0]!;
      a.lie = glide(a.lie, a.lv, lieK, (act === "wake" ? 5.2 : 11) * slow1, dt); a.lv = SV[0]!; a.pose = glide(a.pose, a.pv, a.leg ? (fleet ? 0 : 1) : 1 - dash, a.leg ? (a.fly ? 11.5 : 19) : 14 * slow1, dt); a.pv = SV[0]!;
      const alive = calm ? 0.3 : 1, sd = a.sd;
      rigid = 0; let rx: number, ry: number, pin = 0, pinX = a.px[N1]!, pinY = a.py[N1]!, quick = 0, wide = 1, grow = 1;

      if (a.lash) {
        const q = a.lash, up1 = Math.min(1, Math.max(c.spike, 0.5 * chargeK, 0.75 * roarK, 0.9 * flexK, 0.8 * c.halo)), lie = a.lie, side1 = lerp(flank, a.sd, 0.5), mid1 = Math.max(0, 1 - side1 * side1);
        for (let m = 0; m < KNOTS; m++) G[m] = lerp(lerp(lerp(q.calm[m]!, q.bristle[m]!, up1), q.ask[m]!, askK * (1 - up1)), q.lie[m]!, lie);
        // cuộn vào duỗi ra thật chậm, mỗi tua một nhịp; chải chuốt thì vặn mình; thân thiết thì đung đưa
        G[0] = G[0]! + (0.07 * Math.sin(T * 0.9 + ph) + 0.12 * swayK * Math.sin(T * 4.4 - 0.9)) * alive; G[2] = G[2]! + 0.12 * Math.sin(T * 0.83 + ph * 1.3) * alive; G[4] = G[4]! + (0.38 * Math.sin(T * 0.71 + ph) - 0.5 * clenchK) * alive * (1 - 0.6 * up1);
        if (groomK > 0.01) for (let m = 1; m < KNOTS; m++) G[m] = G[m]! + groomK * 0.22 * m * Math.sin(wu * TAU * 2 - ph - m * 0.5);
        const hip = clamp(-q.f / 17, 0, 1), face = q.f > 10 ? 0.7 * (1 - runK) : 0; place(q.f, q.u, q.z, side1, P);
        rx = c.x + P.x * s + hipX * hip + (c.hx - c.x - flank * 17 * s) * face; ry = c.y + (P.y - 0.4 * mid1 * Math.max(0, -q.f)) * s + hipY * hip + (c.hy - c.y + 8.5 * s) * face;
        sweep(a, rx, ry, Math.min(LONGEST, a.len * (1 + 0.08 * roarK + 0.12 * flexK - 0.24 * clenchK + 0.06 * c.spike - (q.len < 45 ? 0.85 : 0.2) * lie - 0.34 * c.twist - (q.f > 10 ? 0.9 * busyK : 0))) * (1 - 0.86 * ramp(0, 0.6, c.split)) * s, (0.1 + 0.1 * swayK + 0.18 * roarK + 0.05 * flexK) * alive, ph, c.ground - 2.5 * s, 0.55 * (1 - melt) * (calm ? 0.3 : 1), dt);
        rigid = a.pose; footX.set(tx); footY.set(ty);
        wide = 1 - 0.12 * lie;
      } else {
        const q = a.leg!, hip = q.f < 0 ? clamp(-q.f / 15, 0, 1) : 0, mid1 = Math.max(0, 1 - sd * sd), rear = q.f < -10 ? 1 : 0; place(q.f, q.u, q.z, sd, P); rx = c.x + P.x * s + hipX * hip; ry = c.y + (P.y - 6 * rear * mid1) * s + hipY * hip;
        // chân: chống đất; đi thì lần lượt nhấc lên, quăng tới trước, bám rồi co kéo thân theo
        const p = (gait + q.beat) % 1, hold = 0.5, z = clamp((p - hold) / (1 - hold), 0, 1), m0 = (-2 * (1 - hold)) / hold, fore = p < hold ? 1 - (2 * p) / hold : (2 * z * z * z - 3 * z * z + 1) * -1 + (z * z * z - 2 * z * z + z) * m0 + (3 * z * z - 2 * z * z * z) + (z * z * z - z * z) * m0, lift = Math.sin(z * PI) ** 2 * 9 * walkK + 4 * mid1 ** 2;
        const wideBy = 1 + 0.14 * melt + 0.16 * c.crouch + 0.1 * Math.max(0, low) + 0.16 * flexK - 0.2 * clenchK - 0.18 * walkK; place(q.foot * wideBy, 0, q.wide, sd, Q);
        const fx1 = f.x + (Q.x + fore * padX) * s, fy1 = c.ground + (q.deep + (rear ? -7 : 2) * mid1 + fore * padY * 0.3 - lift) * s; place(q.kf, q.ku, q.wide, sd, Q);
        const flat = Math.max(melt, 0.7 * c.crouch), kx = lerp(c.x + Q.x * s + hipX * hip, fx1, 0.3 * walkK) + fore * padX * 0.3 * s, ky = Math.min(lerp(c.y + (Q.y - lift * 0.7 - 4 * flexK) * s + hipY * hip, c.ground - 5 * s, flat * 0.8), c.ground - 4 * s), way = sd * Math.sign(q.foot) || 1;
        standOn(1, rx, ry, kx, ky, fx1, fy1, lerp(way, -Math.sign(q.wide), 0.7 * mid1) * Math.abs(q.toe) * (1 + 0.06 * Math.sin(T * 1.2 + ph) * alive) * s);
        // đứng ↔ phóng: chân rút hẳn vào thân, đổi dạng khi không còn thấy, rồi mới rót ra; không có dạng lưng chừng nên không vung kim quanh cằm
        grow = a.pose > 0.3 ? ramp(0.3, 0.92, a.pose) : ramp(0.3, 0, a.pose);
        const free = Math.max(0, 1 - 2 * c.twist) * (1 - c.split) * (a.pose > 0.3 ? 1 : 0); pin = 0.85 * free; quick = 8 + 16 * walkK;
        if (grow < 1 && free) for (let k = 0; k < NODES; k++) { tx[k] = lerp(rx, tx[k]!, grow); ty[k] = lerp(ry, ty[k]!, grow); }
        pinX = tx[N1]!; pinY = ty[N1]!; rigid = free; footX.set(tx); footY.set(ty); wide = lerp(0.5, 1, grow);
      }

      // phóng đi: mọi tua thành dải lụa kéo sau, xếp lớp theo đúng thứ tự bề ngang
      const trail = a.leg ? (a.pose > 0.3 ? 0 : 1) : runK;
      if (trail > 0.01) {
        const o = Math.sin(a.base - back) * 0.86 + 0.14 * Math.cos(a.base * 2 + 1), tuck = trail * 0.9, deep = 2 + 9 * (1 - Math.abs(o)); rx = lerp(rx, c.x + (Math.cos(back) * deep + Math.cos(back + PI / 2) * o * 7) * s, tuck); ry = lerp(ry, c.y + (Math.sin(back) * deep + Math.sin(back + PI / 2) * o * 7) * s, tuck);
        fromArc(trail, back + o * 0.8, -o * 1.05, 0.85, (98 - 40 * o * o - (i % 2) * 16) * s, 0.36 * alive, 12.5, 4.4, o * 1.3); quick = Math.max(quick, 6 * trail); wide = lerp(wide, ((i < n ? 7 : 5) * (1.05 - 0.2 * (i % 2)) * thin) / a.thick, trail);
        if (grow < 1) for (let k = 0; k < N1; k++) L[k] = L[k]! * grow;
      }
      const snap = !!a.leg && a.fly !== trail > 0; a.fly = !!a.leg && trail > 0; // vừa đổi dạng (đang nằm gọn trong thân): vào thẳng dáng mới
      // cuộn chuột: tua chân rút vào trụ xoắn (vẽ riêng), tua gáy thu ngắn, bị quán tính vòng xoay kéo lệch
      if (c.twist > 0.01) {
        const t = c.twist;
        if (a.up) { K[2] = K[2]! + t * clamp(f.spin, -2, 2) * 0.05; }
        else { rx = lerp(rx, c.x + (rx - c.x) * 0.6, t); ry = lerp(ry, c.y + 6 * s, t); for (let k = 0; k < N1; k++) L[k] = L[k]! * (1 - 0.94 * ease(t)); wide *= 1 - 0.9 * ease(t) ** 2; pin *= 1 - t; }
      }

      // quấn lấy con trỏ khi kéo, khi giữ, khi âu yếm
      const first = a === lead, cuddle = whim === "nuzzle" && a === hug ? arch(wu) ** 0.5 * ramp(c.y + 12 * s, c.y - 4 * s, py1) : 0;
      if (a.hold < 0.12 && !(a.strike > 0)) { let turn = 0; for (let k = 6; k < N1; k++) turn += a.k[k]!; a.way = turn >= 0 ? 1 : -1; } // quấn theo chiều ngọn đang cuộn sẵn
      a.hold = toward(a.hold, (act === "grip" || act === "charge") && first ? 1 : cuddle, act === "grip" ? 18 : act === "charge" ? 12 : 6, dt);
      if (a.hold > 0.01) {
        const rad = whim === "nuzzle" ? 11 : act === "charge" ? 14 - 6 * f.charge : 8.5, way = a.way;
        reachTo(a.hold, rx, ry, px1, py1, way * -7 * s, rad * s, way, whim === "nuzzle" ? 0.5 : 0.98); quick = Math.max(quick, (whim === "nuzzle" ? 4 : 22) * a.hold); pin = lerp(pin, 0.9, a.hold); pinX = lerp(pinX, tx[N1]!, a.hold); pinY = lerp(pinY, ty[N1]!, a.hold); wide *= 1 - 0.35 * a.hold * (whim === "nuzzle" ? 1 : 0.3);
      }
      let sure = 0;
      if (a.strike >= 0) {
        {
          const before = a.strike; a.strike += dt / (!a.coil ? 0.42 : a.strike < HIT_AT ? 0.42 : 0.67); // cú quấn chạm cùng lúc với cú quật (khớp tiếng) rồi mới thu về chậm hơn
          if (before < HIT_AT && a.strike >= HIT_AT) { ring(a.hx, a.hy, false); }
          if (a.strike >= 1) a.strike = -1;
          else {
            const p = punch(a.strike), way = a.way; sure = ramp(0.6, 0.98, p);
            // roi: gốc bật trước, bụng tua vồng rồi duỗi thẳng vào điểm bấm
            reachTo(p, rx, ry, a.hx, a.hy, way * -(18 * (1 - p) + 5) * s, a.coil ? 11 * s : 0, way); quick = lerp(18, 62, ramp(0.05, 0.5, p)); pin *= 1 - p;
            if (!a.coil) { pin = Math.max(pin, sure); pinX = lerp(pinX, a.hx, sure); pinY = lerp(pinY, a.hy, sure); if (pin === sure) { pinX = a.hx; pinY = a.hy; } }
          }
        }
      }
      if (c.split > 0.01) { const t = ramp(0, 0.6, c.split); if (!a.lash) for (let k = 0; k < N1; k++) L[k] = L[k]! * (1 - 0.86 * t); wide *= 1 - ramp(0.5, 1, t); pin *= 1 - t; { const X = lerp(rx, c.hx, 0.8 * t) - rx, Y = lerp(ry, c.hy + 4 * s, 0.8 * t) - ry; rx += X; ry += Y; for (let k = 0; k < NODES; k++) { footX[k] = footX[k]! + X; footY[k] = footY[k]! + Y; } } }
      rigid *= (1 - a.hold) * (a.strike < 0 ? 1 : a.strike < HIT_AT ? 1 - (0.4 * ease(a.strike / HIT_AT) + 0.6 * a.strike / HIT_AT) : 1 - punch(a.strike)); // rời dáng êm nhưng vẫn chạm đúng lúc
      a.w = snap ? wide : toward(a.w, wide, 16, dt);
      follow(a, rx, ry, dt, s, quick, pin, pinX, pinY, a.up ? 1 - Math.max(a.hold, sure, melt) : (1 - pin) * 0.6, snap);
    }

    // --- giọt nhớt: văng ra rồi bị hút về; lúc rảnh lâu lâu nhỏ một giọt từ ngọn tua
    dripIn -= dt;
    if (dripIn <= 0) {
      const a = c.arms[(rand() * n) | 0]!;
      if (runK > 0.5) { dripIn = 0.11; splash(a.px[N1 - 2]!, a.py[N1 - 2]!, 1, 26 * s, s * 0.85); } else { dripIn = 1.8 + rand() * 2.8; if (act === "idle" && !calm && a.up) splash(a.px[N1]!, a.py[N1]!, 1, 8 * s, s * 0.95); }
    }
    for (const d of c.drops) {
      if (!d.on) continue;
      d.age += dt;
      const k = ramp(0.26, 0.8, d.age), dx = c.x - d.x, dy = c.y - d.y, dist = span(dx, dy) || 1, drag = Math.exp(-3.4 * dt);
      d.vx = d.vx * drag + (dx / dist) * 2200 * s * k * dt; d.vy = d.vy * drag + ((dy / dist) * 2200 * s * k + 320 * s * (1 - k)) * dt;
      d.x += d.vx * dt; d.y += d.vy * dt;
      if ((d.age > 0.3 && dist < c.r * 0.8) || d.age > 1.6) d.on = false;
    }
    for (const g of c.rings) if (g.on && (g.age += dt) > (g.big ? 0.6 : 0.34)) g.on = false;

    // --- nét mặt
    blinkIn -= dt; if (blinkIn <= 0) { blinkIn = 2.4 + rand() * 3.6; blinkAt = 0.17; } blinkAt = Math.max(0, blinkAt - dt);
    const tired = 1 - 0.4 * ramp(0.35, 0.05, f.energy), lid = act === "sleep" ? 0.02 : act === "rest" ? 0.45 : act === "wake" ? ramp(0.1, 0.45, f.at) : whim === "yawn" ? 1 - 0.75 * arch(wu) ** 0.6 : whim === "stalk" && wu < POUNCE_AT ? 0.72 : tired;
    c.open = toward(c.open, lid * (1 - 0.3 * c.crouch) * (blinkAt > 0 && act !== "roar" ? 1 - arch(blinkAt / 0.17) : 1), 36, dt);
    c.happy = toward(c.happy, act === "purr" ? 1 : whim === "nuzzle" ? arch(wu) ** 0.4 : 0, 12, dt);
    c.dizzy = toward(c.dizzy, act === "dizzy" && f.at > 0.7 && f.at < 3 ? 1 : 0, 14, dt);
    c.angry = toward(c.angry, Math.max(act === "roar" || act === "charge" || act === "grip" ? 1 : act === "run" ? 0.7 : 0, stalkK, f.wary, snapK), 12, dt);
    const yawn = act === "wake" ? arch((f.at - 0.2) / 1) * 0.7 : whim === "yawn" ? arch((wu - 0.08) / 0.8) ** 0.7 * 1.05 : whim === "stretch" ? 0.35 * flexK : 0;
    const pounce = whim === "stalk" && wu >= POUNCE_AT && wu < 0.86 ? 0.8 : 0, lick = whim === "sniff" ? arch(wu) ** 0.5 : 0;
    c.jaw = toward(c.jaw, Math.max(0.75 * c.say, act === "roar" ? roarK : 0, yawn, pounce, 0.52 * lick, 0.2 * Math.max(act === "grip" ? 1 : 0, chargeK), 0.16 * c.spike, 0.2 * runK, 0.2 * (1 - melt)), 22, dt);
    c.tongue = toward(c.tongue, Math.max(lick, act === "roar" ? 0.62 * roarK : 0, whim === "yawn" ? 0.5 * yawn : 0), 14, dt);
    c.tongueA = Math.atan2(f.gy - c.hy, f.gx - c.hx);
    c.glow = toward(c.glow, act === "sleep" ? 0 : act === "charge" ? 0.5 + 0.5 * f.charge : act === "roar" || act === "load" ? 1 : 0.4 + 0.1 * breath, 7, dt);
    ready = true;
  }
  /** dáng nền: thay hẳn dáng cũ */
  function fromArcBase(h0: number, curl: number, p: number, len: number, amp: number, om: number, waves: number, ph: number): void { H0 = h0; fromArc(1, h0, curl, p, len, amp, om, waves, ph); }

  /** Lò xo trên từng khớp: gốc cứng, ngọn mềm và trễ. pin kéo ngọn về đúng điểm bám, chỉ bù phần lệch nhỏ để tua không bị kéo giãn; drag: gió khi thân di chuyển uốn tua về sau. */
  function follow(a: Arm, rx: number, ry: number, dt: number, s: number, quick: number, pin: number, pinX: number, pinY: number, drag: number, snap: boolean): void {
    const { px, py, k: K1, vk, l } = a;
    if (!ready || snap) { a.h = H0; a.vh = 0; for (let k = 0; k < N1; k++) { K1[k] = K[k]!; vk[k] = 0; l[k] = L[k]!; } }
    const n = Math.max(1, Math.ceil(dt / 0.009)), h = dt / n, ahead = clamp(a.vh * 0.09, -1.2, 1.2), goal = a.h + ahead + wrap(H0 - a.h - ahead), lk = a.fly ? 1 : 1 - Math.exp(-(13 + quick) * dt); // chân thành dải lụa: dài ngắn theo đúng mức rút, không trễ, kẻo lúc đổi dạng vẫn còn thò ra
    // đang vung chiều nào thì đi tiếp chiều đó, không đảo giữa chừng khi đích ở ngay sau lưng
    // vung cả tua thì có giới hạn tốc độ, trừ lúc quật
    { const w = (a.lash ? 17 : 24) + quick, most = (a.lash ? 9 : 13) + Math.max(0, quick - 24) * 0.8; let x = a.h, v = a.vh; for (let i = 0; i < n; i++) { v = clamp(v + ((goal - x) * w * w - v * 1.7 * w) * h, -most, most); x += v * h; } a.h = x; a.vh = v; }
    let ang = a.h, x = rx, y = ry; px[0] = rx; py[0] = ry; let total = 0;
    for (let k = 0; k < N1; k++) {
      const u = k / (N1 - 1);
      if (k > 0) {
        const cs = Math.cos(ang), sn = Math.sin(ang), w = (a.lash ? lerp(19, 10, u) : lerp(24, 13, u)) + quick, bend = (cs * dragY - sn * dragX) * 0.17 * drag * (0.4 + 0.6 * u);
        const to = clamp(K[k]! + bend, -0.95, 0.95); let q = K1[k]!, v = vk[k]!;
        for (let i = 0; i < n; i++) { v += ((to - q) * w * w - v * 1.7 * w) * h; q += v * h; }
        K1[k] = q; vk[k] = v; ang += q;
      }
      l[k] = l[k]! + (L[k]! - l[k]!) * lk; total += l[k]!;
      x += Math.cos(ang) * l[k]!; y += Math.sin(ang) * l[k]!; px[k + 1] = x; py[k + 1] = y;
    }
    const over = (LONGEST * s) / Math.max(total, 1); if (over < 1) for (let k = 1; k < NODES; k++) { px[k] = rx + (px[k]! - rx) * over; py[k] = ry + (py[k]! - ry) * over; }
    if (pin > 0.001) { const ex = pinX - px[N1]!, ey = pinY - py[N1]!, e = span(ex, ey) || 1, m = (pin * 18 * s * Math.tanh(e / (18 * s))) / e, dx = ex * m, dy = ey * m; for (let k = 1; k < NODES; k++) { const q = ease(k / N1); px[k] = px[k]! + dx * q; py[k] = py[k]! + dy * q; } }
    if (rigid > 0.001) for (let k = 1; k < NODES; k++) { px[k] = lerp(px[k]!, footX[k]!, rigid); py[k] = lerp(py[k]!, footY[k]!, rigid); }
    // giữ dáng trọn vẹn thì chuỗi lò xo đi theo hình đang thấy, nên cú quật hay cú phóng bắt đầu đúng từ đó
    if (a.lash && rigid > 0.98) { let a0 = a.h; for (let k = 0; k < N1; k++) { const dx = px[k + 1]! - px[k]!, dy = py[k + 1]! - py[k]!, d = span(dx, dy), g = d > 0.01 ? Math.atan2(dy, dx) : a0; if (k === 0) { a.h = g; a.vh = 0; } else { K1[k] = wrap(g - a0); vk[k] = 0; } l[k] = d; a0 = g; } }
    // chốt cuối: không bao giờ vượt khỏi cửa sổ
    const R = REACH * s; for (let k = 1; k < NODES; k++) { const dx = px[k]! - c.x, dy = py[k]! - c.y, d = span(dx, dy); if (d > R) { px[k] = c.x + (dx / d) * R; py[k] = c.y + (dy / d) * R; } }
  }
  return c;
}

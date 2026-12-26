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
  /** hướng mặt mà tua này đang theo: trễ hơn đầu */
  sd: number;
  /** cú quật tới điểm bấm: 0..1, -1 = không */
  strike: number; hx: number; hy: number; late: number; coil: boolean;
  /** 0..1: đang vươn tới con trỏ, đang quấn quanh nó */
  reach: number; hold: number;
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
const ease = (u: number) => u * u * (3 - 2 * u);
const ramp = (a: number, b: number, v: number) => ease(clamp((v - a) / (b - a), 0, 1));
const toward = (v: number, to: number, rate: number, dt: number) => v + (to - v) * (1 - Math.exp(-rate * dt));
/** góc về khoảng -π..π */
const wrap = (a: number) => a - TAU * Math.round(a / TAU);
const arch = (u: number) => Math.sin(clamp(u, 0, 1) * PI);
/** phóng ra rất nhanh, giữ một nhịp, thu về mềm */
const punch = (u: number) => (u < 0.2 ? 1 - (1 - u / 0.2) ** 3 : u < 0.44 ? 1 : 1 - ease((u - 0.44) / 0.56));
/** lúc ngọn tua chạm điểm bấm */
const HIT_AT = 0.2;

export function createVenomPet(count: number, rand: () => number): VenomPet {
  const make = (m: number, j: number, lash: Lash | null, leg: Leg | null): Arm => {
    const up = !!lash, q = m > 1 ? j / (m - 1) - 0.5 : 0, span = (up ? [0, 0, 84, 122, 146, 158, 164] : [0, 0, 110, 128, 140])[m]! * RAD;
    return {
      up, lash, leg, base: up ? -PI / 2 + q * span : PI / 2 - q * span, len: lash ? lash.len : 46, thick: (lash ?? leg)!.thick, phase: (up ? 0 : 2) + j * 1.7,
      px: new Float32Array(NODES), py: new Float32Array(NODES), h: 0, vh: 0, k: new Float32Array(N1), vk: new Float32Array(N1), l: new Float32Array(N1),
      w: 1, sd: 1, strike: -1, hx: 0, hy: 0, late: 0, coil: false, way: 1, reach: 0, hold: 0,
    };
  };
  const build = (n: number): Arm[] => { const legs = n < 6 ? 2 : n < 8 ? 3 : 4, up = n - legs; return Array.from({ length: n }, (_, i) => (i < up ? make(up, i, LASHES[LANES[up]![i]!]!, null) : make(legs, i - up, null, LEGS[i - up]!))); };
  /** chân phụ: đứng thì chống đất như thường, chạy thì rụt vào thân */
  const spare = (arms: Arm[]): Arm[] => LEGS.slice(arms.filter((a) => a.leg).length).map((q, j) => make(2, j, null, q));
  // dáng đang muốn có của tua hiện xét: góc gốc, độ cong, chiều dài đốt; và đường điểm tạm
  let H0 = 0, REF = 0; const B5 = basis(N1), P: V3 = { x: 0, y: 0, z: 0 }, Q: V3 = { x: 0, y: 0, z: 0 }, K = new Float32Array(N1), L = new Float32Array(N1), tx = new Float32Array(NODES), ty = new Float32Array(NODES);
  let ready = false, last = "", blinkIn = 2, blinkAt = 0, dripIn = 1, turned = 1, bob = 0, bobV = 0, pvx = 0, pvy = 0, runK = 0, chargeK = 0, roarK = 0, whirl = 0, swayK = 0, sideV = 0, pullK = 0, gait = 0, walkK = 0, gx0 = 1, gy0 = 0, lean = 0, spinW = 0, lowK = 0;
  let lookX = 1, lookY = 0, seeX = 1, seeY = 0, seeVX = 0, seeVY = 0, holdIn = 0, stalkK = 0, flexK = 0, clenchK = 0, groomK = 0, lashed = false, limpK = 0, dragX = 0, dragY = 0, snapK = 0, droopK = 0, beat = 0;

  let hipX = 0, hipY = 0, hipVX = 0, hipVY = 0, hornVX = 0, hornVY = 0, askK = 0, lieK = 0;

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
  /** tua thuận hướng (dx, dy) nhất và có ngọn ở gần đó nhất còn rảnh, bỏ qua `skip` tua đầu; legs: độ ngại dùng chân */
  function nearest(dx: number, dy: number, skip: number, legs: number): Arm | null {
    const to = Math.atan2(dy, dx); let a0 = -9, best: Arm | null = null;
    for (let n = 0; n <= skip; n++) {
      let low = 99; best = null;
      for (const a of c.arms) { const d = 0.2 * Math.abs(wrap(a.base - to)) + 0.8 * Math.abs(wrap(a.h - to)) + (a.up ? 0 : legs) + Math.min(1.6, Math.hypot(a.px[N1]! - c.x - dx, a.py[N1]! - c.y - dy) / (60 * c.s)) - 0.4 * Math.max(a.hold, a.reach) + (a.strike >= 0 && a.strike < 0.5 ? 9 : 0); if (d > a0 && d < low) { low = d; best = a; } }
      a0 = low;
    }
    return best;
  }
  /** bấm trái: một tua quật; phải: tua kế bên; giữa: hai tua cùng quấn */
  function hit(b: SymbiButton, f: SymbiFrame, s: number): void {
    const dx = f.cx - c.x, dy = f.cy - c.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, (LONGEST * s) / d);
    const one = nearest(dx, dy, b === "right" ? 1 : 0, 0), two = b === "middle" ? nearest(dx, dy, 1, 0) : null;
    for (const a of [one, two]) if (a) { a.strike = 0; a.late = a === two ? 0.04 : 0; a.coil = b === "middle"; a.hx = c.x + dx * k; a.hy = c.y + dy * k; }
    bobV -= 46 * s; snapK = 1;
  }

  // --- các cách đặt dáng: mỗi cách trộn vào dáng đang có theo mức w
  /** xoay góc gốc tới h: luôn đi vòng qua phía tua mọc ra, không quẹt ngang qua thân */
  const swing = (h: number, w: number): void => { H0 += w >= 1 ? h - H0 : (wrap(h - REF) - wrap(H0 - REF)) * w; };
  /** từ đường điểm (tx, ty) */
  function fromPoints(w: number): void {
    let a0 = 0;
    for (let k = 0; k < N1; k++) {
      const dx = tx[k + 1]! - tx[k]!, dy = ty[k + 1]! - ty[k]!, l = Math.hypot(dx, dy), a = l > 0.01 ? Math.atan2(dy, dx) : a0;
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
  function reachTo(w: number, rx: number, ry: number, gx: number, gy: number, bow: number, rad: number, turn: number): void {
    const a0 = Math.atan2(ry - gy, rx - gx) + turn * 0.5, ex = gx + Math.cos(a0) * rad, ey = gy + Math.sin(a0) * rad, dx = ex - rx, dy = ey - ry, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
    const cut = rad > 0 ? 0.42 : 1;
    for (let i = 0; i < NODES; i++) {
      const u = i / N1;
      if (u <= cut) { const q = u / cut, b = Math.sin(q * PI) * bow; tx[i] = lerp(rx, ex, q) + nx * b; ty[i] = lerp(ry, ey, q) + ny * b; }
      else { const q = (u - cut) / (1 - cut), a = a0 + turn * q * TAU * 0.98, R = rad * (1 - 0.16 * q); tx[i] = gx + Math.cos(a) * R; ty[i] = gy + Math.sin(a) * R; }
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
  /** chân đang chống: đường điểm muốn có, đi thẳng theo nó chứ không qua góc khớp (xoay người thì góc lật mà điểm vẫn liền) */
  const footX = new Float32Array(NODES), footY = new Float32Array(NODES); let rigid = 0;
  /** Tua theo năm mốc góc ở G (hệ của thân). side -1..1: góc lệch khỏi phương thẳng đứng nhân với nó, nên quay đầu là duỗi ra rồi cuộn sang bên kia, không lật; không chui xuống dưới mặt đất. */
  function sweep(rx: number, ry: number, side: number, lat: number, len: number, amp: number, ph: number, floor: number): void {
    const mid = 1 - side * side, seg = (len * (1 - 0.3 * mid)) / N1; let x = rx, y = ry; tx[0] = x; ty[0] = y;
    for (let k = 0; k < N1; k++) {
      let an = 0; const u = k / N1, o = k * KNOTS;
      for (let m = 0; m < KNOTS; m++) an += B5[o + m]! * G[m]!;
      an = -PI / 2 + side * (PI / 2 - an) - lat * mid * (1 + 0.8 * u) + (amp + 0.16 * mid) * Math.sin(beat - u * 3.3 + ph) * (0.12 + 0.88 * u);
      x += Math.cos(an) * seg; y += Math.sin(an) * seg; if (y > floor) y = lerp(y, floor, 0.8);
      tx[k + 1] = x; ty[k + 1] = y;
    }
    H0 = Math.atan2(ty[1]! - ry, tx[1]! - rx); fromPoints(1);
  }

  function step(f: SymbiFrame, scale: number): void {
    c.frame = f;
    const dt = Math.min(f.dt, 0.05), full = scale * (1 - 0.42 * f.small), s = full * (0.12 + 0.88 * ease(f.life)), base = f.y + 30 * (full - s), act = f.act, calm = f.calm, v = Math.hypot(f.vx, f.vy), whim = f.whim, wu = f.wu;
    c.time += f.dt; c.s = s;
    const T = c.time, toX = f.cx - f.x, toY = f.cy - f.y, ld = Math.hypot(toX, toY) || 1;
    if (act !== last) {
      if (act === "dizzy") splash(f.x, f.y, 9, 230 * s, s);
      if (last === "charge") { ring(f.cx, f.cy, true); splash(f.cx, f.cy, 5, 150 * s, s); }
      if (act === "roar") bobV -= 90 * s;
      if (act === "wake") bobV -= 60 * s;
      last = act;
    }

    // --- mức độ của từng dáng, trộn mềm nên không giật khi đổi hành động hay khi bị cắt ngang
    runK = toward(runK, calm ? 0 : ramp(320, 580, v), 11, dt);
    c.melt = toward(c.melt, act === "sleep" ? 1 : act === "rest" ? 0.3 : 0, act === "wake" ? 3.4 : 2.4, dt);
    lowK = toward(lowK, whim === "stalk" ? (wu < POUNCE_AT ? ramp(0, 0.2, wu) : wu < 0.86 ? -0.25 : 0) : act === "rest" ? 0.4 : act === "charge" ? 0.3 * f.charge : 0.45 * ramp(0.35, 0.05, f.energy) * (1 - runK), whim === "stalk" ? 12 : 6, dt);
    c.twist = toward(c.twist, act === "scroll" ? 1 : 0, 9, dt);
    chargeK = toward(chargeK, act === "charge" ? 0.35 + 0.65 * f.charge : 0, 12, dt);
    roarK = toward(roarK, act === "roar" ? arch(f.at / 1.25) ** 0.5 : 0, 15, dt);
    whirl = toward(whirl, act === "dizzy" ? ramp(0, 0.2, f.at) * (1 - ramp(0.85, 1.15, f.at)) : 0, 12, dt);
    // choáng: quay tít, văng thành mấy cục, lăn vài nhịp rồi hút nhau về một khối
    c.split = toward(c.split, act === "dizzy" ? ramp(0.8, 1, f.at) * (1 - ramp(2.15, 2.75, f.at)) : 0, 13, dt);
    limpK = toward(limpK, act === "dizzy" ? ramp(1.1, 1.5, f.at) * (1 - ramp(2.8, 3.4, f.at)) : 0, 6, dt); droopK = toward(droopK, ramp(0.35, 0.05, f.energy) * (1 - runK), 3, dt);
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
    { const at = act === "idle" || act === "move" ? 1 : 0; c.alarm = toward(c.alarm, at * ramp(0.42, 0.62, f.wary), 7, dt); c.cross = toward(c.cross, at * ramp(0.42, 0.62, f.huff) * (1 - ramp(0.42, 0.62, f.wary)), 7, dt); c.ask = toward(c.ask, askK > 0.4 ? 1 : 0, 8, dt); c.snore = toward(c.snore, act === "sleep" && c.melt > 0.6 ? 1 : 0, 2.5, dt); }
    // gợn cơ: chải chuốt thì ba lượt liền, bình thường lâu lâu một lượt
    c.ripple = whim === "groom" ? ((wu * 3) % 1) * 1.5 - 0.2 : c.ripple > 1.3 || c.ripple < -0.2 ? (calm || rand() > dt * 0.22 ? -1 : -0.2) : c.ripple + dt * 1.1;
    c.orbit += dt * (act === "load" || c.halo > 0.05 ? 1 : 0) + (c.twist > 0.02 ? dt * clamp(f.spin, -2.6, 2.6) * 0.62 : 0);
    if (act === "dizzy") spinW = Math.max(spinW, ease(clamp(f.at / 1.5, 0, 1)) * TAU * 2);
    else if (spinW > 0) { const end = Math.ceil(spinW / TAU - 0.02) * TAU; spinW = Math.min(toward(spinW, end, 9, dt), spinW + 11 * dt); }
    if (spinW > 0 && Math.abs(wrap(spinW)) < 0.004 && act !== "dizzy") spinW = 0;

    // --- mắt để vào đâu: lúc rảnh nhìn quanh thì liếc từng nhịp như thú săn mồi, còn lại bám liền
    holdIn -= dt;
    const gx = f.gx - f.x, gy = f.gy - f.y + 10 * s;
    if (whim !== "gaze" || calm) { lookX = gx; lookY = gy; holdIn = 0; } else if (holdIn <= 0 && Math.hypot(gx - lookX, gy - lookY) > 9 * s) { const over = 1.08; lookX = lerp(lookX, gx, over) + (rand() - 0.5) * 26 * s; lookY = lerp(lookY, gy, over) + (rand() - 0.5) * 18 * s; holdIn = 0.2 + rand() * 0.3; }
    { const w = whim === "gaze" ? 34 : 19, e = Math.exp(-w * dt); let j = seeX - lookX, q = (seeVX + j * w) * dt; seeX = lookX + (j + q) * e; seeVX = (seeVX - q * w) * e; j = seeY - lookY; q = (seeVY + j * w) * dt; seeY = lookY + (j + q) * e; seeVY = (seeVY - q * w) * e; }
    const sd0 = Math.hypot(seeX, seeY) || 1, ex = seeX / Math.max(sd0, 30 * s), ey = seeY / Math.max(sd0, 30 * s);

    // --- thân: nhún theo gia tốc, thở, lùi ra sau khi kéo, xẹp xuống khi rình hay ngủ
    const ax = (f.vx - pvx) / Math.max(dt, 0.004), ay = (f.vy - pvy) / Math.max(dt, 0.004); pvx = f.vx; pvy = f.vy;
    dragX = toward(dragX, clamp(-f.vx / 420 - ax / 9000, -1, 1), 14, dt); dragY = toward(dragY, clamp(-f.vy / 420 - ay / 9000, -1, 1), 14, dt);
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n, push = clamp((Math.abs(ax) + Math.abs(ay)) * 0.007, 0, 220) * s; for (let i = 0; i < n; i++) { bobV += (-bob * 240 - bobV * 15 + push) * h; bob = clamp(bob + bobV * h, -9 * s, 8 * s); } }
    const slow = act === "sleep" || act === "rest", breath = Math.sin(T * (slow ? 1.5 : 2.3)), melt = c.melt, low = clamp(lowK, -0.3, 1), stand = 1 - melt;
    c.r = 20 * s * (1 + 0.01 * breath + 0.08 * roarK - 0.1 * runK - 0.06 * c.split);
    pullK = toward(pullK, act === "grip" ? 9 : act === "charge" ? 6 * f.charge : 0, 12, dt); const pull = pullK * s, quiver = act === "charge" ? Math.sin(T * 38) * 0.7 * s * f.charge : stalkK * Math.sin(T * 41) * 0.45 * s;
    if (v > 20) { gx0 = toward(gx0, f.vx / v, 10, dt); gy0 = toward(gy0, f.vy / v, 10, dt); lean += wrap(Math.atan2(f.vy, f.vx) - lean) * (1 - Math.exp(-(30 - 12 * runK) * dt)); } // xoay hướng kéo tua lúc còn chậm, tua không quét vòng dưới bụng
    const dirX0 = Math.cos(lean), dirY0 = Math.sin(lean);
    walkK = toward(walkK, act === "move" || act === "run" ? ramp(14, 70, v) * (1 - runK) : 0, 9, dt);
    const hz = 0.9 + Math.min(v, 330) / 165; gait = (gait + dt * hz) % 1;
    // kéo mình tới: mỗi nhịp bám là thân dồn lên rồi chùng xuống
    const heave = Math.sin(gait * TAU * 2) * walkK;
    c.ground = base + 30 * s; // lúc hiện ra thì mọc lên từ mặt đất
    c.squash = clamp(bob / (30 * s) + 0.06 * heave + 0.05 * breath * (slow ? 1.9 : 0.35) + 0.28 * Math.max(0, low) - 0.1 * flexK + 0.2 * clenchK - 0.16 * roarK * arch(f.at * 2.4) - 0.1 * c.twist, -0.28, 0.34);
    c.x = f.x - (toX / ld) * pull + quiver + swayK * Math.sin(T * 4.4) * 3.5 * s + limpK * Math.sin(T * 3.1) * 2.5 * s;
    c.y = base + (10 + bob + 9 * low - 5 * flexK - 10 * runK + 1.6 * heave + 9 * c.crouch * stand) * s + melt * 11 * s;

    // --- đầu: nhìn theo điểm để mắt, phóng nhanh thì lao theo hướng chạy
    const face = v > 120 ? f.vx : seeX; if (Math.abs(face) > 12 * s) turned = face > 0 ? 1 : -1;
    const aimSide = turned * lerp(0.42 + 0.58 * ramp(4 * s, 40 * s, Math.abs(seeX)), 1, Math.max(runK, walkK * 0.7));
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n; for (let i = 0; i < n; i++) { sideV += ((aimSide - c.side) * 210 - sideV * 24) * h; c.side += sideV * h; } }
    c.yaw = PI / 2 - (PI / 2 - (1.17 - 0.5 * runK - 0.1 * roarK)) * c.side + spinW;
    const rise = v > 160 ? Math.atan2(-f.vy, Math.abs(f.vx) + 90) : Math.atan2(-seeY, Math.abs(seeX) + 38 * s);
    c.pitch = toward(c.pitch, act === "sleep" ? -0.16 : clamp(0.24 + rise * (rise < 0 ? 0.6 : 0.75), -0.12, 0.62) * (1 - 0.6 * melt) + 0.22 * roarK + 0.14 * runK + 0.3 * flexK + 0.28 * c.halo - 0.12 * stalkK, whim === "gaze" ? 24 : 13, dt);
    c.roll = toward(c.roll, swayK * Math.sin(T * 4.4 - 0.5) * 0.2 + limpK * Math.sin(T * 3.1 - 0.6) * 0.24 + groomK * Math.sin(wu * TAU * 2) * 0.16 * c.side + (whim === "nuzzle" ? 0.22 * arch(wu) * c.side : 0) + 0.1 * walkK * c.side, 11, dt);
    c.stretch = toward(c.stretch, runK + 0.3 * roarK, 12, dt);
    const down = Math.max(melt, 0.75 * c.crouch), neck = lerp(lerp(8.5 - 4 * Math.max(0, low) + 6 * flexK + 3 * roarK - 3 * clenchK + 5 * c.halo, 3, down), 23, c.twist) * (1 - runK) + 5.5 * runK, ahead = lerp(17 + 4 * roarK + 4 * Math.max(0, stalkK), 11, Math.max(clenchK, down * 0.6)) * (1 - c.twist) * (1 - 0.35 * c.split);
    c.hx = c.x + ((c.side * ahead + ex * 3.5) * (1 - runK) + dirX0 * 13 * runK + snapK * (toX / ld) * 4) * s;
    c.hy = c.y - neck * s + (dirY0 * 12 * runK + ey * 3 * stand * (1 - runK) + 0.8 * breath * stand) * s;
    // khối mềm: mông và lọn tóc treo bằng lò xo, thân hãm hay phóng thì chúng trôi quá đà rồi mới về
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n, k = calm ? 0.25 : 1, gx = clamp(-ax * 0.5, -900, 900) * k * s, gy = clamp(-ay * 0.5, -900, 900) * k * s;
      for (let i = 0; i < n; i++) {
        hipVX += (-hipX * 190 - hipVX * 9 + gx) * h; hipVY += (-(hipY - bob * 0.7) * 190 - hipVY * 9 + gy) * h; hipX = clamp(hipX + hipVX * h, -6 * s, 6 * s); hipY = clamp(hipY + hipVY * h, -7 * s, 7 * s);
        hornVX += (-(c.hornX - dragX * 5 * s) * 260 - hornVX * 10 + gx) * h; hornVY += (-(c.hornY - dragY * 4 * s) * 260 - hornVY * 10 + gy) * h; c.hornX = clamp(c.hornX + hornVX * h, -8 * s, 8 * s); c.hornY = clamp(c.hornY + hornVY * h, -7 * s, 7 * s);
      }
    }
    c.bx = c.x - c.side * (17 + 5 * down) * s * (1 - runK) + hipX; c.by = c.y + (-3.5 + 3 * down - 1.2 * Math.sin(T * 2.3 - 0.9) * (slow ? 1 : 0.5)) * s + hipY;
    // ba cục nhỏ văng ra sau lưng, nảy trên đất rồi bị hút về
    { const k = c.split; for (let i = 0; i < 3; i++) { const b = c.bits[i]!, t = Math.max(0, f.at - 0.8), r = [9.5, 7, 7.8][i]! * s, far = [-23, -43, 43][i]!, hop = Math.abs(Math.sin(t * (4.2 + i * 0.7) + i)) * [13, 24, 17][i]! * Math.exp(-t * 0.7); b.r = r * ramp(0, 0.35, k); b.x = lerp(lerp(c.bx, c.x, i / 2), f.x + c.side * far * s, k); b.y = lerp(c.y, c.ground - r - hop * s, k); } }

    for (const b of f.hits) hit(b, f, s);
    if (whim === "stalk" && wu >= POUNCE_AT) { if (!lashed) { lashed = true; hit("middle", f, s); for (const a of c.arms) a.coil = false; } } else lashed = false;

    // --- tua
    const back = Math.atan2(-dirY0, -dirX0), n = c.arms.length;
    const lead = nearest(toX, toY, 0, 0.9), aide = nearest(toX, toY, 1, 0.9), thin = Math.min(1.35, (8 / n) ** 0.4);
    // thu xếp dây cho con trỏ: nằm trong tầm vươn
    const inReach = Math.min(1, ((LONGEST - 4) * s) / ld), px1 = f.x + toX * inReach, py1 = f.y + toY * inReach;
    const toA = Math.atan2(toY, toX);
    for (let i = 0; i < c.limbs.length; i++) {
      const a = c.limbs[i]!, ph = a.phase, cs = Math.cos(a.base), out = cs >= 0 ? 1 : -1, born = act === "wake" && a.up ? ramp(0.02 + i * 0.03, 0.5 + i * 0.04, f.at) : 1;
      REF = a.up ? a.base : PI / 2; a.sd = toward(a.sd, c.side, a.lash ? 6 - 1.6 * clamp(-a.lash.f / 17, 0, 1) : 18, dt); // đầu quay trước, tua vung theo sau
      const alive = calm ? 0.3 : 1, sd = a.sd;
      rigid = 0; let rx: number, ry: number, pin = 0, pinX = a.px[N1]!, pinY = a.py[N1]!, quick = 0, wide = 1;

      if (a.lash) {
        const q = a.lash, up1 = Math.min(1, Math.max(c.spike, 0.5 * chargeK, 0.75 * roarK, 0.9 * flexK, 0.8 * c.halo)), lie = lieK * (q.f === -7 ? 1 - 0.14 * melt : 1);
        for (let m = 0; m < KNOTS; m++) G[m] = lerp(lerp(lerp(q.calm[m]!, q.bristle[m]!, up1), q.ask[m]!, askK * (1 - up1)), q.lie[m]!, lie);
        // cuộn vào duỗi ra thật chậm, mỗi tua một nhịp; chải chuốt thì vặn mình; thân thiết thì đung đưa
        G[0] = G[0]! + (0.07 * Math.sin(T * 0.9 + ph) + 0.12 * swayK * Math.sin(T * 4.4 - 0.9)) * alive; G[2] = G[2]! + 0.12 * Math.sin(T * 0.83 + ph * 1.3) * alive; G[4] = G[4]! + (0.38 * Math.sin(T * 0.71 + ph) - 0.5 * clenchK) * alive * (1 - 0.6 * up1);
        if (groomK > 0.01) for (let m = 1; m < KNOTS; m++) G[m] = G[m]! + groomK * 0.22 * m * Math.sin(wu * TAU * 2 - ph - m * 0.5);
        const hip = clamp(-q.f / 17, 0, 1), face = q.f > 10 ? 0.7 * (1 - runK) : 0; place(q.f, q.u, q.z, c.side, P);
        rx = c.x + P.x * s + hipX * hip + (c.hx - c.x - c.side * 17 * s) * face; ry = c.y + P.y * s + hipY * hip + (c.hy - c.y + 8.5 * s) * face;
        // gần chính diện vẫn cuộn gần đủ: bẹt lại thì mất dáng móc
        sweep(rx, ry, clamp((1.08 * sd) / Math.sqrt(sd * sd + 0.16), -1, 1), q.z * 0.06, Math.min(LONGEST, a.len * (1 + 0.1 * roarK + 0.16 * flexK - 0.24 * clenchK + 0.08 * c.spike - 0.1 * lie - 0.12 * c.twist)) * s, (0.13 + 0.12 * swayK + 0.2 * roarK + 0.05 * flexK) * alive, ph, c.ground - 2.5 * s);
        wide = 1 - 0.12 * lie;
      } else {
        const q = a.leg!, hip = q.f < 0 ? clamp(-q.f / 15, 0, 1) : 0; place(q.f, q.u, q.z, sd, P); rx = c.x + P.x * s + hipX * hip; ry = c.y + P.y * s + hipY * hip;
        // chân: chống đất; đi thì lần lượt nhấc lên, quăng tới trước, bám rồi co kéo thân theo
        const p = (gait + q.beat) % 1, hold = 0.56, A = Math.min(q.far ? 11 : 13, (v * hold) / hz / 2 / s) * walkK, z = clamp((p - hold) / (1 - hold), 0, 1), m0 = (-2 * (1 - hold)) / hold, fore = p < hold ? 1 - (2 * p) / hold : (2 * z * z * z - 3 * z * z + 1) * -1 + (z * z * z - 2 * z * z + z) * m0 + (3 * z * z - 2 * z * z * z) + (z * z * z - z * z) * m0, lift = Math.sin(z * PI) ** 2 * 9 * walkK + 5 * (1 - sd * sd) ** 2;
        const wideBy = 1 + 0.14 * melt + 0.16 * c.crouch + 0.1 * Math.max(0, low) + 0.16 * flexK - 0.2 * clenchK - 0.18 * walkK; place(q.foot * wideBy, 0, q.z * 1.5, sd, Q);
        const fx1 = f.x + (Q.x + gx0 * fore * A) * s, fy1 = c.ground + (q.deep + gy0 * fore * A * 0.6 - lift) * s; place(q.kf, q.ku, q.z * 1.3, sd, Q);
        const flat = Math.max(melt, 0.7 * c.crouch), kx = lerp(c.x + Q.x * s + hipX * hip, fx1, 0.3 * walkK) + gx0 * fore * A * 0.3 * s, ky = Math.min(lerp(c.y + (Q.y - lift * 0.7 - 4 * flexK) * s + hipY * hip, c.ground - 5 * s, flat * 0.8), c.ground - 4 * s), way = sd * Math.sign(q.foot) || 1;
        standOn(1, rx, ry, kx, ky, fx1, fy1, way * Math.abs(q.toe) * (1 + 0.06 * Math.sin(T * 1.2 + ph) * alive) * s);
        const free = (1 - runK) * (1 - whirl) * Math.max(0, 1 - 2 * c.twist) * born; pin = 0.85 * free; quick = 8 + 16 * walkK;
        pinX = tx[N1]!; pinY = ty[N1]!; rigid = free; footX.set(tx); footY.set(ty);
      }

      // phóng đi: mọi tua thành dải lụa kéo sau, xếp lớp theo đúng thứ tự bề ngang
      if (runK > 0.01) {
        const o = Math.sin(a.base - back) * 0.86 + 0.14 * Math.cos(a.base * 2 + 1), tuck = runK * 0.9, deep = 2 + 9 * (1 - Math.abs(o)); rx = lerp(rx, c.x + (Math.cos(back) * deep + Math.cos(back + PI / 2) * o * 7) * s, tuck); ry = lerp(ry, c.y + (Math.sin(back) * deep + Math.sin(back + PI / 2) * o * 7) * s, tuck);
        fromArc(runK, back + o * 0.8, -o * 1.05, 0.85, (98 - 40 * o * o - (i % 2) * 16) * s, 0.36 * alive, 12.5, 4.4, o * 1.3); quick = Math.max(quick, 6 * runK); wide = lerp(wide, ((i < n ? 7 : 5) * (1.05 - 0.2 * (i % 2)) * thin) / a.thick, runK);
      }
      // chân đổi giữa đứng và bay thì rụt lại rồi mới duỗi, không vung dài ngang người
      if (!a.up && runK > 0.02 && runK < 0.98) { const t = 1 - 0.5 * arch(runK); for (let k = 0; k < N1; k++) L[k] = L[k]! * t; }
      // choáng: quay tít như chong chóng, tua văng ra và bị kéo lại sau
      if (whirl > 0.01) {
        const q = (i < n - 0 ? a.base : 0) + spinW; rx = lerp(rx, c.x + Math.cos(q) * 9 * s, whirl); ry = lerp(ry, c.y - 6 * s + Math.sin(q) * 8 * s, whirl);
        fromArc(whirl, q + 0.35, -1.7, 1, 60 * s, 0, 0, 0, 0); quick = Math.max(quick, 20 * whirl);
      }
      // cuộn chuột: tua chân rút vào trụ xoắn (vẽ riêng), tua gáy thu ngắn, bị quán tính vòng xoay kéo lệch
      if (c.twist > 0.01) {
        const t = c.twist;
        if (a.up) { K[2] = K[2]! + t * clamp(f.spin, -2, 2) * 0.05; for (let k = 0; k < N1; k++) L[k] = L[k]! * (1 - 0.34 * t); }
        else { rx = lerp(rx, c.x + (rx - c.x) * 0.6, t); ry = lerp(ry, c.y + 6 * s, t); for (let k = 0; k < N1; k++) L[k] = L[k]! * (1 - 0.94 * ease(t)); wide *= 1 - 0.9 * ease(t) ** 2; pin *= 1 - t; }
      }

      // với tới con trỏ khi đi, quấn lấy nó khi kéo, khi giữ, khi âu yếm
      const first = a === lead, second = a === aide, cuddle = whim === "nuzzle" && first ? arch(wu) ** 0.5 : 0;
      if (a.hold < 0.12 && !(a.strike > 0)) { let turn = 0; for (let k = 6; k < N1; k++) turn += a.k[k]!; a.way = turn >= 0 ? 1 : -1; } // quấn theo chiều ngọn đang cuộn sẵn
      a.hold = toward(a.hold, (act === "grip" || act === "charge") && (first || second) ? 1 : cuddle, act === "grip" ? 18 : act === "charge" ? 12 : 6, dt);
      const tow = act === "move" && a.up && (first || second) ? ramp(20, 100, v) * (1 - runK) * Math.max(0, Math.sin(gait * PI * 2 + (first ? 0 : PI))) ** 0.5 : 0;
      a.reach = toward(a.reach, tow * 0.9, 6, dt);
      if (a.reach > 0.01) { const o = (Math.sin(a.base - toA) >= 0 ? 1 : -1) * (first ? 9 : 24) * s; reachTo(a.reach, rx, ry, lerp(rx, px1, 0.86) - Math.sin(toA) * o, lerp(ry, py1, 0.86) + Math.cos(toA) * o, -9 * s * sd, 0, 1); quick = Math.max(quick, 12 * a.reach); pin *= 1 - a.reach; }
      if (a.hold > 0.01) {
        const rad = whim === "nuzzle" ? 11 : act === "charge" ? 14 - 6 * f.charge : first ? 8.5 : 10.5, way = a.way;
        reachTo(a.hold, rx, ry, px1, py1, way * -7 * s, rad * s, way); quick = Math.max(quick, (whim === "nuzzle" ? 4 : 22) * a.hold); pin = lerp(pin, 0.9, a.hold); pinX = lerp(pinX, tx[N1]!, a.hold); pinY = lerp(pinY, ty[N1]!, a.hold); wide *= 1 - 0.35 * a.hold * (whim === "nuzzle" ? 1 : 0.3);
      }
      let sure = 0;
      if (a.strike >= 0) {
        if (a.late > 0) a.late -= dt;
        else {
          const before = a.strike; a.strike += dt / (!a.coil ? 0.42 : a.strike < HIT_AT ? 0.42 : 0.67); // cú quấn chạm cùng lúc với cú quật (khớp tiếng) rồi mới thu về chậm hơn
          if (before < HIT_AT && a.strike >= HIT_AT) { ring(a.hx, a.hy, false); splash(a.hx, a.hy, 3, 100 * s, s * 0.7); }
          if (a.strike >= 1) a.strike = -1;
          else {
            const p = punch(a.strike), way = a.way; sure = ramp(0.6, 0.98, p);
            // roi: gốc bật trước, bụng tua vồng rồi duỗi thẳng vào điểm bấm
            reachTo(p, rx, ry, a.hx, a.hy, way * -(18 * (1 - p) + 5) * s, a.coil ? 11 * s : 0, way); quick = lerp(18, 62, ramp(0.05, 0.5, p)); pin *= 1 - p;
            if (!a.coil) { pin = Math.max(pin, sure); pinX = lerp(pinX, a.hx, sure); pinY = lerp(pinY, a.hy, sure); if (pin === sure) { pinX = a.hx; pinY = a.hy; } }
          }
        }
      }
      if (born < 1) for (let k = 0; k < N1; k++) L[k] = L[k]! * (0.3 + 0.7 * born);
      if (c.split > 0.01) { const t = c.split; for (let k = 0; k < N1; k++) L[k] = L[k]! * (1 - 0.86 * t); wide *= 1 - ramp(0.2, 0.9, t); pin *= 1 - t; rx = lerp(rx, c.hx, 0.8 * t); ry = lerp(ry, c.hy + 4 * s, 0.8 * t); }
      rigid *= (1 - a.hold) * (1 - a.reach) * (a.strike >= 0 ? 1 - punch(a.strike) : 1);
      a.w = toward(a.w, wide * (0.55 + 0.45 * born), 16, dt);
      follow(a, rx, ry, dt, s, quick, pin, pinX, pinY, a.up ? 1 - Math.max(a.hold, a.reach, sure, melt) : (1 - pin) * 0.6);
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
      const k = ramp(0.26, 0.8, d.age), dx = c.x - d.x, dy = c.y - d.y, dist = Math.hypot(dx, dy) || 1, drag = Math.exp(-3.4 * dt);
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
    c.dizzy = toward(c.dizzy, act === "dizzy" && f.at > 1.3 && f.at < 3 ? 1 : 0, 14, dt);
    c.angry = toward(c.angry, Math.max(act === "roar" || act === "charge" || act === "grip" ? 1 : act === "run" ? 0.7 : 0, stalkK, f.wary, snapK), 12, dt);
    const yawn = act === "wake" ? arch((f.at - 0.2) / 1) * 0.7 : whim === "yawn" ? arch((wu - 0.08) / 0.8) ** 0.7 * 1.05 : whim === "stretch" ? 0.35 * flexK : 0;
    const pounce = whim === "stalk" && wu >= POUNCE_AT && wu < 0.86 ? 0.8 : 0, lick = whim === "sniff" ? arch(wu) ** 0.5 : 0;
    c.jaw = toward(c.jaw, Math.max(0.75 * c.say, act === "roar" ? roarK : 0, yawn, pounce, 0.3 * lick, 0.2 * Math.max(act === "grip" ? 1 : 0, chargeK), 0.16 * c.spike, 0.2 * runK, 0.2 * (1 - melt)), 22, dt);
    c.tongue = toward(c.tongue, Math.max(lick, act === "roar" ? 0.62 * roarK : 0, whim === "yawn" ? 0.5 * yawn : 0), 14, dt);
    c.tongueA = Math.atan2(f.gy - c.hy, f.gx - c.hx);
    c.glow = toward(c.glow, act === "sleep" ? 0 : act === "charge" ? 0.5 + 0.5 * f.charge : act === "roar" || act === "load" ? 1 : 0.4 + 0.1 * breath, 7, dt);
    ready = true;
  }
  /** dáng nền: thay hẳn dáng cũ */
  function fromArcBase(h0: number, curl: number, p: number, len: number, amp: number, om: number, waves: number, ph: number): void { H0 = h0; fromArc(1, h0, curl, p, len, amp, om, waves, ph); }

  /** Lò xo trên từng khớp: gốc cứng, ngọn mềm và trễ. pin kéo ngọn về đúng điểm bám, chỉ bù phần lệch nhỏ để tua không bị kéo giãn; drag: gió khi thân di chuyển uốn tua về sau. */
  function follow(a: Arm, rx: number, ry: number, dt: number, s: number, quick: number, pin: number, pinX: number, pinY: number, drag: number): void {
    const { px, py, k: K1, vk, l } = a;
    if (!ready) { a.h = H0; a.vh = 0; for (let k = 0; k < N1; k++) { K1[k] = K[k]!; vk[k] = 0; l[k] = L[k]!; } }
    const n = Math.max(1, Math.ceil(dt / 0.009)), h = dt / n, ahead = clamp(a.vh * 0.09, -1.2, 1.2), goal = a.h + ahead + wrap(H0 - a.h - ahead), lk = 1 - Math.exp(-(13 + quick) * dt);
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
    if (pin > 0.001) { const ex = pinX - px[N1]!, ey = pinY - py[N1]!, e = Math.hypot(ex, ey) || 1, m = (pin * 18 * s * Math.tanh(e / (18 * s))) / e, dx = ex * m, dy = ey * m; for (let k = 1; k < NODES; k++) { const q = ease(k / N1); px[k] = px[k]! + dx * q; py[k] = py[k]! + dy * q; } }
    if (rigid > 0.001) for (let k = 1; k < NODES; k++) { px[k] = lerp(px[k]!, footX[k]!, rigid); py[k] = lerp(py[k]!, footY[k]!, rigid); }
    // chốt cuối: không bao giờ vượt khỏi cửa sổ
    const R = REACH * s; for (let k = 1; k < NODES; k++) { const dx = px[k]! - c.x, dy = py[k]! - c.y, d = Math.hypot(dx, dy); if (d > R) { px[k] = c.x + (dx / d) * R; py[k] = c.y + (dy / d) * R; } }
  }
  return c;
}

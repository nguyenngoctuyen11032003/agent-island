// Cơ thể Venom: một khối nhớt có đầu to, quạt tua sau gáy và các tua chân bám đất. Mỗi tua là chuỗi đốt giữ nguyên chiều dài, trạng thái là
// góc gốc và độ cong từng đốt: đổi dáng là cuộn hay duỗi cơ, nên không gãy, không rời thân; gốc đi trước, ngọn theo sau.
// Thuần: ngẫu nhiên nhận từ ngoài, step() không cấp phát.
import { createVenom, type VenomSim, type VenomStep } from "../venom-sim";
import { POUNCE_AT, type SymbiButton, type SymbiFrame } from "./types";

export const NODES = 16;
/** mặt đất nhìn chếch: trục dọc bị ép lại */
export const TILT = 0.55;
/** tua không vươn quá xa thân (px, cỡ 100%) */
export const REACH = 124;
const TAU = Math.PI * 2, PI = Math.PI, N1 = NODES - 1, RAD = PI / 180;
/** đường dài nhất của một tua: cộng chỗ mọc vẫn không quá REACH */
const LONGEST = 106;
/** giữ kéo bao lâu (giây) thì tua hạng `rank` nhào vào quấn: hai tua đầu ngay lập tức, các tua sau lần lượt */
export const clingAt = (rank: number): number => (rank < 2 ? 0 : 0.45 + (rank - 2) * 0.4);

export interface Arm {
  /** tua gáy (xoè sau đầu) hay tua chân (bám đất) */
  readonly up: boolean;
  /** chiều quấn quanh con trỏ, chốt lúc bắt đầu vươn tới */
  way: number;
  /** góc mọc trên màn hình; hai bên đối xứng nên khi quay mặt không tua nào phải chui qua tua khác */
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
  /** 0..1: đang vươn tới con trỏ, đang quấn quanh nó, đang ngủ buông mình */
  reach: number; hold: number; lazy: number;
  /** hai chân ngoài cùng luôn chống đất; hạng vào cuộc khi bị giữ lâu (99 = không); lần quật gần nhất */
  readonly prop: boolean; rank: number; used: number;
}
export interface Drop { on: boolean; x: number; y: number; vx: number; vy: number; r: number; age: number }
export interface Ring { on: boolean; x: number; y: number; age: number; big: boolean; dir?: number }
export interface V3 { x: number; y: number; z: number }

export interface VenomPet {
  readonly arms: Arm[]; readonly drops: Drop[]; readonly rings: Ring[];
  /** tâm thân, tâm đầu, bán kính đầu, cỡ chung */
  x: number; y: number; hx: number; hy: number; r: number; s: number;
  /** hướng đầu: 0 = phải, π/2 = nhìn thẳng ra, π = trái; ngẩng; nghiêng */
  yaw: number; pitch: number; roll: number;
  /** 1 = quay phải, -1 = quay trái (đi qua 0 khi đang xoay người) */
  side: number;
  jaw: number; open: number; happy: number; dizzy: number; angry: number; glow: number; stretch: number; time: number; ground: number;
  /** 0..1: chảy thành vũng; xoắn lò xo; vòng chờ; co (+) hay giãn (-) dọc; gợn chạy từ gốc ra ngọn; dựng gai */
  melt: number; twist: number; halo: number; squash: number; ripple: number; spike: number;
  orbit: number; tongue: number; tongueA: number;
  /** 0..1: độ mở miệng theo tiếng đang kêu */ say: number;
  /** giây đã giữ kéo liền một mạch; thả ra thì tụt nhanh về 0 */ cling: number;
  /** chùm sợi nhỏ, chính là bộ mô phỏng của đảo thu nhỏ; toạ độ là px màn hình chia cho cỡ `s` */
  readonly goo: VenomSim;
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
const punch = (u: number) => (u < HIT_AT ? 1 - (1 - u / HIT_AT) ** 3 : u < 0.44 ? 1 : 1 - ease((u - 0.44) / 0.56));
/** lúc ngọn tua chạm điểm bấm */
const HIT_AT = 0.16;

export function createVenomPet(count: number, rand: () => number): VenomPet {
  const build = (n: number): Arm[] => {
    const lower = n < 6 ? 2 + (n % 2) : n < 7 ? 3 : n < 10 ? 4 : 5, upper = n - lower;
    return Array.from({ length: n }, (_, i) => {
      const up = i < upper, m = up ? upper : lower, j = up ? i : i - upper, q = m > 1 ? j / (m - 1) - 0.5 : 0, span = (up ? [0, 0, 84, 122, 146, 158] : [0, 0, 110, 128, 140, 146])[m]! * RAD, odd = Math.sin(j * 2.4 + 0.7);
      return {
        up, base: up ? -PI / 2 + q * span : PI / 2 - q * span, len: up ? 62 + odd * 5 - Math.abs(q) * 6 : 46, thick: up ? 7.2 - Math.abs(q) * 1.6 + odd * 0.5 : 6.4 - Math.abs(Math.abs(q) - 0.5) * 1.6, phase: (up ? 0 : 2) + j * 0.75,
        px: new Float32Array(NODES), py: new Float32Array(NODES), h: 0, vh: 0, k: new Float32Array(N1), vk: new Float32Array(N1), l: new Float32Array(N1),
        w: 1, sd: 1, strike: -1, hx: 0, hy: 0, late: 0, coil: false, way: 1, reach: 0, hold: 0, lazy: 0, prop: !up && (j === 0 || j === m - 1), rank: 99, used: -99,
      };
    });
  };
  // dáng đang muốn có của tua hiện xét: góc gốc, độ cong, chiều dài đốt; và đường điểm tạm
  let H0 = 0, REF = 0; const K = new Float32Array(N1), L = new Float32Array(N1), tx = new Float32Array(NODES), ty = new Float32Array(NODES);
  let ready = false, last = "", blinkIn = 2, blinkAt = 0, dripIn = 1, turned = 1, bob = 0, bobV = 0, pvx = 0, pvy = 0, runK = 0, chargeK = 0, roarK = 0, whirl = 0, swayK = 0, sideV = 0, pullK = 0, gait = 0, walkK = 0, gx0 = 1, gy0 = 0, lean = 0, spinW = 0, lowK = 0;
  let faceA = PI / 2, stillFor = 9;
  let probeIn = 2, probeT = -1, probeAt = 0, sproutIn = 0.3;
  // thân Umbra với bộ mô phỏng sợi là một hình tròn bán kính 20; mọi đối tượng dùng lại mỗi khung
  const hide = { x: 0, y: 0, w: 46, h: 46, r: 23 }, point = { x: 0, y: 0 }, room = { x: 0, y: 0, w: 236, h: 236 }, goo: VenomStep = { dt: 0, t: 0, body: hide, cursor: null, live: true, room, grab: false, most: 0 };
  let lookX = 1, lookY = 0, seeX = 1, seeY = 0, seeVX = 0, seeVY = 0, holdIn = 0, slowX = 1, slowY = 0, stalkK = 0, flexK = 0, clenchK = 0, groomK = 0, lashed = false, limpK = 0, dragX = 0, dragY = 0, snapK = 0, droopK = 0, beat = 0;

  const c: VenomPet = {
    arms: build(count),
    drops: Array.from({ length: 18 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 0, age: 0 })),
    rings: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, age: 0, big: false })),
    x: 0, y: 0, hx: 0, hy: 0, r: 17, s: 1, yaw: 1, pitch: 0, roll: 0, side: 1, jaw: 0, open: 1, happy: 0, dizzy: 0, angry: 0, glow: 0.5, stretch: 0, time: 0, ground: 0,
    melt: 0, twist: 0, halo: 0, squash: 0, ripple: -1, spike: 0, orbit: 0, tongue: 0, tongueA: 0, say: 0, cling: 0, frame: null, goo: createVenom(rand),
    count(n) { if (n !== c.arms.length) { c.arms.splice(0, c.arms.length, ...build(n)); ready = false; c.cling = 0; } },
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
  /** xếp hạng ai nhào vào trước khi bắt đầu giữ: hai tua thuận tay nhất, rồi tới các tua gáy, rồi chân trong */
  function enlist(dx: number, dy: number): void {
    const to = Math.atan2(dy, dx); for (const a of c.arms) a.rank = 99;
    const one = nearest(dx, dy, 0), two = nearest(dx, dy, 1); if (one) one.rank = 0; if (two && two !== one) two.rank = 1;
    for (let r = 2; r < c.arms.length; r++) {
      let best: Arm | null = null, low = 99;
      for (const a of c.arms) { if (a.rank < 99 || a.prop) continue; const d = Math.abs(wrap(a.base - to)) + (a.up ? 0 : 1.2); if (d < low) { low = d; best = a; } }
      if (!best) break;
      best.rank = r;
    }
  }
  /** tua thuận hướng (dx, dy) nhất còn rảnh, bỏ qua `skip` tua đầu; `turns`: né tua vừa quật để các tua thay phiên nhau */
  function nearest(dx: number, dy: number, skip: number, turns = false): Arm | null {
    const to = Math.atan2(dy, dx); let a0 = -9, best: Arm | null = null;
    for (let n = 0; n <= skip; n++) {
      let low = 99; best = null;
      for (const a of c.arms) { const d = 0.6 * Math.abs(wrap(a.base - to)) + 0.4 * Math.abs(wrap(a.h - to)) + (a.up ? 0 : 0.32) - 0.4 * Math.max(a.hold, a.reach) + (a.strike >= 0 && a.strike < 0.5 ? 9 : 0) + (turns ? 0.75 * Math.max(0, 1 - (c.time - a.used) / 2.5) : 0); if (d > a0 && d < low) { low = d; best = a; } }
      a0 = low;
    }
    return best;
  }
  /** bấm trái: một tua quật; phải: tua kế bên; giữa: hai tua cùng quấn */
  function hit(b: SymbiButton, f: SymbiFrame, s: number): void {
    const dx = f.cx - c.x, dy = f.cy - c.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, (LONGEST * s) / d);
    const one = nearest(dx, dy, b === "right" ? 1 : 0, true), two = b === "middle" ? nearest(dx, dy, 1, true) : null;
    for (const a of [one, two]) if (a) { a.used = c.time; a.strike = 0; a.late = a === two ? 0.04 : 0; a.coil = b === "middle"; a.hx = c.x + dx * k; a.hy = c.y + dy * k; }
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
  /** tua chân: rời thân gần như nằm ngang, vồng xuống bám đất, ngọn hếch ra ngoài */
  function standOn(w: number, rx: number, ry: number, fx: number, fy: number, out: number, tip: number, lift: number): void {
    const mx = lerp(rx, fx, 0.66), my = lerp(ry, fy, 0.16) - lift, cut = 0.74;
    for (let k = 0; k < NODES; k++) {
      const u = k / N1, q = Math.min(1, u / cut), v = 1 - q, e = Math.max(0, (u - cut) / (1 - cut));
      tx[k] = v * v * rx + 2 * v * q * mx + q * q * fx + out * tip * e; ty[k] = v * v * ry + 2 * v * q * my + q * q * fy + tip * (0.14 * Math.sin(e * PI) - 0.42 * e * e);
    }
    fromPoints(w);
  }

  function step(f: SymbiFrame, scale: number): void {
    c.frame = f;
    const dt = Math.min(f.dt, 0.05), s = scale, base = f.y, act = f.act, calm = f.calm, v = Math.hypot(f.vx, f.vy), whim = f.whim, wu = f.wu;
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
    c.melt = toward(c.melt, act === "sleep" ? 1 : act === "rest" ? 0.3 : 0, act === "wake" ? 5 : 2.4, dt);
    lowK = toward(lowK, whim === "stalk" ? (wu < POUNCE_AT ? ramp(0, 0.2, wu) : wu < 0.86 ? -0.25 : 0) : act === "rest" ? 0.4 : act === "charge" ? 0.3 * f.charge : 0.45 * ramp(0.35, 0.05, f.energy) * (1 - runK), whim === "stalk" ? 12 : 6, dt);
    c.twist = toward(c.twist, act === "scroll" ? 1 : 0, 9, dt);
    chargeK = toward(chargeK, act === "charge" ? 0.35 + 0.65 * f.charge : 0, 12, dt);
    roarK = toward(roarK, act === "roar" ? arch(f.at / 1.25) ** 0.5 : 0, 15, dt);
    whirl = toward(whirl, act === "dizzy" ? ramp(0, 0.2, f.at) * (1 - ramp(1.15, 1.7, f.at)) : 0, 12, dt);
    limpK = toward(limpK, act === "dizzy" ? ramp(1.15, 1.75, f.at) * (1 - ramp(2.8, 3.4, f.at)) : 0, 6, dt); droopK = toward(droopK, ramp(0.35, 0.05, f.energy) * (1 - runK), 3, dt);
    swayK = toward(swayK, act === "purr" ? 1 : act === "idle" && !calm ? 0.3 * ramp(0.55, 1, f.bond) : 0, act === "purr" ? 6 : 3, dt); // thân thiết thì đung đưa khẽ cả lúc rảnh
    beat = (beat + (1.75 + 5 * roarK + 2.6 * swayK) * dt) % TAU; // cộng dồn pha: đổi nhịp sóng mà không giật, dù đã chạy hàng giờ
    c.halo = toward(c.halo, act === "load" ? 1 : 0, 6, dt);
    c.spike = toward(c.spike, f.wary * (act === "idle" || act === "move" ? 1 : 0.3), 8, dt);
    stalkK = toward(stalkK, whim === "stalk" && wu < POUNCE_AT ? ramp(0, 0.2, wu) : 0, wu < POUNCE_AT ? 9 : 20, dt);
    // vươn mình: xoè hết cỡ, căng run nhẹ, nắm chặt lại rồi buông
    flexK = toward(flexK, whim === "stretch" ? ramp(0.02, 0.3, wu) * (1 - ramp(0.56, 0.68, wu)) : whim === "yawn" ? 0.4 * arch(wu) : 0, 10, dt);
    clenchK = toward(clenchK, whim === "stretch" ? ramp(0.58, 0.7, wu) * (1 - ramp(0.78, 1, wu)) : 0, 12, dt);
    groomK = toward(groomK, whim === "groom" ? ramp(0, 0.12, wu) * (1 - ramp(0.86, 1, wu)) : 0, 8, dt);
    snapK = toward(snapK, 0, 9, dt);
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
    slowX = toward(slowX, seeX, 4.5, dt); slowY = toward(slowY, seeY, 4.5, dt);
    const sd0 = Math.hypot(seeX, seeY) || 1, ex = seeX / Math.max(sd0, 30 * s), ey = seeY / Math.max(sd0, 30 * s);

    // --- thân: nhún theo gia tốc, thở, lùi ra sau khi kéo, xẹp xuống khi rình hay ngủ
    const ax = (f.vx - pvx) / Math.max(dt, 0.004), ay = (f.vy - pvy) / Math.max(dt, 0.004); pvx = f.vx; pvy = f.vy;
    dragX = toward(dragX, clamp(-f.vx / 420 - ax / 9000, -1, 1), 14, dt); dragY = toward(dragY, clamp(-f.vy / 420 - ay / 9000, -1, 1), 14, dt);
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n, push = clamp((Math.abs(ax) + Math.abs(ay)) * 0.007, 0, 220) * s; for (let i = 0; i < n; i++) { bobV += (-bob * 205 - bobV * 10.5 + push) * h; bob = clamp(bob + bobV * h, -9 * s, 8 * s); } }
    const slow = act === "sleep" || act === "rest", breath = Math.sin(T * (slow ? 1.5 : 2.3)), melt = c.melt, low = clamp(lowK, -0.3, 1), stand = 1 - melt;
    c.r = 17.8 * s * (1 + 0.012 * breath + 0.1 * roarK - 0.06 * runK);
    pullK = toward(pullK, act === "grip" ? 9 + 13 * ramp(0.2, 1.8, c.cling) : act === "charge" ? 6 * f.charge : 0, 12, dt); const pull = pullK * s, quiver = act === "charge" ? Math.sin(T * 38) * 0.7 * s * f.charge : stalkK * Math.sin(T * 41) * 0.45 * s;
    if (v > 20) { gx0 = toward(gx0, f.vx / v, 10, dt); gy0 = toward(gy0, f.vy / v, 10, dt); lean += wrap(Math.atan2(f.vy, f.vx) - lean) * (1 - Math.exp(-(30 - 12 * runK) * dt)); } // xoay hướng kéo tua lúc còn chậm, tua không quét vòng dưới bụng
    const dirX0 = Math.cos(lean), dirY0 = Math.sin(lean);
    walkK = toward(walkK, act === "move" || act === "run" ? ramp(14, 70, v) * (1 - runK) : 0, 9, dt);
    const hz = 0.9 + Math.min(v, 330) / 165; gait = (gait + dt * hz) % 1;
    // kéo mình tới: mỗi nhịp bám là thân dồn lên rồi chùng xuống
    const heave = Math.sin(gait * TAU * 2) * walkK;
    c.ground = base + 30 * s; // lúc hiện ra thì mọc lên từ mặt đất
    c.squash = clamp(bob / (30 * s) + 0.06 * heave + 0.05 * breath * (slow ? 1.9 : 0.35) + 0.28 * Math.max(0, low) - 0.1 * flexK + 0.2 * clenchK - 0.16 * roarK * arch(f.at * 2.4) - 0.1 * c.twist, -0.28, 0.34);
    c.x = f.x - (toX / ld) * pull + quiver + swayK * Math.sin(T * 4.4) * 3.5 * s + limpK * Math.sin(T * 3.1) * 2.5 * s;
    c.y = base + (10 + bob + 10 * low - 5 * flexK - 10 * runK + 1.6 * heave) * s + melt * 12 * s;

    // --- đầu: nhìn theo điểm để mắt, phóng nhanh thì lao theo hướng chạy
    const face = v > 120 ? f.vx : seeX; if (Math.abs(face) > 12 * s) turned = face > 0 ? 1 : -1;
    const aimSide = turned * lerp(0.42 + 0.58 * ramp(4 * s, 40 * s, Math.abs(seeX)), 1, Math.max(runK, walkK * 0.7));
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n; for (let i = 0; i < n; i++) { sideV += ((aimSide - c.side) * 210 - sideV * 24) * h; c.side += sideV * h; } }
    // đi đâu quay mặt về đó: xuống là thấy chính diện, lên là thấy lưng, ngang và chéo thì nghiêng. Đứng yên một lúc, hay đang làm việc khác, thì quay ra nhìn
    const tilt = 1.17 - 0.5 * runK - 0.1 * roarK, going = v > 45 && (act === "idle" || act === "move" || act === "run");
    stillFor = going ? 0 : stillFor + dt;
    let want = PI / 2 - (PI / 2 - tilt) * c.side;
    if (going) { const th = Math.atan2(f.vy, f.vx), up = Math.max(0, -Math.sin(th)); want = Math.atan2(Math.sin(th) + Math.tan(tilt) * (1 - ramp(0.15, 0.85, up)), Math.cos(th)); }
    else if (stillFor < 0.6 && (act === "idle" || act === "move")) want = faceA;
    faceA = wrap(faceA + wrap(want - faceA) * (1 - Math.exp(-(going ? 14 : 8) * dt)));
    c.yaw = faceA + spinW;
    const rise = v > 160 ? Math.atan2(-f.vy, Math.abs(f.vx) + 90) : Math.atan2(-seeY, Math.abs(seeX) + 38 * s);
    c.pitch = toward(c.pitch, act === "sleep" ? -0.16 : clamp(0.24 + rise * (rise < 0 ? 0.6 : 0.75), -0.12, 0.62) * (1 - 0.6 * melt) + 0.22 * roarK + 0.14 * runK + 0.3 * flexK + 0.28 * c.halo - 0.12 * stalkK, whim === "gaze" ? 24 : 13, dt);
    c.roll = toward(c.roll, swayK * Math.sin(T * 4.4 - 0.5) * 0.2 + limpK * Math.sin(T * 3.1 - 0.6) * 0.24 + groomK * Math.sin(wu * TAU * 2) * 0.16 * c.side + (whim === "nuzzle" ? 0.22 * arch(wu) * c.side : 0) + 0.1 * walkK * c.side, 11, dt);
    c.stretch = toward(c.stretch, runK + 0.3 * roarK, 12, dt);
    const neck = lerp(19 - 9 * Math.max(0, low) + 5 * flexK + 4 * c.twist + 3 * roarK - 4 * clenchK, 5, melt) * (1 - 0.72 * runK);
    c.hx = c.x + (c.side * (3 + 3 * roarK + 4 * Math.max(0, stalkK)) * (1 - runK) + dirX0 * 13 * runK + ex * 4.5 * (1 - runK) - snapK * (toX / ld) * -4) * s;
    c.hy = c.y - neck * s + (dirY0 * 12 * runK + ey * 3 * stand * (1 - runK) + 0.8 * breath * stand) * s;

    for (const b of f.hits) hit(b, f, s);
    if (whim === "stalk" && wu >= POUNCE_AT) { if (!lashed) { lashed = true; hit("middle", f, s); for (const a of c.arms) a.coil = false; } } else lashed = false;

    // --- tua
    const back = Math.atan2(-dirY0, -dirX0), n = c.arms.length, sleepSide = c.side >= 0 ? -1 : 1;
    const gripping = act === "grip" || act === "charge", held = c.cling;
    if (gripping && held <= 0) enlist(toX, toY);
    c.cling = gripping ? held + f.dt : Math.max(0, held - f.dt * 12);
    // lúc rảnh lâu lâu một tua gáy tò mò thò về phía con trỏ rồi rụt lại
    if (probeT >= 0) { probeT += dt / 1.5; if (probeT >= 1 || act !== "idle" || whim) probeT = -1; }
    else if (act === "idle" && !calm && !whim && (probeIn -= dt) <= 0) { probeIn = 1.8 + rand() * 2.6; probeT = 0; probeAt = (rand() * n) | 0; }
    const lead = nearest(toX, toY, 0), aide = nearest(toX, toY, 1), third = nearest(toX, toY, 2), shoulder = lerp(c.hy + 4 * s, c.y - 4 * s, 0.45);
    // thu xếp dây cho con trỏ: nằm trong tầm vươn
    const inReach = Math.min(1, ((LONGEST - 4) * s) / ld), px1 = f.x + toX * inReach, py1 = f.y + toY * inReach;
    const slowA = Math.atan2(slowY, slowX), toA = Math.atan2(toY, toX);
    for (let i = 0; i < n; i++) {
      const a = c.arms[i]!, ph = a.phase, cs = Math.cos(a.base), out = cs >= 0 ? 1 : -1, born = act === "wake" && a.up ? ramp(0.02 + i * 0.03, 0.5 + i * 0.04, f.at) : 1;
      REF = a.up ? a.base : PI / 2; a.sd = toward(a.sd, c.side, 15 - 7.5 * (0.5 + 0.5 * cs * turned), dt);
      const alive = calm ? 0.3 : 1, sd = a.sd, len = Math.min(LONGEST, a.len) * s;
      let rx: number, ry: number, pin = 0, pinX = a.px[N1]!, pinY = a.py[N1]!, quick = 0, wide = 1;

      if (a.up) {
        // quạt gáy: cả quạt ngả về sau, mọi tua cuộn cùng một chiều nên chạy song song, không cắt nhau
        // độ cuộn giữ đủ cả khi mặt chỉ hơi nghiêng; đang xoay người thì tua uốn chữ S chứ không duỗi thẳng đơ
        const rear = -cs * sd, root = a.base - 0.3 * sd, sg = (1.07 * sd) / Math.sqrt(sd * sd + 0.145), mid = (1 - Math.min(1, Math.abs(sg))) * (1 - flexK);
        rx = c.x + (c.hx - c.x) * 0.4 + Math.cos(root) * 8.5 * s; ry = shoulder + Math.sin(root) * 6 * s;
        const near1 = Math.cos(a.base - slowA), tense = Math.max(c.spike, 0.5 * chargeK);
        let h0 = root + 0.16 * Math.sin(T * 0.9 + ph) * alive + (whim === "gaze" ? 0.3 * wrap(slowA - a.base) * Math.max(0, near1) : 0);
        let curl = sg * (2.05 + 0.3 * rear + 0.34 * Math.sin(T * 0.77 + ph * 1.3) * alive) * (1 - 0.35 * roarK) * (1 - 0.8 * tense) * (1 - 0.85 * flexK) + clenchK * 1.7 * sd + out * 1.1 * mid;
        // dựng gai: chĩa về phía con trỏ
        h0 += c.spike * 0.45 * wrap(toA - a.base) * Math.max(0, Math.cos(a.base - toA));
        h0 = lerp(h0, a.base * 1 , flexK * 0.8);
        // rình: rạp hết ra sau
        if (stalkK > 0.01) { h0 += wrap((sd >= 0 ? -PI + 0.42 : -0.42) + (a.base + PI / 2) * 0.24 - h0) * stalkK * 0.95; curl *= 1 - 0.72 * stalkK; }
        if (groomK > 0.01) { h0 += groomK * 0.35 * Math.sin(wu * TAU * 2 + ph * 0.8); curl += groomK * sd * 0.9 * (0.5 + 0.5 * Math.sin(wu * TAU * 2 - ph)); }
        // mệt: tua sã xuống hai bên, cuộn lỏng
        if (droopK > 0.01) { h0 += wrap(-PI / 2 + out * (1.5 + 0.35 * Math.abs(cs)) - h0) * droopK * 0.6 * Math.abs(cs) ** 0.5; curl *= 1 + 0.2 * droopK * rear; }
        if (swayK > 0.01) h0 += swayK * 0.3 * Math.sin(T * 4.4 - 0.9);
        fromArcBase(h0, curl, 1.45, len * (1 + 0.16 * rear + 0.2 * roarK + 0.34 * flexK - 0.3 * clenchK + 0.12 * tense - 0.12 * chargeK - 0.14 * droopK), (0.2 + 0.16 * swayK + 0.24 * roarK + 0.05 * flexK + 0.4 * mid) * alive, 0, 3.1, beat - ph * 0.9);
        // lả đi: mỗi tua rủ về phía mình như cành liễu
        if (limpK > 0.01) fromArc(ramp(0.3 - 0.3 * Math.abs(cs), 1.3 - 0.3 * Math.abs(cs), limpK * 1.3), a.base + 0.1 * Math.sin(T * 3.1 + ph), out * 1.95, 1.2, len * 0.74, 0.08, 3.1, 2, ph);
        // chờ máy: hai tua giữa khum lại nâng vòng xoay, tua ngoài xoè thấp nhường chỗ
        if (c.halo > 0.01) { if (Math.abs(cs) > 0.75) fromArc(c.halo * 0.9, -PI / 2 + out * 1.75, -out * 1.7, 1.5, len, 0.14 * alive, 1.75, 3, ph); else if (Math.abs(cs) < 0.2) fromArc(c.halo, -PI / 2, 0, 1, 12 * s, 0, 0, 0, 0); else fromArc(c.halo, -PI / 2 + out * 1.02, -out * 1.5, 1.25, 56 * s, 0.07 * alive, 2.6, 2.4, ph); }
        // ngủ: chảy theo sườn vũng nhớt xuống đất, riêng một tua vẫn uể oải dựng lên
        a.lazy = toward(a.lazy, out === sleepSide && Math.abs(cs) < 0.75 ? 1 : 0, 3, dt);
        const m = ramp(0.25, 1, melt);
        if (m > 0.01) {
          const lay = m * (1 - 0.94 * a.lazy), spread = (12 + 9 * Math.abs(cs)) * s, gyy = c.ground - 3 * s;
          rx = lerp(rx, c.x + cs * 9 * s, m); ry = lerp(ry, c.y - 5 * s, m);
          standOn(lay, rx, ry, c.x + out * spread, gyy, out, 3 * s, 0); wide = 1 - 0.85 * lay;
          if (a.lazy > 0.05) fromArc(m * a.lazy, -PI / 2 + out * 0.75 + 0.1 * Math.sin(T * 0.7), -out * (2.3 + 0.5 * Math.sin(T * 0.52)), 1.25, 44 * s, 0.1 * alive, 0.9, 2.6, 0);
        }
      } else {
        const root = a.base; rx = c.x + Math.cos(root) * 7 * s * (1 + melt); ry = c.y + (Math.sin(root) * 4 + 4) * s;
        // chân: chống đất; đi thì lần lượt nhấc lên, quăng tới trước, bám rồi co kéo thân theo
        const j = i - (n - (n < 6 ? 2 + (n % 2) : n < 7 ? 3 : n < 10 ? 4 : 5)), p = (gait + [0, 0.2, 0.5, 0.72, 0.86][j % 5]!) % 1, hold = 0.56, A = Math.min(5 + 13 * Math.abs(cs), (v * hold) / hz / 2 / s) * walkK, z = clamp((p - hold) / (1 - hold), 0, 1), m0 = (-2 * (1 - hold)) / hold, fore = p < hold ? 1 - (2 * p) / hold : (2 * z * z * z - 3 * z * z + 1) * -1 + (z * z * z - 2 * z * z + z) * m0 + (3 * z * z - 2 * z * z * z) + (z * z * z - z * z) * m0, lift = Math.sin(z * PI) ** 2 * 9 * walkK;
        const home = out * (8 + 21 * Math.abs(cs)) * (1 - (whim === "nuzzle" && lead && a !== lead && out * toX > 0 ? 0.45 * lead.hold : 0)) * (1 + 0.16 * melt + 0.14 * Math.max(0, low) + 0.3 * flexK - 0.25 * clenchK) + 2 * sd, depth = 7 - 8 * Math.abs(cs);
        const fx1 = c.x - quiver + (home + gx0 * fore * A) * s, fy1 = c.ground + (depth + gy0 * fore * A * 0.6 - lift) * s, stretchOut = (7.5 + 1.5 * Math.sin(T * 1.2 + ph) * alive - 2 * melt) * s;
        standOn(1, rx, ry, fx1, fy1, out, stretchOut, (2 + lift * 0.7 + 5 * flexK) * s);
        const free = (1 - runK) * (1 - whirl) * Math.max(0, 1 - 2 * c.twist) * born; pin = 0.85 * free; quick = 8 + 16 * walkK;
        pinX = tx[N1]!; pinY = ty[N1]!;
      }

      // phóng đi: mọi tua thành dải lụa kéo sau, xếp lớp theo đúng thứ tự bề ngang
      if (runK > 0.01) {
        const o = Math.sin(a.base - back) * 0.86 + 0.14 * Math.cos(a.base * 2 + 1), tuck = runK * 0.9, deep = 2 + 9 * (1 - Math.abs(o)); rx = lerp(rx, c.x + (Math.cos(back) * deep + Math.cos(back + PI / 2) * o * 7) * s, tuck); ry = lerp(ry, c.y + (Math.sin(back) * deep + Math.sin(back + PI / 2) * o * 7) * s, tuck);
        fromArc(runK, back + o * 0.8, -o * 1.05, 0.85, (98 - 40 * o * o - (i % 2) * 16) * s, 0.36 * alive, 12.5, 4.4, o * 1.3); quick = Math.max(quick, 6 * runK); wide = lerp(wide, 1.05 - 0.2 * (i % 2), runK);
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
      if (a.hold < 0.12) a.way = Math.sin(a.base - toA) >= 0 ? -1 : 1;
      const rank = a.rank, joinAt = clingAt(rank), joined = gripping && rank < n && c.cling >= joinAt, extra = joined && rank > 1;
      if (extra && held < joinAt) { splash(px1, py1, 2, 75 * s, s * 0.7); bobV -= 16 * s; } // móc vào: bắn vài giọt, thân giật theo
      a.hold = toward(a.hold, joined ? 1 : cuddle, act === "grip" ? 18 : act === "charge" ? 12 : 6, dt);
      const tow = act === "move" && a.up && (first || second || a === third) ? ramp(20, 100, v) * (1 - runK) * Math.max(0, Math.sin(gait * PI * 2 + (first ? 0 : second ? PI : PI / 2))) ** 0.5 : 0;
      const probe = probeT >= 0 && a.up && i === probeAt && a.hold < 0.1 ? arch(probeT) * 0.6 : 0;
      a.reach = toward(a.reach, Math.max(tow * 0.9, probe), 9, dt);
      if (a.reach > 0.01) { const o = (Math.sin(a.base - toA) >= 0 ? 1 : -1) * (first ? 9 : 24) * s; reachTo(a.reach, rx, ry, lerp(rx, px1, 0.86) - Math.sin(toA) * o, lerp(ry, py1, 0.86) + Math.cos(toA) * o, -9 * s * sd, 0, 1); quick = Math.max(quick, 12 * a.reach); pin *= 1 - a.reach; }
      if (a.hold > 0.01) {
        const layer = rank > 1 && rank < n ? rank : 0, squeeze = 1 - 0.16 * ramp(1, 4, c.cling) + (calm ? 0 : 0.07 * Math.sin(T * 5 + rank));
        const rad = (whim === "nuzzle" ? 11 : act === "charge" ? 14 - 6 * f.charge : first ? 8.5 : 10.5) + (layer ? 1.5 + (layer % 3) * 3 : 0), way = a.way;
        // tua vào sau quấn lệch tâm và vồng khác nhau nên các vòng chồng lên chứ không đè khít
        reachTo(a.hold, rx, ry, px1 + (layer ? Math.cos(layer * 2.4) * 4.5 * s : 0), py1 + (layer ? Math.sin(layer * 2.4) * 4 * s : 0), way * (layer ? (layer % 2 ? 1 : -1) * (9 + (layer % 3) * 9) : -7) * s, rad * squeeze * s, way); wide *= 1 - (layer ? 0.5 : 0.22) * a.hold; quick = Math.max(quick, (whim === "nuzzle" ? 4 : 22) * a.hold); pin = lerp(pin, 0.9, a.hold); pinX = lerp(pinX, tx[N1]!, a.hold); pinY = lerp(pinY, ty[N1]!, a.hold); wide *= 1 - 0.35 * a.hold * (whim === "nuzzle" ? 1 : 0.3);
      }
      let sure = 0;
      if (a.strike >= 0) {
        if (a.late > 0) a.late -= dt;
        else {
          const before = a.strike; a.strike += dt / (!a.coil ? 0.42 : a.strike < HIT_AT ? 0.42 : 0.67); // cú quấn chạm cùng lúc với cú quật (khớp tiếng) rồi mới thu về chậm hơn
          if (before < HIT_AT && a.strike >= HIT_AT) { ring(a.hx, a.hy, false); splash(a.hx, a.hy, 3, 100 * s, s * 0.7); }
          if (a.strike >= 1) a.strike = -1;
          else {
            const p = punch(a.strike), way = Math.sin(a.base - toA) >= 0 ? -1 : 1; sure = ramp(0.6, 0.98, p);
            // roi: gốc bật trước, bụng tua vồng rồi duỗi thẳng vào điểm bấm
            reachTo(p, rx, ry, a.hx, a.hy, way * -(18 * (1 - p) + 5) * s, a.coil ? 11 * s : 0, way); quick = lerp(18, 62, ramp(0.05, 0.5, p)); pin *= 1 - p;
            if (!a.coil) { pin = Math.max(pin, sure); pinX = lerp(pinX, a.hx, sure); pinY = lerp(pinY, a.hy, sure); if (pin === sure) { pinX = a.hx; pinY = a.hy; } }
          }
        }
      }
      if (born < 1) for (let k = 0; k < N1; k++) L[k] = L[k]! * (0.3 + 0.7 * born);
      a.w = toward(a.w, wide * (0.55 + 0.45 * born), 16, dt);
      follow(a, rx, ry, dt, s, quick, pin, pinX, pinY, a.up ? 1 - Math.max(a.hold, a.reach, sure, melt) : (1 - pin) * 0.6);
    }

    // --- chùm sợi nhỏ: rảnh thì nhú ra, trôi rồi lặn liên tục, con trỏ ở gần thì thò về phía nó; bị giữ thì phóng sợi quấn, giữ càng lâu càng nhiều
    hide.x = c.x / s - 23; hide.y = c.y / s - 32; room.x = c.x / s - 118; room.y = c.y / s - 118; point.x = f.cx / s; point.y = f.cy / s;
    const awake = melt < 0.45 && runK < 0.5 && c.twist < 0.3;
    goo.dt = f.dt; goo.t = T; goo.live = awake; goo.grab = gripping; goo.most = 2 + Math.floor(c.cling / 0.45);
    goo.cursor = gripping || (act === "idle" && !calm) ? point : null;
    if (gripping && held <= 0 && !calm) c.goo.bristle(hide);
    if (awake && !calm && (sproutIn -= dt) <= 0) { sproutIn = 0.2 + rand() * 0.3; c.goo.probe(hide); }
    c.goo.step(goo);

    // --- giọt nhớt: văng ra rồi bị hút về; lúc rảnh lâu lâu nhỏ một giọt từ ngọn tua
    dripIn -= dt;
    if (dripIn <= 0) {
      const a = c.arms[(rand() * n) | 0]!;
      if (runK > 0.5) { dripIn = 0.11; splash(a.px[N1 - 2]!, a.py[N1 - 2]!, 1, 26 * s, s * 0.85); } else { dripIn = 1.3 + rand() * 2.2; if (act === "idle" && !calm) splash(a.px[N1]!, a.py[N1]!, 1, 8 * s, s * 0.95); }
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
    c.open = toward(c.open, lid * (blinkAt > 0 && act !== "roar" ? 1 - arch(blinkAt / 0.17) : 1), 36, dt);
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
    { const w = 24 + quick, most = 13 + Math.max(0, quick - 24) * 0.8; let x = a.h, v = a.vh; for (let i = 0; i < n; i++) { v = clamp(v + ((goal - x) * w * w - v * 1.45 * w) * h, -most, most); x += v * h; } a.h = x; a.vh = v; }
    let ang = a.h, x = rx, y = ry; px[0] = rx; py[0] = ry; let total = 0;
    for (let k = 0; k < N1; k++) {
      const u = k / (N1 - 1);
      if (k > 0) {
        const cs = Math.cos(ang), sn = Math.sin(ang), w = lerp(21, 9.5, u) + quick, bend = (cs * dragY - sn * dragX) * 0.17 * drag * (0.4 + 0.6 * u);
        const to = clamp(K[k]! + bend, -0.95, 0.95); let q = K1[k]!, v = vk[k]!;
        for (let i = 0; i < n; i++) { v += ((to - q) * w * w - v * 1.3 * w) * h; q += v * h; }
        K1[k] = q; vk[k] = v; ang += q;
      }
      l[k] = l[k]! + (L[k]! - l[k]!) * lk; total += l[k]!;
      x += Math.cos(ang) * l[k]!; y += Math.sin(ang) * l[k]!; px[k + 1] = x; py[k + 1] = y;
    }
    const over = (LONGEST * s) / Math.max(total, 1); if (over < 1) for (let k = 1; k < NODES; k++) { px[k] = rx + (px[k]! - rx) * over; py[k] = ry + (py[k]! - ry) * over; }
    if (pin > 0.001) { const ex = pinX - px[N1]!, ey = pinY - py[N1]!, e = Math.hypot(ex, ey) || 1, m = (pin * 18 * s * Math.tanh(e / (18 * s))) / e, dx = ex * m, dy = ey * m; for (let k = 1; k < NODES; k++) { const q = ease(k / N1); px[k] = px[k]! + dx * q; py[k] = py[k]! + dy * q; } }
    // chốt cuối: không bao giờ vượt khỏi cửa sổ
    const R = REACH * s; for (let k = 1; k < NODES; k++) { const dx = px[k]! - c.x, dy = py[k]! - c.y, d = Math.hypot(dx, dy); if (d > R) { px[k] = c.x + (dx / d) * R; py[k] = c.y + (dy / d) * R; } }
  }
  return c;
}

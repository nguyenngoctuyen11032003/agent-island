// Cơ thể Mực: mỗi xúc tu là một chuỗi đốt có quán tính, đầu bám vào mặt đất rồi nhấc bước (hoặc vươn, quấn, túm),
// thân biến dạng theo gia tốc, giọt nhớt văng ra rồi nhập lại. Thuần: ngẫu nhiên nhận từ ngoài, step() không cấp phát.
import type { SymbiButton, SymbiFrame } from "./types";

export const NODES = 9;
/** mặt đất nhìn chếch: trục dọc bị ép lại */
export const TILT = 0.55;
const TAU = Math.PI * 2;

export interface Tendril {
  /** góc quanh thân; free: tua vươn lên trên đầu, không chạm đất */
  angle: number; free: boolean; phase: number; thick: number; bow: number;
  px: Float32Array; py: Float32Array; ox: Float32Array; oy: Float32Array;
  /** chỗ chân đang bám (toạ độ màn hình) và bước đang đi */
  fx: number; fy: number; sx: number; sy: number; u: number; dur: number; lift: number;
  tx: number; ty: number;
  /** cú vươn tới điểm bấm: 0..1, -1 = không */
  strike: number; hx: number; hy: number; late: number;
  grip: number; ready: boolean;
}
export interface Drop { on: boolean; x: number; y: number; vx: number; vy: number; r: number; age: number }
export interface Ring { on: boolean; x: number; y: number; age: number; big: boolean }
export interface Face { look: { x: number; y: number }; open: number; happy: number; dizzy: number; mouth: number; angry: number; sleepy: number; tongue: number }

export interface Creature {
  readonly tendrils: Tendril[]; readonly drops: Drop[]; readonly rings: Ring[]; readonly face: Face;
  /** tâm thân, bán kính, và biến dạng */
  x: number; y: number; r: number; stretch: number; lean: number; squash: number; spike: number; turn: number; time: number; ground: number; glow: number;
  frame: SymbiFrame | null;
  step(f: SymbiFrame, scale: number): void;
  /** đổi số xúc tu */
  count(n: number): void;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (u: number) => u * u * (3 - 2 * u);
const ramp = (a: number, b: number, v: number) => ease(clamp((v - a) / (b - a), 0, 1));
const toward = (v: number, to: number, rate: number, dt: number) => v + (to - v) * (1 - Math.exp(-rate * dt));
/** vươn ra rất nhanh, giữ một nhịp, thu về mềm */
const punch = (u: number) => (u < 0.26 ? 1 - (1 - u / 0.26) ** 3 : u < 0.42 ? 1 : 1 - ease((u - 0.42) / 0.58));

export function createCreature(count: number, rand: () => number): Creature {
  const make = (i: number, n: number): Tendril => {
    const free = n >= 5 && i >= n - Math.max(2, Math.round(n / 4));
    const frees = n >= 5 ? Math.max(2, Math.round(n / 4)) : 0, feet = n - frees;
    return {
      angle: free ? -Math.PI / 2 + ((i - feet) / Math.max(1, frees - 1) - 0.5) * 1.5 : ((i + 0.5) / feet) * TAU + (rand() - 0.5) * 0.25,
      free, phase: rand() * TAU, thick: (free ? 0.78 : 0.9) + rand() * 0.3, bow: (rand() < 0.5 ? -1 : 1) * (0.7 + rand() * 0.8),
      px: new Float32Array(NODES), py: new Float32Array(NODES), ox: new Float32Array(NODES), oy: new Float32Array(NODES),
      fx: 0, fy: 0, sx: 0, sy: 0, u: 1, dur: 0.16, lift: 0, tx: 0, ty: 0, strike: -1, hx: 0, hy: 0, late: 0, grip: 0, ready: false,
    };
  };
  const build = (n: number) => Array.from({ length: n }, (_, i) => make(i, n));
  let blink = 2, blinkAt = 0, pvx = 0, pvy = 0, wob = 0, wobV = 0, orbit = 0, dropWait = 0, last = "";

  const c: Creature = {
    tendrils: build(count),
    drops: Array.from({ length: 16 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 0, age: 0 })),
    rings: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, age: 0, big: false })),
    face: { look: { x: 0, y: 0 }, open: 1, happy: 0, dizzy: 0, mouth: 0, angry: 0, sleepy: 0, tongue: 0 },
    x: 0, y: 0, r: 20, stretch: 0, lean: 0, squash: 0, spike: 0, turn: 0, time: 0, ground: 0, glow: 0.5, frame: null,
    count(n) { if (n !== c.tendrils.length) c.tendrils.splice(0, c.tendrils.length, ...build(n)); },
    step,
  };

  function splash(x: number, y: number, n: number, speed: number, s: number): void {
    for (const d of c.drops) {
      if (n <= 0) return;
      if (d.on) continue;
      const a = rand() * TAU, v = speed * (0.5 + rand() * 0.7);
      d.on = true; d.x = x; d.y = y; d.vx = Math.cos(a) * v; d.vy = Math.sin(a) * v * 0.8 - speed * 0.25; d.r = (1.3 + rand() * 2.1) * s; d.age = 0; n--;
    }
  }
  function ring(x: number, y: number, big: boolean): void {
    const g = c.rings.find((q) => !q.on) ?? c.rings[0]!;
    g.on = true; g.x = x; g.y = y; g.age = 0; g.big = big;
  }

  /** chọn xúc tu hợp nhất để vươn tới điểm bấm: đúng bên, chưa bận */
  function pick(side: SymbiButton, f: SymbiFrame): Tendril | null {
    const aim = Math.atan2(f.cy - c.y, f.cx - c.x) + (side === "left" ? -0.5 : side === "right" ? 0.5 : 0);
    let best: Tendril | null = null, score = -9;
    for (const t of c.tendrils) {
      if (t.strike >= 0) continue;
      const q = Math.cos(t.angle - aim) - (t.free ? 0.15 : 0);
      if (q > score) { score = q; best = t; }
    }
    return best;
  }
  function hit(b: SymbiButton, f: SymbiFrame, s: number): void {
    const dx = f.cx - c.x, dy = f.cy - c.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, (112 * s) / d);
    const n = b === "middle" ? Math.min(4, c.tendrils.length) : 1;
    for (let i = 0; i < n; i++) {
      const t = pick(b, f);
      if (!t) break;
      const a = (i / n) * TAU, off = n > 1 ? 7 * s : 0;
      t.strike = 0; t.late = i * 0.045; t.hx = c.x + dx * k + Math.cos(a) * off; t.hy = c.y + dy * k + Math.sin(a) * off;
    }
    wobV += 5;
  }

  function step(f: SymbiFrame, scale: number): void {
    c.frame = f;
    const dt = Math.min(f.dt, 0.05), s = scale * (1 - 0.42 * f.small), act = f.act, calm = f.calm;
    const v = Math.hypot(f.vx, f.vy), fast = ramp(520, 1100, v);
    c.time += f.dt;
    const T = c.time;
    if (act !== last) {
      if (act === "dizzy") { splash(f.x, f.y, 10, 260 * s, s); wobV += 14; }
      if (act === "roar") { splash(f.x, f.y - 6 * s, 4, 170 * s, s); ring(f.x, f.y, true); }
      if (act === "run") splash(f.x, f.y, 2, 90 * s, s);
      if (last === "charge") { ring(f.cx, f.cy, true); splash(f.cx, f.cy, 4, 150 * s, s); }
      if (last === "grip") wobV += 6;
      last = act;
    }

    // --- thân: nghiêng và kéo dài theo vận tốc, rung khi gia tốc đổi, xẹp khi ngủ
    const ax = (f.vx - pvx) / Math.max(dt, 0.004), ay = (f.vy - pvy) / Math.max(dt, 0.004);
    pvx = f.vx; pvy = f.vy;
    wobV += (-(wob) * 260 - wobV * 13 + clamp((Math.abs(ax) + Math.abs(ay)) * 0.004, 0, 40)) * dt; wob += wobV * dt;
    const flat = ramp(0.55, 1, f.curl);
    c.stretch = toward(c.stretch, calm ? 0 : clamp(v * 0.00042, 0, 0.42), 14, dt);
    c.lean = v > 30 ? Math.atan2(f.vy, f.vx) : c.lean;
    const breath = Math.sin(T * (act === "sleep" ? 1.5 : 2.3)) * (act === "sleep" ? 0.045 : 0.022);
    const jitter = act === "charge" ? Math.sin(T * 60) * 0.02 * f.charge : act === "purr" ? Math.sin(T * 48) * 0.022 : 0;
    c.squash = clamp(wob * 0.32, -0.22, 0.22) + breath + jitter + flat * 0.36 + (act === "charge" ? 0.16 * f.charge : 0) - (act === "roar" ? 0.12 * Math.sin(Math.min(1, f.at / 1.1) * Math.PI) : 0);
    const roarK = act === "roar" ? Math.sin(clamp(f.at / 1.25, 0, 1) * Math.PI) ** 0.6 : 0;
    const burst = act === "dizzy" ? 1 - ramp(0.35, 0.85, f.at) : 0;
    c.spike = toward(c.spike, burst + (act === "charge" ? 0.25 * f.charge : 0) + roarK * 0.35, 16, dt);
    c.r = 21 * s * (0.12 + 0.88 * ease(f.life)) * (1 + 0.14 * roarK);
    // xoay một vòng khi được lắc nhẹ
    c.turn = act === "purr" ? ease(clamp(f.at / 1.9, 0, 1)) * TAU : act === "dizzy" ? Math.sin(f.at * 7) * 0.32 * (1 - ramp(2.4, 3.3, f.at)) : toward(c.turn > Math.PI ? c.turn - TAU : c.turn, 0, 9, dt);
    const lookX = f.cx - f.x, lookY = f.cy - f.y, ld = Math.hypot(lookX, lookY) || 1;
    // đang kéo: thân ngả ra sau, ngược phía con trỏ
    const pull = act === "grip" ? 6 * s : 0;
    c.x = f.x - (lookX / ld) * pull; c.ground = f.y + 21 * s;
    c.y = f.y - (lookY / ld) * pull + flat * 11 * s - (act === "purr" ? Math.abs(Math.sin(f.at * 9)) * 5 * s : 0) - (act === "wake" ? Math.sin(clamp(f.at / 0.6, 0, 1) * Math.PI) * 9 * s : 0);
    c.glow = toward(c.glow, act === "sleep" ? 0.12 + 0.08 * Math.sin(T * 1.5) : act === "charge" ? 0.6 + 0.4 * f.charge : act === "load" || act === "roar" ? 1 : 0.5 + 0.1 * Math.sin(T * 2.3), 7, dt);

    for (const b of f.hits) hit(b, f, s);

    // --- xúc tu
    orbit += dt * (act === "load" ? 4.4 : act === "scroll" ? f.spin * TAU * 0.8 : act === "charge" ? 5 + 9 * f.charge : act === "dizzy" ? 9 : 0);
    let stepping = 0;
    for (const t of c.tendrils) if (!t.free && t.u < 1) stepping++;
    const feet = c.tendrils.reduce((n, t) => n + (t.free ? 0 : 1), 0), many = Math.max(1, Math.ceil(feet / 2) - 1);
    const lead = clamp(v * 0.075, 0, 24 * s), lx = v > 1 ? (f.vx / v) * lead : 0, ly = v > 1 ? (f.vy / v) * lead : 0;
    let grabbers = act === "grip" ? Math.min(3, c.tendrils.length) : 0;

    for (let i = 0; i < c.tendrils.length; i++) {
      const t = c.tendrils[i]!, sway = Math.sin(T * (1.1 + (i % 3) * 0.23) + t.phase), sway2 = Math.sin(T * 0.63 + t.phase * 2.1);
      const a = t.angle + (act === "purr" ? c.turn : 0), ca = Math.cos(a), sa = Math.sin(a);
      const rx = c.x + ca * c.r * (t.free ? 0.55 : 0.62), ry = c.y + (t.free ? sa * c.r * 0.72 : sa * c.r * 0.3 + c.r * 0.42);
      // chỗ chân muốn đứng
      const spread = (41 + 3 * sway2) * s;
      const hx = c.x + ca * spread + lx, hy = c.ground + sa * spread * TILT + ly;
      if (!t.ready) {
        t.ready = true; t.fx = t.tx = hx; t.fy = t.ty = hy;
        for (let k = 0; k < NODES; k++) { t.px[k] = t.ox[k] = lerp(rx, hx, k / (NODES - 1)); t.py[k] = t.oy[k] = lerp(ry, hy, k / (NODES - 1)); }
      }
      let x: number, y: number;
      if (t.free) {
        const len = (39 + 5 * sway2) * s, w = a + sway * 0.26 - clamp(f.vx * 0.0011, -1, 1);
        x = c.x + Math.cos(w) * len - f.vx * 0.022; y = c.y + Math.sin(w) * len * 0.98 - f.vy * 0.022;
        t.lift = 0;
      } else {
        const off = Math.hypot(hx - t.fx, (hy - t.fy) / TILT);
        if (t.u >= 1 && (off > 62 * s || (off > (v < 20 ? 7 : 15) * s && stepping < many))) { t.u = 0; t.sx = t.fx; t.sy = t.fy; t.dur = clamp(0.21 - v * 0.00016, 0.07, 0.21); stepping++; }
        if (t.u < 1) {
          t.u = Math.min(1, t.u + dt / t.dur);
          const e = ease(t.u);
          t.fx = lerp(t.sx, hx, e); t.fy = lerp(t.sy, hy, e); t.lift = Math.sin(t.u * Math.PI) * 9 * s;
        } else t.lift = 0;
        x = t.fx; y = t.fy - t.lift;
        if (fast > 0) {
          // lao nhanh: buông chân, xúc tu kéo dài về phía sau
          const back = (46 + 16 * Math.sin(t.phase * 3)) * s, side = Math.sin(a) * 20 * s + Math.sin(T * 17 + t.phase) * 5 * s;
          x = lerp(x, c.x - (f.vx / v) * back - (f.vy / v) * side, fast); y = lerp(y, c.y + 5 * s - (f.vy / v) * back + (f.vx / v) * side, fast);
        }
      }
      // quấn vòng: cuộn, chờ máy, choáng
      const wrap = act === "scroll" ? 1 : act === "load" ? 0.94 : act === "dizzy" ? ramp(0.3, 0.7, f.at) * (1 - ramp(1.6, 2.6, f.at)) : 0;
      if (wrap > 0) {
        const w = (i / c.tendrils.length) * TAU + orbit, rad = (act === "load" ? 38 : 33) * s;
        x = lerp(x, c.x + Math.cos(w) * rad, wrap); y = lerp(y, c.y + 3 * s + Math.sin(w) * rad * (act === "load" ? 0.62 : 0.9), wrap);
      }
      if (burst > 0) { const w = (i / c.tendrils.length) * TAU + t.phase * 0.1; x = lerp(x, c.x + Math.cos(w) * 66 * s, burst); y = lerp(y, c.y + Math.sin(w) * 60 * s, burst); }
      if (roarK > 0) { x = lerp(x, c.x + Math.cos(a) * 60 * s + Math.sin(T * 31 + i) * 2 * s, roarK * 0.85); y = lerp(y, c.y + Math.sin(a) * 50 * s - 8 * s + Math.cos(T * 37 + i) * 2 * s, roarK * 0.85); }
      if (f.charge > 0.02 && act === "charge") {
        const w = (i / c.tendrils.length) * TAU + orbit, rad = (24 - 13 * f.charge) * s, k = Math.min(1, f.charge * 2.2) * (Math.hypot(f.cx - c.x, f.cy - c.y) < 130 * s ? 1 : 0);
        x = lerp(x, f.cx + Math.cos(w) * rad, k * 0.9); y = lerp(y, f.cy + Math.sin(w) * rad, k * 0.9);
      }
      // túm và kéo
      const near = Math.cos(t.angle - Math.atan2(f.cy - c.y, f.cx - c.x)) > (c.tendrils.length < 6 ? -0.2 : 0.35);
      const hold = grabbers > 0 && near ? (grabbers--, 1) : 0;
      t.grip = toward(t.grip, hold, 16, dt);
      if (t.grip > 0.01) {
        const w = t.phase, d = Math.hypot(f.cx - c.x, f.cy - c.y) || 1, k = Math.min(1, (122 * s) / d);
        x = lerp(x, c.x + (f.cx - c.x) * k + Math.cos(w) * 5 * s, t.grip); y = lerp(y, c.y + (f.cy - c.y) * k + Math.sin(w) * 5 * s, t.grip);
      }
      let quick = 24;
      if (t.strike >= 0) {
        if (t.late > 0) t.late -= dt;
        else {
          const before = t.strike;
          t.strike += dt / 0.36;
          if (before < 0.26 && t.strike >= 0.26) { ring(t.hx, t.hy, false); splash(t.hx, t.hy, 2, 95 * s, s * 0.8); }
          if (t.strike >= 1) { t.strike = -1; if (!t.free) { t.fx = x; t.fy = y; } }
          else { const k = punch(t.strike), arc = Math.sin(k * Math.PI) * 12 * s * t.bow; x = lerp(x, t.hx, k) + arc * 0.6; y = lerp(y, t.hy, k) - Math.abs(arc) * 0.5; quick = 90; }
        }
      }
      // thu về thân: nghỉ, ngủ, hay đang tan / đang hình thành; tỉnh dậy thì ló ra lần lượt
      const late = act === "wake" ? ramp(0.05 + i * 0.05, 0.4 + i * 0.05, f.at) : 1;
      const inK = 1 - (1 - 0.9 * f.curl) * ramp(0.25 + (i % 4) * 0.08, 0.75 + (i % 4) * 0.08, f.life) * late;
      if (inK > 0) { x = lerp(x, rx + ca * c.r * 0.35, inK); y = lerp(y, ry + c.r * 0.3, inK); }
      // không vươn quá xa thân
      const dx = x - c.x, dy = y - c.y, dd = Math.hypot(dx, dy), max = 126 * s;
      if (dd > max) { x = c.x + (dx / dd) * max; y = c.y + (dy / dd) * max; }
      t.tx = toward(t.tx, x, quick + v * 0.05, dt); t.ty = toward(t.ty, y, quick + v * 0.05, dt);
      chain(t, rx, ry, dt, s, sway, T, t.strike >= 0 || t.grip > 0.5 ? 0.25 : 1);
    }

    // --- giọt nhớt: văng ra, rồi bị hút về thân
    if (fast > 0.4 && !calm) { dropWait -= dt; if (dropWait <= 0) { dropWait = 0.09; splash(c.x - (f.vx / v) * c.r, c.y - (f.vy / v) * c.r, 1, 40 * s, s); } }
    for (const d of c.drops) {
      if (!d.on) continue;
      d.age += dt;
      const k = ramp(0.22, 0.7, d.age), dx = c.x - d.x, dy = c.y - d.y, dist = Math.hypot(dx, dy) || 1;
      const drag = Math.exp(-3.4 * dt);
      d.vx = d.vx * drag + (dx / dist) * 2400 * s * k * dt; d.vy = d.vy * drag + ((dy / dist) * 2400 * s * k + 320 * s * (1 - k)) * dt;
      d.x += d.vx * dt; d.y += d.vy * dt;
      if ((d.age > 0.3 && dist < c.r * 0.9) || d.age > 1.6) { d.on = false; wobV += 0.6; }
    }
    for (const g of c.rings) if (g.on && (g.age += dt) > (g.big ? 0.6 : 0.38)) g.on = false;

    // --- nét mặt
    const e = c.face;
    blink -= dt;
    if (blink <= 0) { blink = 2.2 + rand() * 3.4; blinkAt = 0.17; }
    blinkAt = Math.max(0, blinkAt - dt);
    const shut = act === "sleep" ? 1 : act === "rest" ? 0.5 : act === "wake" ? 1 - ramp(0.1, 0.45, f.at) : 0;
    e.sleepy = toward(e.sleepy, shut, 8, dt);
    e.open = (1 - e.sleepy) * (blinkAt > 0 ? 1 - Math.sin((blinkAt / 0.17) * Math.PI) * 0.95 : 1);
    e.happy = toward(e.happy, act === "purr" ? 1 : 0, 12, dt);
    e.dizzy = toward(e.dizzy, act === "dizzy" && f.at > 0.35 && f.at < 2.8 ? 1 : 0, 12, dt);
    e.mouth = toward(e.mouth, roarK, 26, dt);
    e.angry = toward(e.angry, act === "roar" || act === "charge" || act === "grip" ? 1 : act === "run" ? 0.6 : 0, 10, dt);
    e.tongue = toward(e.tongue, act === "purr" ? 0.8 : act === "run" ? 0.5 : 0, 9, dt);
    const lk = Math.min(1, ld / (60 * s)) * (act === "sleep" ? 0 : 1), wander = f.curl > 0.2 ? 0.4 : 0;
    e.look.x = toward(e.look.x, (lookX / ld) * lk * (1 - wander) + Math.sin(T * 0.7) * wander, 11, dt); e.look.y = toward(e.look.y, (lookY / ld) * lk * (1 - wander), 11, dt);
  }

  /** Verlet: gốc và ngọn bị giữ, các đốt giữa có quán tính và bị kéo mềm về một đường cong dẫn. */
  function chain(t: Tendril, rx: number, ry: number, dt: number, s: number, sway: number, T: number, loose: number): void {
    const n = NODES - 1, ex = t.tx - rx, ey = t.ty - ry, d = Math.hypot(ex, ey) || 1, nx = -ey / d, ny = ex / d;
    const bow = t.bow * Math.min(16 * s, d * 0.3) * loose, up = t.free ? 0 : Math.min(15 * s, d * 0.34) * loose;
    const mx = (rx + t.tx) / 2 + nx * bow * (t.free ? 1 : 0.35) * (0.7 + 0.3 * sway), my = (ry + t.ty) / 2 + ny * bow * (t.free ? 1 : 0.35) - up;
    const keep = Math.exp(-7.5 * dt), stiff = 1 - Math.exp(-(17 + 30 * (1 - loose)) * dt), k60 = dt * 60;
    const { px, py, ox, oy } = t;
    for (let k = 1; k < n; k++) {
      const u = k / n, a = (1 - u) * (1 - u), b = 2 * u * (1 - u), w = u * u;
      const curl = Math.sin(T * 2.4 + t.phase + u * 5) * 2.1 * s * u * loose;
      const gx = a * rx + b * mx + w * t.tx + nx * curl, gy = a * ry + b * my + w * t.ty + ny * curl;
      const vx = clamp((px[k]! - ox[k]!) * keep, -30 * k60, 30 * k60), vy = clamp((py[k]! - oy[k]!) * keep, -30 * k60, 30 * k60);
      ox[k] = px[k]!; oy[k] = py[k]!;
      px[k] = px[k]! + vx * 0.82; py[k] = py[k]! + vy * 0.82;
      px[k] = lerp(px[k]!, gx, stiff); py[k] = lerp(py[k]!, gy, stiff);
    }
    px[0] = rx; py[0] = ry; px[n] = t.tx; py[n] = t.ty;
    const rest = (d * 1.06) / n;
    for (let it = 0; it < 3; it++) for (let k = 0; k < n; k++) {
      const dx = px[k + 1]! - px[k]!, dy = py[k + 1]! - py[k]!, l = Math.hypot(dx, dy) || 1, q = ((l - rest) / l) * 0.5;
      if (k > 0) { px[k] = px[k]! + dx * q; py[k] = py[k]! + dy * q; }
      if (k < n - 1) { px[k + 1] = px[k + 1]! - dx * q; py[k + 1] = py[k + 1]! - dy * q; }
    }
  }
  return c;
}

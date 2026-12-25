// Mèo đen: bộ xương 3D nhỏ (trước, phải, cao) xoay được mọi hướng rồi chiếu xuống màn hình. Chân bám đất thật và bước lần lượt,
// tư thế trộn mềm giữa đứng, ngồi, nằm, cuộn tròn, vươn, rình, lăn, ngã ngửa. Cùng một "não" với Mực (brain.ts). Thuần.
import { TILT, type Ring } from "./creature";
import type { SymbiFrame } from "./types";

export const TAIL = 10;
/** hệ số chiếu của chiều cao */
export const RISE = 0.87;
const TAU = Math.PI * 2;

const KEYS = ["pf", "pu", "cf", "cu", "hf", "hu", "tuck", "tl", "tc", "ts", "ear", "hp", "roll", "wrap"] as const;
type Pose = Record<(typeof KEYS)[number], number>;
/** pf/pu: hông (trước, cao); cf/cu: ngực; hf/hu: đầu; tuck: co chân; tl/tc/ts: đuôi (nâng, cong, sang bên); ear: cụp tai; hp: ngửa đầu; roll: nằm ngửa; wrap: đuôi quấn quanh người */
const pose = (pf: number, pu: number, cf: number, cu: number, hf: number, hu: number, o: Partial<Pose> = {}): Pose => ({ pf, pu, cf, cu, hf, hu, tuck: 0, tl: 0.75, tc: 0.13, ts: 0, ear: 0, hp: 0, roll: 0, wrap: 0, ...o });
const POSES = {
  stand: pose(-11, 20, 9, 21, 18, 35),
  prowl: pose(-11, 18.5, 10, 17.5, 21, 27, { tl: 0.1, tc: 0.16 }),
  run: pose(-14, 18, 12, 18, 25, 26, { tl: 0.18, tc: 0.03, ear: 0.55 }),
  sit: pose(-7, 9.5, 2.5, 21, 7, 37, { tl: -0.1, wrap: 1 }),
  loaf: pose(-9, 9, 7, 9.5, 13, 21, { tuck: 0.9, tl: -0.1, wrap: 1.12 }),
  curl: pose(-7, 8, 5, 8, 8, 9.5, { tuck: 1, tl: -0.1, wrap: 1.35, ear: 0.25 }),
  stretch: pose(-13, 24, 11, 10.5, 21, 18, { tl: 1.15, tc: 0.1, ear: 0.1 }),
  crouch: pose(-10, 15, 9, 10, 20, 18, { tl: 0.15, tc: 0.1, ear: 0.2 }),
  call: pose(-11, 19, 8, 23, 15, 38, { tl: 1.2, tc: -0.04, ear: 0.35, hp: 0.4 }),
  ball: pose(-6, 13, 6, 13, 9, 17, { tuck: 1, tl: 0.2, tc: 0.4, ear: 0.6 }),
  flop: pose(-10, 9, 8, 9, 19, 9, { tuck: 0.35, roll: 1, tl: 0, tc: 0.12, ear: 0.3 }),
} satisfies Record<string, Pose>;

export interface Paw { front: boolean; side: number; x: number; y: number; h: number; u: number; dur: number; sx: number; sy: number; lift: number; strike: number; hx: number; hy: number; grip: number;
  /** khớp trên, gối, bàn chân (màn hình) */
  jx: number; jy: number; kx: number; ky: number; px: number; py: number }
export type MoteKind = "heart" | "star" | "dust" | "zzz" | "wave";
export interface Mote { on: boolean; kind: MoteKind; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number }
export interface Spot { x: number; y: number; r: number }

export interface Cat {
  readonly paws: Paw[]; readonly motes: Mote[]; readonly rings: Ring[];
  readonly tail: { x: Float32Array; y: Float32Array };
  hip: Spot; chest: Spot; head: Spot;
  /** hướng đầu trong không gian: xoay quanh trục đứng, ngửa, nghiêng */
  headYaw: number; headPitch: number; headRoll: number;
  yaw: number; ear: number; blink: number; happy: number; dizzy: number; mouth: number; pupil: number; sleepy: number; look: { x: number; y: number };
  spark: { on: number; x: number; y: number; a: number };
  x: number; ground: number; high: number; time: number; frame: SymbiFrame | null;
  step(f: SymbiFrame, scale: number): void;
  /** chiếu một điểm trên mặt cầu đầu: góc sang phải, góc lên, và hệ số bán kính */
  onHead(a: number, e: number, k: number, out: { x: number; y: number; z: number }): void;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (u: number) => u * u * (3 - 2 * u);
const ramp = (a: number, b: number, v: number) => ease(clamp((v - a) / (b - a), 0, 1));
const toward = (v: number, to: number, rate: number, dt: number) => v + (to - v) * (1 - Math.exp(-rate * dt));
const wrap = (a: number) => a - TAU * Math.round(a / TAU);
const punch = (u: number) => (u < 0.24 ? 1 - (1 - u / 0.24) ** 3 : u < 0.42 ? 1 : 1 - ease((u - 0.42) / 0.58));

export function createCat(rand: () => number): Cat {
  const cur: Pose = { ...POSES.sit };
  let yaw = 1.1, yawV = 0, spun = 0, last = "", gait = 0, flip = 0, blinkIn = 2, hop = -1, moteWait = 0, ready = false, scale = 1, hv = 0, hvV = 0, pv = 0;
  // biến đổi hiện hành: xoay quanh trục đứng, lộn (pitch) và ngửa (roll) quanh tâm thân
  let cy = 1, sy = 0, cp = 1, sp = 0, cr = 1, sr = 0, mid = 14, ox = 0, oy = 0, up = 0;
  const v3 = { x: 0, y: 0, z: 0 };

  const cat: Cat = {
    paws: [[true, -1], [true, 1], [false, 1], [false, -1]].map(([front, side]) => ({ front: front as boolean, side: side as number, x: 0, y: 0, h: 0, u: 1, dur: 0.15, sx: 0, sy: 0, lift: 0, strike: -1, hx: 0, hy: 0, grip: 0, jx: 0, jy: 0, kx: 0, ky: 0, px: 0, py: 0 })),
    motes: Array.from({ length: 18 }, () => ({ on: false, kind: "dust" as MoteKind, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 1 })),
    rings: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, age: 0, big: false })),
    tail: { x: new Float32Array(TAIL), y: new Float32Array(TAIL) },
    hip: { x: 0, y: 0, r: 9 }, chest: { x: 0, y: 0, r: 9 }, head: { x: 0, y: 0, r: 13 },
    headYaw: 0, headPitch: 0, headRoll: 0, yaw: 0, ear: 0, blink: 1, happy: 0, dizzy: 0, mouth: 0, pupil: 0.5, sleepy: 0, look: { x: 0, y: 0 },
    spark: { on: 0, x: 0, y: 0, a: 0 }, x: 0, ground: 0, high: 0, time: 0, frame: null, step, onHead,
  };

  /** điểm trong khung thân (trước, phải, cao) → màn hình */
  function put(f: number, r: number, u: number): void {
    let F = f, U = u - mid, R = r;
    const f2 = F * cp + U * sp, u2 = -F * sp + U * cp; F = f2; U = u2;
    const r2 = R * cr - U * sr, u3 = R * sr + U * cr; R = r2; U = u3 + mid;
    const X = F * cy - R * sy, Z = F * sy + R * cy;
    v3.x = ox + X * scale; v3.y = oy + (Z * TILT - (U + up) * RISE) * scale; v3.z = Z;
  }
  function onHead(a: number, e: number, k: number, out: { x: number; y: number; z: number }): void {
    // hệ đầu: ra trước theo góc a, lên theo e; nghiêng (roll) quanh trục nhìn, ngửa (pitch), rồi xoay (yaw)
    let F = Math.cos(e) * Math.cos(a), R = Math.cos(e) * Math.sin(a), U = Math.sin(e);
    const cR = Math.cos(cat.headRoll), sR = Math.sin(cat.headRoll), r1 = R * cR - U * sR; U = R * sR + U * cR; R = r1;
    const cP = Math.cos(cat.headPitch), sP = Math.sin(cat.headPitch), f1 = F * cP - U * sP; U = F * sP + U * cP; F = f1;
    const c = Math.cos(cat.headYaw), n = Math.sin(cat.headYaw), X = F * c - R * n, Z = F * n + R * c, r = cat.head.r * k;
    out.x = cat.head.x + X * r; out.y = cat.head.y + (Z * 0.42 - U * 0.91) * r; out.z = Z * 0.91 + U * 0.42;
  }
  function mote(kind: MoteKind, x: number, y: number, vx: number, vy: number, life: number, size: number): void {
    const m = cat.motes.find((q) => !q.on);
    if (m) Object.assign(m, { on: true, kind, x, y, vx, vy, age: 0, life, size });
  }
  function ring(x: number, y: number, big: boolean): void { Object.assign(cat.rings.find((q) => !q.on) ?? cat.rings[0]!, { on: true, x, y, age: 0, big }); }

  function step(f: SymbiFrame, sc: number): void {
    const dt = Math.min(f.dt, 0.05), s = (scale = sc * 1.12 * (1 - 0.4 * f.small) * (0.2 + 0.8 * ease(f.life))), act = f.act;
    cat.frame = f; cat.time += f.dt;
    const T = cat.time, v = Math.hypot(f.vx, f.vy), lookX = f.cx - f.x, lookY = f.cy - f.y;
    if (act !== last) {
      if (last === "charge" && act !== "dizzy") { hop = 0; for (let i = 0; i < 4; i++) mote("dust", f.x, f.y + 18 * s, (rand() - 0.5) * 90 * s, -20 * s, 0.5, 4 * s); }
      if (act === "roar") for (let i = 0; i < 3; i++) mote("wave", 0, 0, i * 0.12, 0, 0.75, s);
      if (act === "purr" || act === "dizzy") spun = 0;
      moteWait = 0; last = act;
    }

    // --- hướng quay: theo đường đi, đứng yên thì nhìn con trỏ
    let aim = v > 40 ? Math.atan2(f.vy / TILT, f.vx) : Math.atan2(lookY / TILT, lookX);
    if (act === "rest" || act === "sleep" || act === "purr" || act === "load") aim = Math.cos(aim) < 0 ? Math.PI - 0.85 : 0.85;
    if (act === "roar") aim = Math.cos(aim) < 0 ? Math.PI - 0.75 : 0.75;
    if (act !== "dizzy") {
      const turnRate = v > 300 ? 13 : 9;
      yawV += (wrap(aim - yaw) * turnRate * turnRate - yawV * 1.9 * turnRate) * dt; yawV = clamp(yawV, -16, 16); yaw = wrap(yaw + yawV * dt);
    }
    const spinTo = act === "purr" ? ease(clamp((f.at - 0.2) / 2, 0, 1)) * TAU : act === "dizzy" ? ease(clamp(f.at / 1.05, 0, 1)) * TAU * 2 : 0;
    spun = act === "purr" || act === "dizzy" ? spinTo : 0;
    cat.yaw = yaw + spun;

    // --- tư thế
    const gallop = ramp(300, 560, v), sitting = v < 14 && (act === "idle" || act === "load" || act === "purr" || act === "rest" || act === "sleep");
    let to: Pose = v > 14 ? (v < 110 ? POSES.stand : POSES.prowl) : POSES.sit;
    if (gallop > 0.5) to = POSES.run;
    if (act === "grip" || (act === "wake" && f.at > 0.15)) to = POSES.stretch;
    else if (act === "charge") to = POSES.crouch;
    else if (act === "roar") to = POSES.call;
    else if (act === "scroll") to = POSES.ball;
    else if (act === "dizzy") to = f.at < 0.95 ? POSES.stand : f.at < 2.6 ? POSES.flop : POSES.sit;
    else if (act === "sleep") to = f.at < 0.8 ? POSES.loaf : POSES.curl;
    else if (act === "rest") to = POSES.loaf;
    if (cat.paws.some((p) => p.strike >= 0) && act !== "grip") to = POSES.stand;
    const rate = act === "scroll" || act === "roar" || act === "run" ? 15 : act === "sleep" || act === "rest" ? 4.5 : 10;
    for (const k of KEYS) cur[k] = toward(cur[k], to[k], k === "roll" ? 8 : rate, dt);

    // lò xo dọc: hụp xuống khi dừng gấp, nảy khi tiếp đất
    const acc = clamp((v - pv) / Math.max(dt, 0.004), -6000, 6000); pv = v;
    hvV += (-hv * 240 - hvV * 15 + acc * 0.03) * dt; hv = clamp(hv + hvV * dt, -5, 5);
    if (hop >= 0) { hop += dt / 0.42; if (hop >= 1) { hop = -1; hvV -= 60; } }
    const jump = hop >= 0 ? Math.sin(hop * Math.PI) * 20 : 0;
    flip = act === "scroll" ? flip + f.spin * TAU * dt : toward(flip - TAU * Math.round(flip / TAU), 0, 12, dt);
    gait += dt * (v / (52 * s)) * TAU * 0.5;
    const lope = Math.sin(gait) * gallop;
    up = jump + Math.max(0, lope) * 5 + Math.abs(hv) * 0.2 + (act === "dizzy" && f.at < 1 ? 2 : 0);
    const pitch = -flip + lope * 0.17 + (hop >= 0 ? (0.5 - hop) * 0.9 : 0), roll = cur.roll * Math.PI * 0.94;
    cy = Math.cos(cat.yaw); sy = Math.sin(cat.yaw); cp = Math.cos(pitch); sp = Math.sin(pitch); cr = Math.cos(roll); sr = Math.sin(roll);
    mid = lerp((cur.pu + cur.cu) / 2, 10, cur.roll);
    const lunge = cat.paws.reduce((n, p) => (p.strike >= 0 ? Math.max(n, punch(p.strike)) : n), 0) * 9 * s, ld = Math.hypot(lookX, lookY) || 1;
    ox = f.x + (lookX / ld) * lunge; oy = f.y + 21 * sc + (lookY / ld) * lunge * 0.7; cat.x = ox; cat.ground = oy; cat.high = up * s;

    // --- thân
    const breath = Math.sin(T * (act === "sleep" ? 1.6 : 2.6)) * (act === "sleep" ? 0.7 : 0.35), wig = act === "charge" ? Math.sin(T * 17) * 2.6 * Math.min(1, f.at * 1.5) : act === "purr" ? Math.sin(T * 6) * 1.2 : v > 14 && gallop < 0.5 ? Math.sin(gait * 1.3) * 1.3 : 0;
    const arch = act === "purr" ? 0 : -hv * 0.5;
    put(cur.pf, wig, cur.pu + breath * 0.5 + arch); cat.hip.x = v3.x; cat.hip.y = v3.y; cat.hip.r = (9.6 + breath * 0.3 + (sitting ? 1.2 : 0)) * s;
    put(cur.cf, -wig * 0.35, cur.cu + breath - arch * 0.5); cat.chest.x = v3.x; cat.chest.y = v3.y; cat.chest.r = (9.3 + breath * 0.35) * s;
    // cuộn tròn ngủ: đầu gối sang một bên
    const curled = act === "sleep" ? ramp(0.8, 1.8, f.at) : 0;
    put(cur.hf - 2 * curled, 7 * curled + (act === "dizzy" && f.at > 1 ? Math.sin(T * 5) : 0), cur.hu + breath * 0.8 - arch * 0.8 + (act === "purr" ? Math.sin(T * 12) * 0.6 : 0)); cat.head.x = v3.x; cat.head.y = v3.y; cat.head.r = 13.2 * s;

    // --- đầu nhìn theo con trỏ (hoặc theo đốm sáng khi chờ), cổ chỉ xoay được chừng ấy
    const sp0 = cat.spark; sp0.on = toward(sp0.on, act === "load" ? 1 : 0, 9, dt); sp0.a += dt * 3.7;
    sp0.x = cat.head.x + Math.cos(sp0.a) * 25 * s; sp0.y = cat.head.y - 13 * s + Math.sin(sp0.a) * 11 * s;
    const gx = act === "load" ? sp0.x : f.cx, gy = act === "load" ? sp0.y : f.cy, dx = gx - cat.head.x, dy = gy - cat.head.y, dl = Math.hypot(dx, dy) || 1;
    const still = act === "sleep" || act === "dizzy" || act === "roar" || act === "purr" || act === "scroll";
    const want = still ? 0 : clamp(wrap(Math.atan2(dy / 0.6, dx) - cat.yaw), -1.15, 1.15) * (act === "rest" ? 0.35 : 1);
    cat.headYaw = cat.yaw + toward(wrap(cat.headYaw - cat.yaw), want + curled * 0.7, 13, dt) + (act === "dizzy" ? Math.sin(T * 4) * 0.05 : 0);
    cat.headPitch = toward(cat.headPitch, cur.hp + (still ? 0 : clamp(-dy / dl, -0.5, 0.6) * 0.45) + curled * 0.42 - pitch * (act === "scroll" ? 1 : 0.4) - (act === "sleep" ? 0.12 : 0), 14, dt);
    cat.headRoll = toward(cat.headRoll, act === "purr" ? Math.sin(T * 4.2) * 0.24 : act === "dizzy" ? (f.at < 1 ? 0 : roll) : act === "idle" ? Math.sin(T * 0.6) * 0.11 : curled * 0.34, 10, dt);
    cat.look.x = toward(cat.look.x, still ? 0 : clamp(dx / (45 * s), -1, 1), 16, dt); cat.look.y = toward(cat.look.y, still ? 0 : clamp(dy / (45 * s), -1, 1), 16, dt);

    // --- chân
    for (const b of f.hits) {
      const both = b === "middle", d = Math.hypot(lookX, lookY) || 1, k = Math.min(1, (74 * s) / d);
      for (const p of cat.paws) if (p.front && (both || (b === "left") === (p.side < 0)) && (p.strike < 0 || p.strike > 0.4)) { p.strike = 0; p.hx = f.x + lookX * k + (both ? p.side * 4 * s : 0); p.hy = f.y + lookY * k; }
    }
    let stepping = 0; for (const p of cat.paws) if (p.u < 1) stepping++;
    const lx = clamp(f.vx * 0.07, -17 * s, 17 * s), ly = clamp(f.vy * 0.07, -11 * s, 11 * s);
    const air = clamp(Math.max(cur.tuck, cur.roll * 1.4, act === "scroll" ? 1 : 0, jump > 1 ? 1 : 0), 0, 1);
    for (let i = 0; i < 4; i++) {
      const p = cat.paws[i]!, jf = p.front ? cur.cf + 1.5 : cur.pf + (sitting ? 2 : -1), jr = p.side * (p.front ? 5 : 6);
      put(jf, jr, (p.front ? cur.cu : cur.pu) - 3.5); p.jx = v3.x; p.jy = v3.y;
      // chỗ đứng trên mặt đất, tính theo hướng thân
      const hf = p.front ? cur.cf + (cur.tuck > 0.5 ? 4 : act === "grip" ? 9 : 2) : sitting ? cur.pf + 8 : cur.pf - 1, hr = p.side * (sitting && !p.front ? 8.5 : 5.2);
      const hx = ox + (hf * cy - hr * sy) * s, hy = oy + (hf * sy + hr * cy) * TILT * s;
      if (!ready) { p.x = hx; p.y = hy; }
      const off = Math.hypot(hx + lx - p.x, (hy + ly - p.y) / TILT), limit = (v < 20 ? 3.5 : 10) * s;
      if (p.u >= 1 && (off > 34 * s || (off > limit && stepping < 2 && cat.paws[(i + 1) % 4]!.u >= 1))) { p.u = 0; p.sx = p.x; p.sy = p.y; p.dur = clamp(0.17 - v * 0.00018, 0.07, 0.17); stepping++; }
      if (p.u < 1) { p.u = Math.min(1, p.u + dt / p.dur); const e = ease(p.u); p.x = lerp(p.sx, hx + lx, e); p.y = lerp(p.sy, hy + ly, e); p.lift = Math.sin(p.u * Math.PI) * 5.5; } else p.lift = 0;
      let x = p.x, y = p.y - p.lift * s;
      if (gallop > 0) {
        // phi: hai chân trước và hai chân sau quạt ngược pha
        const ph = gait + (p.front ? 0 : Math.PI) + p.side * 0.28, F = (p.front ? cur.cf + 2 : cur.pf - 1) + Math.cos(ph) * 15, U = Math.max(0, Math.sin(ph)) * 8;
        const X = F * cy - jr * sy, Z = F * sy + jr * cy;
        x = lerp(x, ox + X * s, gallop); y = lerp(y, oy + (Z * TILT - (U + up * 0.6) * RISE) * s, gallop);
      }
      if (air > 0.02) {
        const kick = cur.roll > 0.4 ? Math.sin(T * 9 + i * 1.7) * 3 : 0;
        put(jf + (p.front ? 6 : 4) + kick, jr * 0.9, lerp((p.front ? cur.cu : cur.pu) - 11, jump > 1 ? 9 : 2.5, jump > 1 ? 1 : 0.5) + kick);
        if (cur.roll < 0.3 && act !== "scroll" && jump <= 1) { v3.y = Math.min(v3.y, hy); }
        x = lerp(x, v3.x, air); y = lerp(y, v3.y, air);
      }
      p.grip = toward(p.grip, act === "grip" && p.front ? 1 : 0, 16, dt);
      if (p.grip > 0.01) { const d = Math.hypot(f.cx - p.jx, f.cy - p.jy) || 1, k = Math.min(1, (62 * s) / d); x = lerp(x, p.jx + (f.cx - p.jx) * k + p.side * 3.5 * s, p.grip); y = lerp(y, p.jy + (f.cy - p.jy) * k, p.grip); }
      // khều đốm sáng khi chờ
      if (act === "load" && p.front && Math.sin(sp0.a) > 0.1 && Math.cos(sp0.a) * Math.cos(cat.yaw + p.side) > 0) { const k = 0.75 * Math.sin(sp0.a); x = lerp(x, sp0.x, k); y = lerp(y, sp0.y, k); }
      let fast = 40;
      if (p.strike >= 0) {
        const was = p.strike; p.strike += dt / 0.4;
        if (was < 0.24 && p.strike >= 0.24) ring(p.hx, p.hy, false);
        if (p.strike >= 1) p.strike = -1; else { const k = punch(p.strike); x = lerp(x, p.hx, k); y = lerp(y, p.hy, k) - Math.sin(k * Math.PI) * 7 * s; fast = 100; }
      }
      const R = fast + v * 0.12;
      p.px = ready ? toward(p.px, x, R, dt) : x; p.py = ready ? toward(p.py, y, R, dt) : y;
      // gối: gập ra trước với chân trước, ra sau với chân sau; duỗi thẳng khi vươn
      const mx = (p.jx + p.px) / 2, my = (p.jy + p.py) / 2, span = Math.hypot(p.px - p.jx, p.py - p.jy), bend = Math.max(0, 17 * s - span) * 0.55 + (p.front ? 0.6 : 2.4) * s;
      const q = (p.front ? 1 : -1) * bend; p.kx = mx + cy * q; p.ky = my + sy * q * TILT;
    }

    // --- đuôi: mỗi đốt đuổi theo đường dẫn, càng ra ngọn càng trễ
    const wag = Math.sin(T * (act === "charge" ? 9 : act === "purr" ? 5 : 1.7)) * (act === "charge" ? 0.16 : 0.085) + (act === "roar" ? Math.sin(T * 30) * 0.03 : 0);
    let F = cur.pf - 7, R = 0, U = cur.pu + 2, el = cur.tl, az = Math.PI + wag;
    for (let i = 0; i < TAIL; i++) {
      put(F, R, Math.max(cur.roll > 0.3 ? -99 : 2, U));
      const k = 34 - i * 2.2 + v * 0.02;
      cat.tail.x[i] = ready ? toward(cat.tail.x[i]!, v3.x, i ? k : 200, dt) : v3.x; cat.tail.y[i] = ready ? toward(cat.tail.y[i]!, v3.y, i ? k : 200, dt) : v3.y;
      el += lerp(cur.tc + Math.sin(T * 1.3 - i * 0.5) * 0.03, 0, cur.wrap); az += wag * 0.9 - cur.wrap * 0.33;
      const L = lerp(4.4, 4.9, cur.wrap), h = Math.cos(el * (1 - cur.wrap)); F += Math.cos(az) * h * L; R += Math.sin(az) * h * L; U = lerp(U + Math.sin(el) * L, 3, cur.wrap * 0.6);
    }

    // --- nét mặt
    blinkIn -= dt; if (blinkIn < -0.16) blinkIn = 2 + rand() * 3.5;
    cat.sleepy = toward(cat.sleepy, act === "sleep" ? 1 : act === "rest" ? 0.45 : act === "wake" ? 1 - ramp(0.2, 0.6, f.at) : 0, 8, dt);
    cat.blink = (1 - cat.sleepy) * (blinkIn < 0 ? 1 - Math.sin((-blinkIn / 0.16) * Math.PI) : 1);
    cat.happy = toward(cat.happy, act === "purr" ? 1 : 0, 12, dt);
    cat.dizzy = toward(cat.dizzy, act === "dizzy" && f.at > 0.5 && f.at < 2.9 ? 1 : 0, 12, dt);
    const yawn = act === "wake" ? Math.sin(clamp((f.at - 0.1) / 0.7, 0, 1) * Math.PI) * 0.8 : 0;
    cat.mouth = toward(cat.mouth, act === "roar" ? Math.sin(clamp(f.at / 1.1, 0, 1) * Math.PI) ** 0.5 : yawn, 22, dt);
    cat.pupil = toward(cat.pupil, act === "charge" || act === "load" || act === "grip" ? 1 : gallop > 0.5 || act === "roar" ? 0.22 : 0.55, 8, dt);
    cat.ear = toward(cat.ear, cur.ear + (Math.sin(T * 0.83) > 0.985 ? 0.5 : 0), 20, dt);

    // --- tim, sao, bụi, tiếng thở
    moteWait -= dt;
    if (moteWait <= 0 && !f.calm) {
      const top = cat.head.y - cat.head.r * 1.3;
      if (act === "purr") { moteWait = 0.32; mote("heart", cat.head.x + (rand() - 0.5) * 34 * s, top, (rand() - 0.5) * 14 * s, -32 * s, 1.2, (3.4 + rand() * 2) * s); }
      else if (act === "sleep") { moteWait = 1.5; mote("zzz", cat.head.x + 8 * s, top + 6 * s, 9 * s, -15 * s, 2.4, 4.6 * s); }
      else if (gallop > 0.6) { moteWait = 0.085; mote("dust", cat.hip.x, oy, -f.vx * 0.08 + (rand() - 0.5) * 30 * s, -14 * s, 0.42, (2.4 + rand() * 2) * s); }
      else moteWait = 0.1;
    }
    for (const m of cat.motes) if (m.on) { m.age += dt; if (m.kind !== "wave") { m.x += m.vx * dt; m.y += m.vy * dt; } if (m.age > m.life + (m.kind === "wave" ? m.vx : 0)) m.on = false; }
    for (const g of cat.rings) if (g.on && (g.age += dt) > (g.big ? 0.6 : 0.36)) g.on = false;
    ready = true;
  }
  return cat;
}

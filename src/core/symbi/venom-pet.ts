// Cơ thể Venom: đầu nhọn quay theo con trỏ trong không gian, các tua thuôn cong như móc câu. Mỗi tua là một chuỗi đốt lò xo đuổi theo
// một dáng (móc, vươn, quấn, cuộn đống, xoáy); ngọn luôn trễ hơn gốc nên lúc nào cũng như vật sống. Thuần: ngẫu nhiên nhận từ ngoài, step() không cấp phát.
import type { SymbiButton, SymbiFrame } from "./types";

export const NODES = 16;
/** mặt đất nhìn chếch: trục dọc bị ép lại */
export const TILT = 0.55;
/** tua không vươn quá xa thân (px, cỡ 100%) */
export const REACH = 124;
const TAU = Math.PI * 2, N1 = NODES - 1, RAD = Math.PI / 180;

/** dáng nghỉ của từng tua khi mặt quay sang phải: góc gốc, hướng ra, độ xoắn (độ; trục dọc hướng xuống), dài, dày, 1 = nằm trước thân */
const HOOKS: readonly (readonly [number, number, number, number, number, 0 | 1])[] = [
  [-128, -122, 235, 66, 7.4, 1], [150, 158, -215, 64, 7, 1], [18, -38, 150, 58, 5.2, 1], [-172, 176, 120, 58, 5.6, 0], [62, 32, 165, 46, 4.6, 1],
  [-62, -66, 185, 52, 4.4, 0], [102, 118, -165, 45, 4.6, 0], [-148, -160, 140, 52, 3.6, 0], [172, 146, -190, 54, 3.6, 0], [38, 6, -150, 50, 3, 0],
];
/** tua dành cho từng nút chuột */
const STRIKER: Record<SymbiButton, readonly number[]> = { left: [2, 4, 0], right: [4, 2, 1], middle: [2, 4] };

export interface Arm {
  readonly front: boolean; readonly thick: number; readonly phase: number;
  px: Float32Array; py: Float32Array; vx: Float32Array; vy: Float32Array;
  /** cú quật tới điểm bấm: 0..1, -1 = không */
  strike: number; hx: number; hy: number; late: number; coil: boolean;
  /** 0..1: đang vươn tới con trỏ, đang quấn quanh nó */
  reach: number; hold: number;
}
export interface Drop { on: boolean; x: number; y: number; vx: number; vy: number; r: number; age: number }
export interface Ring { on: boolean; x: number; y: number; age: number; big: boolean }
export interface V3 { x: number; y: number; z: number }

export interface VenomPet {
  readonly arms: Arm[]; readonly drops: Drop[]; readonly rings: Ring[];
  /** tâm thân, tâm đầu, bán kính đầu */
  x: number; y: number; hx: number; hy: number; r: number;
  /** hướng đầu: 0 = phải, π/2 = nhìn thẳng ra, π = trái; ngẩng; nghiêng */
  yaw: number; pitch: number; roll: number;
  /** 1 = quay phải, -1 = quay trái (đi qua 0 khi đang xoay người) */
  side: number;
  jaw: number; open: number; happy: number; dizzy: number; angry: number; glow: number; stretch: number; lean: number; time: number; ground: number; coiled: number; halo: number; orbit: number;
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
/** co lại lấy đà, quật ra rất nhanh, giữ một nhịp, thu về mềm */
const punch = (u: number) => (u < 0.07 ? -0.14 * Math.sin((u / 0.07) * Math.PI) : u < 0.21 ? 1 - (1 - (u - 0.07) / 0.14) ** 3 : u < 0.46 ? 1 : 1 - ease((u - 0.46) / 0.54));
/** lúc ngọn tua chạm điểm bấm */
const HIT_AT = 0.21;

export function createVenomPet(count: number, rand: () => number): VenomPet {
  const build = (n: number): Arm[] => Array.from({ length: n }, (_, i) => ({
    front: HOOKS[i % HOOKS.length]![5] === 1, thick: HOOKS[i % HOOKS.length]![4], phase: rand() * TAU,
    px: new Float32Array(NODES), py: new Float32Array(NODES), vx: new Float32Array(NODES), vy: new Float32Array(NODES),
    strike: -1, hx: 0, hy: 0, late: 0, coil: false, reach: 0, hold: 0,
  }));
  // dáng đang muốn có của tua hiện xét
  const tx = new Float32Array(NODES), ty = new Float32Array(NODES);
  let ready = false, last = "", blinkIn = 2, blinkAt = 0, bx = 0, by = 0, dripIn = 0, pokeIn = 3, poke = -1, pokeArm = 2, turned = 1, bob = 0, bobV = 0, pvx = 0, pvy = 0, runK = 0, coilK = 0, scrollK = 0, chargeK = 0, roarK = 0, whirl = 0, swayK = 0, sideV = 0, pullK = 0, gait = 0, walkK = 0, gx0 = 1, gy0 = 0;

  const c: VenomPet = {
    arms: build(count),
    drops: Array.from({ length: 18 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 0, age: 0 })),
    rings: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, age: 0, big: false })),
    x: 0, y: 0, hx: 0, hy: 0, r: 17, yaw: 0.6, pitch: 0, roll: 0, side: 1, jaw: 0, open: 1, happy: 0, dizzy: 0, angry: 0, glow: 0.5, stretch: 0, lean: 0, time: 0, ground: 0, coiled: 0, halo: 0, orbit: 0, frame: null,
    count(n) { if (n !== c.arms.length) { c.arms.splice(0, c.arms.length, ...build(n)); ready = false; } },
    step, onHead,
  };

  function onHead(f: number, side: number, up: number, out: V3): V3 {
    const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), F = f * (1 + c.stretch * 0.45), f1 = F * cp - up * sp, u1 = F * sp + up * cp;
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), X = f1 * cy - side * sy, Z = f1 * sy + side * cy;
    const x = X * c.r, y = (Z * 0.2 - u1 * 0.98) * c.r, cr = Math.cos(c.roll), sr = Math.sin(c.roll);
    out.x = c.hx + x * cr - y * sr; out.y = c.hy + x * sr + y * cr; out.z = Z * 0.98 + u1 * 0.2;
    return out;
  }
  function splash(x: number, y: number, n: number, speed: number, s: number): void {
    for (const d of c.drops) {
      if (n <= 0) return;
      if (d.on) continue;
      const a = rand() * TAU, v = speed * (0.5 + rand() * 0.7);
      d.on = true; d.x = x; d.y = y; d.vx = Math.cos(a) * v; d.vy = Math.sin(a) * v * 0.8 - speed * 0.3; d.r = (0.9 + rand() * 1.7) * s; d.age = 0; n--;
    }
  }
  function ring(x: number, y: number, big: boolean): void {
    const g = c.rings.find((q) => !q.on) ?? c.rings[0]!;
    g.on = true; g.x = x; g.y = y; g.age = 0; g.big = big;
  }
  function hit(b: SymbiButton, f: SymbiFrame, s: number): void {
    const dx = f.cx - c.x, dy = f.cy - c.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, (112 * s) / d);
    let left = b === "middle" ? 2 : 1;
    for (const i of STRIKER[b]) {
      const a = c.arms[i % c.arms.length]!;
      if (left === 0 || (a.strike >= 0 && a.strike < HIT_AT)) continue;
      a.strike = 0; a.late = (b === "middle" ? 2 - left : 0) * 0.05; a.coil = b === "middle"; a.hx = c.x + dx * k; a.hy = c.y + dy * k; left--;
    }
    bobV += 40 * s;
  }

  /** dáng vươn: cong từ gốc tới (gx, gy); wrap > 0 thì nửa sau quấn quanh điểm đó */
  function reachTo(k: number, rx: number, ry: number, gx: number, gy: number, bow: number, wrap: number, rad: number, turn: number): void {
    const dx = gx - rx, dy = gy - ry, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d, a0 = Math.atan2(ry - gy, rx - gx), cut = 1 - 0.5 * wrap;
    const ex = gx + Math.cos(a0) * rad * wrap, ey = gy + Math.sin(a0) * rad * wrap;
    for (let i = 0; i < NODES; i++) {
      const u = i / N1;
      let x: number, y: number;
      if (u <= cut) { const q = u / cut, b = Math.sin(q * Math.PI) * bow; x = lerp(rx, ex, q) + nx * b; y = lerp(ry, ey, q) + ny * b; }
      else { const q = (u - cut) / (1 - cut), a = a0 + turn * q * TAU * 1.15, R = rad * (1 - 0.35 * q); x = gx + Math.cos(a) * R; y = gy + Math.sin(a) * R; }
      tx[i] = lerp(tx[i]!, x, k); ty[i] = lerp(ty[i]!, y, k);
    }
  }

  function step(f: SymbiFrame, scale: number): void {
    c.frame = f;
    const dt = Math.min(f.dt, 0.05), s = scale * (1 - 0.42 * f.small), act = f.act, calm = f.calm, v = Math.hypot(f.vx, f.vy);
    c.time += f.dt;
    const T = c.time, lookX = f.cx - f.x, lookY = f.cy - f.y, ld = Math.hypot(lookX, lookY) || 1;
    if (act !== last) {
      if (act === "dizzy") splash(f.x, f.y, 9, 230 * s, s);
      if (last === "charge") { ring(f.cx, f.cy, true); splash(f.cx, f.cy, 5, 150 * s, s); }
      if (act === "roar") bobV -= 70 * s;
      last = act;
    }

    // --- mức độ của từng dáng, trộn mềm nên không bao giờ giật khi đổi hành động
    runK = toward(runK, calm ? 0 : ramp(320, 820, v), 12, dt);
    const lying = act === "sleep" ? 1 : act === "rest" ? 0.8 : act === "load" ? 0.72 : 0;
    coilK = toward(coilK, lying, act === "wake" ? 3.2 : 3, dt); c.coiled = coilK;
    scrollK = toward(scrollK, act === "scroll" ? 1 : 0, 9, dt);
    chargeK = toward(chargeK, act === "charge" ? 0.35 + 0.65 * f.charge : 0, 12, dt);
    roarK = toward(roarK, act === "roar" ? Math.sin(clamp(f.at / 1.25, 0, 1) * Math.PI) ** 0.5 : 0, 16, dt);
    whirl = toward(whirl, act === "dizzy" ? ramp(0, 0.25, f.at) * (1 - ramp(1.3, 2.3, f.at)) : 0, 12, dt);
    swayK = toward(swayK, act === "purr" ? 1 : 0, 7, dt);
    c.halo = toward(c.halo, act === "load" ? 1 : 0, 5, dt);
    c.orbit += dt * (act === "load" ? 3.6 : act === "scroll" ? clamp(f.spin, -2, 2) * 3.4 : act === "dizzy" ? 9 * (1 - ramp(0.9, 2.2, f.at)) : 0);

    // --- thân: nhún theo gia tốc, thở, ngả ra sau khi kéo
    const ax = (f.vx - pvx) / Math.max(dt, 0.004), ay = (f.vy - pvy) / Math.max(dt, 0.004); pvx = f.vx; pvy = f.vy;
    bobV += (-bob * 210 - bobV * 12 + clamp((Math.abs(ax) + Math.abs(ay)) * 0.008, 0, 260) * s) * dt; bob = clamp(bob + bobV * dt, -7 * s, 7 * s);
    const breath = Math.sin(T * (act === "sleep" ? 1.5 : 2.2)), grow = 0.12 + 0.88 * ease(f.life);
    c.r = 15.5 * s * grow * (1 + 0.018 * breath + 0.12 * roarK);
    pullK = toward(pullK, act === "grip" ? 8 : act === "charge" ? 5 * f.charge : 0, 14, dt); const pull = pullK * s, quiver = act === "charge" ? Math.sin(T * 38) * 0.8 * s * f.charge : 0;
    const ox = c.x, oy = c.y;
    c.x = f.x - (lookX / ld) * pull + quiver + swayK * Math.sin(T * 4.6) * 4 * s;
    c.y = f.y - (lookY / ld) * pull + bob + breath * 1.1 * s * (1 - coilK) + coilK * 14 * s - scrollK * 4 * s - (act === "wake" ? Math.sin(clamp(f.at / 0.9, 0, 1) * Math.PI) * 10 * s : 0);
    c.ground = f.y + 30 * s;
    if (!ready) { bx = c.x; by = c.y; } else { bx = c.x - ox; by = c.y - oy; }

    // --- đầu: nhìn theo con trỏ, chạy nhanh thì chúi theo hướng chạy
    const dirX = v > 120 ? f.vx : lookX; if (Math.abs(dirX) > 10 * s) turned = dirX > 0 ? 1 : -1;
    const spin = act === "dizzy" ? ease(clamp(f.at / 1.5, 0, 1)) * TAU * 2 : 0, rest = 0.6 - 0.28 * runK - 0.2 * roarK;
    // xoay người bằng lò xo: lấy đà, vọt qua rồi ghìm lại, không khựng ở đầu cú xoay
    { const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n; for (let i = 0; i < n; i++) { sideV += ((turned - c.side) * 190 - sideV * 23) * h; c.side += sideV * h; } }
    const edge = Math.sqrt(Math.max(0, 1 - c.side * c.side));
    walkK = toward(walkK, act === "move" || act === "run" ? ramp(14, 70, v) * (1 - runK) : 0, 9, dt); gait = (gait + dt * (0.9 + 1.5 * (1 - Math.exp(-v / 300))) * TAU) % TAU;
    if (v > 20) { gx0 = toward(gx0, f.vx / v, 10, dt); gy0 = toward(gy0, f.vy / v, 10, dt); }
    c.yaw = Math.PI / 2 - (Math.PI / 2 - rest) * c.side + spin;
    const rise = v > 120 ? Math.atan2(-f.vy, Math.abs(f.vx) + 90) : Math.atan2(-lookY, Math.abs(lookX) + 34 * s);
    c.pitch = toward(c.pitch, act === "sleep" ? -0.12 : clamp(rise, -0.6, 0.75) * (1 - 0.6 * coilK) + 0.2 * roarK + 0.18 * runK, 12, dt);
    c.roll = toward(c.roll, swayK * Math.sin(T * 4.6) * 0.22 + (act === "dizzy" && f.at > 1.4 ? Math.sin(f.at * 6) * 0.3 * (1 - ramp(2.4, 3.3, f.at)) : 0), 12, dt);
    c.stretch = toward(c.stretch, runK + 0.35 * roarK, 12, dt);
    c.lean = v > 40 ? Math.atan2(f.vy, f.vx) : c.lean;
    const fx = c.side, fw = (2.5 + 5 * runK + 4 * roarK) * s;
    c.hx = c.x + fx * fw + (lookX / ld) * 2.5 * s; c.hy = c.y - 3 * s + coilK * 1.5 * s + (lookY / ld) * 2 * s;

    for (const b of f.hits) hit(b, f, s);
    // lúc rảnh: thỉnh thoảng một tua mảnh tò mò thò ra chạm con trỏ
    if (act === "idle" && poke < 0) { pokeIn -= dt; if (pokeIn <= 0) { poke = 0; pokeArm = rand() < 0.5 ? 2 : 4; } }
    if (poke >= 0) { poke += dt / 1.5; if (poke >= 1 || act !== "idle") { poke = -1; pokeIn = 3 + rand() * 4; } }

    // --- tua
    const back = c.lean + Math.PI;
    for (let i = 0; i < c.arms.length; i++) {
      const a = c.arms[i]!, h = HOOKS[i % HOOKS.length]!, root = h[0] * RAD, late = act === "wake" ? ramp(0.05 + i * 0.05, 0.6 + i * 0.05, f.at) : 1;
      const deep = Math.sin(root * 1.7 + i * 2.3), rx = c.x + (Math.cos(root) * fx + deep * edge * 0.75) * 0.72 * c.r - fx * 3 * s, ry = c.y + Math.sin(root) * 0.62 * c.r + 2 * s;
      const len = h[3] * s * grow * (1 + 0.05 * Math.sin(T * 1.3 + a.phase) + 0.2 * roarK + 0.12 * swayK - 0.22 * chargeK + 0.18 * runK), seg = len / N1;
      const alive = calm ? 0.35 : 1, w1 = 1.5 + (i % 3) * 0.35, amp = (0.34 + 0.35 * swayK + 0.5 * roarK) * alive,
        // cuộn vào rồi duỗi ra chầm chậm, mỗi tua một nhịp
        curl = 1 + (0.2 * Math.sin(T * 0.83 + a.phase * 3.1) + 0.1 * Math.sin(T * 1.9 + a.phase * 5.3)) * alive;

      // dáng móc câu (hoặc kéo dài về sau khi chạy, hoặc xoáy khi choáng)
      let x = rx, y = ry;
      tx[0] = x; ty[0] = y;
      const spread = ((i / Math.max(1, c.arms.length - 1)) - 0.5) * 1.15;
      for (let k = 1; k < NODES; k++) {
        const u = (k - 0.5) / N1;
        const hook = (h[1] + h[2] * u ** 1.55 * (1 - 0.35 * roarK) * curl) * RAD + (Math.sin(T * w1 - u * 3.6 + a.phase) * 0.72 + Math.sin(T * w1 * 1.83 - u * 6.1 + a.phase * 1.7) * 0.28 * u) * amp * (0.3 + 1.05 * u) + Math.sin(T * 0.7 + a.phase * 2) * 0.13 * alive + (act === "charge" ? Math.sin(T * 34 + i) * 0.1 : 0);
        let dx = Math.cos(hook) * fx + deep * edge * (0.9 - 0.7 * u), dy = Math.sin(hook);
        if (runK > 0.01) { const q = back + spread * (1 - 0.55 * u) + Math.sin(T * 13 - u * 5.5 + a.phase) * 0.34 * u; dx = lerp(dx, Math.cos(q), runK); dy = lerp(dy, Math.sin(q), runK); }
        if (whirl > 0.01) { const q = c.orbit + (i / c.arms.length) * TAU + u * 2.5; dx = lerp(dx, Math.cos(q), whirl); dy = lerp(dy, Math.sin(q), whirl); }
        const l = Math.hypot(dx, dy) || 1, q = l < 0.45 ? 0.45 : l;
        x += (dx / q) * seg; y += (dy / q) * seg;
        tx[k] = x; ty[k] = y;
      }
      // đi: các tua dưới chống xuống đất, đẩy thân tới rồi nhấc lên bước tiếp, lệch pha nhau
      const foot = i === 1 ? 0 : i === 4 ? 1 : i === 6 ? 2 : i === 3 ? 3 : -1;
      if (foot >= 0 && walkK > 0.01) {
        const ph = gait + foot * TAU * 0.25 * 1.02, fore = Math.cos(ph) * 15, up = Math.max(0, -Math.sin(ph)) ** 2 * 13, bx0 = [-27, 19, -5, -15][foot]! * fx + deep * edge * 14;
        const px1 = c.x + (bx0 + gx0 * fore) * s, py1 = c.ground + ([4, 6, 9, -1][foot]! + gy0 * fore * 0.55 - up) * s, knee = (foot === 1 ? 13 : -13) * fx * s;
        for (let k = 1; k < NODES; k++) {
          const u = k / N1, q = Math.min(1, u / 0.82), w = 1 - q, curlTip = Math.max(0, (u - 0.82) / 0.18) ** 1.4, mx = lerp(rx, px1, 0.5) + knee, my = lerp(ry, py1, 0.42) - 5 * s;
          const X = w * w * rx + 2 * w * q * mx + q * q * px1 + curlTip * (foot === 1 ? 8 : -8) * fx * s, Y = w * w * ry + 2 * w * q * my + q * q * py1 - curlTip * 1.2 * s;
          tx[k] = lerp(tx[k]!, X, walkK * 0.92); ty[k] = lerp(ty[k]!, Y, walkK * 0.92);
        }
      }
      // cuộn thành đống dưới thân khi nghỉ; tua đầu tiên vẫn dựng lên, uể oải
      const pile = (i === 0 ? 0.25 : i === 5 ? 0.45 : 1) * coilK * (act === "wake" ? 1 - late : 1);
      if (pile > 0.01) {
        const layer = i % 4, R = (41 - layer * 6) * s * grow, gy = f.y + (27 - layer * 4.6) * s, a0 = a.phase + i;
        for (let k = 0; k < NODES; k++) { const u = k / N1, q = a0 + (i % 2 ? 1 : -1) * u * TAU * 0.95, m = ramp(0, 0.22, u); tx[k] = lerp(tx[k]!, lerp(rx, c.x + Math.cos(q) * R, m), pile); ty[k] = lerp(ty[k]!, lerp(ry, gy + Math.sin(q) * R * 0.25, m), pile); }
      }
      // chờ máy: hai tua mảnh quay thành quầng quanh đầu
      const ringK = c.halo * (i === 2 || i === 5 ? 1 : 0);
      if (ringK > 0.01) for (let k = 0; k < NODES; k++) { const u = k / N1, q = c.orbit + (i === 2 ? 0 : Math.PI) - u * 2.5, m = ramp(0, 0.3, u); tx[k] = lerp(tx[k]!, lerp(rx, c.x + Math.cos(q) * 39 * s, m), ringK); ty[k] = lerp(ty[k]!, lerp(ry, c.y - 8 * s + Math.sin(q) * 22 * s, m), ringK); }
      // cuộn chuột: tua xoắn lò xo quanh thân, chạy lên hay xuống theo chiều lăn
      if (scrollK > 0.01) {
        const h = Math.sin(c.orbit * 0.45 + (i / c.arms.length) * TAU), R = (38 - 13 * Math.abs(h)) * s, y0 = c.y + (6 + 27 * h) * s, way = f.spin < 0 ? -1 : 1;
        for (let k = 0; k < NODES; k++) { const u = k / N1, q = c.orbit + i * 1.3 - way * u * 4.6, m = ramp(0, 0.24, u); tx[k] = lerp(tx[k]!, lerp(rx, c.x + Math.cos(q) * R, m), scrollK); ty[k] = lerp(ty[k]!, lerp(ry, y0 + Math.sin(q) * R * 0.28 - way * u * 9 * s, m), scrollK); }
      }

      // vươn tới con trỏ
      const inReach = Math.min(1, ((REACH - 8) * s) / ld), gx = f.x + lookX * inReach, gy = f.y + lookY * inReach;
      const holds = i === 2 || i === 4 || (i === 5 && c.arms.length > 5);
      a.hold = toward(a.hold, (act === "grip" && holds) || (act === "charge" && (i === 2 || i === 4)) ? 1 : 0, act === "grip" ? 20 : 12, dt);
      const lead = i === 2 && act === "move" ? 0.72 * ramp(14, 90, v) * (1 - runK) : 0, touch = i === pokeArm && poke >= 0 ? Math.sin(poke * Math.PI) ** 0.7 : 0;
      a.reach = toward(a.reach, Math.max(lead, touch), 9, dt);
      if (a.reach > 0.01) reachTo(a.reach, rx, ry, lerp(rx, gx, 0.93) + Math.sin(T * 5 + i) * 2 * s, lerp(ry, gy, 0.93) + Math.cos(T * 4.3) * 2 * s, -13 * s * fx, 0, 0, 0);
      if (a.hold > 0.01) reachTo(a.hold, rx, ry, gx, gy, (i === 4 ? 9 : i === 5 ? -12 : -4) * s * fx, 1, (act === "charge" ? 13 - 7 * f.charge : 7 + (i === 5 ? 2.5 : 0)) * s, i === 4 ? -1 : 1);
      let quick = Math.max(a.hold * 26, a.reach * 8, scrollK * 22, whirl * 26, ringK * 14, walkK * (foot >= 0 ? 12 : 0));
      if (a.strike >= 0) {
        if (a.late > 0) a.late -= dt;
        else {
          const before = a.strike; a.strike += dt / (a.coil ? 0.62 : 0.4);
          if (before < HIT_AT && a.strike >= HIT_AT) { ring(a.hx, a.hy, false); splash(a.hx, a.hy, 3, 100 * s, s * 0.7); }
          if (a.strike >= 1) a.strike = -1;
          else { const p = punch(a.strike); if (p > 0) reachTo(p, rx, ry, a.hx, a.hy, -15 * s * fx * (1 - p * 0.7), a.coil ? 1 : 0, 13 * s, i === 4 ? -1 : 1); else for (let k = 1; k < NODES; k++) { tx[k] = lerp(tx[k]!, rx, -p); ty[k] = lerp(ty[k]!, ry, -p); } quick = 50; }
        }
      }
      if (late < 1 && coilK < 0.4) for (let k = 1; k < NODES; k++) { tx[k] = lerp(rx, tx[k]!, 0.25 + 0.75 * late); ty[k] = lerp(ry, ty[k]!, 0.25 + 0.75 * late); }
      follow(a, rx, ry, dt, s, quick, seg);
    }

    // --- giọt nhớt: văng ra rồi bị hút về
    if (runK > 0.5) { dripIn -= dt; if (dripIn <= 0) { dripIn = 0.1; const a = c.arms[(rand() * c.arms.length) | 0]!; splash(a.px[N1]!, a.py[N1]!, 1, 26 * s, s * 0.8); } }
    for (const d of c.drops) {
      if (!d.on) continue;
      d.age += dt;
      const k = ramp(0.22, 0.7, d.age), dx = c.x - d.x, dy = c.y - d.y, dist = Math.hypot(dx, dy) || 1, drag = Math.exp(-3.4 * dt);
      d.vx = d.vx * drag + (dx / dist) * 2400 * s * k * dt; d.vy = d.vy * drag + ((dy / dist) * 2400 * s * k + 320 * s * (1 - k)) * dt;
      d.x += d.vx * dt; d.y += d.vy * dt;
      if ((d.age > 0.3 && dist < c.r) || d.age > 1.6) d.on = false;
    }
    for (const g of c.rings) if (g.on && (g.age += dt) > (g.big ? 0.6 : 0.34)) g.on = false;

    // --- nét mặt
    blinkIn -= dt; if (blinkIn <= 0) { blinkIn = 2.4 + rand() * 3.6; blinkAt = 0.16; } blinkAt = Math.max(0, blinkAt - dt);
    const lid = act === "sleep" ? 0 : act === "rest" ? 0.42 : act === "wake" ? ramp(0.1, 0.5, f.at) : 1;
    c.open = toward(c.open, lid * (blinkAt > 0 ? 1 - Math.sin((blinkAt / 0.16) * Math.PI) : 1), 34, dt);
    c.happy = toward(c.happy, act === "purr" ? 1 : 0, 12, dt);
    c.dizzy = toward(c.dizzy, act === "dizzy" && f.at > 1.2 && f.at < 3 ? 1 : 0, 12, dt);
    c.angry = toward(c.angry, act === "roar" || act === "charge" || act === "grip" ? 1 : act === "run" ? 0.6 : 0, 10, dt);
    const yawn = act === "wake" ? Math.sin(clamp((f.at - 0.25) / 0.9, 0, 1) * Math.PI) * 0.55 : 0;
    c.jaw = toward(c.jaw, act === "roar" ? roarK : yawn, 26, dt);
    c.glow = toward(c.glow, act === "sleep" ? 0 : act === "charge" ? 0.5 + 0.5 * f.charge : act === "roar" || act === "load" ? 1 : 0.4 + 0.1 * breath, 7, dt);
    ready = true;
  }

  /** Lò xo từng đốt: gốc cứng, ngọn mềm và trễ; đốt sau không bao giờ rời đốt trước quá xa. */
  function follow(a: Arm, rx: number, ry: number, dt: number, s: number, quick: number, seg: number): void {
    const { px, py, vx, vy } = a;
    if (!ready || Math.hypot(px[0]! - rx, py[0]! - ry) > 400 * s) { for (let k = 0; k < NODES; k++) { px[k] = tx[k]!; py[k] = ty[k]!; vx[k] = 0; vy[k] = 0; } return; }
    const n = Math.max(1, Math.ceil(dt / 0.009)), h = dt / n;
    for (let k = 1; k < NODES; k++) {
      const u = k / N1, w = lerp(27, 11.5, u) + quick, damp = 1.25 * w, carry = lerp(0.95, 0.45, u);
      let x = px[k]! + bx * carry, y = py[k]! + by * carry, a1 = vx[k]!, b1 = vy[k]!;
      const gx = tx[k]!, gy = ty[k]!;
      for (let i = 0; i < n; i++) { a1 += ((gx - x) * w * w - a1 * damp) * h; b1 += ((gy - y) * w * w - b1 * damp) * h; x += a1 * h; y += b1 * h; }
      px[k] = x; py[k] = y; vx[k] = a1; vy[k] = b1;
    }
    px[0] = rx; py[0] = ry;
    // đang vươn thì dáng dài hơn lúc nghỉ: lấy theo chính dáng đang muốn có
    let want = 0; for (let k = 1; k < NODES; k++) want += Math.hypot(tx[k]! - tx[k - 1]!, ty[k]! - ty[k - 1]!);
    const most = Math.max(seg, want / N1) * 1.35, R = REACH * s;
    for (let k = 1; k < NODES; k++) {
      let dx = px[k]! - px[k - 1]!, dy = py[k]! - py[k - 1]!; const l = Math.hypot(dx, dy);
      if (l > most) { px[k] = px[k - 1]! + (dx / l) * most; py[k] = py[k - 1]! + (dy / l) * most; }
      dx = px[k]! - c.x; dy = py[k]! - c.y; const d = Math.hypot(dx, dy);
      if (d > R) { px[k] = c.x + (dx / d) * R; py[k] = c.y + (dy / d) * R; }
    }
  }
  return c;
}

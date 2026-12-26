// Mèo đen và chó con: bộ xương 3D nhỏ (trước, phải, cao) xoay được mọi hướng rồi chiếu xuống màn hình. Chân bước theo chu kỳ có pha (đi bốn nhịp, chạy hai nhịp) nên luôn liền mạch,
// tư thế trộn mềm giữa đứng, ngồi, nằm, cuộn tròn, vươn vai, rình, lăn, ngã ngửa. Cùng một "não" với Venom (brain.ts). Thuần.
import { TILT, type Ring } from "./venom-pet";
import type { SymbiFrame, SymbiKind } from "./types";

export type BeastKind = Exclude<SymbiKind, "venom">;
export const TAIL = 10;
/** hệ số chiếu của chiều cao */
export const RISE = 0.87;
const TAU = Math.PI * 2;
/** cú đập: lấy đà tới đây thì chạm */
export const SLAP = { sec: 0.44, hit: 0.24 } as const;
/** khác nhau giữa hai loài: cỡ đầu, độ dài một đốt đuôi, đuôi dựng thêm, nhịp vẫy khi vui */
const BODY: Record<BeastKind, { head: number; tail: number; lift: number; wag: number }> = {
  cat: { head: 14.6, tail: 4.5, lift: 0.35, wag: 1.7 },
  dog: { head: 14.2, tail: 2.6, lift: 0.75, wag: 11 },
};

const KEYS = ["pf", "pu", "cf", "cu", "hf", "hu", "tuck", "tl", "tc", "ts", "ear", "hp", "roll", "wrap"] as const;
type Pose = Record<(typeof KEYS)[number], number>;
/** pf/pu: hông (trước, cao); cf/cu: ngực; hf/hu: đầu; tuck: co chân; tl/tc/ts: đuôi (nâng, cong, sang bên); ear: cụp tai; hp: ngửa đầu; roll: nằm ngửa; wrap: đuôi quấn quanh người */
const pose = (pf: number, pu: number, cf: number, cu: number, hf: number, hu: number, o: Partial<Pose> = {}): Pose => ({ pf, pu, cf, cu, hf, hu, tuck: 0, tl: 0.75, tc: 0.13, ts: 0, ear: 0, hp: 0, roll: 0, wrap: 0, ...o });
const POSES = {
  stand: pose(-9.5, 15.5, 8, 16.5, 14, 30.5),
  prowl: pose(-10, 15.5, 9, 15.5, 17, 27, { tl: 0.55, tc: 0.13 }),
  run: pose(-12, 16, 11, 16.5, 20.5, 25.5, { tl: 0.1, tc: 0.03, ear: 0.5 }),
  sit: pose(-6, 10.5, 1.5, 19, 5, 34.5, { tl: -0.1, wrap: 1 }),
  loaf: pose(-8, 9.3, 5.5, 9.8, 12, 20, { tuck: 0.9, tl: -0.1, wrap: 1.12 }),
  curl: pose(-7.5, 9, 5, 9, 12.5, 12.5, { tuck: 1, tl: -0.1, wrap: 1.35, ear: 0.15 }),
  stretch: pose(-11, 19, 8.5, 9.6, 17, 15.5, { tl: 1.25, tc: 0.12, ear: 0.15 }),
  crouch: pose(-9.5, 15, 7.5, 11, 15.5, 19.5, { tl: 0.3, tc: 0.1, ear: 0.1 }),
  call: pose(-9.5, 15.5, 7, 18, 11.5, 33.5, { tl: 0.95, tc: 0.06, ear: 0.2, hp: 0.42 }),
  rear: pose(-8, 13, 0.5, 26, 1.5, 42, { tl: 0.45, tc: 0.1, hp: 0.12 }),
  /** ngay sau khi vỗ: rạp ngực, chúi đầu theo chân, mông vẫn cao */
  pounce: pose(-10, 15.5, 8.5, 9.8, 15.5, 21, { tl: 0.85, tc: 0.09, hp: -0.1 }),
  ball: pose(-4.5, 12, 4.5, 12, 7.5, 13, { tuck: 1, tl: 0.2, tc: 0.4, ear: 0.6 }),
  flop: pose(-9, 10, 7.5, 10, 18, 10, { tuck: 0.35, roll: 1, tl: 0, tc: 0.12, ear: 0.2 }),
} satisfies Record<string, Pose>;

export interface Paw { front: boolean; side: number; strike: number; hx: number; hy: number; grip: number;
  /** độ sâu của khớp trên: dương = phía gần người xem, vẽ trước thân */
  z: number; /** bàn chân so với thân */ rx: number; ry: number;
  /** khớp trên, gối, bàn chân (màn hình) */
  jx: number; jy: number; kx: number; ky: number; px: number; py: number }
export type MoteKind = "heart" | "dust" | "zzz";
export interface Mote { on: boolean; kind: MoteKind; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number }
export interface Spot { x: number; y: number; r: number }

/** ngọn tai so với gốc, và gốc tai trên màn hình */
export interface EarTip { x: number; y: number; vx: number; vy: number; rx: number; ry: number }

export interface Beast {
  readonly kind: BeastKind;
  readonly paws: Paw[]; readonly motes: Mote[]; readonly rings: Ring[];
  readonly tail: { x: Float32Array; y: Float32Array };
  hip: Spot; chest: Spot; head: Spot;
  /** hướng đầu trong không gian: xoay quanh trục đứng, ngửa, nghiêng */
  headYaw: number; headPitch: number; headRoll: number;
  yaw: number; ear: number; blink: number; happy: number; dizzy: number; mouth: number; pupil: number; sleepy: number; look: { x: number; y: number };
  /** tai rủ của chó: hai ngọn có quán tính (trái, phải) */
  readonly flaps: readonly [EarTip, EarTip];
  /** gốc đuôi nằm phía gần người xem (nhìn từ sau lưng) */
  tailNear: boolean;
  /** 0..1: đang chờ máy; pant: đang thè lưỡi; lick: đang liếm chân */
  wait: number; pant: number; lick: number; shaking: number;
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
/** cú vỗ: chồm dậy đưa chân lên ngang đầu, giáng xuống nhanh dần rồi chạm, tì giữ một nhịp, thu về mềm */
const punch = (u: number) => (u < 0.1 ? 0 : u < SLAP.hit ? ((u - 0.1) / (SLAP.hit - 0.1)) ** 2 : u < 0.55 ? 1 : 1 - ease((u - 0.55) / 0.45));
/** độ giơ chân: lên ngay từ khung đầu, nhường chỗ cho cú giáng */
const lifted = (u: number) => (u < 0.13 ? ease(u / 0.13) : u < SLAP.hit ? 1 - ((u - 0.13) / (SLAP.hit - 0.13)) ** 2 : 0);
/** pha của từng chân (trước trái, trước phải, sau phải, sau trái): đi bốn nhịp, chạy thì hai chân trước và hai chân sau gần như cùng lúc */
const WALK = [0.25, 0.75, 0.5, 0] as const, RUN = [0.5, 0.6, 0.08, 0] as const;
/** nhịp chân (vòng/giây) theo tốc độ: đi thong thả, chạy cũng không quá nhanh để mắt còn kịp thấy từng bước */
const cadence = (v: number) => 1.1 + 2.1 * (1 - Math.exp(-v / 330));

export function createBeast(kind: BeastKind, rand: () => number): Beast {
  const own = BODY[kind], dog = kind === "dog";
  const cur: Pose = { ...POSES.sit }, via: Pose = { ...POSES.sit };
  let yaw = 1.1, yawV = 0, spun = 0, last = "", gait = 0, flip = 0, blinkIn = 2, hop = -1, moteWait = 0, ready = false, scale = 1, hv = 0, hvV = 0, pv = 0, fidget = 5, fid = -1, lean = 0, leanTo = 0, calmFor = 9, mx = 0, my = 0, stride = 0, dirX = 1, dirY = 0, moving = false, nod = 0, headVX = 0, headVY = 0, headX = 0, headY = 0, tox = 0, toy = 0, turnTo = 0, neck = 0, sitK = 1, footF = 2;
  // biến đổi hiện hành: xoay quanh trục đứng, lộn (pitch) và ngửa (roll) quanh tâm thân
  let cy = 1, sy = 0, cp = 1, sp = 0, cr = 1, sr = 0, mid = 14, ox = 0, oy = 0, up = 0;
  const v3 = { x: 0, y: 0, z: 0 };

  const cat: Beast = {
    kind,
    paws: [[true, -1], [true, 1], [false, 1], [false, -1]].map(([front, side]) => ({ front: front as boolean, side: side as number, z: 0, rx: 0, ry: 0, strike: -1, hx: 0, hy: 0, grip: 0, jx: 0, jy: 0, kx: 0, ky: 0, px: 0, py: 0 })),
    motes: Array.from({ length: 18 }, () => ({ on: false, kind: "dust" as MoteKind, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 1 })),
    rings: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, age: 0, big: false })),
    tail: { x: new Float32Array(TAIL), y: new Float32Array(TAIL) },
    hip: { x: 0, y: 0, r: 9 }, chest: { x: 0, y: 0, r: 9 }, head: { x: 0, y: 0, r: 13 },
    headYaw: 0, headPitch: 0, headRoll: 0, yaw: 0, ear: 0, blink: 1, happy: 0, dizzy: 0, mouth: 0, pupil: 0.5, sleepy: 0, look: { x: 0, y: 0 },
    flaps: [{ x: 0, y: 0, vx: 0, vy: 0, rx: 0, ry: 0 }, { x: 0, y: 0, vx: 0, vy: 0, rx: 0, ry: 0 }], tailNear: false, wait: 0, pant: 0, lick: 0, shaking: 0, x: 0, ground: 0, high: 0, time: 0, frame: null, step, onHead,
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
      if (act === "purr" || act === "dizzy") spun = 0;
      moteWait = 0; last = act;
    }

    // --- hướng quay: theo đường đi, đứng yên thì nhìn con trỏ
    // hướng đi lấy từ vận tốc đã làm mềm, có ngưỡng vào/ra riêng nên không lắc qua lắc lại khi chuột rê chậm
    mx = toward(mx, f.vx, 14, dt); my = toward(my, f.vy, 14, dt);
    const mv = Math.hypot(mx, my); moving = mv > (moving ? 26 : 55); calmFor = v > 14 ? 0 : calmFor + dt;
    let aim = moving ? Math.atan2((my < 0 ? my * ramp(60, 190, -my) : my) / TILT, mx) : Math.atan2(lookY / TILT, lookX);
    if (act === "rest" || act === "sleep" || act === "purr" || act === "load") aim = Math.cos(aim) < 0 ? Math.PI - 0.85 : 0.85;
    if (act === "grip" || act === "charge") aim = Math.cos(aim) < 0 ? Math.PI - Math.max(0.3, Math.asin(Math.sin(aim))) : Math.max(0.3, Math.asin(Math.sin(aim)));
    if (act === "roar" || act === "wake" || act === "scroll") { const q = act === "scroll" ? 0.18 : 0.85; aim = Math.cos(aim) < 0 ? Math.PI - q : q; }
    // đứng yên: thân quay chéo ra ngoài, luôn thấy mặt
    const poised = act === "idle" && calmFor > 0.3;
    if (poised) { const q = Math.abs(lookX) < 26 * s ? 1.2 : 0.95; aim = Math.cos(aim) < 0 ? Math.PI - q : q; }
    if (act !== "dizzy") {
      const turnRate = lerp(9, 13, ramp(200, 500, v));
      let turn = wrap(aim - yaw);
      // quay ngược hẳn lại: luôn xoay mặt về phía người xem, không quay lưng
      if (Math.abs(turn) > 2.2 && Math.sin(aim) > -0.5 && Math.sin(yaw) > -0.5) turn = (Math.cos(yaw) > 0 ? 1 : -1) * Math.abs(turn);
      yawV += (turn * turnRate * turnRate - yawV * 1.9 * turnRate) * dt; yawV = clamp(yawV, -16, 16); yaw = wrap(yaw + yawV * dt);
    }
    const spinTo = act === "purr" ? ease(clamp((f.at - 0.2) / 2, 0, 1)) * TAU : act === "dizzy" ? ease(clamp(f.at / 1.05, 0, 1)) * TAU * 2 : 0;
    spun = act === "purr" || act === "dizzy" ? spinTo : 0;
    cat.yaw = yaw + spun;

    // --- tư thế
    const gallop = ramp(300, 560, v), sitting = calmFor > 0.3 && (act === "idle" || act === "load" || act === "purr" || act === "rest" || act === "sleep");
    let to: Pose = calmFor < 0.3 ? (v < 110 ? POSES.stand : POSES.prowl) : POSES.sit;
    if (gallop > 0.5) to = POSES.run;
    if (act === "grip" || (act === "wake" && f.at > 0.22 && f.at < 1.25)) to = POSES.stretch;
    else if (act === "wake") to = f.at < 0.3 ? POSES.loaf : POSES.stand;
    else if (act === "charge") to = POSES.crouch;
    else if (act === "roar") to = POSES.call;
    else if (act === "scroll") to = POSES.ball;
    else if (act === "dizzy") to = f.at < 0.95 ? POSES.stand : f.at < 2.6 ? POSES.flop : POSES.sit;
    else if (act === "sleep") to = f.at < 0.8 ? POSES.loaf : POSES.curl;
    else if (act === "rest") to = POSES.loaf;
    // bấm: chồm lên lấy đà rồi vỗ xuống
    let slap = -1; for (const p of cat.paws) slap = Math.max(slap, p.strike);
    if (slap >= 0 && act !== "grip") to = slap < SLAP.hit * 0.6 ? POSES.rear : slap < 0.55 ? POSES.pounce : POSES.stand;
    const rate = slap >= 0 ? (slap < 0.55 ? 30 : 13) : act === "scroll" || act === "roar" || act === "run" ? 15 : act === "sleep" || act === "rest" ? 4.5 : 10;
    // hai tầng làm mềm: vào và ra khỏi tư thế đều êm, không khựng ở khung đầu
    for (const k of KEYS) { const q = (k === "roll" ? 8 : rate) * 1.9; via[k] = toward(via[k], to[k], q, dt); cur[k] = toward(cur[k], via[k], q, dt); }

    // lò xo dọc: hụp xuống khi dừng gấp, nảy khi tiếp đất
    const acc = clamp((v - pv) / Math.max(dt, 0.004), -6000, 6000); pv = v;
    hvV += (-hv * 240 - hvV * 15 + acc * 0.03) * dt; hv = clamp(hv + hvV * dt, -5, 5);
    if (hop >= 0) { hop += dt / 0.42; if (hop >= 1) { hop = -1; hvV -= 60; } }
    const jump = hop >= 0 ? Math.sin(hop * Math.PI) * 20 : dog && act === "purr" ? Math.sin(f.at * 7.5) ** 2 * 5 : 0;
    flip = act === "scroll" ? flip + f.spin * TAU * dt : toward(flip - TAU * Math.round(flip / TAU), 0, 12, dt);
    gait = (gait + dt * cadence(v) * TAU) % TAU;
    stride = toward(stride, ramp(8, 90, v) + 0.35 * clamp(Math.abs(yawV) / 6, 0, 1) * (1 - ramp(8, 90, v)), 12, dt);
    if (mv > 12) { dirX = toward(dirX, mx / Math.hypot(mx, my / TILT), 14, dt); dirY = toward(dirY, my / TILT / Math.hypot(mx, my / TILT), 14, dt); }
    const lope = Math.sin(gait) * gallop, bunch = Math.cos(gait) * gallop * 3.2;
    up = jump + (0.5 + 0.5 * lope) * gallop * 5 + Math.sin(gait * 2) * 0.55 * stride * (1 - gallop) + Math.abs(hv) * 0.2 + (act === "dizzy" && f.at < 1 ? 2 : 0);
    const pitch = -flip + lope * 0.17 + (hop >= 0 ? (0.5 - hop) * 0.9 : 0), roll = cur.roll * Math.PI * 0.94;
    cy = Math.cos(cat.yaw); sy = Math.sin(cat.yaw); cp = Math.cos(pitch); sp = Math.sin(pitch); cr = Math.cos(roll); sr = Math.sin(roll);
    mid = lerp((cur.pu + cur.cu) / 2, 10, cur.roll);
    const lunge = cat.paws.reduce((n, p) => (p.strike >= 0 ? Math.max(n, punch(p.strike)) : n), 0) * 1, ld = Math.hypot(lookX, lookY) || 1, near = Math.max(lunge, act === "grip" ? 1 : 0) * clamp(ld - 44 * s, 4 * s, 28 * s);
    leanTo = toward(leanTo, near, 55, dt); lean = toward(lean, leanTo, 55, dt);
    ox = f.x + (lookX / ld) * lean; oy = f.y + 21 * sc + (lookY / ld) * lean * 0.7; cat.x = ox; cat.ground = oy; cat.high = up * s;

    // --- thân
    const breath = Math.sin(T * (act === "sleep" ? 1.6 : 2.6)) * (act === "sleep" ? 0.7 : 0.35), wig = act === "charge" ? Math.sin(T * 17) * 2.6 * Math.min(1, f.at * 1.5) : act === "purr" ? Math.sin(T * 6) * 1.2 : v > 14 && gallop < 0.5 ? Math.sin(gait) * 1.2 * stride : 0;
    const arch = act === "purr" ? 0 : -hv * 0.5;
    put(cur.pf + bunch, wig, cur.pu + breath * 0.5 + arch); cat.hip.x = v3.x; cat.hip.y = v3.y; cat.hip.r = (9.7 + breath * 0.3 + (sitting ? 1.9 : 0)) * s;
    put(cur.cf - bunch, -wig * 0.35, cur.cu + breath - arch * 0.5); cat.chest.x = v3.x; cat.chest.y = v3.y; cat.chest.r = ((dog ? 9.6 : 9) + breath * 0.35) * s;
    // cuộn tròn ngủ: đầu gối sang một bên
    const curled = act === "sleep" ? ramp(0.8, 1.8, f.at) * 0.45 : 0;
    put(cur.hf - 2 * curled, 7 * curled + (act === "dizzy" && f.at > 1 ? Math.sin(T * 5) : 0), cur.hu + breath * 0.8 - arch * 0.8 + (act === "purr" ? Math.sin(T * 12) * 0.6 : 0)); cat.head.x = v3.x; cat.head.y = v3.y; cat.head.r = own.head * s;

    // --- đầu nhìn theo con trỏ (hoặc theo đốm sáng khi chờ), cổ chỉ xoay được chừng ấy
    cat.wait = toward(cat.wait, act === "load" ? 1 : 0, 9, dt);
    // chờ máy: mắt đảo theo vòng xoay trên đầu
    const wx = Math.cos(T * 5.2), wy = Math.sin(T * 5.2), gx = act === "load" ? cat.head.x + wx * 26 * s : f.cx, gy = act === "load" ? cat.head.y - (24 - wy * 8) * s : f.cy, dx = gx - cat.head.x, dy = gy - cat.head.y, dl = Math.hypot(dx, dy) || 1;
    // lúc rảnh: mèo liếm chân, chó nghiêng đầu ngạc nhiên
    if (act === "idle" && v < 14 && fid < 0 && slap < 0) { fidget -= dt; if (fidget <= 0) fid = 0; }
    if (fid >= 0) { fid += dt / (dog ? 1.7 : 2.4); if (fid >= 1 || act !== "idle" || v > 14 || slap >= 0) { fid = -1; fidget = 4 + rand() * 6; } }
    const fidK = fid < 0 ? 0 : Math.min(1, Math.sin(fid * Math.PI) * 2.2);
    cat.lick = toward(cat.lick, dog ? 0 : fidK, 14, dt);
    const still = act === "sleep" || act === "dizzy" || act === "roar" || act === "purr" || act === "scroll";
    // mặt luôn chếch ra ngoài đủ để thấy cả hai mắt; chỉ khi chạy lên trên mới quay lưng
    let face = Math.atan2(dy / 0.6, dx); const low = poised || act === "load" || act === "rest" ? 1.1 : Math.sin(aim) > -0.35 ? 0.62 : -9;
    if (low > 0) { const q = Math.max(low, Math.asin(clamp(Math.sin(face), -1, 1))); face = Math.cos(face) < 0 ? Math.PI - q : q; }
    const want = still ? 0 : clamp(wrap(face - cat.yaw), -1.15, 1.15) * (act === "rest" ? 0.35 : 1) * (1 - cat.lick);
    turnTo = toward(turnTo, want + curled * 0.7, 24, dt); neck = toward(neck, turnTo, 24, dt); cat.headYaw = cat.yaw + neck + (act === "dizzy" ? Math.sin(T * 4) * 0.05 : 0);
    nod = toward(nod, cur.hp + (still ? 0 : clamp(-dy / dl, -0.5, 0.6) * 0.45) + curled * 0.42- (pitch + flip) * 0.4 - (act === "sleep" ? 0.12 : 0) - cat.lick * (0.35 + 0.12 * Math.sin(T * 13)), 14, dt); cat.headPitch = nod + flip;
    cat.headRoll = toward(cat.headRoll, act === "purr" ? Math.sin(T * 4.2) * 0.24 : act === "dizzy" ? roll * 0.42 : act === "idle" ? Math.sin(T * 0.6) * 0.09 + (dog ? fidK * 0.36 : cat.lick * 0.16) : curled * 0.3, 10, dt);
    cat.look.x = toward(cat.look.x, still ? 0 : clamp(dx / (45 * s), -1, 1), 16, dt); cat.look.y = toward(cat.look.y, still ? 0 : clamp(dy / (45 * s), -1, 1), 16, dt);

    // --- chân
    sitK = toward(sitK, sitting ? 1 : 0, 11, dt); footF = toward(footF, cur.tuck > 0.5 ? 4 : act === "grip" || (act === "wake" && to === POSES.stretch) ? 9 : 2, 14, dt);
    for (const b of f.hits) {
      const both = b === "middle", d = Math.hypot(lookX, lookY) || 1, k = Math.min(1, (68 * s) / d);
      for (const p of cat.paws) if (p.front && (both || (b === "left") === (p.side < 0)) && (p.strike < 0 || p.strike > 0.4)) { p.strike = 0; p.hx = f.x + lookX * k + (both ? p.side * 4 * s : 0); p.hy = f.y + lookY * k; }
    }
    const air = clamp(Math.max(cur.tuck, cur.roll * 1.4, act === "scroll" ? 1 : 0, ramp(0, 5, jump)), 0, 1), reach = lerp(7.5, 14, gallop) * stride, raise = lerp(4.6, 7.5, gallop) * stride, hopping = ramp(0, 5, jump);
    for (let i = 0; i < 4; i++) {
      const p = cat.paws[i]!, jf = p.front ? cur.cf + 1.5 : cur.pf + lerp(-1, 2, sitK), jr = p.side * (p.front ? 5 : 6);
      put(jf, jr, (p.front ? cur.cu : cur.pu) - 3.5); p.jx = v3.x; p.jy = v3.y; p.z = v3.z;
      // chỗ đứng trên mặt đất, tính theo hướng thân
      const hf = p.front ? cur.cf + footF : cur.pf + lerp(-1, 8, sitK), hr = p.side * (p.front ? 5.2 : lerp(5.2, 8.5, sitK));
      const ax = p.front ? ox : ox - (lookX / ld) * lean * 0.6, ay = p.front ? oy : oy - (lookY / ld) * lean * 0.42, hx = ax + (hf * cy - hr * sy) * s, hy = ay + (hf * sy + hr * cy) * TILT * s;
      // chu kỳ bước: chống (lùi về sau) rồi vung (nhấc lên, đưa ra trước); sin/cos nên không có chỗ gãy
      let shift = RUN[i]! - WALK[i]!; shift -= Math.round(shift);
      const ph = gait + (WALK[i]! + shift * gallop) * TAU, swing = Math.max(0, -Math.sin(ph)), fore = Math.cos(ph) * reach;
      let x = hx + dirX * fore * s, y = hy + (dirY * fore * TILT - swing * swing * raise - gallop * (0.5 + 0.5 * lope) * 3.4) * s;
      if (air > 0.02) {
        const kick = cur.roll > 0.4 ? Math.sin(T * 9 + i * 1.7) * 3 : 0;
        put(jf + (p.front ? 6 : 4) * (1 - cur.roll) + (p.front ? 1.5 : -2) * cur.roll + kick, jr * 0.9, lerp((p.front ? cur.cu : cur.pu) - 11 - 8 * cur.roll, lerp(2.5, 9, hopping), lerp(0.5, 1, hopping)) + kick);
        if (cur.roll < 0.3 && act !== "scroll" && hopping < 0.05) { v3.y = Math.min(v3.y, hy); }
        x = lerp(x, v3.x, air); y = lerp(y, v3.y, air);
      }
      p.grip = toward(p.grip, act === "grip" && p.front ? 1 : 0, 16, dt);
      if (p.grip > 0.01) { const d = Math.hypot(f.cx - p.jx, f.cy - p.jy) || 1, k = Math.min(1, (46 * s) / d); x = lerp(x, p.jx + (f.cx - p.jx) * k + p.side * 3.5 * s, p.grip); y = lerp(y, p.jy + (f.cy - p.jy) * k, p.grip); }
      // liếm chân: nhấc một chân trước lên gần miệng
      if (cat.lick > 0.02 && p.front && p.side > 0) { onHead(0.1, -0.78, 1.05, v3); x = lerp(x, v3.x, cat.lick); y = lerp(y, v3.y + (2 + Math.sin(T * 13)) * s, cat.lick); }
      let fast = 40;
      if (p.strike >= 0) {
        const was = p.strike; p.strike += dt / SLAP.sec;
        if (was < SLAP.hit && p.strike >= SLAP.hit && !(p.side > 0 && cat.paws[0]!.strike >= SLAP.hit && cat.paws[0]!.strike < SLAP.hit + 0.1)) ring(p.hx, p.hy, false);
        if (p.strike >= 1) p.strike = -1; else { const k = punch(p.strike), w = lifted(p.strike), side = Math.cos(cat.yaw);
          // giơ lên ngang má rồi vòng xuống theo cung, bàn chân luôn đi trước thân
          x = lerp(x, cat.head.x + (side * 13 + p.side * Math.sin(cat.yaw) * -9) * s, w); y = lerp(y, cat.head.y - (1 - 5 * Math.abs(Math.sin(cat.yaw))) * s, w); x = lerp(x, p.hx, k); y = lerp(y, p.hy, k); fast = 90; }
      }
      // làm mềm so với thân, nên chạy nhanh mấy chân cũng không bị kéo lê
      p.rx = ready ? toward(p.rx, x - ox, fast, dt) : x - ox; p.ry = ready ? toward(p.ry, y - oy, fast, dt) : y - oy; p.px = ox + p.rx; p.py = oy + p.ry;
      // gối: gập ra trước với chân trước, ra sau với chân sau; duỗi thẳng khi vươn
      const ax2 = (p.jx + p.px) / 2, ay2 = (p.jy + p.py) / 2, span = Math.hypot(p.px - p.jx, p.py - p.jy), bend = Math.max(0, 13 * s - span) * 0.45 + (p.front ? 0.6 : 2.4) * s;
      const q = (p.front ? 1 : -1) * bend; p.kx = ax2 + cy * q; p.ky = ay2 + sy * q * TILT;
    }

    // --- đuôi: mỗi đốt đuổi theo đường dẫn, càng ra ngọn càng trễ
    const glad = dog && act !== "sleep" && act !== "dizzy" ? (act === "purr" ? 1 : act === "rest" ? 0.25 : 0.6) : 0;
    const wag = (dog ? Math.sin(T * (act === "purr" ? 19 : own.wag)) * 0.2 * glad : Math.sin(T * (act === "charge" ? 9 : act === "purr" ? 5 : own.wag)) * (act === "charge" ? 0.16 : 0.085)) + (act === "roar" ? Math.sin(T * 30) * 0.03 : 0);
    const wrapT = dog ? 0 : cur.wrap, lift = own.lift * (1 - gallop * 0.6) * (1 - cur.roll) * (act === "sleep" ? 0 : 1); const behind = ramp(0.1, 0.85, -sy); let F = cur.pf + bunch - 7, R = 0, U = cur.pu + (sitting ? -2 : 2.5), el = dog ? clamp(cur.tl + lift, act === "sleep" ? -0.1 : 0.4, 1.25) * (1 - 0.75 * behind) : (cur.tl + lift) * (1 - 0.35 * behind), az = Math.PI + wag;
    const tdx = ox - tox, tdy = oy - toy; tox = ox; toy = oy; put(F, 0, U); cat.tailNear = v3.z > 3;
    for (let i = 0; i < TAIL; i++) {
      cat.tail.x[i]! += tdx * (1 - i * 0.035); cat.tail.y[i]! += tdy * (1 - i * 0.035);
      put(F, R, Math.max(cur.roll > 0.3 ? -99 : 2, U));
      const k = 34 - i * 2.2;
      cat.tail.x[i] = ready ? toward(cat.tail.x[i]!, v3.x, i ? k : 200, dt) : v3.x; cat.tail.y[i] = ready ? toward(cat.tail.y[i]!, v3.y, i ? k : 200, dt) : v3.y;
      // đuôi không bao giờ bị kéo dài quá một đốt rưỡi
      if (i) { const px = cat.tail.x[i]! - cat.tail.x[i - 1]!, py = cat.tail.y[i]! - cat.tail.y[i - 1]!, l = Math.hypot(px, py), m = own.tail * 1.06 * s; if (l > m) { cat.tail.x[i] = cat.tail.x[i - 1]! + (px / l) * m; cat.tail.y[i] = cat.tail.y[i - 1]! + (py / l) * m; } }
      el += lerp(cur.tc * (dog ? 0.9 * (1 - cur.tuck) : 0.75) + Math.sin(T * 1.3 - i * 0.5) * 0.03, 0, wrapT); az += wag * (dog ? 0.25 : 0.9) - wrapT * 0.33;
      const L = lerp(own.tail, 4.9, wrapT), h = Math.cos(el * (1 - wrapT)); F += Math.cos(az) * h * L; R += Math.sin(az) * h * L; U = lerp(U + Math.sin(el) * L, 3, wrapT * 0.6);
    }

    // --- nét mặt
    blinkIn -= dt; if (blinkIn < -0.16) blinkIn = 2 + rand() * 3.5;
    cat.sleepy = toward(cat.sleepy, act === "sleep" ? 1 : act === "rest" ? 0.45 : act === "wake" ? 1 - ramp(0.05, 0.3, f.at) + 0.8 * Math.sin(clamp((f.at - 0.35) / 0.8, 0, 1) * Math.PI) : 0, 8, dt);
    cat.blink = (1 - cat.sleepy) * (blinkIn < 0 ? 1 - Math.sin((-blinkIn / 0.16) * Math.PI) : 1);
    cat.happy = toward(cat.happy, act === "purr" ? 1 : 0, 12, dt);
    cat.dizzy = toward(cat.dizzy, act === "dizzy" && f.at > 0.5 && f.at < 2.9 ? 1 : 0, 12, dt);
    const yawn = act === "wake" ? Math.sin(clamp((f.at - 0.3) / 0.85, 0, 1) * Math.PI) * 0.8 : 0;
    cat.pant = toward(cat.pant, dog && (act === "purr" || act === "run" || (act === "idle" && f.at > 1.2 && fid < 0)) ? 1 : 0, 8, dt);
    cat.shaking = toward(cat.shaking, act === "purr" ? 1 : 0, 10, dt);
    cat.mouth = toward(cat.mouth, act === "roar" ? (dog ? Math.max(0, Math.sin(clamp(f.at / 0.26, 0, 1) * Math.PI), Math.sin(clamp((f.at - 0.4) / 0.28, 0, 1) * Math.PI)) : Math.sin(clamp(f.at / 0.85, 0, 1) * Math.PI) ** 0.6) : yawn, 22, dt);
    cat.pupil = toward(cat.pupil, act === "charge" || act === "load" || act === "grip" ? 1 : gallop > 0.5 || act === "roar" ? 0.22 : 0.55, 8, dt);
    cat.ear = toward(cat.ear, cur.ear + (Math.sin(T * 0.83) > 0.985 ? 0.5 : 0), 20, dt);

    // --- tai rủ: con lắc tính ngay trong hệ của đầu; đầu tăng tốc thì tai văng ngược lại, tốc độ đều thì chỉ hơi bạt về sau
    if (dog) {
      const hvx = ready ? (cat.head.x - headX) / dt : 0, hvy = ready ? (cat.head.y - headY) / dt : 0, jx = clamp(hvx - headVX, -260, 260), jy = clamp(hvy - headVY, -260, 260);
      headX = cat.head.x; headY = cat.head.y; headVX = hvx; headVY = hvy;
      for (let i = 0; i < 2; i++) {
        const q = cat.flaps[i]!, side = i ? 1 : -1;
        onHead(side * 1.62, 0.42, 0.98, v3); const rx = v3.x - cat.head.x, ry = v3.y - cat.head.y, out = clamp(rx / (cat.head.r || 1), -1, 1);
        // hướng thõng: xuống dưới, hơi xòe; khi nằm ngửa thì đổ theo đầu
        const wx2 = (out * 2.6 - clamp(f.vx * 0.011, -8, 8)) * s, wy2 = (14 - 5.5 * cur.ear - Math.min(6, v * 0.007)) * s * (cur.roll > 0.5 ? 0.35 : 1);
        if (!ready) { q.x = wx2; q.y = wy2; q.vx = q.vy = 0; }
        q.vx -= jx * 0.55; q.vy -= jy * 0.4;
        const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
        for (let k = 0; k < n; k++) { q.vx += ((wx2 - q.x) * 300 - q.vx * 17) * h; q.vy += ((wy2 - q.y) * 300 - q.vy * 17) * h; q.x += q.vx * h; q.y += q.vy * h; }
        // tai có độ dài: không co rúm, không dãn
        const l = Math.hypot(q.x, q.y) || 1, m = clamp(l, 10.5 * s, 15.5 * s); q.x *= m / l; q.y *= m / l; q.rx = cat.head.x + rx; q.ry = cat.head.y + ry;
      }
    }

    // --- tim, sao, bụi, tiếng thở
    moteWait -= dt;
    if (moteWait <= 0 && !f.calm) {
      const top = cat.head.y - cat.head.r * 1.3;
      if (act === "purr") { moteWait = 0.32; mote("heart", cat.head.x + (rand() - 0.5) * 34 * s, top, (rand() - 0.5) * 14 * s, -32 * s, 1.2, (3.4 + rand() * 2) * s); }
      else if (act === "sleep") { moteWait = 1.5; mote("zzz", cat.head.x + 8 * s, top + 6 * s, 9 * s, -15 * s, 2.4, 4.6 * s); }
      else if (gallop > 0.6) { moteWait = 0.085; mote("dust", cat.hip.x, oy, -f.vx * 0.08 + (rand() - 0.5) * 30 * s, -14 * s, 0.42, (2.4 + rand() * 2) * s); }
      else moteWait = 0.1;
    }
    for (const m of cat.motes) if (m.on) { m.age += dt; m.x += m.vx * dt; m.y += m.vy * dt; if (m.kind === "zzz" && act !== "sleep") m.age += dt * 5; if (m.age > m.life) m.on = false; }
    for (const g of cat.rings) if (g.on && (g.age += dt) > (g.big ? 0.6 : 0.36)) g.on = false;
    ready = true;
  }
  return cat;
}

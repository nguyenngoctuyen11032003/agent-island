// Mèo đen và chó con: bộ xương 3D (trước, phải, cao) xoay được mọi hướng rồi chiếu xuống màn hình; draw-beast.ts nặn khối lên trên. Bàn chân chống khóa trên mặt đất (gait.ts), chân gập bằng IK,
// tư thế trộn mềm giữa đứng, ngồi, nằm, cuộn tròn, vươn vai, rình, nằm nghiêng. Cùng một "não" với Umbra (brain.ts). Thuần.
import { KEYS, type Pose } from "./beast-pose";
import { CAT_BODY } from "./cat-body";
import { createDogMood, DOG_BODY, type DogMood, type V3 } from "./dog-body";
import { bend, createGait, type P3 } from "./gait";
import type { Ring } from "./venom-pet";
import { POUNCE_AT, WHIM_SEC, type SymbiFrame, type SymbiKind, type SymbiWhim } from "./types";

export type BeastKind = Exclude<SymbiKind, "venom">;
export const TAIL = 10;
/** góc nhìn chung: mặt đất bị ép theo chiều sâu, chiều cao ngắn lại một chút */
export const LEAN = 0.46, RISE = 0.888;
const TAU = Math.PI * 2;
/** cú đập: lấy đà tới đây thì chạm */
export const SLAP = { sec: 0.44, hit: 0.16 } as const;

/** một điểm đã chiếu: x, y màn hình, z càng lớn càng gần người xem (px) */
export interface Pt { x: number; y: number; z: number }
export interface Paw { front: boolean; side: number; strike: number; hx: number; hy: number; grip: number; /** đang chống, bàn chân khóa trên mặt đất */ down: boolean;
  /** khớp trên, gối (khuỷu), cổ chân, bàn chân; blade: đỉnh bả vai hoặc mào hông, nhô theo bước */
  jx: number; jy: number; jz: number; kx: number; ky: number; kz: number; ax: number; ay: number; az: number; px: number; py: number; pz: number; blade: Pt }
export type MoteKind = "heart" | "dust" | "zzz";
export interface Mote { on: boolean; kind: MoteKind; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number }
export interface Spot { x: number; y: number; z: number; r: number }
/** ngọn tai so với gốc, và gốc tai trên màn hình */
export interface EarTip { x: number; y: number; vx: number; vy: number; rx: number; ry: number; rz: number }

export interface Beast {
  readonly kind: BeastKind;
  readonly paws: Paw[]; readonly motes: Mote[]; readonly rings: Ring[];
  readonly tail: { x: Float32Array; y: Float32Array; z: Float32Array };
  hip: Spot; waist: Spot; chest: Spot; head: Spot;
  /** px một đơn vị thân */ s: number;
  /** hướng đầu trong không gian: xoay quanh trục đứng, ngửa, nghiêng */
  headYaw: number; headPitch: number; headRoll: number;
  yaw: number; ear: number; blink: number; happy: number; dizzy: number; mouth: number; pupil: number; sleepy: number; look: { x: number; y: number };
  /** tai rủ của chó: hai ngọn có quán tính (trái, phải) */
  readonly flaps: readonly [EarTip, EarTip];
  /** 0..1: đang chờ máy; pant: đang thè lưỡi; lick: đang liếm chân */
  wait: number; pant: number; lick: number; shaking: number;
  /** tai bạt ngang khi cau có, từng tai giật riêng, tai xoay trễ sau đầu, tai hướng về thứ đang để ý; chân đang liếm (chỉ số trong paws) và đang đưa lên lau mặt */
  flat: number; readonly twitch: [number, number]; earLag: number; prick: number; whimT: number; lickPaw: number; wipe: number;
  /** trục thân trên màn hình (x, y, độ gần người xem) */ readonly fore: V3; readonly right: V3; readonly top: V3;
  x: number; ground: number; high: number; time: number; frame: SymbiFrame | null;
  /** tư thế đang trộn */ readonly pose: Pose; /** 0..1 cuộn tròn */ coil: number; /** bên thân gần người xem: 1 phải, -1 trái */ near: number; /** chân vừa chạm đất ở khung này (bit) */ landed: number; gallop: number; /** 0..1 đang ngáp (mèo): khác miệng mở vì kêu */ gape: number;
  /** nết riêng của chó (null với mèo) */
  readonly mood: DogMood | null;
  step(f: SymbiFrame, scale: number): void;
  /** một điểm trong hệ đầu (trước, phải, cao; đơn vị bán kính đầu) → màn hình */
  headAt(f: number, r: number, u: number, out: Pt): void;
  /** một điểm trên mặt cầu đầu: góc sang phải, góc lên, hệ số bán kính; z là độ hướng về người xem (-1..1 lần k) */
  onHead(a: number, e: number, k: number, out: Pt): void;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (u: number) => u * u * (3 - 2 * u);
const ramp = (a: number, b: number, v: number) => ease(clamp((v - a) / (b - a), 0, 1));
const toward = (v: number, to: number, rate: number, dt: number) => v + (to - v) * (1 - Math.exp(-rate * dt));
const wrap = (a: number) => a - TAU * Math.round(a / TAU);
/** cú vỗ: chồm dậy đưa chân lên ngang đầu, giáng xuống nhanh dần rồi chạm, tì giữ một nhịp, thu về mềm */
const DROP = SLAP.hit * 0.42, TOP = SLAP.hit * 0.54; // giáng xuống từ đây; giơ cao nhất ở đây
const punch = (u: number) => (u < DROP ? 0 : u < SLAP.hit ? ((u - DROP) / (SLAP.hit - DROP)) ** 2 : u < 0.55 ? 1 : 1 - ease((u - 0.55) / 0.45));
/** độ giơ chân: lên ngay từ khung đầu, nhường chỗ cho cú giáng */
const lifted = (u: number) => (u < TOP ? ease(u / TOP) : u < SLAP.hit ? 1 - ((u - TOP) / (SLAP.hit - TOP)) ** 2 : 0);
/** thân lao theo cú vỗ: đi trước chân một nhịp, tì lại rồi lùi về */
const thrust = (u: number) => (u < SLAP.hit * 0.85 ? ease(u / (SLAP.hit * 0.85)) : u < 0.55 ? 1 : 1 - ease((u - 0.55) / 0.45));

export function createBeast(kind: BeastKind, rand: () => number): Beast {
  const own = kind === "dog" ? DOG_BODY : CAT_BODY, POSES = own.poses, dog = kind === "dog", [L1, L2, L3] = own.hind, [M1, M2, M3] = own.fore;
  const mood = dog ? createDogMood(rand) : null, gait = createGait(own.step);
  const cur: Pose = { ...POSES.sit }, via: Pose = { ...POSES.sit };
  const homes = new Float32Array(8), free = [false, false, false, false], kept = [0, 0, 0, 0], loose = [0, 0, 0, 0];
  let whimT = 0, yaw = 1.1, yawV = 0, spun = 0, lastAt = 0, last = "", blinkIn = 2, hop = -1, moteWait = 0, ready = false, hv = 0, hvV = 0, pv = 0, calmFor = 9, mx = 0, my = 0, moving = false, nod = 0, headVX = 0, headVY = 0, headX = 0, headY = 0, turnTo = 0, neck = 0;
  // biến đổi hiện hành
  let s = 1, cy = 1, sy = 0, cp = 1, sp = 0, cr = 1, sr = 0, mid = 14, ox = 0, oz = 0, oy = 0, up = 0, bow = 0, z0 = 0;
  // độ đậm của từng việc tự làm (hai tầng làm mềm nên bỏ dở lúc nào cũng êm)
  const w1: Record<SymbiWhim, number> = { gaze: 0, groom: 0, stretch: 0, stalk: 0, sniff: 0, nuzzle: 0, yawn: 0 }, w = { ...w1 }, ACTS = Object.keys(w) as SymbiWhim[], twIn = [2.5, 4], twT = [-1, -1];
  let leanX = 0, leanY = 0, lagK = 1, lunge = 13, pinX = 0, pinY = 0, pushX = 0, pushY = 0, spring = -1, wasU = 1, pin = 0, wigPh = 0, breathPh = 0, tired = 0, tailPh = 0, tailSide = 1, hook = 0, swat = 0, flick = 0, flickT = -1, flickIn = 3, blinkLen = 0.16, over = 0, earYaw = 0, back = 0, galK = 0, trotK = 0, lowK = 0.85, gapeK = 0, joy = 0, wide = 0.6;
  let leapt = 0, near = 1, cheek = 1, skip = 0, reel = 0, reelPh = 0, rollSide = 1, lash = 0, pitchK = 0, tilt = 0, accF = 0, bowK = 0, lookBack = 0;
  const tx = new Float32Array(TAIL), tz = new Float32Array(TAIL), tu = new Float32Array(TAIL);
  const P: P3 = { x: 0, z: 0, u: 0 }, J: P3 = { ...P }, K: P3 = { ...P }, W: P3 = { ...P }, Q: P3 = { ...P }, v3: Pt = { x: 0, y: 0, z: 0 };

  const spot = (r: number): Spot => ({ x: 0, y: 0, z: 0, r });
  const cat: Beast = {
    kind, s: 1,
    paws: [[true, -1], [true, 1], [false, 1], [false, -1]].map(([front, side]) => ({ front: front as boolean, side: side as number, strike: -1, hx: 0, hy: 0, grip: 0, down: true, jx: 0, jy: 0, jz: 0, kx: 0, ky: 0, kz: 0, ax: 0, ay: 0, az: 0, px: 0, py: 0, pz: 0, blade: { x: 0, y: 0, z: 0 } })),
    motes: Array.from({ length: 18 }, () => ({ on: false, kind: "dust" as MoteKind, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 1 })),
    rings: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, age: 0, big: false })),
    tail: { x: new Float32Array(TAIL), y: new Float32Array(TAIL), z: new Float32Array(TAIL) },
    hip: spot(7), waist: spot(6), chest: spot(7), head: spot(12),
    headYaw: 0, headPitch: 0, headRoll: 0, yaw: 0, ear: 0, blink: 1, happy: 0, dizzy: 0, mouth: 0, pupil: 0.5, sleepy: 0, look: { x: 0, y: 0 },
    flaps: [{ x: 0, y: 0, vx: 0, vy: 0, rx: 0, ry: 0, rz: 0 }, { x: 0, y: 0, vx: 0, vy: 0, rx: 0, ry: 0, rz: 0 }], wait: 0, pant: 0, lick: 0, shaking: 0, flat: 0, twitch: [0, 0], earLag: 0, prick: 0, whimT: 0, lickPaw: 1, wipe: 0, fore: { x: 1, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, top: { x: 0, y: -1, z: 0 },
    x: 0, ground: 0, high: 0, time: 0, frame: null, pose: cur, coil: 0, near: 1, landed: 0, gallop: 0, gape: 0, mood, step, headAt, onHead,
  };

  /** điểm trong khung thân (trước, phải, cao) → không gian mặt đất (px): lưng uốn theo khúc rẽ, chúc ngửa, nghiêng quanh trục dọc rồi xoay */
  function put(f: number, r: number, u: number, out: P3): void {
    const b = bow * clamp(f / 11, -1.35, 1.35); let F = f, R = r; if (b !== 0) { const c = Math.cos(b), n = Math.sin(b); F = f * c - r * n; R = f * n + r * c; }
    let U = u - mid; const f2 = F * cp + U * sp, u2 = -F * sp + U * cp, r2 = R * cr - u2 * sr, u3 = R * sr + u2 * cr;
    // thân rướn theo cú vỗ: ngực lao tới, hông ở lại
    const q = (1 - clamp((f + 10) / 20, 0, 1)) * 0.55 * lagK;
    out.x = ox - leanX * q + (f2 * cy - r2 * sy) * s; out.z = oz - (leanY / LEAN) * q + (f2 * sy + r2 * cy) * s; out.u = (u3 + mid + up) * s;
  }
  function show(p: P3, out: Pt): void { out.x = p.x; out.y = p.z * LEAN - p.u * RISE; out.z = (p.z - z0) * RISE + p.u * LEAN; }
  const spotAt = (o: Spot, f: number, r: number, u: number, rad: number): void => { put(f, r, u, P); show(P, o); o.r = rad * s; };
  /** hướng trong khung thân → trục trên màn hình */
  function aimAt(f: number, r: number, u: number, out: V3): void {
    const f2 = f * cp + u * sp, u2 = -f * sp + u * cp, R = r * cr - u2 * sr, U = r * sr + u2 * cr, X = f2 * cy - R * sy, Z = f2 * sy + R * cy;
    out.x = X; out.y = Z * LEAN - U * RISE; out.z = Z * RISE + U * LEAN;
  }
  let hYc = 1, hYs = 0, hPc = 1, hPs = 0, hRc = 1, hRs = 0;
  function headDir(F: number, R: number, U: number, out: Pt): void {
    const r1 = R * hRc - U * hRs; U = R * hRs + U * hRc; R = r1; const f1 = F * hPc - U * hPs; U = F * hPs + U * hPc; F = f1;
    const X = F * hYc - R * hYs, Z = F * hYs + R * hYc; out.x = X; out.y = Z * LEAN - U * RISE; out.z = Z * RISE + U * LEAN;
  }
  function headAt(f: number, r: number, u: number, out: Pt): void { headDir(f, r, u, out); const k = cat.head.r; out.x = cat.head.x + out.x * k; out.y = cat.head.y + out.y * k; out.z = cat.head.z + out.z * k; }
  function onHead(a: number, e: number, k: number, out: Pt): void { headDir(Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e), out); const r = cat.head.r * k; out.x = cat.head.x + out.x * r; out.y = cat.head.y + out.y * r; }
  /** phía ngoài của một chân trước trên màn hình: -1 trái, 1 phải */
  const outer = (side: number): number => (sy < 0 ? side : -side);
  function mote(kind: MoteKind, x: number, y: number, vx: number, vy: number, life: number, size: number): void {
    const m = cat.motes.find((q) => !q.on); if (m) Object.assign(m, { on: true, kind, x, y, vx, vy, age: 0, life, size });
  }
  function ring(x: number, y: number, big: boolean): void { Object.assign(cat.rings.find((q) => !q.on) ?? cat.rings[0]!, { on: true, x, y, age: 0, big, dir: Math.atan2(y - cat.head.y, x - cat.head.x + Math.cos(cat.yaw) * cat.head.r * 0.8) }); }
  /** điểm trên màn hình ở độ sâu z → không gian mặt đất */
  const reachAt = (x: number, y: number, z: number, out: P3): void => { out.x = x; out.z = z; out.u = (z * LEAN - y) / RISE; };
  const mix = (p: P3, q: P3, k: number): void => { p.x += (q.x - p.x) * k; p.z += (q.z - p.z) * k; p.u += (q.u - p.u) * k; };

  function step(f: SymbiFrame, sc: number): void {
    const dt = Math.min(f.dt, 0.05), act = f.act; s = cat.s = sc * 1.12 * (1 - 0.4 * f.small) * (0.2 + 0.8 * ease(f.life));
    cat.frame = f; cat.time += f.dt;
    // đồng hồ riêng của việc tự làm: liếm, đánh hơi khớp với tiếng; việc dứt thì chạy tiếp cho tới khi tan hẳn
    whimT = f.whim ? f.wu * WHIM_SEC[f.whim] : whimT + f.dt; cat.whimT = whimT;
    const T = cat.time, v = Math.hypot(f.vx, f.vy), lookX = f.cx - f.x, lookY = f.cy - f.y;
    if (act === last && f.at < lastAt) { yaw = wrap(yaw + spun); spun = 0; } // vòng xoay bị bắt đầu lại
    lastAt = f.at;
    if (act !== last) {
      if (last === "charge" && act !== "dizzy") { hop = 0; for (let i = 0; i < 4; i++) mote("dust", f.x, f.y + 20 * s, (rand() - 0.5) * 90 * s, -20 * s, 0.5, (dog ? 4 : 2.4) * s); }
      yaw = wrap(yaw + spun); spun = 0; // bỏ dở giữa vòng xoay: giữ nguyên hướng đang quay, không giật về
      if (act === "scroll") reelPh = 0;
      moteWait = 0; last = act;
    }

    // --- việc đang tự làm
    const whim = !dog && act === "idle" ? f.whim : null, wu = f.wu, creep = whim === "stalk" && wu < POUNCE_AT, calmAt = dog ? 0.3 : 0.55, onFeet = whim === "stretch" || whim === "stalk" || whim === "sniff" || whim === "nuzzle";
    for (const k of ACTS) { w1[k] = toward(w1[k], whim === k ? 1 : 0, 13, dt); w[k] = toward(w[k], w1[k], 13, dt); }
    if (whim === "stalk" && wu >= POUNCE_AT && wasU < POUNCE_AT) spring = 0;
    wasU = whim === "stalk" ? wu : 1;
    if (spring >= 0 && (spring += dt / 0.42) >= 1) { spring = -1; hvV -= 70; if (whim) { ring(f.cx, f.cy, false); if (!f.calm) for (let i = 0; i < 4; i++) mote("dust", f.cx + (i - 1.5) * 6 * s, f.cy + (5 + rand() * 3) * s, (i - 1.5) * 34 * s, -(8 + rand() * 14) * s, 0.36, (1.6 + rand() * 1.4) * s); } }
    pin = toward(pin, whim === "stalk" && wu > POUNCE_AT + 0.02 && wu < 0.9 ? 1 : 0, 24, dt);
    if (whim === "stalk") { pinX = f.cx; pinY = f.cy; } // bị ngắt thì rút chân về từ chỗ cũ, không đuổi theo con trỏ mới
    tired = toward(tired, act === "sleep" || act === "rest" ? 0 : 1 - ramp(0.15, 0.6, f.energy), 3, dt);
    reel = toward(reel, act === "scroll" ? 1 : 0, 12, dt); reelPh += f.spin * TAU * dt * (dog ? 1 : 1.35);
    hook = toward(hook, act === "purr" || whim === "nuzzle" ? 1 : act === "roar" ? 0.4 : 0.6 * f.glee, 7, dt);
    if (whim === "groom" && w.groom < 0.08) cat.lickPaw = cy > 0 ? 1 : 0;

    // --- hướng quay: theo đường đi, đứng yên thì nhìn con trỏ. Lấy từ vận tốc đã làm mềm, có ngưỡng vào/ra riêng nên không lắc qua lắc lại khi chuột rê chậm
    mx = toward(mx, f.vx, 14, dt); my = toward(my, f.vy, 14, dt);
    const mv = Math.hypot(mx, my); moving = mv > (moving ? 18 : 34);
    // làm trò xong thì lùi về chỗ cũ mà mắt vẫn nhìn con trỏ, không quay lưng bỏ đi
    if (whim || (dog && act === "idle" && f.whim)) back = 0.7; else back = v > 170 || f.vx * lookX + f.vy * lookY > 0 ? 0 : Math.max(0, back - dt);
    const inPlace = back > 0; calmFor = v > 10 && !inPlace ? 0 : calmFor + dt; if (inPlace) moving = false;
    let aim = moving ? Math.atan2((my < 0 ? my * ramp(30, 150, -my) : my) / LEAN, mx) : Math.atan2(lookY / LEAN, lookX);
    const fold = (q: number): number => (Math.cos(aim) < 0 ? Math.PI - q : q), pitchOf = () => Math.asin(clamp(Math.sin(aim), -1, 1));
    if (act === "rest" || act === "sleep") aim = fold(dog ? 0.6 : 0.42); else if (act === "purr" || act === "load") aim = fold(0.85);
    if (act === "grip") aim = fold(Math.max(0.3, pitchOf())); if (act === "charge") aim = fold(clamp(pitchOf(), 0.25, 0.5));
    if (act === "roar") aim = fold(0.8); if (act === "wake") aim = fold(0.4); if (act === "scroll" && !dog) aim = fold(1.05);
    // đứng yên: thân quay chéo ra ngoài, luôn thấy mặt
    mood?.step(f, dt, v, cat.paws.some((p) => p.strike >= 0));
    const poised = (act === "idle" || (inPlace && act === "move")) && calmFor > 0.3;
    if (poised) aim = fold(whim === "stalk" ? clamp(pitchOf(), 0.12, 0.42) : whim === "stretch" || whim === "sniff" ? 0.25 : whim === "groom" ? 0.8 : whim === "nuzzle" ? 0.55 : Math.abs(lookX) < 26 * s ? 1.1 : 0.85);
    if (mood && mood.yaw !== 0 && act === "idle") aim = fold(mood.yaw > 0 ? mood.yaw : clamp(Math.asin(clamp(Math.sin(Math.atan2((f.gy - f.y) / LEAN, f.gx - f.x)), -1, 1)), 0.2, 1.1));
    // vừa bị chọc giận: quay nghiêng đi, chìa lưng
    if (f.huff > 0.15 && poised) aim = wrap(aim + (Math.cos(aim) < 0 ? -1 : 1) * 1.9 * ramp(0.15, 0.6, f.huff));
    // đang vỗ: xoay nghiêng người để thấy rõ bàn chân nào giáng xuống
    const hitter = act === "idle" || act === "move" ? cat.paws.find((p) => p.front && p.strike >= 0 && p.strike < 0.6) : undefined;
    if (hitter) { const right = lookX >= 0, q = hitter.side * (right ? 1 : -1) > 0 ? 0.3 : 0.5; aim = right ? q : Math.PI - q; }
    const lying = act === "dizzy" && f.at > 0.9; if (act === "dizzy") aim = Math.cos(yaw + spun) < 0 ? Math.PI - 0.3 : 0.3;
    const chaseTail = dog && act === "scroll";
    if (chaseTail) { const spinV = clamp(f.spin, -2.2, 2.2) * TAU * 0.62; yawV = toward(yawV, spinV, 9, dt); yaw = wrap(yaw + yawV * dt); }
    else if (act !== "dizzy" || f.at > 0.8) {
      const rate = hitter ? 26 : lerp(dog ? 10 : 9, 14, ramp(200, 700, v)), most = hitter ? 16 : lerp(8.5, 13, ramp(150, 700, v)); let turn = wrap(aim - yaw);
      // quay ngược hẳn lại: xoay mặt về phía người xem, không quay lưng
      if (Math.abs(turn) > 2.2 && Math.sin(aim) > -0.5 && Math.sin(yaw) > -0.5) turn = (Math.cos(yaw) > 0 ? 1 : -1) * Math.abs(turn);
      const n = Math.max(1, Math.ceil(dt / 0.0085)), h = dt / n; // khung dài (máy bận) thì chia nhỏ, lò xo không tự lắc
      for (let i = 0; i < n; i++) { yawV = clamp(yawV + (turn * rate * rate - yawV * 1.9 * rate) * h, -most, most); yaw += yawV * h; turn -= yawV * h; }
      yaw = wrap(yaw);
    }
    const spinTo = act === "purr" ? ease(clamp((f.at - 0.2) / 2, 0, 1)) * TAU : act === "dizzy" ? ease(clamp(f.at / 1.05, 0, 1)) * TAU * 2 : 0; spun = spinTo;
    cat.yaw = yaw + spun; cy = Math.cos(cat.yaw); sy = Math.sin(cat.yaw);
    // ngực đi trước, hông theo sau: thân cong vào khúc rẽ
    bowK = toward(bowK, clamp((yawV + (act === "purr" || act === "dizzy" ? 2 : 0)) * 0.05, -0.42, 0.42) * (hitter ? 0.3 : 1), 14, dt); lookBack = toward(lookBack, chaseTail ? clamp(f.spin * 0.7, -0.62, 0.62) : 0, 8, dt); bow = bowK + lookBack;
    if (Math.abs(cy) > 0.16 && !(cur.coil > 0.3 || cur.roll > 0.1)) near = cy > 0 ? 1 : -1; cat.near = near; if (cur.roll < 0.02) rollSide = near;

    // --- tư thế
    galK = toward(galK, whim ? 0 : ramp(330, 520, v / sc), 11, dt); trotK = toward(trotK, ramp(dog ? 110 : 190, dog ? 200 : 300, v / sc), 9, dt); const gallop = cat.gallop = galK;
    const sitting = calmFor > calmAt && !onFeet && hop < 0 && !mood?.stands && (act === "idle" || act === "load" || act === "rest" || act === "sleep") && f.huff < 0.3;
    let to: Pose = calmFor < calmAt || act === "purr" || (act === "idle" && f.huff >= 0.3) ? (v < 40 ? POSES.stand : POSES.prowl) : POSES.sit;
    if (gallop > 0.5) to = POSES.run;
    if (act === "grip" || (act === "wake" && f.at > 0.22 && f.at < 1.25)) to = POSES.stretch;
    else if (act === "wake") to = f.at < 0.3 ? POSES.loaf : POSES.stand;
    else if (act === "charge") to = POSES.crouch;
    else if (act === "roar") to = POSES.call;
    else if (act === "scroll") to = POSES.reel;
    else if (act === "dizzy") to = f.at < 0.95 ? POSES.stand : f.at < 2.6 ? POSES.flop : POSES.sit;
    else if (act === "sleep") to = f.at < 0.8 ? POSES.loaf : POSES.curl;
    else if (act === "rest") to = POSES.loaf;
    if (!dog && hop >= 0) to = hop < 0.5 ? POSES.run : POSES.pounce;
    if (whim === "stretch") to = wu > 0.08 && wu < 0.74 ? POSES.stretch : POSES.stand;
    else if (whim === "stalk") to = creep ? POSES.stalk : wu < 0.92 ? POSES.pounce : POSES.stand;
    else if (whim === "sniff" || whim === "nuzzle" || whim === "groom") to = POSES[whim];
    // con trỏ ngay trên đầu: đứng thẳng bằng hai chân sau mà với lên
    const high = -lookY > ((act === "grip" || whim === "stalk" ? 0.3 : 0.76) - (over > 0.5 ? 0.1 : 0)) * Math.hypot(lookX, lookY); over = toward(over, high ? 1 : 0, 30, dt); if (high && (act === "grip" || (whim === "stalk" && !creep && wu < 0.92))) to = POSES.rear;
    if (mood?.pose) to = mood.pose;
    // bấm: chồm lên lấy đà rồi vỗ xuống
    let slap = -1; for (const p of cat.paws) slap = Math.max(slap, p.strike);
    if (slap >= 0 && act !== "grip") to = slap < SLAP.hit * 0.6 || (high && slap < 0.6) ? POSES.rear : slap < 0.55 ? POSES.pounce : POSES.stand;
    const rate = mood?.rate || (slap >= 0 ? (slap < 0.55 ? 30 : 13) : act === "scroll" || act === "roar" || act === "run" ? 14 : act === "sleep" || act === "rest" ? 4.5 : 9.5);
    // hai tầng làm mềm: vào và ra khỏi tư thế đều êm, không khựng ở khung đầu
    for (const k of KEYS) { const q = (k === "roll" ? 9 : k === "coil" ? 5 : rate) * 1.9; via[k] = toward(via[k], to[k], q, dt); cur[k] = toward(cur[k], via[k], q, dt); }
    cat.coil = cur.coil; swat = toward(swat, dog && slap >= 0 && slap < 0.6 && act !== "grip" ? 1 : 0, 22, dt);

    // lò xo dọc: hụp xuống khi dừng gấp, nảy khi tiếp đất; chúi khi hãm, ngả sau khi tăng tốc
    const acc = clamp((v - pv) / Math.max(dt, 0.004), -5000, 5000); pv = v; accF = toward(accF, acc, 12, dt);
    hvV += (-hv * 240 - hvV * 15 + acc * 0.022) * dt; hv = clamp(hv + hvV * dt, -4, 4);
    if (hop >= 0) { hop += dt / 0.42; if (hop >= 1) { hop = -1; hvV -= 60; } }
    const jump = hop >= 0 ? Math.sin(hop * Math.PI) * 18 : spring >= 0 ? Math.sin(spring * Math.PI) * 13 : mood ? mood.jump + (skip = toward(skip, act === "purr" ? Math.sin(Math.min(f.at, 2.6) * 7.25) ** 2 * 5.5 : 0, 38, dt)) : 0;
    // nhịp thân theo pha bước: đi lắc nhẹ, kiệu nhún hai lần, phi gập rồi duỗi lưng với hai lần rời đất
    const g = gait, ph = g.phase * TAU, go = g.moving ? 1 : 0, amp = ramp(16, 70, v / s) * go; pitchK = toward(pitchK, gallop * amp, 12, dt);
    const flex = Math.cos(ph - 0.83 * TAU) * pitchK, fly = pitchK * (0.5 - 0.5 * Math.cos(2 * ph - 0.3 * TAU)), bob = amp * (1 - gallop) * Math.cos(2 * ph - lerp(0.4, 0.2, trotK) * TAU) * lerp(dog ? 0.7 : 0.45, dog ? 1.7 : 0.9, trotK);
    up = Math.max(0, jump) + fly * (dog ? 5.2 : 6.4) * (0.72 + 0.28 * -flex) + bob * 0.5 + (act === "dizzy" && f.at < 1 ? 1.5 : 0) + (mood ? mood.up : 0);
    if (mood) { if (leapt > 1 && mood.jump <= 1) { hvV -= 70; for (let i = 0; i < 4; i++) mote("dust", f.x + (rand() - 0.5) * 24 * s, f.y + 20 * s, (rand() - 0.5) * 80 * s, -16 * s, 0.45, 3.4 * s); } leapt = mood.jump; mood.near = near; }
    const jumpPh = Math.max(hop, spring), pitch = Math.cos(ph - 0.27 * TAU) * 0.13 * pitchK + clamp(accF * 0.00007, -0.13, 0.1) * (1 - 0.5 * gallop) + (jumpPh >= 0 ? -Math.sin(jumpPh * TAU) * 0.36 : 0), roll = cur.roll * Math.PI * rollSide;
    tilt = toward(tilt, clamp(-yawV * Math.min(v, 500) * 0.00006, -0.2, 0.2), 10, dt);
    cp = Math.cos(pitch); sp = Math.sin(pitch); cr = Math.cos(roll + tilt); sr = Math.sin(roll + tilt); mid = lerp((cur.pu + cur.cu) / 2, 7, Math.min(1, cur.roll * 2.4)) * (1 - 0.6 * ramp(0, 0.2, Math.abs(tilt)) * (1 - cur.roll));

    // --- với tới đâu thì cả thân nhào theo tới đó: chân thú là xương, không giãn
    const baseX = f.x, baseY = f.y + 21 * sc; let pull = 0, wantX = 0, wantY = 0;
    const chase = (p: Paw, hx: number, hy: number, k: number): void => {
      if (k <= pull) return;
      // vai dừng ở phía sau và phía trên điểm bấm, để bàn chân giáng xuống ngay trước ngực, không bị đầu che. Điểm bấm ở ngay trên đầu: đưa bàn chân giơ cạnh đầu tới đúng chỗ
      const tall = p.strike >= 0 && act !== "grip", twin = cat.paws[0]!.strike >= 0 && cat.paws[1]!.strike >= 0;
      const dx = hx - lerp(cy * 14.5, tall ? (twin ? 0 : outer(p.side) * 17) : cy * 14.5, over) * s - (baseX + p.jx - ox), dy = hy - lerp(8, tall ? (twin ? -16 : -10) : -14, over) * s - (baseY + p.jy - oy);
      const d = Math.hypot(dx, dy) || 1, need = Math.min(d, lerp(70, 86, tall ? over : 0) * s) * k; pull = k; wantX = (dx / d) * need; wantY = (dy / d) * need;
      // đang chạy thì không giật ngược lại hướng chạy
      if (p.strike >= 0 && v > 150) { const a = (Math.min(0, wantX * f.vx + wantY * f.vy) / (v * v)) * ramp(150, 400, v); wantX -= a * f.vx; wantY -= a * f.vy; }
    };
    for (const p of cat.paws) if (p.front) { if (p.strike >= 0) chase(p, p.hx, p.hy, thrust(p.strike)); else if (act === "grip") chase(p, f.cx, f.cy, 1); else if (pin > 0.01) chase(p, pinX, pinY, pin); }
    { const q = lunge = toward(lunge, pull < 0.05 || Math.hypot(wantX, wantY) < Math.hypot(leanX, leanY) - 0.5 ? 13 : act === "grip" ? 28 : 60, pull > 0.05 ? 90 : 20, dt); pushX = toward(pushX, wantX, q, dt); pushY = toward(pushY, wantY, q, dt); leanX = toward(leanX, pushX, q, dt); leanY = toward(leanY, pushY, q, dt); }
    { const l = 0.55 * Math.hypot(leanX, leanY), m = 9 * s; lagK = l > 0.01 ? (m * Math.tanh(l / m)) / l : 1; } // hông ở lại một chút thôi, thân không kéo thành ống
    ox = baseX + leanX; oy = baseY + leanY; oz = oy / LEAN; z0 = oz; cat.x = ox; cat.ground = oy; cat.high = up * s;

    // --- chỗ đứng chuẩn của bốn chân, rồi bước
    const wag = mood ? mood.hip : 0, seat = cur.seat, coil = cur.coil;
    for (let i = 0; i < 4; i++) {
      const p = cat.paws[i]!, narrow = lerp(1, dog ? 0.8 : 0.55, amp * (1 - gallop * 0.4)), F0 = p.front ? cur.cf + 1.2 + cur.ff + 2 * swat : cur.pf + lerp(-0.6, 6.6, seat), R0 = p.side * (p.front ? own.track.front : lerp(own.track.hind, own.track.hind + 2.6, seat)) * narrow;
      const b = bow * clamp(F0 / 11, -1.35, 1.35), c = Math.cos(b), n = Math.sin(b), F = F0 * c - R0 * n, R = F0 * n + R0 * c, k = p.front ? 1 : 0.5;
      homes[i * 2] = baseX + leanX * k + (F * cy - R * sy) * s; homes[i * 2 + 1] = baseY / LEAN + (leanY / LEAN) * k + (F * sy + R * cy) * s;
    }
    const jumping = ramp(1, 5, jump), limp = ramp(0.08, 0.3, cur.roll), airy = Math.max(coil, limp, jumping);
    if (!ready) gait.reset(homes);
    const quick = Math.max(ramp(2.5, 7, Math.abs(yawV)), act === "dizzy" || act === "purr" ? 1 : 0, ramp(2, 8, Math.hypot(leanX - pushX, leanY - pushY) / s));
    gait.step(dt, s, f.vx, f.vy / LEAN, homes, trotK, gallop, quick, free); cat.landed = gait.landed;

    // --- thân
    breathPh += dt * (act === "sleep" ? 1.7 : lerp(2.5, 9.5, tired)); wigPh += dt * (9 + 17 * ramp(0.2, POUNCE_AT, wu));
    const breath = Math.sin(breathPh) * (act === "sleep" ? 0.7 : lerp(0.35, 0.9, tired)), wig = creep ? Math.sin(wigPh) * 2.8 * w.stalk * ramp(0.25, 0.5, wu) : act === "charge" ? Math.sin(T * 17) * 2.2 * Math.min(1, f.at * 1.5) : act === "purr" ? Math.sin(T * 6) * 1.2 : amp * (1 - gallop) * Math.sin(ph) * (dog ? 1 : 0.8);
    const dip = hv * 0.6, gather = flex * (dog ? 2.6 : 3.4), arch = cur.ar + flex * (dog ? 2.2 : 3.4), low = 2.4 * f.quiet * (1 - seat) + 2.2 * f.huff * (1 - seat), sag = low + dip;
    const at = (o: Spot, F: number, R: number, U: number, r: number, cF: number, cR: number, cU: number): void => spotAt(o, lerp(F, cF, coil), lerp(R, cR * near, coil), lerp(U, cU, coil), r);
    at(cat.hip, cur.pf + gather, wig + wag, cur.pu + breath * 0.2 - sag + (1 - seat) * bob * 0.3, own.wide.hip + cur.gh + breath * 0.15, -9, 1.5, 6.8);
    at(cat.waist, (cur.pf + cur.cf) / 2, (wig + wag) * 0.4, (cur.pu + cur.cu) / 2 + arch - sag * 0.9 + breath * 0.3, own.wide.waist + (cur.gh + cur.gc) * 0.45 + breath * 0.35, -2.4, -5.8, 7);
    at(cat.chest, cur.cf - gather, -wig * 0.3, cur.cu + (mood ? mood.cu : 0) + breath * 0.5 - sag * 0.8, own.wide.chest + cur.gc + breath * 0.35, 5.6, -4, 6.8);
    const curled = coil, wipeK = Math.max(cat.lick, cat.wipe);
    const df = dog ? mood!.hf : w.sniff * Math.sin(T * 2.3) * 1.6 + w.nuzzle * 2, dr = dog ? mood!.side * near : w.nuzzle * Math.sin(T * 3.3) * 3.2, du = dog ? mood!.hu : w.sniff * Math.sin((whimT - 0.15) * 20) * 0.5;
    const hF = cur.hf - gather * 0.5 - 6 * swat + df + 1.2 * f.heed, hU = cur.hu + du + breath * 0.6 - sag * 0.7 + 1.6 * f.heed * (1 - 0.6 * seat) - 1.5 * f.quiet + (act === "purr" ? Math.sin(T * 12) * 0.5 : 0) - bob * 0.35;
    at(cat.head, hF, dr, hU, own.head, 8.6, 4.6, 8.2);
    aimAt(1, 0, 0, cat.fore); aimAt(0, 1, 0, cat.right); aimAt(0, 0, 1, cat.top);

    // --- đầu nhìn theo con trỏ (hoặc theo đốm sáng khi chờ), cổ chỉ xoay được chừng ấy
    cat.wait = toward(cat.wait, act === "load" ? 1 : 0, 9, dt);
    const wx = Math.cos(T * 5.2), wy = Math.sin(T * 5.2), gx = act === "load" ? cat.head.x + wx * 26 * s : f.gx, gy = act === "load" ? cat.head.y - (24 - wy * 8) * s : f.gy, dx = gx - cat.head.x, dy = gy - cat.head.y, dl = Math.hypot(dx, dy) || 1;
    cat.lick = toward(cat.lick, whim === "groom" && wu > 0.05 && wu < 0.6 ? 1 : 0, 10, dt); cat.wipe = toward(cat.wipe, whim === "groom" && wu >= 0.6 && wu < 0.93 ? 1 : 0, 10, dt); const paddle = 0.5 - 0.5 * Math.cos((whimT - 0.12) * 8.5), lickSide = cat.lickPaw ? 1 : -1;
    const still = act === "sleep" || act === "dizzy" || act === "roar" || act === "purr" || act === "scroll";
    // mặt chếch ra ngoài đủ để thấy cả hai mắt khi đứng chơi; đang đi thì nhìn đường
    let face = Math.atan2(dy / 0.6, dx); const lowTo = poised || act === "load" || act === "rest" ? (whim === "gaze" ? 0.85 : 1.05) : Math.sin(aim) > -0.35 ? 0.5 : -1.5;
    lowK = toward(lowK, lowTo, 7, dt); { const q = Math.max(lowK, Math.asin(clamp(Math.sin(face), -1, 1))); face = Math.cos(face) < 0 ? Math.PI - q : q; }
    const want = (still ? 0 : clamp(wrap(face - cat.yaw), -1.15, 1.15) * (act === "rest" ? 0.35 : 1) * (1 - cat.lick) * (1 - cat.wipe) * (1 - 0.8 * f.huff) + wrap(Math.PI / 2 - cat.yaw) * 0.75 * wipeK) + clamp(yawV * 0.05, -0.5, 0.5) * (1 - curled) + lookBack * 1.5;
    turnTo = toward(turnTo, want + curled * near * 1.95 + (lying ? near * 0.7 : 0), 20, dt); neck = toward(neck, turnTo, 20, dt); cat.headYaw = cat.yaw + neck + bow + (mood ? mood.turn * near * (1 - curled) : 0);
    nod = toward(nod, cur.hp + (still ? 0 : clamp(-dy / dl, -0.35, 0.6) * 0.42 * (1 - 0.95 * ramp(0, 0.6, -sy))) - curled * 0.35 - pitch * 0.5 - cat.lick * (0.24 + 0.12 * Math.sin(whimT * 13)) + (dog ? 0 : cat.mouth * w.yawn * 0.5 - cat.wipe * (0.12 + 0.2 * paddle)) - 0.1 * f.quiet, 14, dt); cat.headPitch = nod + (mood ? mood.nod : 0);
    cat.headRoll = toward(cat.headRoll, act === "purr" ? Math.sin(T * 4.2) * 0.22 : lying ? -near * 0.75 * Math.min(1, cur.roll * 2.4) : act === "idle" ? Math.sin(T * 0.6) * 0.07 + (mood ? (mood.scratch > 0.03 ? -near * mood.tilt : mood.tilt) : cat.lick * lickSide * 0.14 + cat.wipe * lickSide * 0.3 + w.nuzzle * Math.sin(T * 3.3 + 0.5) * 0.32) : act === "scroll" && !dog ? Math.sin(reelPh) * 0.1 : curled * -near * 0.28, 10, dt);
    hYc = Math.cos(cat.headYaw); hYs = Math.sin(cat.headYaw); hPc = Math.cos(cat.headPitch); hPs = Math.sin(cat.headPitch); hRc = Math.cos(cat.headRoll); hRs = Math.sin(cat.headRoll);
    cat.look.x = toward(cat.look.x, still ? 0 : clamp(dx / (45 * s), -1, 1), 16, dt); cat.look.y = toward(cat.look.y, still ? 0 : clamp(dy / (45 * s), -1, 1), 16, dt);

    // --- chân
    for (const b of f.hits) {
      const both = b === "middle", d = Math.hypot(lookX, lookY) || 1, k = d > 230 * s ? (68 * s) / d : 1; // con trỏ ở tận đâu đâu (thú cưng nằm góc) thì vỗ tại chỗ
      for (const p of cat.paws) if (p.front && (both || (b === "left") === (p.side < 0)) && (p.strike < 0 || p.strike > 0.4) && act !== "dizzy" && act !== "scroll") { kept[cat.paws.indexOf(p)] = p.strike < 0 ? 0 : punch(p.strike); p.strike = 0; p.hx = f.x + lookX * k + (both ? p.side * 4 * s : 0); p.hy = f.y + lookY * k; }
    }
    const fwX = cy, fwZ = sy;
    for (let i = 0; i < 4; i++) {
      const p = cat.paws[i]!, foot = gait.feet[i]!, relF = ((foot.x - homes[i * 2]!) * fwX + (foot.z - homes[i * 2 + 1]!) * fwZ) / s, shift = foot.down || foot.h > 0 ? clamp(relF * (p.front ? 0.3 : 0.14), -3.6, 3.6) * (1 - airy) : 0;
      // khớp trên: bả vai trượt theo chân nên sải dài mà chân không phải duỗi hết
      const jf = lerp((p.front ? cur.cf - gather + 0.8 : cur.pf + gather + lerp(0.4, 1.2, seat)) + shift, p.front ? 6 : -7, coil), jr = lerp(p.side * (p.front ? own.wide.chest * 0.42 : own.wide.hip * 0.52) + (p.front ? 0 : wig + wag), p.side * 2.4 - near, coil), ju = lerp((p.front ? cur.cu + (mood ? mood.cu * 0.8 : 0) : cur.pu) - sag - (p.front ? 1.4 : 1), 5.6, coil);
      put(jf, jr, ju, J); show(J, v3); p.jx = v3.x; p.jy = v3.y; p.jz = v3.z;
      // vai nhô lên khi chân chống thẳng dưới nó
      const load = foot.down ? 1 - clamp(Math.abs(relF) / 11, 0, 1) : 0, bladeU = (p.front ? own.wide.chest * 0.62 + (dog ? 0.4 : 1.5) * load * amp + (creep || act === "charge" ? 1.6 : 0) : own.wide.hip * 0.5); put(jf - 0.8, jr * 0.8, ju + bladeU, Q); show(Q, p.blade);
      Q.x = foot.x; Q.z = foot.z; Q.u = foot.h;
      if (foot.h > 0 && gallop > 0.01) Q.u += up * s * 0.55 * gallop;
      let ov = 0, fast = 0; const cover = (k: number): void => { mix(Q, W, k); ov = 1 - (1 - ov) * (1 - k); };
      if (airy > 0.01) {
        const kick = limp > 0.4 ? Math.sin(T * 7 + i * 1.7) * 1.6 * limp : 0;
        if (jumping >= Math.max(coil, limp)) put(jf + (p.front ? 11 : -11), jr, ju - 9, W);
        else if (limp >= coil) put(jf + (p.front ? 3 : -2) + p.side * 2.4 + kick, p.side * 3.2, mid - 14.5 - p.side * 0.6 + kick * 0.5, W);
        else put(p.front ? 6.5 : -2.5, (p.front ? 5.4 : 4.4) * near + p.side * 1.6, 1.8, W);
        cover(airy);
      }
      if (p.front) {
        const depth = J.z + 5 * s;
        p.grip = toward(p.grip, act === "grip" ? 1 : 0, 16, dt);
        if (p.grip > 0.01) { const d = Math.hypot(f.cx - p.jx, f.cy - p.jy) || 1, k = Math.min(1, (40 * s) / d); reachAt(p.jx + (f.cx - p.jx) * k + p.side * 3 * s, p.jy + (f.cy - p.jy) * k, depth, W); cover(p.grip); }
        if (over > 0.01 && Math.max(p.grip, pin) > 0.01) { reachAt(cat.head.x + outer(p.side) * 19 * s, cat.head.y - 5 * s, depth, W); cover(over * Math.max(p.grip, pin)); }
        if (!dog) {
          // liếm chân: nhấc chân trước lên sát miệng, đưa đẩy theo nhịp lưỡi; rồi lau từ sau tai vòng xuống má
          if (i === cat.lickPaw && wipeK > 0.02) {
            const at3 = (o: Pt, dx2: number, dy2: number): void => { const z = oz + (o.z + 3 * s) * RISE; reachAt(o.x + dx2, o.y + dy2, z, W); };
            headAt(1.12, lickSide * 0.14, -0.95, v3); at3(v3, 0, (2 - Math.sin(whimT * 13) * 1.8) * s); cover(cat.lick);
            headAt(lerp(0.82, 0.5, paddle), lickSide * lerp(0.62, 0.86, paddle), lerp(-0.4, 0.62, paddle), v3); at3(v3, 0, 1.5 * s); cover(cat.wipe);
          }
          // vồ: hai chân trước chụp lên con trỏ
          if (pin * (1 - over) > 0.01) { const d = Math.hypot(pinX - p.jx, pinY - p.jy) || 1, k = Math.min(1, (34 * s) / d); reachAt(p.jx + (pinX - p.jx) * k + p.side * 3.6 * s, p.jy + (pinY + 2 * s - p.jy) * k, depth, W); cover(pin * (1 - over)); fast = 1; }
          // cuộn chuột: ngồi khua hai chân trước như đạp guồng
          if (reel > 0.01) { const a = reelPh + (p.side > 0 ? Math.PI : 0); put(cur.cf + 10.5 + Math.cos(a) * 3.2, p.side * 3.4, cur.cu + 1 + Math.sin(a) * 5, W); cover(reel); }
        }
        if (mood && mood.paws > 0.01) { W.x = Q.x + fwX * 3 * s; W.z = Q.z + fwZ * 3 * s; W.u = Q.u + 5.5 * s; cover(mood.paws * 0.95); }
        if (p.strike >= 0) {
          const was = p.strike; p.strike += dt / SLAP.sec;
          if (was < SLAP.hit && p.strike >= SLAP.hit && !(p.side > 0 && cat.paws[0]!.strike >= SLAP.hit && cat.paws[0]!.strike < SLAP.hit + 0.1)) ring(p.hx, p.hy, false); // vệt vỗ luôn ở đúng điểm bấm
          if (p.strike >= 1) p.strike = -1; else {
            const past = v > 150 ? -((p.hx - p.jx) * f.vx + (p.hy - p.jy) * f.vy) / (v * s) : 0; // đã chạy vượt qua điểm bấm thì buông
            const k = Math.max(punch(p.strike), kept[i]! * (1 - ramp(0, 0.11, p.strike))) * (1 - ramp(-4, 16, past) * ramp(150, 400, v)), side = Math.cos(cat.yaw);
            const clear = p.side === near ? Math.max(depth, oz + cat.head.z * RISE + (cat.head.y - oy) * LEAN + cat.head.r + 3 * s) : depth;
            // giơ lên ngang má rồi vòng xuống theo cung, bàn chân luôn đi trước thân
            reachAt(cat.head.x + (side * 11 + p.side * Math.sin(cat.yaw) * -8) * s, cat.head.y - (1 - 4 * Math.abs(Math.sin(cat.yaw))) * s, clear, W); cover(lifted(p.strike)); reachAt(p.hx, p.hy, lerp(clear, depth, punch(p.strike)), W); cover(k); fast = 1; }
        }
      } else if (mood) {
        // mơ: chân giật nhẹ; gãi tai: chân sau phía gần đưa lên sau tai, giật nhanh
        if (p.side === near && mood.scratch > 0.01) { headAt(-0.45, near * 0.92, -0.2, v3); reachAt(v3.x + mood.scratchAt * 1.6 * s, v3.y + (3 + mood.scratchAt * 2.6) * s, oz + (v3.z + 2 * s) * RISE, W); cover(mood.scratch); fast = 1; }
      }
      if (mood && mood.dream > 0.01) { Q.x += Math.sin(T * 21 + i * 2.1) * 1.1 * mood.dream * s; Q.u += Math.max(0, Math.sin(T * 21 + i * 2.1 + 1)) * 1.3 * mood.dream * s; }
      loose[i] = toward(loose[i]!, ov, 30, dt); free[i] = ov > 0.35 || (free[i]! && ov > 0.04); p.down = foot.down && ov < 0.02;
      // cổ chân: chống thì bàn chân nằm dưới, giơ lên thì xuôi theo cẳng
      const L = (p.front ? M3 : L3) * s; let bx: number, bz: number, bu: number;
      if (p.front) { bx = 0; bz = 0; bu = 1; if (foot.h > 0) { const c = clamp(foot.h / (6 * s), 0, 1) * 0.8; bx = fwX * c; bz = fwZ * c; } }
      else { const a = lerp(clamp(0.42 + relF * 0.05 + (foot.h > 0 ? 0.55 * Math.sin(Math.PI * foot.q) : 0), -0.35, 1.2), 1.36, seat); bx = -fwX * Math.sin(a); bz = -fwZ * Math.sin(a); bu = Math.cos(a); }
      if (ov > 0) { const ex = J.x - Q.x, ez = J.z - Q.z, eu = J.u - Q.u, e = Math.hypot(ex, ez, eu) || 1; bx = lerp(bx, ex / e, ov); bz = lerp(bz, ez / e, ov); bu = lerp(bu, eu / e, ov); }
      { const q = Math.hypot(bx, bz, bu) || 1; bx *= L / q; bz *= L / q; bu *= L / q; }
      W.x = Q.x + bx; W.z = Q.z + bz; W.u = Q.u + bu; const wx0 = W.x, wz0 = W.z, wu0 = W.u;
      if (p.front && dog && W.u < 2.5 * s) { Q.u += 2.5 * s - W.u; W.u = 2.5 * s; }
      const out = p.side * 0.35; // gối hơi xòe ra ngoài
      if (p.front) { const back = lerp(1, 0.3, ov); bend(J, W, M1 * s, M2 * s, -fwX * back - fwZ * out * ov, -fwZ * back + fwX * out * ov, lerp(0.1, -1, ov), K); if (p.front && dog && coil < 0.3 && K.u < 2.95 * s) { let lo = 0, hi = 1; for (let n = 0; n < 7; n++) { const t = (lo + hi) / 2; bend(J, W, M1 * s, M2 * s, -fwX * lerp(back, 1, t) - fwZ * out * ov, -fwZ * lerp(back, 1, t) + fwX * out * ov, lerp(lerp(0.1, -1, ov), 1.6, t), K); if (K.u < 2.95 * s) lo = t; else hi = t; } } /* giơ chân thì khuỷu vẫn trĩu xuống, không lật lên trên */ } else bend(J, W, L1 * s * (1 - 0.26 * seat), L2 * s * (1 - 0.26 * seat), // ngồi bệt thì đùi lún vào hông
         fwX - fwZ * out * (1 + 1.6 * seat), fwZ + fwX * out * (1 + 1.6 * seat), 0.25 - 0.1 * seat, K);
      Q.x += W.x - wx0; Q.z += W.z - wz0; Q.u += W.u - wu0;
      show(K, v3); p.kx = v3.x; p.ky = v3.y; p.kz = v3.z; show(W, v3); p.ax = v3.x; p.ay = v3.y; p.az = v3.z; show(Q, v3); p.px = v3.x; p.py = v3.y; p.pz = v3.z; void fast;
    }

    // --- đuôi: chuỗi đốt trong không gian, mỗi đốt đuổi theo đường dẫn, càng ra ngọn càng trễ
    if (!dog) {
      flickIn -= dt; if (flickIn <= 0 && flickT < 0 && !f.calm) { flickT = 0; flickIn = (creep || act === "charge" || f.huff > 0.3 ? 0.5 : 2.4) + rand() * (creep || act === "charge" ? 0.6 : 5); }
      if (flickT >= 0 && (flickT += dt / 0.42) >= 1) flickT = -1;
      flick = toward(flick, flickT < 0 ? 0 : Math.sin(flickT * Math.PI), 22, dt);
    }
    tailSide = toward(tailSide, near, 6, dt); lash = toward(lash, f.calm ? 0 : Math.max(f.wary * 0.8, f.huff, act === "charge" ? 0.35 : 0, act === "purr" ? 0.22 : 0), 6, dt); tailPh = (tailPh + dt * lerp(act === "sleep" ? 0.8 : 1.7, 8.5, Math.max(lash, act === "charge" ? 0.8 : act === "purr" ? 0.35 : 0))) % (TAU * 60);
    {
      const wagA = mood ? mood.wag : 0, wr = cur.wrap, SEG = own.tail, n = TAIL - 1, cF = (cur.pf + cur.cf) / 2, rF = (cur.cf - cur.pf) / 2 + own.wide.hip + cur.gh + 1.6, rR = own.wide.hip + cur.gh + 2.8 + 6.4 * coil;
      let F = lerp(cur.pf + gather - own.wide.hip * 0.78, -11.4, coil), R = lerp(wig + wag, 1.5 * near, coil), U = lerp(cur.pu + own.wide.hip * (dog ? 0.42 : 0.3) - sag - 2.6 * seat, 5, coil);
      if (mood) mood.coil = coil;
      let el = cur.tl + (dog ? 0 : 0.35 * f.glee * (1 - wr)) - 0.4 * pitchK * Math.cos(ph) + 0.7 * gallop * ramp(0.2, 0.8, -sy), az = Math.PI + wagA;
      for (let i = 0; i < TAIL; i++) {
        const u = i / n; put(F, R, U, P);
        if (wr > 0.01) { // nằm trên sàn, vòng quanh thân về phía người xem, ngọn thỉnh thoảng nhấc lên
          const a = Math.PI + tailSide * -u * lerp(2.45, 2.35, coil), dn = ease(Math.min(1, u * 3)), ring2 = lerp(1, 0.98, u);
          put(lerp(F, cF + Math.cos(a) * rF * ring2, dn), lerp(R, Math.sin(a) * rR, dn), 0, W); W.u = lerp(P.u, (2 + (Math.max(0, Math.sin(tailPh * 0.8 - 2)) * (0.6 + 4 * lash) + flick * 7) * Math.max(0, u - 0.6) * 2) * s, dn); mix(P, W, wr);
        }
        P.u = Math.max(P.u, 1.8 * s);
        const rx = P.x - ox, rz = P.z - oz, ru = P.u, k = ready && i ? 1 - Math.exp(-(34 - i * 2.4) * dt) : 1; tx[i] = tx[i]! + (rx - tx[i]!) * k; tz[i] = tz[i]! + (rz - tz[i]!) * k; tu[i] = tu[i]! + (ru - tu[i]!) * k;
        if (i) { const ax = tx[i]! - tx[i - 1]!, az2 = tz[i]! - tz[i - 1]!, au = tu[i]! - tu[i - 1]!, l = Math.hypot(ax, az2, au), m = SEG * s; if (l > m) { const q = m / l; tx[i] = tx[i - 1]! + ax * q; tz[i] = tz[i - 1]! + az2 * q; tu[i] = tu[i - 1]! + au * q; } }
        if (dog && reel > 0.02 && i > 1) { const hx = cat.head.x - ox, hz = cat.head.z * RISE + (cat.head.y - oy) * LEAN, hu = cat.head.z * LEAN - (cat.head.y - oy) * RISE, m = SEG * s;
          for (let n = 0; n < 4; n++) { let ax = tx[i]! - hx, az2 = tz[i]! - hz, au = Math.min(tu[i]! - hu, -0.35 * cat.head.r); const l = Math.hypot(ax, az2, au) || 1, need = (cat.head.r * 1.12 + 2.4 * s) * reel; if (l < need) { const q = need / l; tx[i] = hx + ax * q; tz[i] = hz + az2 * q; tu[i] = Math.max(1.8 * s, hu + au * q); }
            ax = tx[i]! - tx[i - 1]!; az2 = tz[i]! - tz[i - 1]!; au = tu[i]! - tu[i - 1]!; const e2 = Math.hypot(ax, az2, au) || 1, k2 = m / e2; if (e2 > m) { tx[i] = tx[i - 1]! + ax * k2; tz[i] = tz[i - 1]! + az2 * k2; tu[i] = tu[i - 1]! + au * k2; } } }
        W.x = ox + tx[i]!; W.z = oz + tz[i]!; W.u = tu[i]!; show(W, v3); cat.tail.x[i] = v3.x; cat.tail.y[i] = v3.y; cat.tail.z[i] = v3.z;
        // sóng chạy từ gốc ra ngọn, càng ra ngọn càng rộng
        const c = dog ? cur.tc : cur.tc + (i > 4 ? hook * 0.26 + flick * 0.3 : 0), e = Math.min(2.6, el) + (dog ? 0 : Math.sin(tailPh * 0.7 - i * 0.5) * (0.05 + 0.1 * lash) * u * 2), z = az + (dog ? 0 : Math.sin(tailPh - i * 0.55) * (0.07 + 0.55 * lash) * (0.3 + u)) + (dog ? 0 : tailSide * 0.75 * u * ramp(0.35, 0.95, Math.abs(sy)) * (1 - wr)) - bow * 0.5;
        F += Math.cos(z) * Math.cos(e) * SEG; R += Math.sin(z) * Math.cos(e) * SEG; U += Math.sin(e) * SEG; el += c; az += wagA * 0.22;
      }
    }

    // --- nét mặt: thân thiết thì đôi khi chớp thật chậm, đúng kiểu mèo tin người
    blinkIn -= dt; if (blinkIn < -blinkLen) { blinkIn = 2 + rand() * 3.5; blinkLen = !dog && act === "idle" && !whim && f.bond > 0.45 && rand() < f.bond * 0.6 ? 1.3 : 0.16; }
    cat.sleepy = toward(cat.sleepy, act === "sleep" ? 1 : act === "rest" ? 0.45 : act === "wake" ? 1 - ramp(0.05, 0.3, f.at) + 0.8 * Math.sin(clamp((f.at - 0.35) / 0.8, 0, 1) * Math.PI) : 0, 8, dt);
    cat.blink = (1 - cat.sleepy) * (blinkIn < 0 ? 1 - Math.sin((-blinkIn / blinkLen) * Math.PI) : 1);
    cat.dizzy = toward(cat.dizzy, act === "dizzy" && f.at > 0.5 && f.at < 2.9 ? 1 : 0, 12, dt); cat.shaking = toward(cat.shaking, act === "purr" ? 1 : 0, 10, dt);
    cat.prick = toward(cat.prick, clamp(f.heed + (creep || act === "charge" ? 0.8 : 0) + (act === "load" ? 0.4 : 0) - f.huff, 0, 1), 12, dt);
    if (!dog) {
      const yawn = act === "wake" ? Math.sin(clamp((f.at - 0.3) / 0.85, 0, 1) * Math.PI) * 0.8 : 0;
      cat.mouth = toward(cat.mouth, act === "roar" ? Math.sin(clamp(f.at / 0.85, 0, 1) * Math.PI) ** 0.6 : yawn, 22, dt);
      // ngáp, vươn vai: há miệng nhắm mắt; dụi: híp mắt; rình: đồng tử nở to; cảnh giác: đồng tử khe
      const gape = whim === "yawn" ? Math.sin(ramp(0.15, 0.9, wu) * Math.PI) : whim === "stretch" ? Math.sin(ramp(0.2, 0.7, wu) * Math.PI) * 0.75 : 0;
      gapeK = toward(gapeK, gape, 16, dt); cat.gape = Math.max(gapeK, yawn); cat.mouth = Math.max(cat.mouth, gapeK); cat.blink *= 1 - Math.min(1, gapeK * 1.15); cat.blink *= 1 - 0.92 * cat.lick;
      cat.blink = Math.min(cat.blink, 1 - 0.3 * tired * (sitting ? 1 : 0), 1 - 0.45 * f.huff);
      const glee = act === "purr" || act === "roar" || (whim === "nuzzle" && wu > 0.1 && wu < 0.92) || cat.wipe > 0.5 ? 1 : 0; joy = toward(joy, glee, 12, dt); cat.happy = joy;
      wide = toward(wide, creep || act === "charge" || act === "grip" || pin > 0.3 ? 1 : f.wary > 0.45 || f.huff > 0.3 || act === "run" || (whim === "gaze" && wu > 0.15) || whim === "sniff" ? 0.12 : 0.55 + 0.25 * f.heed, 7, dt); cat.pupil = wide;
      cat.flat = toward(cat.flat, Math.max(f.wary * 0.95, f.huff, gapeK * 0.35, act === "grip" ? 0.12 : 0), 10, dt);
      for (let i = 0; i < 2; i++) {
        if (twT[i]! >= 0) { twT[i]! += dt / 0.34; if (twT[i]! >= 1) { twT[i] = -1; twIn[i] = 1.6 + rand() * 6; } }
        else if (!f.calm && v < 200 && (twIn[i]! -= dt * (act === "sleep" ? 0.4 : 1)) <= 0) twT[i] = 0;
        const u = twT[i]!; cat.twitch[i] = toward(cat.twitch[i]!, u < 0 ? 0 : Math.sin(u * Math.PI * 2) ** 2 * (1 - u * 0.5), 40, dt);
      }
      earYaw = toward(earYaw, neck, 6, dt); cat.earLag = clamp(earYaw - neck, -0.5, 0.5);
    }
    if (mood) { cat.mouth = mood.mouth; cat.pant = mood.pant; cat.happy = Math.max(mood.happy, 0); cat.blink *= 1 - mood.squint; }
    cat.ear = toward(cat.ear, cur.ear * (1 - 0.6 * ramp(0.1, 0.7, -sy)), 20, dt);

    // --- tai rủ: con lắc tính ngay trong hệ của đầu; đầu tăng tốc thì tai văng ngược lại, tốc độ đều thì chỉ hơi bạt về sau
    if (mood) {
      const hvx = ready ? (cat.head.x - headX) / dt : 0, hvy = ready ? (cat.head.y - headY) / dt : 0, jx = clamp(hvx - headVX, -260, 260), jy = clamp(hvy - headVY, -260, 260), side3 = 0.88;
      cheek = toward(cheek, act === "scroll" || act === "dizzy" ? 0 : 1, 7, dt); headX = cat.head.x; headY = cat.head.y; headVX = hvx; headVY = hvy;
      for (let i = 0; i < 2; i++) {
        const q = cat.flaps[i]!, side = i ? 1 : -1, ear = mood.back, perk = mood.perk; headAt(-0.12 - 0.1 * ear, side * 0.7, 0.66 + 0.08 * perk - 0.08 * ear, v3); const rx = v3.x - cat.head.x, ry = v3.y - cat.head.y, out = clamp(rx / (cat.head.r || 1), -1, 1); q.rz = v3.z;
        // hướng thõng: xuống dưới, hơi xòe; khi nằm nghiêng thì đổ theo đầu
        const flat = Math.max(ear, cur.ear), wx2 = (out * (4 + 3 * perk + 3.2 * Math.max(0, Math.sin(cat.headYaw))) - clamp(f.vx * 0.012, -10, 10) - Math.cos(cat.headYaw) * 6 * ear) * s * side3, wy2 = (15 - 4 * perk - 4 * flat - Math.min(6, v * 0.007)) * s * side3 * (cur.roll > 0.3 ? 0.4 : 1);
        if (!ready) { q.x = wx2; q.y = wy2; q.vx = q.vy = 0; }
        q.vx -= jx * 0.55; q.vy -= jy * 0.4;
        const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
        for (let k = 0; k < n; k++) { q.vx += ((wx2 - q.x) * 300 - q.vx * 17) * h; q.vy += ((wy2 - q.y) * 300 - q.vy * 17) * h; q.x += q.vx * h; q.y += q.vy * h; }
        // tai tựa vào má: nghiêng đầu hay quay thẳng ra thì tai trượt theo mép đầu, không đổ che mắt
        onHead(side * 1.5, -0.55, 1.1, v3); { const lx = v3.x - cat.head.x - rx, ly = v3.y - cat.head.y - ry, ll = Math.hypot(lx, ly) || 1, nx = ly / ll, ny = -lx / ll, inn = q.x * nx + q.y * ny, sg = nx * rx + ny * ry > 0 ? 1 : -1, rest = ramp(0.35, 0.8, Math.abs(out)) * (1 - Math.min(1, cur.roll * 2.4)) * cheek; const cut = Math.max(0, -inn * sg) * rest; q.x += nx * sg * cut; q.y += ny * sg * cut; }
        // tai có độ dài: không co rúm, không dãn
        const l = Math.hypot(q.x, q.y) || 1, m = clamp(l, 11.6 * s, 15.4 * s); q.x *= m / l; q.y *= m / l; q.rx = cat.head.x + rx; q.ry = cat.head.y + ry;
      }
    }

    // --- tim, bụi, tiếng thở
    moteWait -= dt;
    if (moteWait <= 0 && !f.calm) {
      const top = cat.head.y - cat.head.r * 1.3;
      if (act === "purr") { moteWait = 0.32; mote("heart", cat.head.x + (rand() - 0.5) * 34 * s, top, (rand() - 0.5) * 14 * s, -32 * s, 1.2, (3.4 + rand() * 2) * s); }
      else if (act === "sleep" && f.at > 1.2) { moteWait = 1.5; mote("zzz", cat.head.x + 6 * s, top + 2 * s, 9 * s, -15 * s, 2.4, 4.6 * s); }
      else if (gallop > 0.6 && cat.landed) { moteWait = 0.06; const p = cat.paws.find((_q, i) => cat.landed & (1 << i))!; mote("dust", p.px, p.py, -f.vx * 0.06 + (rand() - 0.5) * 24 * s, -12 * s, 0.38, (1.8 + rand() * 1.8) * s); }
      else moteWait = 0.05;
    }
    for (const m of cat.motes) if (m.on) { m.age += dt; m.x += m.vx * dt; m.y += m.vy * dt; if (m.kind === "zzz" && act !== "sleep") m.age += dt * 5; if (m.age > m.life) m.on = false; }
    for (const q of cat.rings) if (q.on && (q.age += dt) > (q.big ? 0.6 : 0.36)) q.on = false;
    ready = true;
  }
  return cat;
}

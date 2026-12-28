// Mèo đen và chó con: bộ xương 3D nhỏ (trước, phải, cao) xoay được mọi hướng rồi chiếu xuống màn hình. Bàn chân chống khóa trên mặt đất, sải và nhịp tính từ tốc độ thật (gait.ts),
// tư thế trộn mềm giữa đứng, ngồi, nằm, cuộn tròn, vươn vai, rình, lăn, ngã ngửa. Cùng một "não" với Venom (brain.ts). Thuần.
import { KEYS, type Pose } from "./beast-pose";
import { CAT_BODY } from "./cat-body";
import { createDogMood, DOG_BODY, type DogMood, type V3 } from "./dog-body";
import { createGait } from "./gait";
import { TILT, type Ring } from "./venom-pet";
import { LEAP_CHARGE, POUNCE_AT, WHIM_SEC, type SymbiFrame, type SymbiKind, type SymbiWhim } from "./types";

export type BeastKind = Exclude<SymbiKind, "venom">;
export const TAIL = 10;
/** hệ số chiếu của chiều cao */
export const RISE = 0.87;
const TAU = Math.PI * 2;
/** chân duỗi hết cỡ (cỡ 100%): chân thú là xương, không giãn; lúc đứng dài chừng 16 (mèo), 18 (chó) */
export const LEGS = { cat: 24, dog: 25.5 } as const;
/** cỡ vẽ của mèo và chó so với cỡ đặt */
export const BODY = 1.12;
/** cú đập: lấy đà tới đây thì chạm */
export const SLAP = { sec: 0.42, hit: 1 / 6 } as const;


export interface Paw { front: boolean; side: number; strike: number; hx: number; hy: number; grip: number;
  /** độ sâu của khớp trên: dương = phía gần người xem, vẽ trước thân */
  z: number; /** bàn chân so với thân */ rx: number; ry: number;
  /** bàn chân đang chống, khóa trên mặt đất */ down: boolean;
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
  yaw: number; ear: number; blink: number; happy: number; dizzy: number; mouth: number; /** riêng cái ngáp trong độ há miệng */ gape: number; pupil: number; sleepy: number; look: { x: number; y: number };
  /** tai rủ của chó: hai ngọn có quán tính (trái, phải) */
  readonly flaps: readonly [EarTip, EarTip];
  /** gốc đuôi nằm phía gần người xem (nhìn từ sau lưng) */
  tailNear: boolean;
  /** 0..1: đang chờ máy; pant: đang thè lưỡi; lick: đang liếm chân */
  wait: number; pant: number; lick: number; shaking: number;
  /** mèo: tai bạt ngang khi cau có, từng tai giật riêng, tai xoay trễ sau đầu; mức cuộn bóng; chân đang liếm (chỉ số trong paws) và đang đưa lên lau mặt */
  flat: number; readonly twitch: [number, number]; earLag: number; ball: number; /** giây kể từ lúc bắt đầu việc đang tự làm */ whimT: number; lickPaw: number; wipe: number;
  x: number; ground: number; high: number; time: number; frame: SymbiFrame | null;
  /** nết riêng của chó (null với mèo) */
  readonly mood: DogMood | null;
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
/** cú vỗ: đưa chân sang cạnh đầu tới mốc RAISED, đập thẳng xuống nhanh dần tới mốc chạm, tì một nhịp rồi thu về mềm */
const RAISED = SLAP.hit * 0.52, HELD = 0.52;
const punch = (u: number) => (u < RAISED ? 0 : u < SLAP.hit ? ((u - RAISED) / (SLAP.hit - RAISED)) ** 2 : u < HELD ? 1 : 1 - ease(Math.min(1, (u - HELD) / 0.4)));
/** độ giơ chân: lên ngay từ khung đầu, giữ tới lúc chạm */
const lifted = (u: number) => (u < RAISED ? ease(u / RAISED) : u < SLAP.hit ? 1 : 0);
/** thân nhích theo cú vỗ khi điểm bấm hơi quá tầm: đi cùng chân, tì lại rồi lùi về */
const thrust = (u: number) => (u < SLAP.hit ? ease(u / SLAP.hit) : u < HELD ? 1 : 1 - ease(Math.min(1, (u - HELD) / 0.4)));
/** thân chỉ được nhích chừng này khi vỗ, khi bám vật kéo, khi vồ (đơn vị thân): quá tầm thì chân đập ngay trước ngực, không kéo dài cả người */
const SWING = 280, NUDGE = { slap: 9, grip: 12, pin: 20, over: 80 } as const;
/** hai cặp chân (trái, phải) và bề ngang một bàn chân (đơn vị thân) */
const LANES = [[0, 1], [3, 2]] as const, PAD = 7.5;

export function createBeast(kind: BeastKind, rand: () => number): Beast {
  const own = kind === "dog" ? DOG_BODY : CAT_BODY, POSES = own.poses, dog = kind === "dog";
  const mood = dog ? createDogMood(rand) : null;
  const walk = createGait({ reach: 24, slow: 1.15, more: 2.2, top: 2.2, run: 2.6, raise: dog ? [3.4, 5, 6.5] : [3, 4.6, 5.5] }), homes = new Float32Array(8), free = [false, false, false, false], stick = [1, 1, 1, 1];
  const LEG = LEGS[kind];
  const cur: Pose = { ...POSES.sit }, via: Pose = { ...POSES.sit };
  let whimT = 0, yaw = 1.1, yawV = 0, spun = 0, lastAt = 0, last = "", gait = 0, flip = 0, blinkIn = 2, hop = -1, moteWait = 0, ready = false, scale = 1, hv = 0, hvV = 0, pv = 0, calmFor = 9, mx = 0, my = 0, stride = 0, dirX = 1, dirY = 0, moving = false, nod = 0, headVX = 0, headVY = 0, headX = 0, headY = 0, tox = 0, toy = 0, turnTo = 0, neck = 0, sitK = 1, footF = 2, trotK = 0, lay = 0, wasX = 0, wasY = 0;
  // biến đổi hiện hành: xoay quanh trục đứng, lộn (pitch) và ngửa (roll) quanh tâm thân
  let cy = 1, sy = 0, cp = 1, sp = 0, cr = 1, sr = 0, mid = 14, ox = 0, oy = 0, up = 0;
  const v3 = { x: 0, y: 0, z: 0 };
  // góc nhìn: mèo dùng đúng góc của đầu (onHead) nên thân và đầu khớp phối cảnh
  const tilt = dog ? TILT : 0.42, rise = dog ? RISE : 0.91;
  // mèo: độ đậm của từng việc tự làm (hai tầng làm mềm nên bỏ dở lúc nào cũng êm), cú vồ, nhịp thở, đuôi, tai
  const w1: Record<SymbiWhim, number> = { gaze: 0, groom: 0, stretch: 0, stalk: 0, sniff: 0, nuzzle: 0, yawn: 0 }, w = { ...w1 }, ACTS = Object.keys(w) as SymbiWhim[], twIn = [2.5, 4], twT = [-1, -1];
  let leanX = 0, leanY = 0, lagK = 1, lunge = 13, pinX = 0, pinY = 0, pushX = 0, pushY = 0, spring = -1, wasU = 1, pin = 0, wigPh = 0, breathPh = 0, tired = 0, tailPh = 0, tailSide = -1, sideTo = -1, duck = 0, hook = 0, swat = 0, flick = 0, flickT = -1, flickIn = 3, splay = 0, blinkLen = 0.16, over = 0, earYaw = 0, back = 0, backing = 0, eyeX = NaN, eyeY = 0, eyeVX = 0, eyeVY = 0, path = 0, bold = 1, reachUp = 0, rising = 0, galK = 0, lowK = 0.85, gapeK = 0, held = 9, joy = 0, wide = 0.6;
  // chó: độ cao cú nhảy khung trước, và bên thân gần người xem (chân sau bên đó lên gãi tai)
  /** sức đã dồn trong lần nhấn giữ đang hay vừa rồi */ let wound = 0;
  let leapt = 0, near1 = 1, flipV = 0, curlK = 0, skip = 0, cheek = 1, tuckK = 0; const kept = [0, 0, 0, 0];

  const cat: Beast = {
    kind,
    paws: [[true, -1], [true, 1], [false, 1], [false, -1]].map(([front, side]) => ({ front: front as boolean, side: side as number, down: true, z: 0, rx: 0, ry: 0, strike: -1, hx: 0, hy: 0, grip: 0, jx: 0, jy: 0, kx: 0, ky: 0, px: 0, py: 0 })),
    motes: Array.from({ length: 18 }, () => ({ on: false, kind: "dust" as MoteKind, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 1 })),
    rings: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, age: 0, big: false })),
    tail: { x: new Float32Array(TAIL), y: new Float32Array(TAIL) },
    hip: { x: 0, y: 0, r: 9 }, chest: { x: 0, y: 0, r: 9 }, head: { x: 0, y: 0, r: 13 },
    headYaw: 0, headPitch: 0, headRoll: 0, yaw: 0, ear: 0, blink: 1, happy: 0, dizzy: 0, mouth: 0, gape: 0, pupil: 0.5, sleepy: 0, look: { x: 0, y: 0 },
    flaps: [{ x: 0, y: 0, vx: 0, vy: 0, rx: 0, ry: 0 }, { x: 0, y: 0, vx: 0, vy: 0, rx: 0, ry: 0 }], tailNear: false, wait: 0, pant: 0, lick: 0, shaking: 0, flat: 0, twitch: [0, 0], earLag: 0, ball: 0, whimT: 0, lickPaw: 1, wipe: 0, x: 0, ground: 0, high: 0, time: 0, frame: null, mood, step, onHead,
  };

  /** điểm trong khung thân (trước, phải, cao) → màn hình */
  function put(f: number, r: number, u: number): void {
    let F = f, U = u - mid, R = r;
    const f2 = F * cp + U * sp, u2 = -F * sp + U * cp; F = f2; U = u2;
    const r2 = R * cr - U * sr, u3 = R * sr + U * cr; R = r2; U = u3 + mid;
    const X = F * cy - R * sy, Z = F * sy + R * cy;
    // mèo rướn: ngực và đầu lao tới, hông ở lại, thân dài ra
    const q = dog ? 0 : (1 - clamp((f + 10) / 20, 0, 1)) * 0.55;
    v3.x = ox - leanX * q * lagK + X * scale; v3.y = oy - leanY * q * lagK + (Z * tilt - (U + up) * rise) * scale; v3.z = Z;
  }
  /** hướng trong khung thân → trục trên màn hình, z dương là phía người xem */
  function aimAt(f: number, r: number, u: number, out: V3): void {
    const f2 = f * cp + u * sp, u2 = -f * sp + u * cp, R = r * cr - u2 * sr, U = r * sr + u2 * cr, X = f2 * cy - R * sy, Z = f2 * sy + R * cy;
    out.x = X; out.y = Z * 0.5 - U * 0.866; out.z = Z * 0.866 + U * 0.5;
  }
  function onHead(a: number, e: number, k: number, out: { x: number; y: number; z: number }): void {
    // hệ đầu: ra trước theo góc a, lên theo e; nghiêng (roll) quanh trục nhìn, ngửa (pitch), rồi xoay (yaw)
    let F = Math.cos(e) * Math.cos(a), R = Math.cos(e) * Math.sin(a), U = Math.sin(e);
    const cR = Math.cos(cat.headRoll), sR = Math.sin(cat.headRoll), r1 = R * cR - U * sR; U = R * sR + U * cR; R = r1;
    const cP = Math.cos(cat.headPitch), sP = Math.sin(cat.headPitch), f1 = F * cP - U * sP; U = F * sP + U * cP; F = f1;
    const c = Math.cos(cat.headYaw), n = Math.sin(cat.headYaw), X = F * c - R * n, Z = F * n + R * c, r = cat.head.r * k;
    out.x = cat.head.x + X * r; out.y = cat.head.y + (Z * 0.42 - U * 0.91) * r; out.z = Z * 0.91 + U * 0.42;
  }
  /** phía ngoài của một chân trước trên màn hình: -1 trái, 1 phải */
  const outer = (side: number): number => (sy < 0 ? side : -side);
  function mote(kind: MoteKind, x: number, y: number, vx: number, vy: number, life: number, size: number): void {
    const m = cat.motes.find((q) => !q.on);
    if (m) Object.assign(m, { on: true, kind, x, y, vx, vy, age: 0, life, size });
  }
  function ring(x: number, y: number, big: boolean): void { Object.assign(cat.rings.find((q) => !q.on) ?? cat.rings[0]!, { on: true, x, y, age: 0, big, dir: x < cat.x ? Math.PI + 0.12 : -0.12 }); } // vạch toé ngang ra ngoài: thân mũi tên nằm chếch xuống dưới, không che mất

  /** đuôi mèo: dựng cong khi đứng, nằm dài trên sàn khi ngồi, ôm sát thân khi nằm, cuốn theo khi lăn bóng; các dạng trộn vào nhau */
  function catTail(dt: number, s: number, behind: number, lash: number, rate: number): void {
    tailPh = (tailPh + dt * rate) % (TAU * 60);
    const L0 = own.tail * (1 - 0.2 * cur.wrap * (1 - cur.hug)), hipR = 10.5 + cur.gh, mf = (cur.pf + cur.cf) / 2, half = (cur.cf - cur.pf) / 2 + hipR, limp = cat.ball;
    let F = cur.pf - 6.5, R = 0, U = cur.pu + 3.5 * (1 - cur.wrap); put(F, 0, U); cat.tailNear = v3.z > 3;
    // mặt quay ra trước thì gốc đuôi nằm ngay sau đầu: đuôi ngả sang bên hông đang lộ; đang đổi bên thì hạ rạp ra sau, khuất sau đầu, không mọc lên giữa hai tai
    const front = ramp(0.6, 0.93, sy) * (1 - cur.wrap) * (1 - limp), cross = front * Math.max(1 - tailSide * tailSide, ramp(2, 6, Math.abs(yawV)));
    const bx = v3.x, by = v3.y, floor = oy + 1.5 * s, tdx = ox - tox, tdy = oy - toy; tox = ox; toy = oy;
    for (let i = 0; i < TAIL; i++) {
      const u = i / (TAIL - 1);
      put(F, R, Math.max(2, U)); let x = v3.x, y = v3.y;
      if (cur.wrap > 0.01) { // nằm trên sàn, xuôi về phía sau lưng, uốn chữ S nhẹ, ngọn thỉnh thoảng nhấc lên
        const d = L0 * i, down = ease(Math.min(1, u * 2.6)), qx = bx + tailSide * d * s, qy = lerp(by, floor, down) + (Math.sin(u * 4.2 + 0.4) * 1.5 + Math.sin(tailPh * 0.8 - i * 0.55) * (0.5 + 1.7 * lash) * u - flick * Math.max(0, u - 0.55) * 13) * s;
        x = lerp(x, qx, cur.wrap * (1 - cur.hug)); y = lerp(y, qy, cur.wrap * (1 - cur.hug));
      }
      if (cur.hug > 0.01) { const a = Math.PI + tailSide * u * 2.5; put(mf + Math.cos(a) * half * 0.97, Math.sin(a) * hipR * 0.95, 2.6 - flick * Math.max(0, u - 0.7) * 6); x = lerp(x, v3.x, cur.hug); y = lerp(y, v3.y, cur.hug); }
      if (limp > 0.01) { const a = Math.PI + 0.2 + u * 2.5; put(Math.cos(a) * (9.5 + u * 1.5), 0, mid + Math.sin(a) * (9.5 + u * 1.5)); x = lerp(x, v3.x, limp); y = lerp(y, v3.y, limp); }
      cat.tail.x[i]! += tdx * (1 - i * 0.012); cat.tail.y[i]! += tdy * (1 - i * 0.02); // chạy nhanh đuôi vẫn cong, không bị kéo thẳng đuột
      const k = lerp(34 - i * 2.2, 60, limp) + 36 * duck + 12 * cross;
      cat.tail.x[i] = ready ? toward(cat.tail.x[i]!, x, i ? k : 200, dt) : x; cat.tail.y[i] = ready ? toward(cat.tail.y[i]!, y, i ? k : 200, dt) : y;
      if (i) { const px = cat.tail.x[i]! - cat.tail.x[i - 1]!, py = cat.tail.y[i]! - cat.tail.y[i - 1]!, l = Math.hypot(px, py), m = own.tail * 1.06 * s; if (l > m) { cat.tail.x[i] = cat.tail.x[i - 1]! + (px / l) * m; cat.tail.y[i] = cat.tail.y[i - 1]! + (py / l) * m; } }
      // sóng chạy từ gốc ra ngọn, càng ra ngọn càng rộng
      // nhìn từ sau: đuôi vòng ra ngoài hông rồi mới dựng lên, không nằm khuất sau thân và đầu
      const el = lerp(lerp(Math.min(1.9, cur.tl + cur.tc * i) - 0.5 * front * ramp(0.2, 0.8, cur.tl), 0.05, cross), lerp(0.25, 1.75, ramp(0, 0.75, u)) * (1 - 0.55 * duck), behind) + Math.sin(tailPh * 0.7 - i * 0.5) * (0.05 + 0.1 * lash) * u * 2 + hook * Math.max(0, i - 4) * 0.27 + flick * Math.max(0, i - 5) * 0.32, az = Math.PI + tailSide * sy * (sy > 0 ? lerp(0.75, 1.2, front) : lerp(0.6, 1.3, behind)) + Math.sin(tailPh - i * 0.55) * (0.06 + 0.42 * lash) * (0.3 + u);
      F += Math.cos(az) * Math.cos(el) * L0; R += Math.sin(az) * Math.cos(el) * L0; U += Math.sin(el) * L0;
    }
  }

  function step(f: SymbiFrame, sc: number): void {
    const dt = Math.min(f.dt, 0.05), s = (scale = sc * BODY), act = f.act;
    cat.frame = f; cat.time += f.dt;
    // đồng hồ riêng của việc tự làm: liếm, đánh hơi khớp với tiếng; việc dứt thì chạy tiếp cho tới khi tan hẳn
    whimT = f.whim ? f.wu * WHIM_SEC[f.whim] : whimT + f.dt; cat.whimT = whimT;
    const T = cat.time, v = Math.hypot(f.vx, f.vy), lookX = f.cx - f.x, lookY = f.cy - f.y;
    if (act === last && f.at < lastAt) { yaw = wrap(yaw + spun); spun = 0; } // vòng xoay bị bắt đầu lại
    lastAt = f.at;
    if (act !== last) {
      if (last === "charge" && act !== "dizzy" && wound >= LEAP_CHARGE) { hop = 0; for (let i = 0; i < 4; i++) mote("dust", f.x, f.y + (dog ? 18 : 21) * s, (rand() - 0.5) * 90 * s, -20 * s, 0.5, (dog ? 4 : 2.4) * s); }
      yaw = wrap(yaw + spun); spun = 0; // bỏ dở giữa vòng xoay: giữ nguyên hướng đang quay, không giật về
      if (act === "purr" || act === "dizzy") spun = 0;
      moteWait = 0; last = act;
    }
    if (act === "charge") wound = f.charge;

    // nằm xuống từ lúc nào: nghỉ rồi ngủ tiếp thì tính liền
    lay = act === "rest" || act === "sleep" ? lay + dt : 0; const circling = dog && !f.calm && lay > 0.42 && lay < 1.5;

    // --- mèo: việc đang tự làm
    const whim = !dog && act === "idle" ? f.whim : null, wu = f.wu, creep = whim === "stalk" && wu < POUNCE_AT, calmAt = 0.95, onFeet = whim === "stretch" || whim === "stalk" || whim === "sniff" || whim === "nuzzle";
    if (!dog) {
      for (const k of ACTS) { w1[k] = toward(w1[k], whim === k ? 1 : 0, 13, dt); w[k] = toward(w[k], w1[k], 13, dt); }
      if (whim === "stalk" && wu >= POUNCE_AT && wasU < POUNCE_AT) spring = 0;
      wasU = whim === "stalk" ? wu : 1;
      if (spring >= 0 && (spring += dt / 0.42) >= 1) { spring = -1; hvV -= 70; if (whim) { ring(f.cx, f.cy, false); if (!f.calm) for (let i = 0; i < 4; i++) mote("dust", f.cx + (i - 1.5) * 6 * s, f.cy + (5 + rand() * 3) * s, (i - 1.5) * 34 * s, -(8 + rand() * 14) * s, 0.36, (1.6 + rand() * 1.4) * s); } }
      pin = toward(pin, whim === "stalk" && wu > POUNCE_AT + 0.02 && wu < 0.9 ? 1 : 0, 24, dt);
      if (whim === "stalk") { pinX = f.cx; pinY = f.cy; } // bị ngắt thì rút chân về từ chỗ cũ, không đuổi theo con trỏ mới
      tired = toward(tired, act === "sleep" || act === "rest" ? 0 : 1 - ramp(0.15, 0.6, f.energy), 3, dt);
      splay = toward(splay, act === "dizzy" && f.at > 1 && f.at < 2.6 ? 1 : 0, 13, dt);
      hook = toward(hook, act === "purr" || whim === "nuzzle" ? 1 : act === "roar" ? 0.4 : 0, 7, dt);
      if (whim === "groom" && w.groom < 0.08) cat.lickPaw = cy > 0 ? 1 : 0;
    }

    cat.ball = toward(cat.ball, act === "scroll" ? 1 : 0, 14, dt);

    // --- hướng quay: theo đường đi, đứng yên thì nhìn con trỏ
    // hướng đi lấy từ vận tốc đã làm mềm, có ngưỡng vào/ra riêng nên không lắc qua lắc lại khi chuột rê chậm
    { const q = lerp(5, 14, ramp(60, 180, v)); mx = toward(mx, f.vx, q, dt); my = toward(my, f.vy, q, dt); }
    if (Number.isNaN(eyeX)) { eyeX = f.cx; eyeY = f.cy; } held = f.cx === eyeX && f.cy === eyeY ? held + dt : 0; { const h = Math.max(dt, 0.001); eyeVX = toward(eyeVX, (f.cx - eyeX) / h, 9, dt); eyeVY = toward(eyeVY, (f.cy - eyeY) / h, 9, dt); } eyeX = f.cx; eyeY = f.cy;
    const mv = Math.hypot(mx, my); moving = mv > (moving ? 16 : 30); // làm trò xong thì lùi về chỗ cũ mà mắt vẫn nhìn con trỏ, không quay lưng bỏ đi
    if (whim || (dog && act === "idle" && f.whim)) back = 0.7; else if (v < 220 && Math.hypot(lookX, lookY - 21 * sc) < 75 * s && f.vx * lookX + f.vy * (lookY - 21 * sc) < 0) back = Math.max(back, 0.3); // chỉ lùi một hai bước cho vừa chỗ: mắt vẫn nhìn con trỏ, không quay lưng
    else back = v > 170 || f.vx * lookX + f.vy * lookY > 0 ? 0 : Math.max(0, back - dt);
    // lùi quá một bước, hoặc con trỏ đang đi, thì là đang đi thật: quay người mà bước, không ngồi trượt theo
    if (!whim && !f.whim) { backing = back > 0 && v > 14 ? backing + v * dt : Math.max(0, backing - 20 * s * dt); if (backing > 14 * s || Math.hypot(eyeVX, eyeVY) > 10) back = 0; }
    const inPlace = back > 0; calmFor = v > (calmFor > 0.3 ? 32 : 14) ? 0 : calmFor + dt; if (inPlace) moving = false;
    // nhìn sang trái hay phải: đi gần thẳng lên, thẳng xuống thì giữ bên đang nhìn, vx lắc vài px không làm quay qua quay lại
    if (moving) { const q = Math.hypot(mx, my) || 1; if (Math.abs(mx) / q > (Math.sign(mx) === bold ? 0 : 0.35)) bold = Math.sign(mx) || bold; } else if (calmFor > 0.4) bold = Math.cos(yaw) < 0 ? -1 : 1;
    // con trỏ dừng rồi, chỉ còn vài bước cuối: giữ hướng vừa đi tới khi đứng hẳn và vỗ xong, không quay ngang giữa chừng
    const landing = moving && !whim && held > 0.04 && Math.hypot(lookX, lookY) < 75 * sc;
    // vừa đi lên tới nơi: đứng quay lưng ngay sau con trỏ mà vỗ, xong một lúc mới quay mặt ra
    const facing = !whim && act !== "grip" && Math.sin(path) < -0.35 && Math.abs(wrap(Math.atan2((lookY - 21 * sc) / TILT, lookX) - path)) < 1.1 && (calmFor < calmAt || (Math.sin(yaw) < -0.35 && cat.paws.some((p) => p.strike >= 0)));
    // con trỏ ở ngay trên hay ngay dưới thì nhích ngang vài px không làm quay người; vừa lướt ngược qua người thì quay lại nhìn ngay, không đứng quay lưng
    const eyeing = Math.atan2(lookY / TILT, Math.abs(lookX) < 12 * sc ? 12 * sc * (Math.cos(yaw) < 0 ? -1 : 1) : lookX), keep = Math.abs(wrap(Math.atan2(lookY / TILT, lookX) - path)) > 1.9 ? 0.15 : calmAt;
    let aim = landing || (facing && !moving) ? path : moving ? (path = Math.atan2((my < 0 ? my * ramp(20, 70, -my) : my) / TILT, Math.abs(mx) * bold)) : (calmFor < keep || (keep === calmAt && calmFor < 1.2 && Math.hypot(eyeVX, eyeVY) > 10)) && !inPlace && !whim && act !== "grip" ? path : eyeing;
    // nhích từng bước nhỏ thì vẫn chếch mặt ra ngoài, không quay ngang rồi quay lại sau mỗi bước
    // chạy thẳng lên hay thẳng xuống vẫn chếch người một chút: thấy lưng, đuôi, cả hai mắt chứ không bẹp thành một cột
    if (moving && !landing) { const n = Math.max(Math.sin(aim), lerp(0.55, -1, ramp(30, 80, Math.min(mv, Math.hypot(eyeVX, eyeVY) * 1.2 + 2 * Math.max(0, Math.hypot(lookX, lookY) / sc - 75))))), q = Math.asin(clamp(n, -0.93, 0.93)); aim = bold < 0 ? Math.PI - q : q; path = aim; }
    if (act === "rest" || act === "sleep" || act === "purr" || act === "load") aim = Math.cos(aim) < 0 ? Math.PI - 0.85 : 0.85;
    if (!dog && act === "rest") aim = Math.cos(aim) < 0 ? Math.PI - 1 : 1;
    if (act === "grip" || act === "charge") aim = Math.cos(aim) < 0 ? Math.PI - Math.max(0.3, Math.asin(Math.sin(aim))) : Math.max(0.3, Math.asin(Math.sin(aim)));
    if (!dog && act === "charge") aim = Math.cos(aim) < 0 ? Math.PI - Math.min(0.42, Math.asin(Math.sin(aim))) : Math.min(0.42, Math.asin(Math.sin(aim)));
    if (act === "roar" || act === "wake" || act === "scroll") { const q = act === "scroll" ? (dog ? 0.02 : 0.18) : !dog && act === "wake" ? 0.32 : 0.85; aim = Math.cos(aim) < 0 ? Math.PI - q : q; }
    // đứng yên: thân quay chéo ra ngoài, luôn thấy mặt
    mood?.step(f, dt, v, cat.paws.some((p) => p.strike >= 0));
    const poised = (act === "idle" || (inPlace && act === "move")) && calmFor > calmAt && !facing;
    if (poised) { const q = whim === "stalk" ? clamp(Math.asin(Math.sin(aim)), 0.12, 0.42) : whim === "stretch" || whim === "sniff" ? 0.25 : whim === "groom" ? 0.75 : whim === "nuzzle" ? 0.55 : dog ? 0.82 : 0.72; aim = Math.cos(aim) < 0 ? Math.PI - q : q; }
    if (mood && mood.yaw !== 0 && act === "idle") { const q = mood.yaw > 0 ? mood.yaw : clamp(Math.asin(clamp(Math.sin(Math.atan2((f.gy - f.y) / TILT, f.gx - f.x)), -1, 1)), 0.2, 1.1); aim = Math.cos(aim) < 0 ? Math.PI - q : q; }
    // dỗi thì quay lưng lại phía con trỏ
    if (f.huff > 0.15 && poised) aim = wrap(aim + (Math.cos(aim) < 0 ? -1 : 1) * 1.9 * ramp(0.15, 0.6, f.huff));
    if (!dog && act === "dizzy") aim = Math.cos(yaw) < 0 ? Math.PI - 0.42 : 0.42;
    if (act !== "dizzy" || (!dog && f.at > 0.8)) {
      const turnRate = lerp(12, 15, ramp(100, 400, v));
      let turn = wrap(aim - yaw);
      // quay ngược hẳn lại: luôn xoay mặt về phía người xem, không quay lưng
      if (Math.abs(turn) > 2.2 && Math.sin(aim) > -0.5 && Math.sin(yaw) > -0.5) turn = (Math.cos(yaw) > 0 ? 1 : -1) * Math.abs(turn);
      const n = Math.max(1, Math.ceil(dt / 0.017)), h = dt / n; // khung dài (máy bận) thì chia nhỏ, lò xo không tự lắc
      for (let i = 0; i < n; i++) { yawV = clamp(yawV + clamp(turn * turnRate * turnRate - yawV * 1.9 * turnRate, -SWING, SWING) * h, -13.5, 13.5); yaw += yawV * h; turn -= yawV * h; }
      yaw = wrap(yaw);
    }
    const spinTo = act === "purr" ? ease(clamp((f.at - 0.2) / 2, 0, 1)) * TAU : act === "dizzy" ? ease(clamp(f.at / 1.05, 0, 1)) * TAU * 2 : circling ? ease(clamp((lay - 0.45) / 0.98, 0, 1)) * TAU : 0;
    spun = spinTo;
    cat.yaw = yaw + spun;

    // --- tư thế
    const gallop = galK = toward(galK, whim ? 0 : ramp(300, 520, v / sc), 14, dt), sitting = calmFor > calmAt && v < 40 && !onFeet && hop < 0 && !mood?.stands && !circling && f.huff < 0.3 && (act === "idle" || act === "load" || (dog && act === "purr") || act === "rest" || act === "sleep");
    trotK = toward(trotK, ramp(dog ? 110 : 190, dog ? 200 : 300, v / sc), 9, dt);
    let to: Pose = calmFor < calmAt || act === "purr" || (act === "idle" && f.huff >= 0.3) ? (v < 110 ? POSES.stand : POSES.prowl) : POSES.sit;
    if (gallop > 0.5) to = POSES.run;
    // tỉnh dậy: mở mắt, đứng lên, rạp ngực vươn vai rồi đứng thẳng
    if (act === "grip") to = POSES.slam;
    else if (act === "wake" && (v > 40 || Math.hypot(lookX, lookY) > 95 * sc)) to = f.at < 0.06 ? POSES.loaf : v > 300 ? POSES.run : v > 110 ? POSES.prowl : POSES.stand; // con trỏ đã đi xa: bật dậy luôn, khỏi vươn vai
    else if (act === "wake") to = f.at < 0.3 ? POSES.loaf : f.at > 0.55 && f.at < 1.4 ? POSES.stretch : POSES.stand;
    else if (act === "charge") to = POSES.crouch;
    else if (act === "roar") to = POSES.call;
    else if (act === "scroll") to = POSES.ball;
    else if (act === "dizzy") to = f.at < 0.95 ? POSES.stand : f.at < 2.6 ? POSES.flop : POSES.sit;
    // nằm xuống: ngồi đã, chó xoay một vòng tìm chỗ, rồi mới nằm; ngủ thì cuộn lại
    else if (act === "sleep" || act === "rest") to = lay < 0.42 ? POSES.sit : circling ? POSES.stand : act === "rest" || lay < (dog ? 2.1 : 1.2) ? POSES.loaf : POSES.curl;
    if (!dog && hop >= 0) to = hop < 0.5 ? POSES.run : POSES.pounce;
    if (whim === "stretch") to = wu > 0.08 && wu < 0.74 ? POSES.stretch : POSES.stand;
    else if (whim === "stalk") to = creep ? POSES.stalk! : wu < 0.92 ? POSES.pounce : POSES.stand;
    else if (whim === "sniff" || whim === "nuzzle") to = POSES[whim]!;
    else if (whim === "groom") to = POSES.bend!;
    // con trỏ ngay trên đầu: đứng thẳng bằng hai chân sau mà với lên
    const high = (!dog || cat.paws.some((p) => p.strike >= 0)) && -lookY > ((act === "grip" || whim === "stalk" ? 0.22 : 0.6) - (over > 0.5 ? 0.1 : 0)) * Math.hypot(lookX, lookY); over = toward(over, high ? 1 : 0, 30, dt); if (high && (act === "grip" || (whim === "stalk" && !creep && wu < 0.92))) to = POSES.rear;
    if (mood?.pose) to = mood.pose;
    // bấm: hông và hai chân sau đứng yên, chỉ ngực và đầu nhấc lên rồi hụp theo cú đập; đang ngồi thì vỗ luôn ở tư thế ngồi, đang chạy thì vừa chạy vừa vỗ
    let slap = -1; for (const p of cat.paws) slap = Math.max(slap, p.strike);
    const twin = cat.paws[0]!.strike >= 0 && cat.paws[1]!.strike >= 0, seated = sitK > 0.5 && sitting;
    if (slap >= 0 && slap < HELD && act !== "grip" && v < 160) to = high ? POSES.rear : slap < RAISED ? (seated ? POSES.sitLift : twin ? POSES.both : POSES.lift) : seated ? POSES.sitSlam : POSES.slam;
    const rate = slap >= 0 ? (slap < HELD ? 32 : 11) : act === "scroll" || act === "roar" || act === "run" || (act === "wake" && to !== POSES.loaf && to !== POSES.stretch) ? 15 : act === "sleep" || act === "rest" ? (lay < 0.42 || circling ? 9 : 5) : 10;
    const dogRate = mood?.rate || rate;
    // hai tầng làm mềm: vào và ra khỏi tư thế đều êm, không khựng ở khung đầu
    for (const k of KEYS) { const q = (k === "roll" ? 8 : dogRate) * 1.9; via[k] = toward(via[k], to[k], q, dt); cur[k] = toward(cur[k], via[k], q, dt); }

    swat = toward(swat, dog && slap >= SLAP.hit * 0.8 && slap < HELD && act !== "grip" ? 1 : 0, 26, dt);
    // lò xo dọc: hụp xuống khi dừng gấp, nảy khi tiếp đất
    const acc = clamp((v - pv) / Math.max(dt, 0.004), -6000, 6000); pv = v;
    hvV += (-hv * 240 - hvV * 15 + acc * 0.03) * dt; hv = clamp(hv + hvV * dt, -5, 5);
    if (hop >= 0) { hop += dt / 0.42; if (hop >= 1) { hop = -1; hvV -= 60; } }
    const jump = reachUp + (hop >= 0 ? Math.sin(hop * Math.PI) * 13 : spring >= 0 ? Math.sin(spring * Math.PI) * 14 : mood ? mood.jump + (skip = toward(skip, act === "purr" ? Math.sin(Math.min(f.at, 2.6) * 7.25) ** 2 * 5.5 : 0, 38, dt)) : 0);
    { flip -= TAU * Math.round(flip / TAU); const w0 = 13; flipV = act === "scroll" ? f.spin * TAU : flipV - (flip * w0 * w0 + flipV * 1.8 * w0) * dt; flip += flipV * dt; } // hết cuộn thì lăn nốt theo đà

    gait = walk.phase * TAU; const fly = gallop * (0.5 - 0.5 * Math.cos(2 * gait - 0.3 * TAU));
    stride = toward(stride, ramp(8, 90, v) + 0.35 * clamp(Math.abs(yawV) / 6, 0, 1) * (1 - ramp(8, 90, v)), 12, dt);
    // phi: gập người khi bốn chân thu dưới bụng, duỗi dài khi hai chân sau vừa đạp
    const tuck = dog ? 0 : gallop * Math.min(1, 1.6 * Math.max(0, Math.cos(gait - 0.74 * TAU))), lope = -Math.sin(gait) * gallop, bunch = Math.cos(gait - 0.83 * TAU) * gallop * (dog ? 3 : 3.4);
    up = jump + fly * (dog ? 6 : 7) + (dog ? 0 : gallop * 1.6) + Math.sin(gait * 2) * (dog ? 0.55 : 0.9) * stride * (1 - gallop) + Math.abs(hv) * 0.2 + (act === "dizzy" && f.at < 1 ? 2 : 0);
    if (mood) { up += mood.up + (0.5 + 0.5 * Math.sin(gait * 2)) * 1.1 * stride * (1 - gallop) + fly * 2; if (leapt > 1 && mood.jump <= 1) { hvV -= 70; for (let i = 0; i < 4; i++) mote("dust", f.x + (rand() - 0.5) * 24 * s, f.y + 20 * s, (rand() - 0.5) * 80 * s, -16 * s, 0.45, 3.4 * s); } leapt = mood.jump; if (mood.scratch < 0.05) near1 = Math.cos(yaw) >= 0 ? 1 : -1; mood.near = near1; if (act === "dizzy" && f.at > 0.5) yaw = toward(yaw, Math.cos(yaw) >= 0 ? 0.25 : Math.PI - 0.25, 4, dt); }
    const pitch = -flip + lope * 0.14 + (dog ? (hop >= 0 ? Math.sin(hop * TAU) * 0.36 : 0) : hop >= 0 || spring >= 0 ? -Math.sin(Math.max(hop, spring) * TAU) * 0.38 : 0), roll = cur.roll * Math.PI * 0.94;
    cy = Math.cos(cat.yaw); sy = Math.sin(cat.yaw); cp = Math.cos(pitch); sp = Math.sin(pitch); cr = Math.cos(roll); sr = Math.sin(roll);
    mid = lerp((cur.pu + cur.cu) / 2, 10, cur.roll);
    // với tới đâu thì cả thân nhào theo tới đó: chân thú là xương, không giãn
    const baseX = f.x, baseY = f.y + 21 * sc; if (Math.hypot(baseX - wasX, baseY - wasY) > 200 * s) ready = false; wasX = baseX; wasY = baseY; let pull = 0, wantX = 0, wantY = 0;
    const chase = (p: Paw, hx: number, hy: number, k: number): void => {
      if (k <= pull) return;
      // chỉ nhích phần còn thiếu sau khi chân đã duỗi hết
      // điểm bấm ở ngay trên đầu (mép trên màn hình): đưa bàn chân giơ cạnh đầu tới đúng chỗ
      // điểm đã vỗ nằm dưới vai thì không phải với lên, dù con trỏ nay đã lên cao: không kéo cả thân lùi về chỗ vừa vỗ
      const tall = p.strike >= 0 && act !== "grip", up = tall && hy > p.jy ? 0 : over;
      let dx = hx - lerp(0, tall ? (twin ? 0 : outer(p.side) * 15) : 0, up) * s - (baseX + p.jx - ox), dy = hy - lerp(0, tall ? (twin ? -21 : -18) : -30, up) * s - (baseY + p.jy - oy + reachUp * rise * s);
      { const l = Math.hypot(dx, dy) || 1, q = Math.max(0, 1 - ((LEG - 1.5) * (1 - up) * s) / l); dx *= q; dy *= q; }
      const d = Math.hypot(dx, dy) || 1, need = Math.min(d, lerp(act === "grip" ? NUDGE.grip : tall ? NUDGE.slap + (dx * f.vx + dy * f.vy > 0 ? 8 * ramp(30, 90, v) : 0) : NUDGE.pin, NUDGE.over, up) * s) * k; pull = k; wantX = (dx / d) * need; wantY = (dy / d) * need;
      // đang chạy thì không giật ngược lại hướng chạy
      if (p.strike >= 0 && v > 150) { const a = (Math.min(0, wantX * f.vx + wantY * f.vy) / (v * v)) * ramp(150, 400, v); wantX -= a * f.vx; wantY -= a * f.vy; }
    };
    for (const p of cat.paws) if (p.front) { if (p.strike >= 0) chase(p, p.hx, p.hy, thrust(p.strike)); else if (act === "grip") chase(p, f.cx, f.cy, 1); else if (pin > 0.01) chase(p, pinX, pinY, pin); }
    // với lên cao thì nhảy nhẹ lên: cả người cùng rời đất, bóng ở lại, không kéo dài thân ra
    { const q = pull > 0 ? Math.max(0, -wantY) * over : 0; wantY += q; reachUp = toward(reachUp, q / s / rise, q / s / rise > reachUp ? 42 : 13, dt); }
    { const q = lunge = toward(lunge, pull < 0.05 || Math.hypot(wantX, wantY) < Math.hypot(leanX, leanY) - 0.5 ? 13 : act === "grip" ? 28 : 60, pull > 0.05 ? 90 : 20, dt); pushX = toward(pushX, wantX, q, dt); pushY = toward(pushY, wantY, q, dt); leanX = toward(leanX, pushX, q, dt); leanY = toward(leanY, pushY, q, dt); }
    { const l = 0.55 * Math.hypot(leanX, leanY), m = 12 * s; lagK = l > 0.01 ? (m * Math.tanh(l / m)) / l : 1; } // hông ở lại một chút thôi, thân không kéo thành ống
    ox = baseX + leanX; oy = baseY + leanY; cat.x = ox; cat.ground = oy; cat.high = up * s;

    // --- thân
    breathPh += dt * (act === "sleep" ? 1.7 : lerp(2.5, 9.5, tired)); wigPh += dt * (9 + 17 * ramp(0.2, POUNCE_AT, wu));
    const breath = dog ? Math.sin(T * (act === "sleep" ? 1.6 : 2.6)) * (act === "sleep" ? 0.7 : 0.35) : Math.sin(breathPh) * (act === "sleep" ? 0.85 : lerp(0.4, 0.95, tired)), wig = creep ? Math.sin(wigPh) * 3.2 * w.stalk * ramp(0.25, 0.5, wu) : act === "charge" ? Math.sin(T * 17) * 2.6 * Math.min(1, f.at * 1.5) : act === "purr" ? Math.sin(T * 6) * 1.2 : v > 14 ? Math.sin(gait) * 1.2 * stride * (1 - gallop) : 0;
    const arch = act === "purr" ? 0 : -hv * 0.5, shift = dog || !sitting ? 0 : Math.sin(T * 0.47) * 0.7;
    put(cur.pf + bunch, wig + (mood ? mood.hip : shift), cur.pu + breath * 0.5 + arch); cat.hip.x = v3.x; cat.hip.y = v3.y; cat.hip.r = ((dog ? 9.6 : 11.4) + breath * 0.3 + (dog ? 1.9 * sitK : cur.gh)) * s;
    put(cur.cf - bunch, -wig * 0.35 - shift * 0.4, cur.cu + (mood ? mood.cu : tuck) + breath - arch * 0.5); cat.chest.x = v3.x; cat.chest.y = v3.y; cat.chest.r = ((dog ? 10.6 : 10.9 + cur.gc) + breath * 0.35) * s;
    // cuộn tròn ngủ: đầu gối sang một bên
    const curled = dog ? (curlK = toward(curlK, act === "sleep" ? ramp(0.8, 1.6, f.at) * 0.45 : 0, 9, dt)) : act === "sleep" ? ramp(0.8, 1.8, f.at) * 0.45 : 0;
    const df = dog ? 0 : w.sniff * Math.sin(T * 2.3) * 1.6 + w.nuzzle * 2, dr = dog ? 0 : w.nuzzle * Math.sin(T * 3.3) * 3.4 - shift * 0.8, du = dog ? 0 : w.sniff * Math.sin((whimT - 0.15) * 20) * 0.5;
    put(cur.hf - 4 * swat - 2 * curled + 1.2 * f.heed + (mood ? mood.hf : df - bunch * 0.7), 7 * curled + (mood ? mood.side * near1 : dr) + (act === "dizzy" && f.at > 1 ? Math.sin(T * 5) : 0), cur.hu + 1.4 * f.heed * (1 - 0.6 * sitK) - 1.5 * f.quiet + (mood ? mood.hu : du + tuck * (1 + 4 * Math.abs(sy))) + breath * 0.8 - arch * 0.8 + (act === "purr" ? Math.sin(T * 12) * 0.6 : 0)); cat.head.x = v3.x; cat.head.y = v3.y; cat.head.r = own.head * s;
    if (mood) { aimAt(1, 0, 0, mood.fore); aimAt(0, 1, 0, mood.right); aimAt(0, 0, 1, mood.top); aimAt(cur.hf + mood.hf - cur.cf + bunch, 7 * curled + mood.side * near1, cur.hu + mood.hu - cur.cu - mood.cu, mood.neck); }

    // --- đầu nhìn theo con trỏ (hoặc theo đốm sáng khi chờ), cổ chỉ xoay được chừng ấy
    cat.wait = toward(cat.wait, act === "load" ? 1 : 0, 9, dt);
    // chờ máy: mắt đảo theo vòng xoay trên đầu
    const wx = Math.cos(T * 5.2), wy = Math.sin(T * 5.2), gx = act === "load" ? cat.head.x + wx * 26 * s : f.gx, gy = act === "load" ? cat.head.y - (24 - wy * 8) * s : f.gy, dx = gx - cat.head.x, dy = gy - cat.head.y, dl = Math.hypot(dx, dy) || 1;
    // lúc rảnh: mèo liếm chân, chó nghiêng đầu ngạc nhiên
    cat.lick = toward(cat.lick, whim === "groom" && wu > 0.05 && wu < 0.6 ? 1 : 0, 10, dt); cat.wipe = toward(cat.wipe, whim === "groom" && wu >= 0.6 && wu < 0.93 ? 1 : 0, 10, dt); const paddle = 0.5 - 0.5 * Math.cos((whimT - 0.12) * 8.5), lickSide = cat.lickPaw ? 1 : -1;
    const still = act === "sleep" || act === "dizzy" || act === "roar" || act === "purr" || act === "scroll";
    // mặt luôn chếch ra ngoài đủ để thấy cả hai mắt; chỉ khi chạy lên trên mới quay lưng
    const away = Math.sin(aim) < -0.35 && !poised && !whim && act !== "load" && act !== "rest";
    let face = away ? aim : Math.atan2(dy / 0.6, dx); const lowTo = poised || act === "load" || act === "rest" ? 1.1 : !away ? 0.62 : -9;
    lowK = toward(lowK, lowTo < 0 ? -1.5 : dog ? lowTo : lowTo > 1 ? (whim === "gaze" ? 0.9 : 1.08) : Math.min(lowTo, 0.6), 7, dt); const low = dog ? lowTo : lowK;
    if (!dog || low > 0) { const q = Math.max(low, Math.asin(clamp(Math.sin(face), -1, 1))); face = Math.cos(face) < 0 ? Math.PI - q : q; }
    const want = still ? (!dog && act === "dizzy" && f.at > 1 ? 0.5 * Math.sign(Math.cos(cat.yaw)) : 0) : clamp(wrap(face - cat.yaw), -1.15, 1.15) * (act === "rest" ? 0.35 : 1) * (1 - cat.lick) * (1 - cat.wipe) + (dog ? 0 : wrap(Math.PI / 2 - cat.yaw) * 0.75 * Math.max(cat.lick, cat.wipe));
    turnTo = toward(turnTo, want + curled * (dog ? 0.7 : 1.5) * Math.sign(Math.cos(cat.yaw)), 24, dt); neck = toward(neck, turnTo, 24, dt); cat.headYaw = cat.yaw + neck + (mood ? mood.turn * near1 : 0) + (act === "dizzy" ? Math.sin(T * 4) * 0.05 : 0);
    nod = toward(nod, cur.hp + (still ? 0 : clamp(-dy / dl, -0.5, 0.6) * 0.45) + curled * 0.42- (pitch + flip) * 0.4 - (act === "sleep" ? 0.12 : 0) - cat.lick * (0.24 + 0.12 * Math.sin(whimT * 13)) + (dog ? 0 : cat.mouth * w.yawn * 0.5 - cat.wipe * (0.12 + 0.2 * paddle)), 14, dt); cat.headPitch = nod + flip + (mood ? mood.nod : 0);
    cat.headRoll = toward(cat.headRoll, act === "purr" ? Math.sin(T * 4.2) * 0.24 : act === "dizzy" ? (dog ? -near1 * 0.2 * roll : roll * 0.42) : act === "idle" ? Math.sin(T * 0.6) * 0.09 + (mood ? (mood.scratch > 0.03 ? -near1 * mood.tilt : mood.tilt) : cat.lick * lickSide * 0.14 + cat.wipe * lickSide * 0.3 + w.nuzzle * Math.sin(T * 3.3 + 0.5) * 0.34) : curled * 0.3, 10, dt);
    cat.look.x = toward(cat.look.x, still ? 0 : clamp(dx / (45 * s), -1, 1), 16, dt); cat.look.y = toward(cat.look.y, still ? 0 : clamp(dy / (45 * s), -1, 1), 16, dt);

    // --- chân
    if (!sitting && sitK > 0.35) rising = 0.4; else rising = Math.max(0, rising - dt); // vừa đứng lên: hai chân bước cùng lúc cho kịp thân
    sitK = toward(sitK, sitting ? 1 : 0, 11, dt); footF = toward(footF, cur.tuck > 0.5 ? 4 : mood?.pose === POSES.stretch || act === "grip" || (act === "wake" && to === POSES.stretch) ? (dog ? 13 : 21) : !dog && to === POSES.stretch ? 21 : creep || (!dog && act === "charge") ? 15 : !dog && act === "dizzy" ? 12 : 2, 14, dt);
    for (const b of f.hits) {
      const both = b === "middle", far = Math.hypot(lookX, (lookY - 21 * sc) * (lookY < 0 ? 0.5 : 1)) > 78 * s, way = Math.abs(lookX) > 6 * s ? Math.sign(lookX) : Math.cos(yaw) < 0 ? -1 : 1; // con trỏ ở tận đâu đâu (thú cưng nằm góc) thì vỗ ngay trước ngực
      for (const p of cat.paws) if (p.front && (both || (b === "left") === (p.side < 0)) && (p.strike < 0 || p.strike > SLAP.hit + 0.02) && act !== "dizzy" && act !== "scroll") { kept[cat.paws.indexOf(p)] = p.strike < 0 ? 0 : punch(p.strike); p.strike = 0; p.hx = far ? f.x + way * 30 * s : f.cx; p.hy = far ? baseY + 3 * s : f.cy; }
    }
    const air = clamp(Math.max(cur.tuck, cur.roll * 1.4, dog ? (tuckK = toward(tuckK, act === "scroll" ? 1 : 0, 22, dt)) : cat.ball, ramp(0, 5, jump)), 0, 1), leap = mood ? ramp(0, 6, mood.jump) : ramp(0, 9, jump), hopping = ramp(0, dog ? 5 : 9, jump);
    for (let i = 0; i < 4; i++) {
      // chỗ đứng chuẩn của từng chân, tính theo hướng thân, trên mặt đất chưa ép phối cảnh
      // bàn chân đứng trước khớp một chút, khi bước thì tâm sải dời thêm ra trước; đi thì hai cặp trước sau đứng xa nhau hơn, bàn chân không chồng nhau thành hình số 8;
      // hai làn trái phải tách rộng khi nhìn trước, sau
      const p = cat.paws[i]!, stepping = ramp(8, 90, v) * (1 - gallop), side = Math.abs(sy), hf = p.front ? cur.cf + footF - (2.5 * side * side + 2.5 * Math.max(0, sy)) * (1 - sitK) + (1 - sitK) * ((dog ? 2 : 2.5) + (dog ? 1.5 : 1) * (1 - gallop) + 1.5 * stepping) * (1 - 0.7 * side * side) : cur.pf + lerp((dog ? 0 : 0.5) - 2 * (1 - gallop), dog ? 5 : 6, sitK), lane = lerp(dog ? 5 : 4.4, dog ? 7.6 : 7.4, side), hr = p.side * (p.front ? lerp(lane, dog ? 5.2 : 4.8, sitK) : lerp(lane, dog ? 9.6 : 5.6, sitK)), k = p.front ? (act === "grip" ? 1 : 0.5) : 0.12;
      homes[i * 2] = baseX + leanX * k + (hf * cy - hr * sy) * s; homes[i * 2 + 1] = (baseY + leanY * k) / tilt + (hf * sy + hr * cy) * s;
    }
    const whirl = act === "dizzy" && f.at < 1.05; if (!ready) walk.reset(homes);
    walk.step(dt, s, f.vx, f.vy / tilt, homes, trotK, gallop, Math.max(ramp(1.5, 4, Math.abs(yawV)), act === "purr" || circling || slap >= 0 || rising > 0 ? 1 : 0), free);
    for (let i = 0; i < 4; i++) {
      const p = cat.paws[i]!, jf = p.front ? cur.cf + 1.5 : cur.pf + lerp(-1, 2, sitK), jr = p.side * lerp(lerp(dog ? 4.6 : 3.8, dog ? 6.6 : 6.2, Math.abs(sy)), dog ? (p.front ? 5 : 6) : p.front ? 3.6 : 5.5, sitK);
      put(jf, jr, (p.front ? cur.cu + (mood ? mood.cu * 0.8 : 0) : cur.pu) - (dog ? 4.5 : 5)); p.jx = v3.x; p.jy = v3.y; p.z = v3.z;
      const foot = walk.feet[i]!, hy = homes[i * 2 + 1]! * tilt; let x = foot.x, y = foot.z * tilt - foot.h - (fly * (dog ? 6 : 7) * 0.55 + (whirl ? 2 : 0)) * s * Math.min(1, foot.h / (3 * s));
      // phi, nhịp thu chân: hai chân trước chừa ra trước, hai chân sau chừa ra sau, bàn chân ló dưới bụng chứ không nhập thành cái túi (dâng theo tiến độ bước: theo độ nhấc thì chân giật ngay khung vừa nhấc)
      if (tuck > 0.01) { const u = foot.down ? 0 : clamp(Math.min(foot.q, 1 - foot.q) / 0.35, 0, 1), q = tuck * u * u * (3 - 2 * u) * s, d = p.front ? 8 : -6; x += cy * d * q; y += (sy * d * tilt + (p.front ? 7 * Math.abs(sy) : 0)) * q; }
      let ov = whirl ? 1 : air;
      if (air > 0.02) {
        const kick = cur.roll > 0.4 ? Math.sin(T * 9 + i * 1.7) * 3 : 0;
        put(jf + (p.front ? 6 + 11 * leap : 4 - 13 * leap) * (1 - cur.roll) + (p.front ? 1.5 : -2) * cur.roll + kick, jr * 0.9, lerp((p.front ? cur.cu : cur.pu) - 11 - 8 * cur.roll, lerp(2.5, 9, hopping), lerp(0.5, 1, hopping)) + kick);
        if (cur.roll < 0.3 && act !== "scroll" && hopping < 0.05) { v3.y = Math.min(v3.y, hy); }
        x = lerp(x, v3.x, air); y = lerp(y, v3.y, air);
      }
      p.grip = toward(p.grip, act === "grip" && p.front ? 1 : 0, 16, dt); ov = Math.max(ov, p.grip, p.strike >= 0 ? 1 : 0, cat.ball, p.front ? pin : splay);
      if (!dog && i === cat.lickPaw) ov = Math.max(ov, cat.lick, cat.wipe); if (mood) ov = Math.max(ov, mood.dream, p.front ? mood.paws : p.side === near1 ? mood.scratch : 0);
      if (p.grip > 0.01) { const d = Math.hypot(f.cx - p.jx, f.cy - p.jy) || 1, k = Math.min(1, (46 * s) / d); x = lerp(x, p.jx + (f.cx - p.jx) * k + p.side * 3.5 * s, p.grip); y = lerp(y, p.jy + (f.cy - p.jy) * k, p.grip); }
      let fast = 40;
      // với lên cao: tay dang ra hai bên đầu, không xuyên qua gáy
      if (p.front && over > 0.01) { const h = over * Math.max(p.grip, pin); x = lerp(x, cat.head.x + outer(p.side) * 27 * s, h); y = lerp(y, cat.head.y - 3 * s, h); }
      if (!dog && p.front) {
        // liếm chân: nhấc chân trước lên sát miệng, đưa đẩy theo nhịp lưỡi; rồi lau từ sau tai vòng xuống má
        if (i === cat.lickPaw && cat.lick + cat.wipe > 0.02) {
          onHead(lickSide * 0.05, -0.55, 1.34, v3); x = lerp(x, v3.x + cy * 2 * s, cat.lick); y = lerp(y, v3.y + (3 - Math.sin(whimT * 13) * 2) * s, cat.lick);
          onHead(lickSide * lerp(0.75, 1.15, paddle), lerp(-0.4, 0.72, paddle), 0.98, v3); x = lerp(x, v3.x, cat.wipe); y = lerp(y, v3.y + 2 * s, cat.wipe);
        }
        // vồ: hai chân trước chụp lên con trỏ
        if (pin * (1 - over) > 0.01) { const d = Math.hypot(pinX - p.jx, pinY - p.jy) || 1, k = Math.min(1, (36 * s) / d); x = lerp(x, p.jx + (pinX - p.jx) * k + p.side * 4.2 * s, pin * (1 - over)); y = lerp(y, p.jy + (pinY + 2 * s - p.jy) * k, pin * (1 - over)); fast = 60; }
      }
      if (cat.ball > 0.01) { if (dog) put(p.front ? 5 : -4, jr * 0.6, mid - 5.5); else put(p.front ? 7 : -5, jr * 0.8, mid - 7); x = lerp(x, v3.x, cat.ball); y = lerp(y, v3.y + 3.5 * s, cat.ball); }
      // choáng: hai chân sau chổng lên trời, ngọ nguậy
      if (splay > 0.01 && !p.front) { put(cur.pf - 15.5 - p.side * Math.sign(cy) * 6.5, p.side * 5, 15.5 - p.side * Math.sign(cy) * 1.5 + Math.sin(T * 7 + i * 2) * 1.8); x = lerp(x, v3.x, splay); y = lerp(y, v3.y, splay); }
      if (mood) {
        // sủa: hai chân trước bật lên; mơ: chân giật nhẹ; gãi tai: chân sau phía gần đưa lên sau tai, giật nhanh
        if (p.front && mood.paws > 0.01) { y -= 5 * mood.paws * s; x += cy * 2 * mood.paws * s; }
        if (mood.dream > 0.01) { x += Math.sin(T * 21 + i * 2.1) * 1.1 * mood.dream * s; y -= Math.max(0, Math.sin(T * 21 + i * 2.1 + 1)) * 1.3 * mood.dream * s; }
        if (!p.front && p.side === near1 && mood.scratch > 0.01) { onHead(near1 * 1.98, -0.36, 1.1, v3); x = lerp(x, v3.x + mood.scratchAt * 1.8 * s, mood.scratch); y = lerp(y, v3.y + (4 + mood.scratchAt * 3) * s, mood.scratch); fast = 70; }
      }
      if (p.strike >= 0) {
        const was = p.strike; p.strike += dt / SLAP.sec;
        if (v > 120 && was < SLAP.hit) { p.hx = f.cx; p.hy = f.cy; } // vừa chạy vừa vỗ: đập vào chỗ con trỏ đang tới
        if (was < SLAP.hit && p.strike >= SLAP.hit && !(p.side > 0 && cat.paws[0]!.strike >= SLAP.hit && cat.paws[0]!.strike < SLAP.hit + 0.1)) { const l = Math.hypot(p.hx - p.jx, p.hy - p.jy) || 1, q = Math.min(1, ((LEG + 5) * s) / l); ring(p.jx + (p.hx - p.jx) * q, p.jy + (p.hy - p.jy) * q, false); } // vệt ở điểm bấm; quá tầm thì ở chỗ chân chạm
        if (p.strike >= 1) p.strike = -1; else { const past = v > 150 ? -((p.hx - p.jx) * f.vx + (p.hy - p.jy) * f.vy) / (v * s) : 0; // đã chạy vượt qua điểm bấm thì buông
          const k = Math.max(punch(p.strike), kept[i]! * (1 - ramp(0, 0.11, p.strike))) * (1 - ramp(-4, 16, past) * ramp(150, 400, v)), w = lifted(p.strike);
          // giơ sang bên, ngang má, rồi đập thẳng xuống; hai bàn chân cùng vỗ thì đặt sát nhau, không chồng lên nhau
          { const side = ramp(0.75, 1, Math.abs(cy)); put(cur.cf + lerp(lerp(9, 1, ramp(-0.4, 0.4, p.side * cy)), 15, side), p.side * lerp(19, 10, side), cur.cu + 7); }
          { const q = ramp(0.35, 0.85, -sy); v3.x = lerp(v3.x, cat.chest.x + p.side * 31 * s, q); v3.y = lerp(v3.y, cat.chest.y - 15 * s, q); } // quay lưng: giơ hẳn ra ngoài bóng thân thì mới thấy tay
          const gap = twin ? p.side * 3.4 * s : 0;
          x = lerp(x, v3.x, w); y = lerp(y, v3.y, w); x = lerp(x, p.hx - gap * sy, k); y = lerp(y, p.hy + gap * cy * tilt, k); fast = 110; }
      }
      // chân đang chống hay đang bước thì đứng đúng chỗ đã đặt; chân đang làm việc khác thì làm mềm so với thân
      free[i] = ov > 0.35 || (free[i]! && ov > 0.04); p.down = foot.down && ov < 0.02; stick[i] = toward(stick[i]!, ov > 0.02 ? 0 : 1, ov > 0.02 ? 60 : 10, dt); fast += 1500 * stick[i]! ** 3;
      p.rx = ready ? toward(p.rx, x - ox, fast, dt) : x - ox; p.ry = ready ? toward(p.ry, y - oy, fast, dt) : y - oy; p.px = ox + p.rx; p.py = oy + p.ry;
    }
    // hai bàn chân một cặp giữ hai làn cách nhau đủ một bàn, kể cả chân đang nhấc lúc quay người (chân đang làm việc khác thì thôi).
    // Chỉ nắn chân đang nhấc, hoặc cả hai khi đang quay người: chân đang chống lúc đi thẳng không bị xê. Đo ngang thân trên mặt đất; nhìn gần trước, sau thì xét thêm trên màn hình
    for (const [a, b] of LANES) {
      const l = cat.paws[a]!, r = cat.paws[b]!, hl = walk.feet[a]!.h, hr = walk.feet[b]!.h, turn = ramp(0.4, 1.2, Math.abs(yawV)), ql = Math.max(turn, ramp(0, 1.5 * s, hl)), qr = Math.max(turn, ramp(0, 1.5 * s, hr));
      const q = Math.max(ql, qr) * Math.min(stick[a]!, stick[b]!); if (q < 0.01) continue;
      const wl = ql / (ql + qr), wr = 1 - wl, out = Math.max(0, PAD * s + (r.px - l.px) * sy - ((r.py + hr - l.py - hl) / tilt) * cy) * q;
      l.px += sy * out * wl; l.py -= cy * tilt * out * wl; r.px -= sy * out * wr; r.py += cy * tilt * out * wr;
      const dir = sy > 0 ? -1 : 1, short = Math.max(0, PAD * s - (r.px - l.px) * dir) * q * ramp(0.55, 0.85, Math.abs(sy));
      l.px -= short * dir * wl; r.px += short * dir * wr;
      l.rx = l.px - ox; l.ry = l.py - oy; r.rx = r.px - ox; r.ry = r.py - oy;
    }
    for (let i = 0; i < 4; i++) {
      const p = cat.paws[i]!;
      { const far = Math.hypot(p.px - p.jx, p.py - p.jy), most = LEG * s, slack = most * 0.97; // càng gần duỗi hết càng ghì lại, không khựng ở đầu tầm; ghì sớm hơn thì chân đang chống bị kéo lê theo thân
        if (far > slack) { const to = slack + (most - slack) * Math.tanh((far - slack) / (most - slack)); p.px = p.jx + ((p.px - p.jx) / far) * to; p.py = p.jy + ((p.py - p.jy) / far) * to; p.rx = p.px - ox; p.ry = p.py - oy; } }
      // gối: gập ra trước với chân trước, ra sau với chân sau; duỗi thẳng khi vươn
      const ax2 = (p.jx + p.px) / 2, ay2 = (p.jy + p.py) / 2, span = Math.hypot(p.px - p.jx, p.py - p.jy), bend = Math.max(0, 13 * s - span) * 0.45 + (p.front ? 0.6 + (!dog && i === cat.lickPaw ? 5 * (cat.lick + cat.wipe) : 0) : 2.4) * s;
      const q = (p.front ? 1 : -1) * bend; p.kx = ax2 + cy * q; p.ky = ay2 + sy * q * tilt;
      if (p.front && over > 0.01) { const h = over * ramp(-14, -2, (cat.head.y - p.py) / s); p.kx = lerp(p.kx, ax2 + outer(p.side) * 2.5 * s, h); p.ky = lerp(p.ky, ay2 + 3 * s, h); }
    }

    // --- đuôi mèo: vẫy lờ đờ, quất khi cáu, ngọn giật khi rình, thỉnh thoảng hất một cái
    if (!dog) {
      if (Math.abs(Math.cos(cat.yaw)) > (sy > 0 ? 0.34 : 0.12)) sideTo = Math.cos(cat.yaw) > 0 ? -1 : 1;
      tailSide = toward(tailSide, sideTo, lerp(7, 16, ramp(0.6, 0.9, sy)), dt);
      flickIn -= dt; if (flickIn <= 0 && flickT < 0 && !f.calm) { flickT = 0; flickIn = (creep || act === "charge" ? 0.5 : 2.4) + rand() * (creep || act === "charge" ? 0.6 : 5); }
      if (flickT >= 0 && (flickT += dt / 0.42) >= 1) flickT = -1;
      flick = toward(flick, flickT < 0 ? 0 : Math.sin(flickT * Math.PI), 22, dt);
      { const q = tailSide * (sy < 0 ? 1 : -1); const to = sy < -0.35 && cat.paws.some((p) => p.strike >= 0 && p.strike < 0.4 && p.side * q > 0) ? 1 : 0; duck = toward(duck, to, to ? 42 : 9, dt); } // quay lưng vỗ bằng tay cùng bên đuôi: đuôi hạ xuống nhường chỗ
      catTail(dt, s, ramp(0.1, 0.85, -sy), f.calm ? 0 : Math.max(f.wary * 0.9, f.huff, act === "charge" ? 0.35 : 0, act === "purr" ? 0.22 : 0), lerp(act === "sleep" ? 0.8 : 1.7, 8.5, Math.max(f.wary, act === "charge" ? 0.8 : act === "purr" ? 0.35 : 0)));
    }
    // --- đuôi chó: mỗi đốt đuổi theo đường dẫn, càng ra ngọn càng trễ
    if (mood) {
      const wag = mood.wag;
      const wrapT = cur.wrap, behind = ramp(0.1, 0.85, -sy); let F = cur.pf + bunch - 7, R = mood.hip, U = cur.pu + lerp(2.5, -5.5, sitK), el = lerp(cur.tl, 1.62, behind * (1 - sitK) * (1 - cur.roll) * (1 - wrapT)), az = Math.PI + wag - wrapT * 1.15 * near1 - clamp(cy * 2.5, -1, 1) * Math.asin(sy) * 0.95 * sitK * (1 - wrapT); const facing = Math.max(ramp(0.55, 1, sy) * (1 - wrapT), 0.35 * sitK); mood.coil = wrapT;
      const tdx = ox - tox, tdy = oy - toy; tox = ox; toy = oy; put(F, 0, U); cat.tailNear = v3.z > 3;
      for (let i = 0; i < TAIL; i++) {
        cat.tail.x[i]! += tdx * (1 - i * 0.035); cat.tail.y[i]! += tdy * (1 - i * 0.035);
        put(F, R, Math.max(cur.roll > 0.3 ? -99 : 2, U));
        const k = 34 - i * 2.2;
        cat.tail.x[i] = ready ? toward(cat.tail.x[i]!, v3.x, i ? k : 200, dt) : v3.x; cat.tail.y[i] = ready ? toward(cat.tail.y[i]!, v3.y, i ? k : 200, dt) : v3.y;
        // đuôi không bao giờ bị kéo dài quá một đốt rưỡi
        if (i) { const px = cat.tail.x[i]! - cat.tail.x[i - 1]!, py = cat.tail.y[i]! - cat.tail.y[i - 1]!, l = Math.hypot(px, py), m = own.tail * 1.06 * s; if (l > m) { cat.tail.x[i] = cat.tail.x[i - 1]! + (px / l) * m; cat.tail.y[i] = cat.tail.y[i - 1]! + (py / l) * m; } }
        el += lerp(cur.tc + Math.sin(T * 1.3 - i * 0.5) * 0.03, 0, wrapT); az += wag * 0.25 - wrapT * 0.26 * near1;
        const L = lerp(own.tail * (1 - 0.3 * facing), dog ? 3.4 : 4.4, wrapT), h = Math.cos(el * (1 - wrapT)); F += Math.cos(az) * h * L; R += Math.sin(az) * h * L; U = lerp(U + Math.sin(el) * L, 3, wrapT * 0.6);
      }
    }

    // --- nét mặt
    // thân thiết thì đôi khi chớp thật chậm, đúng kiểu mèo tin người
    blinkIn -= dt; if (blinkIn < -blinkLen) { blinkIn = 2 + rand() * 3.5; blinkLen = !dog && act === "idle" && !whim && f.bond > 0.45 && rand() < f.bond * 0.6 ? 1.3 : 0.16; }
    cat.sleepy = toward(cat.sleepy, act === "sleep" ? (lay > (dog ? 1.7 : 0.7) ? 1 : 0.3) : act === "rest" ? (circling ? 0 : 0.45) : act === "wake" ? 1 - ramp(0.05, 0.3, f.at) + 0.8 * Math.sin(clamp((f.at - 0.35) / 0.8, 0, 1) * Math.PI) : 0, 8, dt);
    cat.blink = (1 - cat.sleepy) * (blinkIn < 0 ? 1 - Math.sin((-blinkIn / blinkLen) * Math.PI) : 1);
    cat.happy = toward(cat.happy, act === "purr" ? 1 : 0, 12, dt);
    cat.dizzy = toward(cat.dizzy, act === "dizzy" && f.at > 0.5 && f.at < 2.9 ? 1 : 0, 12, dt);
    const yawn = act === "wake" ? Math.sin(clamp((f.at - 0.3) / 0.85, 0, 1) * Math.PI) * 0.8 : 0;
    cat.pant = toward(cat.pant, dog && (act === "purr" || act === "run" || (act === "idle" && f.at > 1.2)) ? 1 : 0, 8, dt);
    cat.shaking = toward(cat.shaking, act === "purr" ? 1 : 0, 10, dt);
    cat.mouth = toward(cat.mouth, act === "roar" ? (dog ? Math.max(0, Math.sin(clamp(f.at / 0.26, 0, 1) * Math.PI), Math.sin(clamp((f.at - 0.4) / 0.28, 0, 1) * Math.PI)) : Math.sin(clamp(f.at / 0.85, 0, 1) * Math.PI) ** 0.6) : yawn, 22, dt);
    cat.pupil = toward(cat.pupil, act === "charge" || act === "load" || act === "grip" ? 1 : gallop > 0.5 || act === "roar" ? 0.22 : 0.55, 8, dt);
    if (!dog) {
      // ngáp, vươn vai: há miệng nhắm mắt; dụi: híp mắt; rình: đồng tử nở to; cảnh giác: đồng tử khe
      const gape = whim === "yawn" ? Math.sin(ramp(0.15, 0.9, wu) * Math.PI) : whim === "stretch" ? Math.sin(ramp(0.2, 0.7, wu) * Math.PI) * 0.75 : 0;
      gapeK = toward(gapeK, gape, 16, dt); cat.gape = gapeK; cat.mouth = Math.max(cat.mouth, gapeK); cat.blink *= 1 - Math.min(1, gapeK * 1.15); cat.blink *= 1 - 0.92 * cat.lick;
      cat.blink = Math.min(cat.blink, 1 - 0.3 * tired * (sitting ? 1 : 0));
      const glee = act === "purr" || act === "roar" || (whim === "nuzzle" && wu > 0.1 && wu < 0.92) || cat.wipe > 0.5 ? 1 : 0; joy = toward(joy, glee, 12, dt); cat.happy = joy;
      wide = toward(wide, creep || act === "charge" || act === "grip" || pin > 0.3 ? 1 : f.wary > 0.45 || act === "run" || (whim === "gaze" && wu > 0.15) || whim === "sniff" ? 0.12 : 0.62, 7, dt); cat.pupil = wide;
      cat.flat = toward(cat.flat, Math.max(f.wary * 0.95, f.huff, gapeK * 0.35, act === "grip" ? 0.12 : 0), 10, dt);
      for (let i = 0; i < 2; i++) {
        if (twT[i]! >= 0) { twT[i]! += dt / 0.34; if (twT[i]! >= 1) { twT[i] = -1; twIn[i] = 1.6 + rand() * 6; } }
        else if (!f.calm && v < 200 && (twIn[i]! -= dt * (act === "sleep" ? 0.4 : 1)) <= 0) twT[i] = 0;
        const u = twT[i]!; cat.twitch[i] = toward(cat.twitch[i]!, u < 0 ? 0 : Math.sin(u * Math.PI * 2) ** 2 * (1 - u * 0.5), 40, dt);
      }
      earYaw = toward(earYaw, neck, 6, dt); cat.earLag = clamp(earYaw - neck, -0.5, 0.5);
    }
    if (mood) { cat.mouth = mood.mouth; cat.pant = mood.pant; cat.happy = Math.max(mood.happy, 0); cat.blink *= 1 - mood.squint; }
    cat.ear = toward(cat.ear, cur.ear + (dog && Math.sin(T * 0.83) > 0.985 ? 0.5 : 0), 20, dt);

    // --- tai rủ: con lắc tính ngay trong hệ của đầu; đầu tăng tốc thì tai văng ngược lại, tốc độ đều thì chỉ hơi bạt về sau
    if (dog) {
      const hvx = ready ? (cat.head.x - headX) / dt : 0, hvy = ready ? (cat.head.y - headY) / dt : 0, jx = clamp(hvx - headVX, -260, 260), jy = clamp(hvy - headVY, -260, 260);
      cheek = toward(cheek, act === "scroll" || act === "dizzy" ? 0 : 1, 7, dt); headX = cat.head.x; headY = cat.head.y; headVX = hvx; headVY = hvy;
      for (let i = 0; i < 2; i++) {
        const q = cat.flaps[i]!, side = i ? 1 : -1, es = (s * own.head) / 13; // tai dài theo cỡ đầu
        const ear = mood ? mood.back : 0, perk = mood ? mood.perk : 0; onHead(side * (1.56 + 0.12 * ear), 0.6 + 0.12 * perk - 0.12 * ear, 1.03, v3); const rx = v3.x - cat.head.x, ry = v3.y - cat.head.y, out = clamp(rx / (cat.head.r || 1), -1, 1);
        // hướng thõng: xuống dưới, hơi xòe; khi nằm ngửa thì đổ theo đầu
        const flat = Math.max(ear, cur.ear), wx2 = (out * (3 + 3 * perk + 3.6 * Math.max(0, Math.sin(cat.headYaw))) - clamp(f.vx * 0.012, -10, 10) - Math.cos(cat.headYaw) * 7 * ear) * es, wy2 = (14.5 - 4 * perk - 4 * flat - Math.min(6, v * 0.007)) * es * (cur.roll > 0.5 ? 0.35 : 1);
        if (!ready) { q.x = wx2; q.y = wy2; q.vx = q.vy = 0; }
        q.vx -= jx * 0.55; q.vy -= jy * 0.4;
        const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
        for (let k = 0; k < n; k++) { q.vx += ((wx2 - q.x) * 300 - q.vx * 17) * h; q.vy += ((wy2 - q.y) * 300 - q.vy * 17) * h; q.x += q.vx * h; q.y += q.vy * h; }
        // tai có độ dài: không co rúm, không dãn
        // tai tựa vào má: nghiêng đầu hay quay thẳng ra thì tai trượt theo mép đầu, không đổ che mắt
        onHead(side * 1.5, -0.55, 1.12, v3); { const lx = v3.x - cat.head.x - rx, ly = v3.y - cat.head.y - ry, ll = Math.hypot(lx, ly) || 1, nx = ly / ll, ny = -lx / ll, inn = q.x * nx + q.y * ny, sg = nx * rx + ny * ry > 0 ? 1 : -1, rest = ramp(0.35, 0.8, Math.abs(out)) * (1 - cur.roll) * cheek; const cut = Math.max(0, -inn * sg) * rest; q.x += nx * sg * cut; q.y += ny * sg * cut; }
        const l = Math.hypot(q.x, q.y) || 1, m = clamp(l, 12 * es, 16.5 * es); q.x *= m / l; q.y *= m / l; q.rx = cat.head.x + rx; q.ry = cat.head.y + ry;
      }
    }

    // --- tim, sao, bụi, tiếng thở
    moteWait -= dt;
    if (moteWait <= 0 && !f.calm) {
      const top = cat.head.y - cat.head.r * 1.3;
      if (act === "purr") { moteWait = 0.32; mote("heart", cat.head.x + (rand() - 0.5) * 34 * s, top, (rand() - 0.5) * 14 * s, -32 * s, 1.2, (3.4 + rand() * 2) * s); }
      else if (act === "sleep" && lay > (dog ? 2.2 : 1.3)) { moteWait = 1.5; mote("zzz", cat.head.x + (dog ? 8 : 4) * s, top + (dog ? 6 : -5) * s, 9 * s, -15 * s, 2.4, 4.6 * s); }
      else if (gallop > 0.6 && walk.landed) { moteWait = 0.07; const p = cat.paws.find((_q, i) => walk.landed & (1 << i))!; mote("dust", p.px, p.py, -f.vx * 0.08 + (rand() - 0.5) * 30 * s, -14 * s, 0.42, (2.4 + rand() * 2) * s); }
      else moteWait = 0.1;
    }
    for (const m of cat.motes) if (m.on) { m.age += dt; m.x += m.vx * dt; m.y += m.vy * dt; if (m.kind === "zzz" && act !== "sleep") m.age += dt * 5; if (m.age > m.life) m.on = false; }
    for (const g of cat.rings) if (g.on && (g.age += dt) > (g.big ? 0.6 : 0.36)) g.on = false;
    ready = true;
  }
  return cat;
}

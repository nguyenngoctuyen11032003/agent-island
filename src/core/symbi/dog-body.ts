// Vóc dáng, tư thế và nết riêng của chó: thân đứng cao, ngực nở hơn hông, vẫy đuôi từ gốc kéo theo cả mông; các việc tự làm tính ở đây rồi beast.ts cộng vào bộ xương.
import { pose, type Body, type Pose } from "./beast-pose";
import { POUNCE_AT, WHIM_SEC, type Rgb, type SymbiFrame } from "./types";

export const DOG_BODY: Body = {
  head: 13, tail: 3,
  poses: {
    stand: pose(-10, 22, 8, 23.5, 15, 38.5, { tl: 0.85, tc: 0.065 }),
    prowl: pose(-10.5, 22, 8.5, 23, 17, 36.5, { tl: 0.7, tc: 0.07 }),
    run: pose(-12.5, 20.5, 11, 21, 21, 31.5, { tl: 0.35, tc: 0.05, ear: 0.75 }),
    sit: pose(-6.5, 10, 2, 21.5, 5.5, 38.5, { tl: 0, tc: 0.03 }),
    loaf: pose(-9, 9.5, 5, 11.5, 12, 24.5, { tuck: 0.9, tl: 0.02, tc: 0.02 }),
    curl: pose(-8.5, 9.6, 3.5, 9.6, 10.5, 13.5, { tuck: 1, tl: -0.1, wrap: 1, ear: 0.1 }),
    stretch: pose(-10, 21.5, 7.5, 11.5, 14.5, 23, { tl: 1.2, tc: 0.06, ear: 0.1 }),
    crouch: pose(-9.5, 17.5, 8, 11, 16.5, 19, { tl: 0.6, tc: 0.08, ear: 0.05 }),
    call: pose(-10, 21.5, 7, 24.5, 12.5, 40.5, { tl: 0.95, tc: 0.05, ear: 0.25, hp: 0.12 }),
    rear: pose(-8, 15, 1.5, 27, 4.5, 42.5, { tl: 0.9, tc: 0.08, hp: 0.05 }),
    pounce: pose(-10, 18, 9, 11.5, 17, 23, { tl: 1.15, tc: 0.07, hp: -0.06 }),
    /** vỗ khi đứng: hông giữ nguyên, chỉ ngực và đầu nhấc lên rồi hụp xuống; both: vỗ hai chân; sit…: vỗ khi đang ngồi */
    lift: pose(-10.2, 21.6, 5.6, 27.4, 11, 43.2, { tl: 0.9, tc: 0.07, hp: 0.06 }),
    slam: pose(-10.2, 22.4, 8, 18.6, 14, 34, { tl: 1.1, tc: 0.07, hp: -0.08 }),
    both: pose(-9.4, 20, 2.2, 30, 6, 46, { tl: 0.8, tc: 0.08, hp: 0.1 }),
    sitLift: pose(-6.5, 10, 1.4, 24, 4.8, 41, { tl: 0, tc: 0.03, hp: 0.05 }),
    sitSlam: pose(-6.7, 10.4, 4.8, 18.6, 8.6, 35, { tl: 0, tc: 0.03, hp: -0.06 }),
    ball: pose(-4.5, 12, 4.5, 12, 7.5, 13, { tuck: 1, tl: 0.1, tc: 0.36, ear: 0.6 }),
    flop: pose(-9, 10.5, 7, 10.5, 19, 9.5, { tuck: 0.35, roll: 1, tl: 0, tc: 0.03, ear: 0.2 }),
  },
};
/** cúi đánh hơi, bay người khi vồ, đứng nép cọ đầu */
const SNIFF = pose(-10.5, 20.5, 6.5, 16.5, 15.5, 18, { tl: 0.8, tc: 0.08, hp: -0.22 });
const LEAP = pose(-12, 17, 10, 20, 19, 30, { tl: 0.7, tc: 0.05, ear: 0.4 });
const NUDGE = pose(-9.5, 18, 8.5, 18.5, 17.5, 30, { tl: 1.1, tc: 0.07, hp: -0.1 });

/** màu lông chó: vàng nâu, yên lưng sẫm, tai sẫm, kem */
export const DOG_COAT: Rgb = [226, 154, 84], DOG_FAR: Rgb = [196, 124, 64], DOG_SADDLE: Rgb = [146, 88, 52], DOG_EAR: Rgb = [128, 74, 44], DOG_CREAM: Rgb = [255, 245, 228], DOG_SOCK: Rgb = [218, 188, 156], DOG_LINE: Rgb = [78, 44, 28], DOG_NOSE: Rgb = [46, 30, 30], DOG_DUST: Rgb = [190, 176, 158];

export interface DogMood {
  /** tư thế riêng của việc đang làm; đứng: không ngồi khi rảnh; góc quay thân mong muốn (0 = theo thường lệ) */
  pose: Pose | null; stands: boolean; yaw: number; rate: number;
  /** cộng vào bộ xương (đơn vị thân) */
  up: number; jump: number; hip: number; side: number; hf: number; hu: number; cu: number; turn: number; nod: number; tilt: number;
  /** góc vẫy đuôi; vểnh tai 0..1; cụp tai 0..1; miệng, thở, lưỡi cuộn khi ngáp, híp mắt 0..1 */
  wag: number; perk: number; back: number; mouth: number; pant: number; curlTongue: number; squint: number; happy: number; /** mím môi buồn khi bị làm phiền */ glum: number;
  /** gãi tai: mức nhấc chân sau, nhịp gãi; giơ hai chân trước khi sủa; chân giật khi mơ */
  scratch: number; scratchAt: number; paws: number; dream: number;
  /** bên thân gần người xem: 1 phải, -1 trái (beast.ts giữ) */
  near: number;
  /** đuôi quấn ra trước khi cuộn ngủ 0..1 */
  coil: number;
  /** trục thân trên màn hình (x, y, độ gần người xem): trước, phải, lên; và hướng cổ */
  readonly fore: V3; readonly right: V3; readonly top: V3; readonly neck: V3;
  step(f: SymbiFrame, dt: number, v: number, busy: boolean): void;
}
export interface V3 { x: number; y: number; z: number }

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ramp = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
/** đổi ra nhanh, giữ, rồi thu về */
const span = (u: number, a: number, b: number, c: number, d: number) => ramp(a, b, u) * (1 - ramp(c, d, u));
const bump = (u: number) => (u <= 0 || u >= 1 ? 0 : Math.sin(u * Math.PI) ** 2);
/** hai tiếng sủa ở 0 và 0,38 giây: há bật ra ngay khi có tiếng, khép chậm hơn */
export const bark = (at: number) => Math.max(span(at, -0.03, 0.05, 0.1, 0.27), span(at, 0.34, 0.42, 0.49, 0.68));

/** kênh làm mềm hai tầng: việc bị bỏ dở lúc nào cũng tan êm */
const CH = ["up", "side", "hf", "hu", "cu", "turn", "nod", "tilt", "perk", "back", "mouth", "pant", "curlTongue", "squint", "happy", "glum", "scratch", "paws", "dream", "swing", "wiggle"] as const;
type Channel = (typeof CH)[number];
const RATE: Partial<Record<Channel, number>> = { mouth: 44, paws: 40, scratch: 13, pant: 7, happy: 12, dream: 5, swing: 7, perk: 16, back: 12 };

export function createDogMood(rand: () => number): DogMood {
  const to = Object.fromEntries(CH.map((k) => [k, 0])) as Record<Channel, number>, via = { ...to }, now = { ...to };
  let T = 0, W = 0, pace = 1 / 60, wagP = 0, wagW = 9, cock = -1, cockIn = 3 + rand() * 3, cockSide = 1, dreamIn = 2, fall = 0;
  const m: DogMood = {
    pose: null, stands: false, yaw: 0, rate: 0, up: 0, jump: 0, hip: 0, side: 0, hf: 0, hu: 0, cu: 0, turn: 0, nod: 0, tilt: 0, wag: 0, perk: 0, back: 0, mouth: 0, pant: 0, curlTongue: 0, squint: 0, happy: 0, glum: 0, scratch: 0, scratchAt: 0, paws: 0, dream: 0, near: 1, coil: 0,
    fore: { x: 1, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, top: { x: 0, y: -1, z: 0 }, neck: { x: 0, y: -1, z: 0 }, step,
  };
  function step(f: SymbiFrame, dt: number, v: number, busy: boolean): void {
    T += dt; const { act, wary, bond, energy } = f, u = f.wu, whim = act === "idle" && !busy ? f.whim : null; W = f.whim ? u * WHIM_SEC[f.whim] : W + dt;
    for (const k of CH) to[k] = 0;
    m.pose = null; m.stands = false; m.yaw = 0; m.rate = 0; let air = 0;
    const run = ramp(330, 560, v), rest = act === "rest", sleep = act === "sleep";
    // tâm trạng nền: thân thì vẫy nhanh, mệt thì thở, khó chịu thì cụp tai, ngoảnh đi, thấp người
    let wagA = sleep || act === "dizzy" || act === "scroll" ? 0 : rest ? 0.18 : act === "load" ? 0.3 : 0.42, w = 8.5 + 6 * bond;
    to.back = 0.9 * wary + 0.5 * run; to.turn = 0.36 * wary; to.hu = -4 * wary; to.cu = -2 * wary; to.tilt = 0.1 * wary; to.squint = 0.38 * wary; to.glum = wary; wagA *= 1 - 0.85 * wary;
    to.pant = act === "run" || act === "purr" ? 1 : act === "idle" || act === "move" ? Math.max(ramp(0.6, 0.35, energy), 0.8 * ramp(0.25, 0.6, Math.sin(T * 0.42) + bond * 0.5 - wary)) : 0;
    // thỉnh thoảng nghiêng đầu ngạc nhiên
    if (act === "idle" && !whim && v < 14 && cock < 0) { cockIn -= dt; if (cockIn <= 0) { cock = 0; cockSide = rand() < 0.5 ? -1 : 1; } }
    if (cock >= 0) { cock += dt / 1.8; if (cock >= 1 || act !== "idle" || whim) { cock = -1; cockIn = 4 + rand() * 6; } else { const k = span(cock, 0, 0.16, 0.78, 1); to.tilt += cockSide * 0.42 * k; to.perk = 0.8 * k; to.pant *= 1 - k; } }
    if (act === "load") to.tilt += Math.sin(T * 1.7) * 0.2;
    if (act === "roar") { const b = bark(f.at); to.mouth = b; to.paws = b; to.nod = 0.42 * b; to.cu = 3 * b; to.hu = 3.5 * b; to.hf = 2 * b; to.up = 1.5 * b; to.back = 0.35 * b; wagA = 0.24; w = 17; }
    if (act === "purr") { m.stands = true; m.pose = DOG_BODY.poses.stand; wagA = 0.62; w = 21; to.happy = 1; }
    if (act === "wake") { const k = span(f.at, 0.3, 0.55, 0.95, 1.2); to.mouth = 0.9 * k; to.curlTongue = k; to.squint = k; to.nod = 0.2 * k; }
    if (act === "charge") { wagA = 0.5; w = 19; to.wiggle = Math.min(1, f.at * 1.5); to.perk = 0.7; }
    if (act === "grip") { wagA = 0.5; w = 17; to.back = 0.25; }
    if (act === "dizzy") { const k = span(f.at, 0.95, 1.2, 2.7, 3.1); to.turn = 0.85 * k; to.hu = 2 * k; to.back = 0.2 * k; }
    if (sleep) { dreamIn -= dt; if (dreamIn < -1.3) dreamIn = 2.5 + rand() * 4; to.dream = dreamIn < 0 && f.at > 2 ? 1 : 0; }

    if (whim === "gaze") { const k = span(u, 0, 0.12, 0.84, 1); to.perk = k; to.pant *= 1 - k; to.hu += 1.4 * k; to.tilt += 0.26 * span(u, 0.42, 0.52, 0.72, 0.84); wagA *= 0.6; }
    else if (whim === "groom") { const k = span(u, 0.02, 0.16, 0.82, 0.95); to.scratch = k; to.tilt = 0.5 * k; to.side = 3 * k; to.hu -= 4.5 * k; to.squint = 0.85 * k; to.nod = -0.12 * k; to.pant = 0; wagA = 0.42 * (1 - k); }
    else if (whim === "stretch") { const k = span(u, 0, 0.06, 0.84, 0.94); if (k > 0.5) { m.pose = DOG_BODY.poses.stretch; m.stands = true; m.yaw = 0.55; } to.wiggle = k; to.pant = k; to.perk = 0.6 * k; wagA = 0.62; w = 20; to.nod = 0.16 * k; to.cu += 5 * (bump((u - 0.42) / 0.12) + bump((u - 0.58) / 0.12)); to.hu += 5 * (bump((u - 0.42) / 0.12) + bump((u - 0.58) / 0.12)); }
    else if (whim === "stalk") {
      m.stands = u < 0.93; m.yaw = 0.42;
      if (u < POUNCE_AT) { m.pose = DOG_BODY.poses.crouch; to.perk = 1; to.wiggle = ramp(0.3, 0.62, u) * 1.15; wagA = 0.2 + 0.4 * ramp(0.3, 0.6, u); w = 14 + 8 * ramp(0.3, 0.6, u); to.pant = 0; to.hu -= 1.5 * ramp(0.45, 0.64, u); }
      else { const j = (u - POUNCE_AT) / (0.84 - POUNCE_AT); air = j < 1 ? Math.sin(j * Math.PI) ** 1.5 * 17 : 0; m.pose = u < 0.8 ? LEAP : u < 0.93 ? DOG_BODY.poses.pounce : null; m.rate = 18; to.pant = 1; to.back = j < 1 ? 0.7 : 0; to.happy = span(u, 0.84, 0.88, 0.97, 1); wagA = 0.62; w = 21; }
    }
    else if (whim === "sniff") { const k = span(u, 0, 0.08, 0.86, 0.96); if (k > 0.5) { m.pose = SNIFF; m.stands = true; m.yaw = -1; } to.hf = (Math.sin((W - 0.15) * 27) * 0.55 + Math.sin(T * 3.1) * 2.6) * k; to.hu += Math.sin((W - 0.15) * 27 + 1) * 0.5 * k; to.turn = Math.sin(T * 2.3) * 0.3 * k; to.pant = 0; to.back = 0; wagA = 0.4; w = 13; }
    else if (whim === "nuzzle") { const k = span(u, 0, 0.14, 0.82, 0.96), q = Math.sin(u * Math.PI * 6); if (k > 0.5) { m.pose = NUDGE; m.stands = true; m.yaw = 0.5; } to.happy = k; to.tilt = (0.3 + 0.16 * q) * k; to.hf = 2.6 * q * k; to.side = 2 * k; to.back = 0.45 * k; to.pant = 0; wagA = 0.6; w = 18; }
    else if (whim === "yawn") { const k = span(u, 0.1, 0.36, 0.62, 0.84); to.mouth = k; to.curlTongue = k; to.squint = span(u, 0.08, 0.3, 0.7, 0.9); to.nod = 0.3 * k; to.hu += 1.5 * k; to.back = 0.4 * k; to.pant = 0; wagA = 0.15; }

    // đang bay mà bị gọi đi việc khác: rơi xuống theo trọng lực, không biến mất khỏi không trung
    if (air > 0 || m.jump <= 0) { fall = (air - m.jump) / Math.max(dt, 0.004); m.jump = air; } else { fall -= 1100 * dt; m.jump = Math.max(0, m.jump + fall * dt); }
    // giảm chuyển động: chỉ phe phẩy nhẹ, không hổn hển, không nhún
    if (f.calm) { wagA *= 0.35; w = Math.min(w, 6); to.paws *= 0.3; to.up = 0; to.wiggle *= 0.3; if (act === "idle" || act === "move") to.pant = 0; }
    to.swing = wagA;
    for (const k of CH) { const q = 1 - Math.exp(-(RATE[k] ?? 14) * 1.9 * dt); via[k] += (to[k] - via[k]) * q; now[k] += (via[k] - now[k]) * q; }
    wagW += (w - wagW) * (1 - Math.exp(-5 * dt)); pace += (dt - pace) * 0.2;
    // lúc rảnh lớp phủ vẽ thưa khung: vẫy chậm lại để mắt vẫn thấy liền
    wagP = (wagP + Math.min(wagW, 0.42 / pace) * dt) % (Math.PI * 2);
    const swing = Math.sin(wagP);
    m.wag = swing * now.swing; m.hip = -swing * now.swing * 2.6 + Math.sin(T * 15) * 2.2 * now.wiggle;
    m.up = now.up; m.side = now.side; m.hf = now.hf; m.hu = now.hu; m.cu = now.cu; m.turn = now.turn; m.nod = now.nod; m.tilt = now.tilt + (now.scratch > 0.01 ? Math.sin((W - 0.3) * 44) * 0.035 * now.scratch : 0);
    m.perk = now.perk; m.back = clamp(now.back, 0, 1); m.mouth = now.mouth; m.pant = now.pant; m.curlTongue = now.curlTongue; m.squint = now.squint; m.happy = now.happy; m.glum = now.glum; m.scratch = now.scratch; m.scratchAt = Math.sin((W - 0.3) * 44); m.paws = now.paws; m.dream = now.dream;
  }
  return m;
}

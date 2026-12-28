// Não của thú cưng: nhận chuột và vài tín hiệu của Windows, quyết định đang làm gì, thân ở đâu, và bao lâu nữa cần vẽ tiếp.
// Thuần, chạy được cả ở main (màn hình thật) lẫn khung thử trong Cài đặt. Tính nết từng loài ở temper.ts, luật chọn hành động ở acts.ts.
import { fits, PHASE_AT, pick, rank, route, SEE, SETTLE } from "./acts";
import { ShakeDetector } from "./shake";
import { KEEN, TEMPER, type Legs } from "./temper";
import { POUNCE_AT, SYMBI_WHIMS, WHIM_SEC, type SymbiAct, type SymbiButton, type SymbiDemo, type SymbiFrame, type SymbiKind, type SymbiMode, type SymbiShape, type SymbiWhim } from "./types";

export interface Box { x: number; y: number; width: number; height: number }
export interface BrainOptions { scale: number; sleepSec: number; mode: SymbiMode; calm: boolean; kind?: SymbiKind; /** thú cưng làm con trỏ: bàn chân buộc vào điểm trỏ, chuột đi tới đâu thân bị kéo theo tới đó */ asCursor?: boolean; /** ngẫu nhiên từ ngoài để kiểm lặp lại được */ rand?: () => number }

export const BRAIN = {
  /** thân đứng lệch sang bên con trỏ chừng này (px, cỡ 100%): chừa chỗ cho mũi tên */
  leash: 54,
  /** bàn chân thấp hơn tâm thân chừng này */
  feet: 21,
  calmSec: 3, curlSec: 14,
  /** ngủ lâu hơn mức này thì ngừng vẽ hẳn */
  deepSec: 55, // tiếng ngủ còn nghe được (chừng một phút) thì hình còn thở
  /** giữ chừng này giây (lúc cú vỗ vừa buông) thì bắt đầu dồn sức: cú bấm đã đáp ngay, đây chỉ là nâng cấp */
  chargeAfter: 0.22, dragPx: 8,
  /** đang ngủ, đang tỉnh mà người dùng làm hẳn một việc: mở mắt chừng này giây (một hai khung) rồi làm ngay việc đó */
  snap: 0.03,
  /** đang vươn vai mà chuột đi tiếp quá chừng này px: không còn là nhích nhẹ, thôi vươn vai */
  stir: 12,
  /** một lần lăn, dù chỉ một vạch của bàn di chuột, giữ dáng cuộn chừng này giây */
  rollHold: 0.5,
  /** thú cưng làm con trỏ đang né menu mà chuột rời chỗ bấm quá chừng này px: theo ngay */
  letGo: 30,
  /** Umbra: bấm lúc còn ở xa thì chạy tới rồi mới vỗ, tối đa chừng này giây (tiếng của nó kêu ngay lúc bấm). Mèo, chó vỗ ngay tại chỗ.
   *  Mèo, chó đang lăn thì không vỗ được: lăn dứt trong hitRoll giây mới vỗ, lâu hơn thì bỏ cú bấm (đã có tiếng cuộn). */
  hitWait: 0.42, hitRoll: 0.15,
  roar: 1.3, purr: 2.6, dizzy: 3.4, wake: 1.5, /** mèo và chó tỉnh dậy còn rạp người vươn vai nên lâu hơn */ rise: 1.9,
  runOn: 620, runOff: 380,
} as const;

/** các hành động có thời lượng riêng: chạy hết mới tới việc khác */
const TIMED: Partial<Record<SymbiAct, number>> = { roar: BRAIN.roar, purr: BRAIN.purr, dizzy: BRAIN.dizzy, wake: BRAIN.wake };
const FLAG: Partial<Record<SymbiAct, number>> = { roar: SEE.roar, purr: SEE.purr, dizzy: SEE.dizzy, wake: SEE.wake, grip: SEE.drag, charge: SEE.hold, scroll: SEE.roll, load: SEE.wait };
/** đi thì đi hẳn, tối thiểu chừng này px/s; gần tới mức `ARRIVE` px thì đứng lại hẳn */
const CRAWL = 36, ARRIVE = 3;
/** mặt đất nhìn chếch: đi lên xuống màn hình ngắn hơn đi ngang chừng này */
const FLAT = 0.5;
/** mèo và chó đứng sau hướng con trỏ vừa đi, như bị một sợi dây dài chừng này (cỡ 100%) kéo theo. Đứng phía dưới thì phải chếch sang một bên ít nhất `BESIDE.below` để không che chỗ đang trỏ */
const CORD = 36, BESIDE = { below: 0.14, above: 0.1 };
/** chỗ menu chuột phải thường chiếm, tính từ điểm bấm */
const MENU = { wide: 340, tall: 480 };
/** Thú cưng làm con trỏ. leash: đứng cách điểm trỏ (so với BRAIN.leash); squash: mặt đất bị ép theo chiều cao; tau: giây để thu hết phần dây bị căng; stretch: dây căng thêm tối đa chừng này px;
 *  dash: vắng mặt (choáng, ngủ, con trỏ nhảy xa) thì chừng này giây là về tới; back, backMax: con trỏ lấn vào người thì lùi ra; settle: con trỏ đứng yên chừng này giây thì tự đi lại chỗ quen;
 *  below: thân không đứng thẳng dưới hay thẳng trên điểm trỏ (sẽ che mất chỗ đang trỏ) mà lệch hẳn sang một bên; jump: một lần dời xa hơn mức này sau khi đứng yên là con trỏ nhảy chỗ */
export const TETHER = { leash: { venom: 0.8, cat: 0.5, dog: 0.5 }, squash: 0.55, tau: 0.012, stretch: 34, dash: 0.3, back: 0.06, backMax: 200, settle: 0.35, jump: 120, below: 0.4, /** áp vào mép, hay qua ranh hai màn hình: trượt chứ không bật */ edge: 0.05 } as const;
/** bấm chuột phải: tránh menu trong chừng này giây; mèo và chó vỗ xong đã rồi mới lùi ra */
const MENU_SEC = 12, DODGE = 4, FIRST_TAP = 0.3;
/** mèo và chó đi bên cạnh (không làm con trỏ) đang ngủ: mở mắt, đứng dậy chừng này giây rồi mới đi */
const RISEN = 0.25;
/** con mồi đang rình mà chạy nhanh hơn mức này (px/s) hoặc rời chỗ xa hơn mức này (cỡ 100%) thì thôi rình, chạy theo */
const FLED = { speed: 150, far: 40 };
/** vừa lăn: thân quay ít nhất `kick` vòng/giây ngay, rồi giữ `keep`. Đủ thấy, mà một nấc lẻ vẫn chưa tới ngưỡng có tiếng cuộn */
const ROLL = { kick: 0.28, keep: 0.4 };
/** chuột làm việc đều đặn chừng này giây thì thú cưng nép lại */
const TOIL = 18;
/** đang chạy nhanh hơn mức này mà phải ngoặt gấp thì vòng cung, chậm hơn thì dừng rồi quay */
const BEND = 260;
const NONE: SymbiButton[] = [];
const approach = (v: number, to: number, rate: number, dt: number) => v + (to - v) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** sắp tới mép màn hình thì hãm lại dần, chạy lố cũng không văng ra ngoài */
const wall = (p: number, v: number, a: number, b: number, h: number) => (v > 0 && p <= b ? Math.min(v, Math.sqrt(24000 * (b - p)), (b - p) / h) : v < 0 && p >= a ? -Math.min(-v, Math.sqrt(24000 * (p - a)), (p - a) / h) : v);
/** tới 0 hay 1 thì đứng hẳn ở đó, không bò mãi */
const snap = (v: number) => (v < 0.003 ? 0 : v > 0.997 ? 1 : v);

export interface SymbiBrain {
  readonly frame: SymbiFrame;
  options(o: BrainOptions): void;
  /** vùng thân được phép ở trong (màn hình đang có chuột) */
  room(b: Box): void;
  pointer(x: number, y: number, t: number): void;
  button(b: SymbiButton, down: boolean): void;
  /** side: lăn ngang */
  wheel(notches: number, side?: boolean): void;
  shape(s: SymbiShape): void;
  /** âm lượng vừa đổi */
  volume(): void;
  demo(d: SymbiDemo): void;
  /** bắt đầu ngay một việc tự làm (để thử và kiểm) */
  force(w: SymbiWhim): void;
  /** hiện dần ra hoặc tan đi; quick: né gấp rồi về (tan chừng 0,13 giây, hiện chừng 0,2 giây) */
  alive(on: boolean, quick?: boolean): void;
  /** đặt lại ngay cạnh con trỏ, quên mọi cú bấm và việc dang dở: dùng khi vắng mặt một lúc rồi hiện lại */
  land(x: number, y: number): void;
  step(dt: number): SymbiFrame;
  /** ms tới khung kế; 0 = không cần vẽ cho tới khi có việc */
  pace(): number;
}

export function createSymbiBrain(first: BrainOptions): SymbiBrain {
  let o = first;
  let bounds: Box | null = null;
  const f: SymbiFrame = { dt: 0, x: 0, y: 0, vx: 0, vy: 0, cx: 0, cy: 0, act: "idle", at: 0, life: 0, curl: 0, typing: false, spin: 0, charge: 0, hits: NONE, calm: first.calm, whim: null, wu: 0, gx: 0, gy: 0, energy: 1, bond: 0.3, wary: 0, heed: 0, huff: 0, glee: 0, quiet: 0 };
  const rand = first.rand ?? Math.random;
  const shake = new ShakeDetector();
  let me = TEMPER[first.kind ?? "venom"], /** thú bốn chân (mèo, chó); Umbra có luật riêng */ beast = (first.kind ?? "venom") !== "venom";
  let seen = false, living = true, quick = false, shape: SymbiShape = "arrow";
  let idle = 0, moved = 0, busy = 0, running = false;
  let held: { at: number; x: number; y: number; far: boolean; tug: number } | null = null;
  let hits: SymbiButton[] = NONE, hitWait = 0;
  let wheel = 0, /** giây còn coi là đang cuộn, chiều của nó; giây còn coi là đang lăn dọc */ roll = 0, rollDir = 1, upright = 0, dodge = 0, /** đã bấm phải nhưng chưa vỗ tới nơi: vỗ xong mới tính tới menu */ due = false;
  /** giây còn coi như menu chuột phải đang mở, và chỗ đã bấm */ let menu = 0, menuX = 0, menuY = 0, /** mèo, chó: đang đứng nép cạnh menu mà nhìn, chưa theo con trỏ */ perch = false;
  let timed: SymbiAct | null = null, ask: SymbiAct | null = null;
  /** đang tỉnh dậy mà người dùng đã làm việc khác: khỏi vươn vai; chỗ con trỏ lúc bắt đầu tỉnh */ let hasty = false, stirX = 0, stirY = 0;
  /** âm lượng vừa đổi (giây còn lại): lăn trên biểu tượng loa thì tiếng gọi không bị chính cú lăn đó cắt */ let loud = 0;
  let forced: { act: SymbiAct; left: number } | null = null;
  let stroll: { t: number; x: number; y: number } | null = null;

  // --- con trỏ: nội suy trong khung rồi làm mềm, toạ độ chuột là số nguyên nên vận tốc thô giật từng nấc
  const eye = { x: 0, y: 0, vx: 0, vy: 0, speed: 0, still: 9 };
  let lastX = 0, lastY = 0;

  // --- tâm trí
  let whim: SymbiWhim | null = null, whimT = 0, whimIn = 4, whimWas: SymbiWhim | null = null, whimForced = false, prey = 0, arrived = false, glanceX = 0, glanceY = 0, clicks = 0;
  /** chỗ các nét tâm trạng đang hướng tới; khung chỉ thấy bản đã làm mềm */
  /** chỗ con mồi lúc bắt đầu rình */ let baitX = 0, baitY = 0;
  let huffTo = 0, waryTo = 0, grudge = 0, joy = 0, toil = 0, working = false;
  const weights = new Float64Array(SYMBI_WHIMS.length);

  // --- chân
  /** vận tốc con trỏ làm mềm thêm: rê chậm mà tay run thì không giật theo từng cái run */ let slowX = 0, slowY = 0, /** con trỏ gần như đứng yên bao lâu (giây) */ lull = 9;
  let on = false, noticing = false, waited = 0, need = 0, watching = 0, called = 0, bend = 0, phase = 0, eager = 1, accX = 0, accY = 0, curve = 0;
  /** đang đứng bên nào của con trỏ, đổi bên thì vòng sang từ tốn */
  let side = -1, cross = -1, trail = 0, orbit = 0;
  /** mèo, chó: hướng từ con trỏ tới chỗ đứng (trên mặt đất, dài 1), bản đã làm mềm, và đầu dây đang bị kéo theo */
  let backX = -1, backY = 0, softX = -1, softY = 0, tieX = 0, tieY = 0;

  /** con trỏ đã đứng yên bao lâu (giây) */ let rawX = 0, rawY = 0, halt = 9, /** con trỏ vừa đi ngang bao nhiêu */ slid = 0;
  /** dây buộc thân vào con trỏ: đang dài bao nhiêu (0 = đúng tầm), và quãng xa nhất của lần chạy về này */ let rope = 0, haul = 0, /** con trỏ đã yên, chân đang tự lo */ loose = false;
  /** đang làm con trỏ (nằm góc màn hình thì không) */
  const tied = () => o.asCursor === true && o.mode === "follow";
  /** thân cách điểm trỏ bao xa, tính trên mặt đất */
  const reachOf = () => Math.hypot(f.x - f.cx, (f.y + BRAIN.feet * o.scale - f.cy) / TETHER.squash);
  /** con trỏ đang đi về phía thân */
  const nearing = () => backX * eye.vx + (backY * eye.vy) / FLAT > 0 && (eye.speed > 60 || Math.hypot(slowX, slowY) > 14);
  /** đứng về hướng này; đầu dây đặt lại theo */
  const stand = (x: number, y: number) => { const l = Math.hypot(x, y); if (l < 1e-6) return; backX = x / l; backY = y / l; tieX = f.cx + backX * CORD * o.scale; tieY = f.cy + backY * CORD * o.scale * FLAT; };
  /** con trỏ đi tới đâu dây kéo theo tới đó; chỗ đứng luôn ở phía sau, hướng nào cũng vậy */
  const tether = () => {
    const s = o.scale, dx = f.x - f.cx, dy = (f.y + BRAIN.feet * s - f.cy) / FLAT;
    if (eye.speed > 40 || Math.hypot(slowX, slowY) > 14) {
      const qx = tieX - f.cx, qy = (tieY - f.cy) / FLAT;
      // con trỏ đang đi về phía người thì cứ đứng đó; đi xuyên qua rồi thì ở luôn phía sau, không chạy về chỗ cũ rồi lại quay sang
      if (Math.hypot(qx, qy) > CORD * s && qx * eye.vx + (qy * eye.vy) / FLAT <= 0) stand(qx, qy);
      // chỉ đoán trước vài px: hất nhẹ một cái mà con trỏ chưa qua người thì vẫn ở nguyên bên này
      else { const lead = Math.min(0.15, (10 * s) / eye.speed); if (nearing() && backX * (dx - eye.vx * lead) + backY * (dy - (eye.vy / FLAT) * lead) < -8 * s) stand(-eye.vx, -eye.vy / FLAT); }
    } else if (!on && Math.hypot(dx, dy) > 8 * s && Math.hypot(dx, dy) < 2 * CORD * s) stand(dx, dy);
    if (Math.abs(backX) > 0.5) side = backX < 0 ? -1 : 1; else if (eye.speed > 40 && Math.abs(eye.vx) > 0.35 * eye.speed) { if (!nearing()) side = eye.vx < 0 ? 1 : -1; } else if (!on && Math.abs(dx) > 8 * s) side = dx < 0 ? -1 : 1;
  };
  /** menu chuột phải mở về phía nào; sát mép dưới, mép phải thì Windows lật nó lại */
  const menuUp = () => !!bounds && menuY + MENU.tall * 0.8 > bounds.y + bounds.height, menuLeft = () => !!bounds && menuX + MENU.wide > bounds.x + bounds.width;
  const inMenu = (x: number, y: number) => { const u = (x - menuX) * (menuLeft() ? -1 : 1), v = (y - menuY) * (menuUp() ? -1 : 1); return u > -30 && u < MENU.wide && v > -30 && v < MENU.tall; };
  /** mèo, chó đang vỗ vào chỗ vừa bấm phải: chưa lùi, chưa nép */
  const tapping = () => beast && dodge > DODGE - FIRST_TAP;
  const begin = (w: SymbiWhim, byHand = false) => {
    baitX = f.cx; baitY = f.cy; whim = w; whimT = 0; whimForced = byHand; orbit = 0;
    const a = rand() * Math.PI * 2; glanceX = Math.cos(a) * 260 * o.scale; glanceY = Math.sin(a) * 110 * o.scale - 30 * o.scale;
  };
  const drop = () => { if (whim) { whimWas = whim; whim = null; } whimIn = Math.max(whimIn, 1.2); };
  /** bị chọc giận */
  const provoke = (huff: number, wary: number) => { huffTo = Math.min(1, huffTo + huff); waryTo = Math.min(1, waryTo + wary); if (huff > 0.1) { grudge = me.cross.grudge; joy = 0; } };
  const sore = () => grudge > 0 || huffTo > 0.3;

  /** chọn việc theo hoàn cảnh: con trỏ nhúc nhích thì rình, vừa tới chỗ mới thì đánh hơi, quấn chủ thì cọ, sắp ngủ hoặc mệt thì ngáp; không có gì hợp thì thôi */
  function choose(): SymbiWhim | null {
    const corner = o.mode === "corner", late = idle / o.sleepSec, drowsy = idle > curlAt() * 0.6 || f.energy < 0.35;
    if (prey > 0.6 && whimWas !== "stalk" && fits("stalk", f, corner, sore())) return "stalk";
    let sum = 0;
    for (let i = 0; i < SYMBI_WHIMS.length; i++) {
      const w = SYMBI_WHIMS[i]!; let q = w === whimWas || !fits(w, f, corner, sore()) ? 0 : me.taste[w];
      if (w === "sniff") q *= arrived ? 3 : corner ? 0.3 : 1; else if (w === "nuzzle") q *= 3 * f.bond * (1 - f.wary); else if (w === "yawn") q *= drowsy ? 6 : 0.2;
      else if (w === "stalk") q *= 1 - Math.min(1, late * 2); else if (w === "gaze") q *= 1 + 2 * f.wary; else if (w === "stretch") q *= 0.6 + f.glee;
      sum += weights[i] = q;
    }
    if (sum <= 0) return null;
    let r = rand() * sum; for (let i = 0; i < weights.length; i++) { r -= weights[i]!; if (r <= 0 && weights[i]! > 0) return SYMBI_WHIMS[i]!; }
    return "gaze";
  }

  function think(h: number): void {
    const v = Math.hypot(f.vx, f.vy), t = me.tire, sleeping = f.act === "sleep" || f.act === "rest", typing = shape === "hidden" || shape === "text";
    f.energy = clamp(f.energy + (v > 380 ? -h / t.run : v > 60 ? -h / t.walk : h / t.rest), 0, 1);
    f.bond = clamp(f.bond + (f.act === "purr" ? h / 6 : -h / 400), 0.1, 1);
    clicks = Math.max(0, clicks - h * 2.2); grudge = Math.max(0, grudge - h); joy = Math.max(0, joy - h / 2.5); called = Math.max(0, called - h);
    huffTo = Math.max(0, huffTo - (sleeping ? 4 : 1) * h / me.cross.cool); waryTo = Math.max(0, waryTo - h / me.cross.ease);
    prey = eye.speed > 500 ? 0 : Math.max(0, prey - h / 7);
    // làm việc liên tục: chuột bấm, cuộn, di chuyển đều đều, nghỉ tay không quá một giây rưỡi
    toil = clamp(toil + (eye.still < 1.5 && !stroll ? h : -h * TOIL / 4), 0, TOIL * 1.1); working = !tied() && toil > (working ? TOIL * 0.5 : TOIL);
    // làm con trỏ thì lướt qua chữ vẫn đi sát; dừng hẳn ở ô chữ mới nép lại
    const passing = tied() && shape === "text" && eye.still < 2, hush = shape === "hidden" ? 1 : passing ? 0 : shape === "text" ? 0.75 : tapping() ? 0 : dodge > 0 ? 0.8 : menu > 0 || working ? 0.6 : 0;

    // đang gõ chữ, có menu, đang bận hoặc giảm chuyển động: ngoan, không làm trò
    const free = f.act === "idle" && living && !o.calm && hush === 0 && !tapping() && !stroll && !ask && !held && !hits.length && (whim !== null || (!on && v < 14 && !noticing)) && f.life > 0.95;
    if (!(free || (whimForced && f.act === "wake")) || (whim === "stalk" && !whimForced && (f.wu < POUNCE_AT || tied()) && (eye.speed > FLED.speed || Math.hypot(f.cx - baitX, f.cy - baitY) > FLED.far * o.scale))) drop();
    else if (whim) {
      whimT += h;
      if (whimT >= WHIM_SEC[whim]) { if (whim === "stretch" || whim === "stalk") joy = Math.max(joy, 0.6); whimWas = whim; whim = null; whimIn = me.rest[0] + rand() * (me.rest[1] - me.rest[0]); }
      else if (!whimForced && !fits(whim, f, o.mode === "corner", sore())) drop();
    } else if ((whimIn -= h * (prey > 0.6 && o.mode !== "corner" ? (beast ? 14 : 6) : 1)) <= 0) { const w = choose(); if (w) begin(w); else whimIn = 1.5; arrived = false; }
    f.whim = whim; f.wu = whim ? clamp(whimT / WHIM_SEC[whim], 0, 1) : 0;

    // --- nét tâm trạng: luôn đi tới dần
    const near = Math.hypot(f.cx - f.x, f.cy - f.y) < 110 * o.scale, awake = sleeping || f.act === "dizzy" ? 0 : 1;
    const alert = whim === "stalk" ? (f.wu < POUNCE_AT ? 1 : 0.4) : whim === "sniff" ? 0.6 : on ? 0.12 : noticing ? 1 : eye.still < 0.9 ? me.heed : 0;
    f.heed = snap(approach(f.heed, alert * awake * (1 - 0.6 * hush), alert > f.heed ? me.heedRate : 4, h));
    f.huff = snap(approach(f.huff, huffTo, 7, h)); f.wary = snap(approach(f.wary, waryTo, 8, h));
    const happy = f.act === "purr" ? 1 : whim === "nuzzle" ? 0.8 : (me.glee.base + (near ? me.glee.near : 0) + 0.25 * f.bond + 0.45 * joy) * (0.45 + 0.55 * clamp(f.energy / 0.4, 0, 1));
    f.glee = snap(approach(f.glee, sore() ? 0 : clamp(happy, 0, 1) * awake * (1 - 0.6 * hush), sore() ? 9 : me.glee.rate, h));
    f.quiet = snap(approach(f.quiet, hush, 5, h));
    f.typing = typing && !(f.act === "sleep" && shape === "text"); // chuột bỏ yên trên trang chữ tới lúc nó ngủ thì vẫn nghe nó ngủ

    // --- để mắt vào đâu: con trỏ, chỗ khác khi nhìn quanh, và khi dỗi thì ngoảnh hẳn sang phía kia
    const look = whim === "gaze" ? Math.sin(f.wu * Math.PI) ** 0.4 : 0, shun = me.cross.avert ? clamp((f.huff - 0.25) / 0.35, 0, 1) : 0, off = f.x < f.cx ? -1 : 1, calmEye = look > 0 || whim !== null || shun > 0;
    const px = f.cx + glanceX * look, py = f.cy + glanceY * look;
    f.gx = approach(f.gx, px + (f.x + off * 150 * o.scale - px) * shun, calmEye ? 9 : 40, h); f.gy = approach(f.gy, py + (f.y - 4 * o.scale - py) * shun, calmEye ? 9 : 40, h);
  }

  /** nghỉ nằm trước khi ngủ */
  const curlAt = () => Math.min(BRAIN.curlSec, o.sleepSec * 0.6);
  const go = (a: SymbiAct) => { if (f.act !== a) { f.act = a; f.at = 0; if (beast && (a === "rest" || a === "sleep")) busy = Math.max(busy, 2.6); } }; // đang nằm xuống thì vẽ đủ khung
  const start = (a: SymbiAct) => { timed = a; ask = null; f.act = a; f.at = 0; busy = 0.4; if (a === "wake") { hasty = false; stirX = f.cx; stirY = f.cy; } };
  /** xin làm một hành động có thời lượng: đang ngủ thì mở mắt một nhịp rồi làm, đang làm việc quan trọng hơn thì thôi */
  const want = (a: SymbiAct) => {
    if (f.act === "sleep" || (f.act === "wake" && f.at < BRAIN.snap)) { if (f.act === "sleep") start("wake"); ask = a; hasty = true; busy = 0.6; return; }
    if (timed && timed !== "wake" && (timed === a || rank(timed) > rank(a))) return;
    start(a);
  };
  /** có người dùng: hết nghỉ; đang ngủ thì tỉnh dậy */
  const rouse = () => { idle = 0; if (f.act === "sleep") start("wake"); };
  /** người dùng làm hẳn một việc (bấm, cuộn…): màn đang diễn (gào, gừ, choáng) dừng ngay; đang tỉnh dậy thì chỉ kịp mở mắt */
  const obey = () => { rouse(); if (timed === "wake") hasty = true; else timed = null; };

  function decide(h: number): void {
    if (timed) {
      // bị kéo đi vội thì thôi vươn vai, thôi gừ; có việc đang chờ thì chỉ kịp mở mắt
      const hurry = timed === "wake" ? (f.at >= BRAIN.snap && (hasty || !!ask || !!forced || !!held || hits.length > 0)) || (f.at > 0.3 && on && (beast || Math.hypot(f.vx, f.vy) > BRAIN.runOff))
        : timed === "purr" && f.at > 0.3 && (Math.hypot(f.vx, f.vy) > BRAIN.runOn || (tied() && reachOf() > 130 * o.scale));
      if (hurry || f.at >= (beast && timed === "wake" ? BRAIN.rise : TIMED[timed]!)) {
        // hết choáng mới biết giận
        if (timed === "dizzy" && f.act === "dizzy") provoke(me.cross.shaken, me.cross.shaken * 0.6);
        timed = null;
      }
    }
    if (!timed && ask && f.act !== "sleep") start(ask);
    if (!timed && forced && f.act !== "wake") { forced.left -= h; if (forced.left <= 0) forced = null; }
    if (held && !held.far && !hits.length) held.at += h;
    // giữ chặt hay lôi đi mãi: con mèo bực dần
    if (held && me.cross.tug > 0 && (held.far ? (held.tug += h) : held.at) > 1.6 && huffTo < 0.55) huffTo = Math.min(0.55, huffTo + h * (me.cross.tug + 1 / me.cross.cool));
    const v = Math.hypot(f.vx, f.vy);
    running = v > (running ? BRAIN.runOff : BRAIN.runOn);
    const see = (timed ? FLAG[timed]! : 0) | (forced ? FLAG[forced.act]! : 0) | (held?.far ? SEE.drag : held && held.at > BRAIN.chargeAfter ? SEE.hold : 0) | (roll > 0 || Math.abs(f.spin) > 0.25 ? SEE.roll : 0) | (shape === "wait" ? SEE.wait : 0)
      | (running ? SEE.fast : 0) | (v > 14 ? SEE.going : 0) | (idle >= o.sleepSec ? SEE.late : 0) | (idle >= curlAt() ? SEE.drowsy : 0) | (whim && v < 900 ? SEE.whim : 0) | (held || ask || stroll || hits.length ? SEE.busy : 0);
    let to = route(f.act, pick(see));
    if ((to === "rest" || to === "sleep") && f.act === "idle" && f.at < SETTLE) to = "idle";
    if (to === "wake" && f.act === "sleep") start("wake"); else go(to);
  }

  const inside = (x: number, y: number, k: 0 | 1) => {
    if (!bounds) return k ? y : x;
    const m = 34 * o.scale; // phía trên chừa đủ tai và bong bóng lời
    return k ? clamp(y, bounds.y + (beast ? 50 : 68) * o.scale, bounds.y + bounds.height - m) : clamp(x, bounds.x + m, bounds.x + bounds.width - m);
  };

  /** Thú cưng làm con trỏ: con trỏ đang đi thì thân bị kéo theo như buộc dây ngắn, không tự nghĩ có nên đi hay không. Trả false khi con trỏ đã yên: để chân tự lo phần còn lại (về chỗ quen, né menu, tự chơi). */
  function tow(h: number): boolean {
    const s = o.scale, far = reachOf(), own = me.cross.away * f.huff * 0.25, R = BRAIN.leash * s * (TETHER.leash[o.kind ?? "venom"] * (1 + own) + (beast ? 0 : 0.7 * f.quiet));
    // được vuốt, đang ngủ: ở nguyên đó, con trỏ cứ đi. Choáng và vừa mở mắt thì vẫn bị kéo theo: nó đang là con trỏ
    const away = f.act === "purr" || f.act === "sleep";
    loose = halt > TETHER.settle && (loose || far <= Math.max(R, rope) + 1 || (f.vx === 0 && f.vy === 0));
    if (away || loose || ((beast ? perch : dodge > 0) && !tapping())) {
      rope = far; haul = 0;
      if (!away) return false;
      f.vx = approach(f.vx, 0, 18, h); f.vy = approach(f.vy, 0, 18, h); if (Math.hypot(f.vx, f.vy) < 4) f.vx = f.vy = 0;
      // trớn không được đưa thân ra ngoài màn hình
      const x = f.x + f.vx * h, y = f.y + f.vy * h, X = inside(x, y, 0), Y = inside(x, y, 1); if (X !== x) f.vx = 0; if (Y !== y) f.vy = 0; f.x = X; f.y = Y; on = noticing = false; return true;
    }
    on = noticing = false; bend = accX = accY = 0;
    if (rope > R) { haul = Math.max(haul, rope - R); rope = Math.max(R, rope - Math.max(haul / TETHER.dash, 120 * s) * h); } else { rope = R; haul = 0; }
    // hướng từ con trỏ ra thân, trên mặt đất; con trỏ đi xuyên qua người thì thân bị kéo sang phía bên kia
    // Umbra không đứng thẳng trên hay dưới con trỏ; mèo và chó thì đi hướng nào cũng ở thẳng phía sau
    let ux = far > 0.5 ? (f.x - f.cx) / far : side, uz = far > 0.5 ? (f.y + BRAIN.feet * s - f.cy) / TETHER.squash / far : 0;
    if (!beast && Math.abs(uz) > TETHER.below && far < R + 2 * TETHER.stretch * s) { uz += (Math.sign(uz) * TETHER.below - uz) * (1 - Math.exp(-(12 + (3 * eye.speed) / R) * h)); ux = (Math.abs(ux) > 0.15 ? Math.sign(ux) : side) * Math.sqrt(1 - uz * uz); }
    // con trỏ đang ở ngay giữa người mà vẫn đi: người ở lại phía sau, không dính theo
    const going = beast && halt < 0.1 && eye.speed > 14;
    if (going && far <= Math.max(0.5, 2 * eye.speed * h)) { const l = Math.hypot(eye.vx, eye.vy / TETHER.squash); ux = -eye.vx / l; uz = -eye.vy / TETHER.squash / l; }
    // con trỏ lao về phía người thì để nó đi xuyên qua rồi theo sau, không bị đẩy chạy trước mũi con trỏ
    const through = going && ux * eye.vx + (uz * eye.vy) / TETHER.squash > 0;
    const to = far > rope ? rope + Math.min((far - rope) * Math.exp(-h / TETHER.tau), TETHER.stretch * s) : far < R && !through ? far + Math.min((R - far) * (1 - Math.exp(-h / TETHER.back)), TETHER.backMax * s * h) : far;
    let nx = f.cx + ux * to, ny = f.cy + uz * to * TETHER.squash - BRAIN.feet * s;
    // sát mép màn hình: không bị kéo ra ngoài; vừa sang màn hình khác thì trượt vào chứ không nhảy
    const k = 1 - Math.exp(-h / TETHER.edge), ix = inside(nx, ny, 0), iy = inside(nx, ny, 1);
    // con trỏ sát mép trên: thân không lên thêm được nên phải đứng hẳn sang bên, không thì nằm ngay dưới chỗ đang trỏ
    if (iy > ny && Math.abs(nx - f.cx) < 0.9 * R) { const across = going && Math.abs(eye.vx) > 0.35 * eye.speed; // trượt sang bên tính theo con trỏ chứ không theo màn hình: lướt ngang thì đi đều theo nó, không tụt lại rồi giật tới
      const fx = inside(f.x + (Math.abs(slid) < TETHER.jump * s ? slid : 0), ny, 0); if (!(across && (nx - f.cx) * eye.vx > 0)) nx = fx + (inside(f.cx + (Math.abs(nx - f.cx) > 0.15 * R ? Math.sign(nx - f.cx) : across ? -Math.sign(eye.vx) : side) * 0.9 * R, ny, 0) - fx) * k; } else if (ix !== nx) nx = f.x + (ix - f.x) * k;
    if (iy !== ny) ny = f.y + (iy - f.y) * k;
    // vị trí là vị trí thật; tốc độ báo cho thân hình thì làm mềm, để chân và tư thế không giật theo từng nấc chuột
    const q = 45; f.vx = approach(f.vx, (nx - f.x) / h, q, h); f.vy = approach(f.vy, (ny - f.y) / h, q, h); if (halt > 0.1 && Math.hypot(f.vx, f.vy) < 4) f.vx = f.vy = 0;
    f.x = nx; f.y = ny; if (Math.abs(f.x - f.cx) > 8 * s) side = f.x < f.cx ? -1 : 1; cross = side; trail = f.cx; if (beast) { stand(f.x - f.cx, (f.y + BRAIN.feet * s - f.cy) / FLAT); softX = backX; softY = backY; }
    return true;
  }

  function follow(h: number): void {
    if (tied() && tow(h)) return;
    const s = o.scale, lively = !o.calm, gripping = f.act === "grip", duck = beast ? perch && !tapping() : dodge > 0;
    let tx: number, ty: number, slackX = 0, slackY = 0, must = false, flowX = 0, flowY = 0;
    if (o.mode === "corner" && bounds) { tx = bounds.x + bounds.width - 92 * s; ty = bounds.y + bounds.height - 74 * s; }
    else if (duck) {
      // có menu chuột phải (mở về phía dưới phải): nhích lên trên, vẫn ở bên đang đứng; chỉ khi menu chiếm đúng bên ấy mới sang bên kia
      const x = beast ? menuX : f.cx, y = beast ? menuY : f.cy, high = !!bounds && y - 33 * s < bounds.y + 50 * s, open = menuLeft() ? -1 : 1, at = side === open && (menuUp() || high) ? -side : side;
      tx = x + at * 57 * s; ty = y - 33 * s; must = true;
    }
    else {
      const mood = me.cross.away * f.huff + 0.35 * f.wary, u = f.wu; let k = 1;
      if (beast) {
        // chân ngang điểm trỏ, thân ở phía sau hướng con trỏ vừa đi. Gõ chữ, có chữ dưới con trỏ hay làm việc liên tục cũng cứ đứng yên chỗ ấy, không chạy đi đâu
        const r = BRAIN.leash * s * (tied() ? TETHER.leash[o.kind ?? "venom"] : me.leash * (1 - 0.13 * f.bond) * (1 + mood));
        // đứng sát sẵn rồi: rình thì lùi lại lấy đà, cọ và ngửi thì chỉ nhích vào
        if (whim) { const p = PHASE_AT[whim]; if (whim === "stalk") k = u < p[0] ? 1 : u < p[1] ? 1.75 : u < p[3] ? 0.95 : 1; else if ((whim === "nuzzle" || whim === "sniff") && u > p[0] && u < p[2]) k = 0.88; must = k !== 1 || u > p[3]; }
        tether();
        if (bounds && f.cx - r < bounds.x + 34 * s) side = 1; else if (bounds && f.cx + r > bounds.x + bounds.width - 34 * s) side = -1;
        // con trỏ sát mép trên hay mép dưới, không có chỗ đứng phía sau: đứng hẳn sang bên
        const flat = bounds && (f.cy < bounds.y + (50 + BRAIN.feet) * s || f.cy > bounds.y + bounds.height - 18 * s), least = flat ? 1 : backY > 0 ? BESIDE.below * Math.min(1, backY * 2) : BESIDE.above, wx = side * Math.max(least, Math.abs(backX)), wy = Math.sign(backY) * Math.sqrt(1 - Math.min(1, wx * wx));
        if (on) { softX = approach(softX, wx, 9, h); softY = approach(softY, wy, 9, h); } else { softX = wx; softY = wy; } // chưa nhấc chân thì đổi ý ngay được, khỏi lao về chỗ cũ rồi mới vòng lại
        tx = f.cx + softX * r * k; ty = f.cy + (softY * r * k * FLAT - BRAIN.feet * s);
        if (!must) {
          // trong tầm thì đứng yên: tính theo hướng dây và ngang dây
          const dx = f.x - f.cx, dy = (f.y + BRAIN.feet * s - f.cy) / FLAT, along = dx * wx + dy * wy, across = dy * wx - dx * wy;
          const a = clamp(along, nearing() || eye.speed > 60 ? -r : r * 0.84, r * 1.2) - r, // con trỏ đang tự đi xa ra thì đợi nó, không lùi ngược lại
            c = clamp(across, -15 * s, 15 * s); slackX = a * wx - c * wy; slackY = (a * wy + c * wx) * FLAT;
          // chân còn đang bước mà con trỏ quay đầu lại phía mình: dừng đó cho nó đi qua, không chạy trước mũi con trỏ
          if (on && a < 0 && nearing()) { tx += a * wx; ty += a * wy * FLAT; slackX += -a * wx; slackY += -a * wy * FLAT; }
        }
      } else {
        // đang rê thì ở phía sau hướng rê, sát mép màn hình thì đổi bên; đang gõ chữ, có menu thì nép ra xa hơn, vẫn ở bên đang đứng
        const r = BRAIN.leash * s * (tied() ? TETHER.leash.venom + 0.7 * f.quiet : (me.leash - 0.14 * f.bond) * (1 + 0.45 * f.quiet + mood)), dx = f.x - f.cx, up = f.y + BRAIN.feet * s - f.cy;
        if (whim) { const p = PHASE_AT[whim]; if (whim === "stalk") k = u > p[1] && u < p[3] ? 0.5 : 1; else if (whim === "nuzzle") k = u > p[0] && u < p[2] ? 0.58 : 1; else if (whim === "sniff") k = u > p[0] && u < p[2] ? 0.78 : 1; must = k !== 1 || u > p[3]; }
        trail = clamp(trail, f.cx - 36 * s, f.cx + 36 * s); // rê hẳn một đoạn mới đổi bên, tay rung qua lại thì không
        if (Math.abs(eye.vx) > 90) { if (Math.abs(f.cx - trail) > 35 * s) side = f.cx > trail ? -1 : 1; } else if (!on && Math.abs(dx) > 8 * s) side = dx < 0 ? -1 : 1;
        const hide = f.quiet > 0.35 && eye.speed < 60; if (hide) must = true;
        if (bounds && f.cx - r < bounds.x + 34 * s) side = 1; else if (bounds && f.cx + r > bounds.x + bounds.width - 34 * s) side = -1;
        cross = approach(cross, side, 9, h);
        tx = f.cx + cross * r * k; ty = f.cy - (BRAIN.feet + (hide ? (side > 0 ? 34 : 12) * f.quiet : 0)) * s;
        if (!must) { slackX = cross * (clamp(dx * side, r * 0.84, r * 1.2) - Math.abs(r)); slackY = clamp(up, -9 * s, 9 * s); } // trong tầm thì đứng yên
        // thân với chủ thì Umbra trườn một vòng quanh con trỏ
        if (whim === "nuzzle" && k !== 1) { orbit = Math.min(1, orbit + h / (WHIM_SEC.nuzzle * (PHASE_AT.nuzzle[2] - PHASE_AT.nuzzle[0]))); const a = orbit * Math.PI * 2; tx = f.cx + side * Math.cos(a) * r * 0.8; ty = f.cy + (Math.sin(a) * 30 - 14) * s; }
      }
      flowX = eye.vx; flowY = eye.vy;
      if (must && f.huff > 0.3) flowX = flowY = 0;
      // con thú bốn chân chạy sau con trỏ một nhịp: chuột dừng phắt thì vừa hãm tới nơi, không lố rồi phải lùi lại
      if (beast && !gripping) {
        const k = clamp((eye.speed - 60) / 100, 0, 1); flowX = slowX + (flowX - slowX) * k; flowY = slowY + (flowY - slowY) * k; if (halt > 0.03 && Math.hypot(slowX, slowY) > 60) flowX = flowY = 0;
        const back = Math.min(0.05, Math.max(42 * s, 40) / (eye.speed + 1)); tx -= eye.vx * back * k; ty -= eye.vy * back * k;
      }
    }
    if (!must && f.huff > 0.4 && eye.speed < 60) must = Math.hypot(tx - f.x, ty - f.y) > 14 * s && Math.hypot(f.x - f.cx, f.y - f.cy) < BRAIN.leash * s * 1.35;
    const txIn = inside(tx, ty, 0), tyIn = inside(tx, ty, 1); if (txIn !== tx) flowX = 0; if (tyIn !== ty) flowY = 0;
    let ex = txIn - f.x, ey = tyIn - f.y, d = Math.hypot(ex, ey);
    lull = Math.hypot(slowX, slowY) < 28 ? lull + h : 0;
    const flow = Math.hypot(flowX, flowY), v = Math.hypot(f.vx, f.vy);
    /** lệch bao xa khỏi vùng đứng quen */
    const off = must ? d : Math.hypot(inside(tx + slackX, ty, 0) - f.x, inside(tx, ty + slackY, 1) - f.y);

    // --- nhấc chân hay chưa
    const timedStay = f.act === "purr" || f.act === "roar" || f.act === "dizzy" || (f.act === "wake" && !(beast && f.at > RISEN)), rushed = gripping || !!stroll || called > 0 || duck;
    const from = must ? 5 * s : rushed ? 7 * s : timedStay ? 110 * s : me.start * s;
    if (f.act === "sleep" || (f.act === "rest" && !must) || (beast && f.act === "wake" && f.at < RISEN)) { on = false; noticing = false; }
    else if (!on) {
      if (off > from) {
        if (!noticing) { noticing = true; waited = 0; if (beast && nearing() && backX * (f.x - f.cx) + (backY * (f.y + BRAIN.feet * s - f.cy)) / FLAT < 0) stand(-eye.vx, -eye.vy / FLAT); need = me.react * (0.8 + 0.4 * rand()) * (1 + 0.6 * f.quiet); watching = me.watch > 0 && !timedStay && rand() < me.watch * (1.25 - 0.5 * f.bond) + 0.4 * f.huff + 0.3 * (1 - f.energy) ? me.watchSec[0] + rand() * (me.watchSec[1] - me.watchSec[0]) : 0; }
        const far = d / s; waited += h * (1 + Math.max(0, far - me.watchFar) / 140);
        if (!rushed && !must && watching > 0 && far < me.watchFar * (1 + 0.6 * f.huff)) watching -= h * (1 + Math.min(2, flow / 120)); // chỉ ngồi nhìn theo; con trỏ cứ chạy mãi thì chóng sốt ruột
        else if (rushed || must || (waited >= need && !(me.lurk > 0 && waited < need + me.lurk && eye.speed > 200 && far < me.watchFar))) { on = true; curve = rand() < 0.5 ? -1 : 1; phase = 0; eager = 1; if (me.glee.near > 0.2) joy = Math.max(joy, 0.5); }
      } else noticing = false;
    }

    let ax = 0, ay = 0, stiff = 38; const leap = whim === "stalk" && f.wu >= POUNCE_AT && f.wu < 0.86;
    if (leap) {
      // vồ: nhún một cái, vạch đường bay êm nhất tới đúng chỗ con mồi vào đúng lúc chạm
      on = true; noticing = false;
      const t = Math.max(0.09, (0.86 - f.wu) * WHIM_SEC.stalk); ax = accX + ((60 * ex) / t ** 3 - (36 * f.vx) / t ** 2 - (9 * accX) / t) * h; ay = accY + ((60 * ey) / t ** 3 - (36 * f.vy) / t ** 2 - (9 * accY) / t) * h; stiff = Infinity;
    } else if (on) {
      const L: Legs = gripping || duck ? KEEN : me.legs, dizzy = f.act === "dizzy", far = d / s;
      if (d < (L === KEEN ? ARRIVE * 0.4 : ARRIVE) * s && (beast ? lull > 0.15 : flow < CRAWL) && v < 75 && Math.hypot(accX, accY) < 3000) { on = false; noticing = false; if (!arrived) arrived = true; if (me.legs.rash) whimIn = Math.min(whimIn, 0.7); }
      // tâm trạng thấy được ở tốc độ: mệt, dè chừng, đang yên lặng thì đi chậm; vui thì nhanh
      // nhưng con trỏ đang bỏ đi xa thì mệt hay ngoan cũng phải gắng: chỉ chậm khi đã ở gần, không tụt lại cả quãng
      const strive = Math.max(clamp((far - 70) / 90, 0, 1), clamp((flow - (beast ? 200 : 250)) / (beast ? 250 : 350), 0, 1)), drag = (0.55 + 0.45 * clamp(f.energy / 0.45, 0, 1)) * (1 - 0.25 * f.quiet);
      const mood = L === KEEN ? 1 : (drag + (1 - drag) * strive) * (1 - 0.25 * f.wary) * (0.94 + 0.2 * f.glee), urge = 1 + Math.max(clamp((far - 120) / 260, 0, 1.4), clamp((flow - 500) / 400, 0, 1.2)) + (called > 0 ? 0.5 : 0);
      // lố một lần là biết mình lố: quay lại thì đi cho khéo
      if (flow > 150) eager = 1; else if (d > 12 * s && ex * f.vx + ey * f.vy < 0) eager = 0;
      const trust = L.rash && (!eager || o.calm) ? L.trust * 0.35 : L.trust * urge * (L.foresee ? 1 : 1 + flow / 100);
      const most = dizzy ? 130 : L.top * (0.65 + 0.35 * urge) * mood, slow = d > 60 * s ? 1 : 0.35 + (0.65 * d) / (60 * s);
      // bốn chân thì vào chỗ êm, không rung qua rung lại quanh điểm đứng
      let c = Math.min(L.base * slow * (L.rash ? 1 : mood) + L.slope * d * mood * urge, Math.hypot(trust * L.foresee, Math.sqrt(2 * trust * d)) - trust * L.foresee, (beast && !must && L !== KEEN ? 7 + 4 * clamp(d / (8 * s) - 1, 0, 1) : 11) * d, most);
      if (L.surge && lively && v < 520) { phase += h * (1 + v / 260); c *= 1 + L.surge * Math.sin(phase * Math.PI * 2) * clamp(v / 90, 0, 1); }
      let ux = d > 0 ? (ex / d) * c : 0, uy = d > 0 ? (ey / d) * c : 0;
      // con mèo không đi thẳng tới: vòng một chút
      if (L.curve && flow < 60 && far > 50) { const q = L.curve * curve * clamp((far - 50) / 60, 0, 1), x0 = ux; ux -= uy * q; uy += x0 * q; }
      const wave = L.surge && lively ? 1 + L.surge * 0.8 * Math.sin(phase * Math.PI * 2) * clamp(1.5 - flow / 350, 0, 1) : 1;
      // con trỏ vung quá sức chân thì thôi đuổi từng khúc lượn, cứ nhắm vào giữa mà cắt góc
      const lead = L.lead * wave * (dizzy ? 0.1 : L === KEEN ? 1 : 1 / (1 + (flow / (beast ? 1800 : 1600)) ** 4)); ux += flowX * lead; uy += flowY * lead;
      let u = Math.hypot(ux, uy); 
      if (u > most) { ux *= most / u; uy *= most / u; u = most; }
      if (u < CRAWL * s && d > ARRIVE * s) { const q = CRAWL * s; if (u > 1 && flow > CRAWL) { ux *= q / u; uy *= q / u; } else { ux = (ex / d) * q; uy = (ey / d) * q; } }
      // đang chạy nhanh mà phải ngoặt gấp: vòng cung chứ không lùi qua điểm đứng
      const dot = f.vx * ux + f.vy * uy, turn = f.vx * uy - f.vy * ux;
      if (L !== KEEN && (v > BEND || (bend && L.foresee)) && u > 90 && (flow > 150 || d > 140 * s) && dot < -0.15 * v * u) {
        if (!bend) bend = Math.abs(turn) > 0.3 * v * u ? Math.sign(turn) : (f.vx > 0 ? 1 : -1) * (bounds && f.y > bounds.y + bounds.height - 160 * s ? -1 : 1);
        const w = Math.max(BEND * (L.foresee ? 1.5 : 0.8), Math.min(u, v) * 0.8) / v; ux = (-f.vy * bend + f.vx * 0.15) * w; uy = (f.vx * bend + f.vy * 0.15) * w;
      } else if (v < BEND * 0.7 || dot > 0) bend = 0;
      ax = (ux - f.vx) * L.snap; ay = (uy - f.vy) * L.snap; stiff = L.snap * 3;
      const push = Math.hypot(ax, ay), limit = (ax * f.vx + ay * f.vy < 0 ? L.brake : L.accel) * urge * (0.7 + 0.3 * mood);
      if (push > limit) { ax *= limit / push; ay *= limit / push; }
    }
    if (!on) {
      // đứng thì đứng hẳn
      accX = accY = 0; const cut = 2000 * h; if (v <= cut) f.vx = f.vy = 0; else { f.vx -= (f.vx / v) * cut; f.vy -= (f.vy / v) * cut; } bend = 0;
    } else if (stiff === Infinity) { accX = ax; accY = ay; } else { accX = approach(accX, ax, stiff, h); accY = approach(accY, ay, stiff, h); }
    f.vx += accX * h; f.vy += accY * h;
    if (bounds) { f.vx = wall(f.x, f.vx, bounds.x + 30 * s, bounds.x + bounds.width - 30 * s, h); f.vy = wall(f.y, f.vy, bounds.y + (beast ? 46 : 60) * s, bounds.y + bounds.height - 30 * s, h); }
    f.x += f.vx * h; f.y += f.vy * h;
  }

  /** một bước nhỏ: mọi thứ phụ thuộc thời gian nằm ở đây nên 30, 60 hay 144 khung/giây đều ra như nhau */
  function tick(h: number): void {
    slowX = approach(slowX, eye.vx, 5, h); slowY = approach(slowY, eye.vy, 5, h);
    f.at += h; dodge = Math.max(0, dodge - h); menu = Math.max(0, menu - h); if (menu === 0 || (tied() && menu < MENU_SEC - DODGE)) perch = false; // làm con trỏ thì không bỏ con trỏ lâu: menu có khi đã đóng
    halt = f.cx !== rawX || f.cy !== rawY ? 0 : halt + h; slid = f.cx - rawX; rawX = f.cx; rawY = f.cy;
    { const w = beast ? 26 + 12 * clamp((eye.speed - 150) / 450, 0, 1) : 26, /* vung nhanh thì nhận ra ngay, rê chậm thì lọc tay run */ x0 = f.cx - eye.x, y0 = f.cy - eye.y; eye.vx += (x0 * w * w - 2 * w * eye.vx) * h; eye.vy += (y0 * w * w - 2 * w * eye.vy) * h; eye.x += eye.vx * h; eye.y += eye.vy * h; eye.speed = Math.hypot(eye.vx, eye.vy); eye.still = eye.speed > 12 ? 0 : eye.still + h; }
    // giữ chuột, chờ máy, đang làm trò: không tính là nghỉ
    if (!held && !timed && !forced && !stroll && shape !== "wait") idle += h;
    moved = Math.max(0, moved - 4 * h);
    wheel *= Math.exp(-3.2 * h); roll = Math.max(0, roll - h); upright = Math.max(0, upright - h); loud = Math.max(0, loud - h);
    const turn = clamp(wheel * 0.7, -3.5, 3.5);
    f.spin = approach(f.spin, forced?.act === "scroll" ? 2.2 : roll > 0 && Math.abs(turn) < ROLL.keep ? rollDir * ROLL.keep : turn, 10, h);
    if (roll === 0 && Math.abs(f.spin) < 0.02 && Math.abs(wheel) < 0.02) { f.spin = 0; wheel = 0; }
    decide(h); think(h); follow(h);
    f.charge = f.act === "charge" ? Math.min(1, f.charge + h / 1.2) : approach(f.charge, 0, 14, h);
    f.life = clamp(approach(f.life, living ? 1.02 : -0.03, living ? (quick ? 18 : 4.5) : quick ? 27 : 9, h), 0, 1);
    f.curl = approach(f.curl, f.act === "sleep" ? 1 : f.act === "rest" ? 0.5 : 0, f.act === "wake" ? 6 : 2.4, h);
  }

  return {
    get frame() { return f; },
    options(n) { const was = tied(); o = n; me = TEMPER[n.kind ?? "venom"]; beast = (n.kind ?? "venom") !== "venom"; f.calm = n.calm; busy = 0.6; if (!was && tied()) { rope = reachOf(); haul = 0; loose = false; } }, // vừa bật làm con trỏ: chạy tới chứ không hiện ra ở đó
    room(b) { bounds = b; },
    pointer(x, y, t) {
      if (!seen) { seen = true; f.cx = f.gx = lastX = eye.x = trail = x; f.cy = f.gy = lastY = eye.y = y; stand(-1, 0); f.x = x - 48 * o.scale; f.y = y - BRAIN.feet * o.scale; return; }
      const d = Math.hypot(x - f.cx, y - f.cy);
      if (d === 0) return;
      if (tied() && halt > 0.06 && d > TETHER.jump * o.scale) { rope = Math.max(rope, reachOf()) + d / TETHER.squash; haul = 0; } // con trỏ nhảy chỗ: chạy tới chứ không hiện ra ở đó
      f.cx = x; f.cy = y; busy = 0.25; stroll = null;
      // con trỏ đang chọn trong menu thì mèo và chó đứng yên bên cạnh mà nhìn; ra khỏi vùng ấy thì theo ngay
      // làm con trỏ thì không đứng lại: chuột rời chỗ vừa bấm phải là theo ngay
      if (perch && !inMenu(x, y)) { perch = false; dodge = 0; } if (!beast && d > 30) dodge = 0; if (Math.hypot(x - menuX, y - menuY) > 350) menu = 0;
      if (tied() && (perch || dodge > 0) && Math.hypot(x - menuX, y - menuY) > BRAIN.letGo) { perch = false; dodge = 0; }
      // rung một hai điểm ảnh không đánh thức
      moved += d;
      if (moved > 5) {
        moved = 0;
        // nhích nhẹ sau một lúc yên: giống con mồi, dễ khơi bản năng rình
        if (idle > 0.25 && d < 26) prey = Math.min(1, prey + (beast ? 0.34 : 0.24)); else if (d > 60) prey = 0;
        rouse(); if (!(whim === "stalk" && d < 14)) drop(); // con mồi nhúc nhích thì rình tiếp
      }
      if (f.act === "wake" && Math.hypot(x - stirX, y - stirY) > BRAIN.stir) hasty = true;
      if (held && !held.far && Math.hypot(x - held.x, y - held.y) > BRAIN.dragPx) held.far = true;
      arrived = true;
      const got = held ? null : shake.add(x, y, t);
      if (got && !o.calm) { if (got === "hard") want("dizzy"); else if (sore()) provoke(me.cross.huff * 0.5, 0); else { if (timed === "roar") timed = null; want("purr"); } }
    },
    button(b, down) {
      busy = 0.7;
      if (!down) { if (b === "left") held = null; return; }
      obey(); eye.still = 0; wheel = roll = f.spin = 0; menu = b === "right" ? MENU_SEC : 0; menuX = f.cx; menuY = f.cy;
      if (b === "left") held = { at: 0, x: f.cx, y: f.cy, far: false, tug: 0 };
      due = beast && b === "right"; if (due) menu = 0; perch = false;
      dodge = b === "right" && !beast ? DODGE : 0;
      if (hits === NONE) { hits = []; hitWait = 0; }
      if (hits.length < 3) hits.push(b);
      called = 0.7;
      if (++clicks > me.cross.patience) provoke(me.cross.huff, me.cross.wary); else if (!sore()) joy = Math.min(1, joy + me.glee.near);
      drop();
    },
    wheel(n, side = false) {
      if (!n) return;
      if (timed === "roar" && loud > 0) rouse(); else obey();
      eye.still = 0; busy = 0.5;
      // bàn di chuột hay lẫn vài vạch ngang trong lúc đang lăn dọc: chỉ giữ nhịp, không đổi chiều
      if (side && upright > 0) { roll = BRAIN.rollHold; return; }
      if (!side) upright = 0.3;
      const d = Math.sign(n);
      if (wheel * d < 0) wheel = 0; // đổi chiều thì quay theo ngay, không đợi trớn cũ tắt
      wheel = clamp(wheel + n, -8, 8); roll = BRAIN.rollHold; rollDir = d;
      if (f.spin * d < ROLL.kick) f.spin = d * ROLL.kick;
    },
    shape(s) {
      if (s === shape) return;
      shape = s; busy = 0.8;
      if (s === "wait") { rouse(); if (timed === "wake") hasty = true; } // máy vừa bận: đang ngủ cũng dậy mà báo
    },
    volume() {
      rouse();
      // vừa lăn xong thì âm lượng đổi là do chính cú lăn trên biểu tượng loa: các nấc sau không cắt tiếng gọi chừng nào nó còn kêu
      loud = roll > BRAIN.rollHold - 0.3 ? BRAIN.roar : 0.3;
      if (timed === "purr" || timed === "dizzy") timed = null;
      want("roar");
    },
    demo(d) {
      // bấm thử thì diễn ngay: dẹp màn đang diễn, cuộn dở, giấc ngủ, không để bụng chuyện cũ
      drop(); due = perch = false; dodge = menu = 0; idle = 0; held = null; forced = null; stroll = null; ask = null; busy = 1; huffTo = waryTo = grudge = clicks = 0; wheel = roll = f.spin = 0;
      if (d === "sleep") { timed = null; idle = o.sleepSec; return; }
      obey();
      if (d === "left" || d === "right" || d === "middle") { hits = [...hits, d]; hitWait = 0; }
      else if (d === "roar" || d === "purr" || d === "dizzy") want(d);
      else if (d === "play") { whimWas = whim ?? whimWas; idle = 1; begin(choose() ?? "gaze", true); }
      else if (d === "move") stroll = { t: 0, x: f.cx, y: f.cy };
      else { if (d === "scroll") wheel = 8; forced = { act: d, left: d === "charge" ? 1.6 : 2.4 }; }
    },
    force(w) { timed = null; forced = null; held = null; idle = 1; if (f.act !== "sleep") go("idle"); begin(w, true); },
    alive(on, now = false) { living = on; quick = now; busy = 1; },
    land(x, y) {
      seen = false; this.pointer(x, y, 0); f.vx = f.vy = slowX = slowY = eye.vx = eye.vy = eye.speed = accX = accY = bend = 0; on = noticing = false; waited = 0; eye.still = halt = 9; rope = haul = 0;
      hits = NONE; hitWait = 0; held = null; timed = ask = null; forced = null; stroll = null; wheel = roll = upright = loud = f.spin = f.charge = 0; due = perch = false; dodge = menu = 0; idle = 0; drop(); if (f.act !== "idle") go("idle"); busy = 1;
      // sát mép trái thì đứng bên phải, sát đáy thì nhấc lên: hiện ra là ở trong màn hình rồi
      const s = o.scale; side = -1; if (bounds) { if (x - 82 * s < bounds.x) { side = 1; f.x = x + 48 * s; } f.y = clamp(f.y, bounds.y + 60 * s, bounds.y + bounds.height - 30 * s); } cross = side; stand(side, 0); softX = side; softY = 0;
    },
    step(dt) {
      dt = clamp(dt, 0.001, 0.25);
      f.dt = dt; busy = Math.max(0, busy - dt);
      if (stroll) {
        stroll.t += dt;
        const a = stroll.t * 2.6, r = Math.min(1, stroll.t * 2) * 85;
        f.cx = stroll.x + Math.sin(a) * r; f.cy = stroll.y + Math.sin(2 * a) * r * 0.35; busy = 0.3;
        if (stroll.t > 4.8) { f.cx = stroll.x; f.cy = stroll.y; stroll = null; }
      }
      const n = Math.max(1, Math.ceil(dt * 240 - 0.01)), h = dt / n, cx = f.cx, cy = f.cy;
      for (let i = 1; i <= n; i++) { f.cx = lastX + ((cx - lastX) * i) / n; f.cy = lastY + ((cy - lastY) * i) / n; tick(h); }
      f.cx = lastX = cx; f.cy = lastY = cy; f.aside = dodge > 0;
      // Mèo, chó vỗ ngay ở khung này (con trỏ xa thì quơ trước ngực): chờ chạy tới chỉ làm tiếng trễ và gộp mất cú bấm dồn. Umbra còn ở xa thì chạy tới đã.
      f.hits = NONE; f.paws = beast;
      if (hits.length) {
        const rolling = beast && f.act === "scroll", near = Math.hypot(f.x - f.cx, (f.y + BRAIN.feet * o.scale - f.cy) * (f.y > f.cy ? 0.5 : 1)) < 82 * o.scale && f.act !== "scroll";
        if (rolling ? hitWait > BRAIN.hitRoll : beast || tied() || near || hitWait > BRAIN.hitWait || f.huff > 0.4 || o.mode === "corner" || f.act === "grip" || (timed && timed !== "wake")) {
          if (!rolling) f.hits = hits; hits = NONE;
          if (due) { due = false; if (Math.hypot(f.cx - menuX, f.cy - menuY) < 350) { menu = MENU_SEC; perch = inMenu(f.cx, f.cy) && !(tied() && Math.hypot(f.cx - menuX, f.cy - menuY) > BRAIN.letGo); if (perch) dodge = DODGE; } }
        } else hitWait += dt;
      }
      return f;
    },
    pace() {
      if (!living) return f.life > 0 ? 16 : 0;
      if (busy > 0 || whim || timed || forced || held || stroll || on || noticing || ask || f.life < 1 || f.spin !== 0 || hits.length || Math.hypot(f.vx, f.vy) > 6) return 16;
      if (shape === "wait" && idle < o.sleepSec) return 25;
      // chó vẫy đuôi và thở luôn nên cần nhịp dày hơn hai con kia; rảnh lâu thì cả ba thưa dần
      const lively = o.kind === "dog" && !o.calm;
      if (idle < BRAIN.calmSec) return beast || lively ? 16 : 33; // vừa dừng: còn quay mặt lại và ngồi xuống
      if (idle < curlAt()) return lively ? 33 : 50;
      if (idle < o.sleepSec) return lively ? 50 : 80;
      return idle < o.sleepSec + BRAIN.deepSec ? 125 : 0;
    },
  };
}

// Não của thú cưng: nhận chuột và vài tín hiệu của Windows, quyết định đang làm gì, thân ở đâu, và bao lâu nữa cần vẽ tiếp.
// Thuần, chạy được cả ở main (màn hình thật) lẫn khung thử trong Cài đặt.
import { ShakeDetector } from "./shake";
import { POUNCE_AT, WHIM_SEC, type SymbiAct, type SymbiButton, type SymbiDemo, type SymbiFrame, type SymbiKind, type SymbiMode, type SymbiShape, type SymbiWhim } from "./types";

export interface Box { x: number; y: number; width: number; height: number }
export interface BrainOptions { scale: number; sleepSec: number; mode: SymbiMode; calm: boolean; kind?: SymbiKind; /** con trỏ đang được giấu: đứng sát hơn */ solo?: boolean; /** đang được vẽ trong hình con trỏ: không được rời con trỏ quá xa */ tether?: boolean; /** ngẫu nhiên từ ngoài để kiểm lặp lại được */ rand?: () => number }

export const BRAIN = {
  /** thân đứng lệch sang bên con trỏ chừng này (px, cỡ 100%): chừa chỗ cho mũi tên; con trỏ được giấu thì sát hơn */
  leash: 54, beside: { cat: 31, dog: 31, venom: 44 },
  /** bàn chân thấp hơn tâm thân chừng này */
  feet: 21,
  calmSec: 3, curlSec: 14,
  /** ngủ lâu hơn mức này thì ngừng vẽ hẳn */
  deepSec: 45,
  chargeAfter: 0.35, dragPx: 8,
  roar: 1.3, purr: 2.6, dizzy: 3.4, wake: 1.5,
  runOn: 620, runOff: 380,
} as const;

/** mỗi loài thích làm gì lúc rảnh */
const TASTE: Record<SymbiKind, Record<SymbiWhim, number>> = {
  cat: { gaze: 3, groom: 3, stretch: 1.4, stalk: 1.2, sniff: 1, nuzzle: 1, yawn: 0.6 },
  dog: { gaze: 1.6, groom: 1.4, stretch: 1.8, stalk: 1.4, sniff: 3, nuzzle: 1.8, yawn: 0.5 },
  venom: { gaze: 2.4, groom: 2, stretch: 1, stalk: 2, sniff: 2.4, nuzzle: 0.8, yawn: 0.3 },
};
/** các hành động có thời lượng riêng: chạy hết mới tới việc khác */
const TIMED: Partial<Record<SymbiAct, number>> = { roar: BRAIN.roar, purr: BRAIN.purr, dizzy: BRAIN.dizzy, wake: BRAIN.wake };
const approach = (v: number, to: number, rate: number, dt: number) => v + (to - v) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** thú cưng đã tới ngay chỗ con trỏ, đủ để đứng thay cho nó */
export const atPointer = (f: SymbiFrame, scale: number): boolean => !f.aside && f.life > 0.8 && Math.hypot(f.x - f.cx, (f.y + BRAIN.feet * scale - f.cy) * (f.y > f.cy ? 0.5 : 1)) < 66 * scale;

export interface SymbiBrain {
  readonly frame: SymbiFrame;
  options(o: BrainOptions): void;
  /** vùng thân được phép ở trong (màn hình đang có chuột) */
  room(b: Box): void;
  pointer(x: number, y: number, t: number): void;
  button(b: SymbiButton, down: boolean): void;
  wheel(notches: number): void;
  shape(s: SymbiShape): void;
  /** âm lượng vừa đổi */
  volume(): void;
  demo(d: SymbiDemo): void;
  /** bắt đầu ngay một việc tự làm (để thử và kiểm) */
  force(w: SymbiWhim): void;
  /** hiện dần ra hoặc tan đi */
  alive(on: boolean): void;
  step(dt: number): SymbiFrame;
  /** ms tới khung kế; 0 = không cần vẽ cho tới khi có việc */
  pace(): number;
}

export function createSymbiBrain(first: BrainOptions): SymbiBrain {
  let o = first;
  let bounds: Box | null = null;
  const f: SymbiFrame = { dt: 0, x: 0, y: 0, vx: 0, vy: 0, cx: 0, cy: 0, act: "idle", at: 0, life: 0, curl: 0, small: 0, spin: 0, charge: 0, hits: [], calm: first.calm, whim: null, wu: 0, gx: 0, gy: 0, energy: 1, bond: 0.3, wary: 0 };
  const rand = first.rand ?? Math.random;
  const shake = new ShakeDetector();
  let seen = false, living = true, shape: SymbiShape = "arrow";
  let idle = 0, moved = 0, busy = 0, running = false;
  let held: { at: number; x: number; y: number; far: boolean } | null = null;
  let hits: SymbiButton[] = [];
  let wheel = 0, dodge = 0;
  let timed: SymbiAct | null = null;
  let forced: { act: SymbiAct; left: number } | null = null;
  let stroll: { t: number; x: number; y: number } | null = null;

  // tâm trí: việc đang tự làm, bao lâu nữa mới nghĩ ra việc mới, vừa làm gì, con trỏ có đang nhúc nhích như con mồi không
  let whim: SymbiWhim | null = null, whimT = 0, whimIn = 4, whimWas: SymbiWhim | null = null, prey = 0, arrived = false, glance = { x: 0, y: 0 }, near = 1, clicks = 0;
  // đang đứng bên nào của con trỏ, con trỏ đang chạy ngang nhanh cỡ nào
  let side = -1, cross = -1, wasX = 0, trail = 0, drift = 0, rope = Infinity;
  const begin = (w: SymbiWhim) => {
    whim = w; whimT = 0;
    const a = rand() * Math.PI * 2; glance = { x: Math.cos(a) * 260 * o.scale, y: Math.sin(a) * 110 * o.scale - 30 * o.scale };
  };
  const drop = () => { if (whim) { whimWas = whim; whim = null; } whimIn = Math.max(whimIn, 1.2); };
  /** chọn việc theo hoàn cảnh: con trỏ nhúc nhích thì rình, vừa tới chỗ mới thì đánh hơi, quấn chủ thì cọ, sắp ngủ hoặc mệt thì ngáp */
  function choose(): SymbiWhim {
    if (prey > 0.6 && f.energy > 0.35 && o.mode !== "corner") return "stalk";
    const w = { ...TASTE[o.kind ?? "venom"] }, late = idle / o.sleepSec, drowsy = idle > curlAt() * 0.6;
    if (arrived) w.sniff *= 3;
    w.nuzzle *= 3 * f.bond * (1 - f.wary); w.yawn *= drowsy || f.energy < 0.35 ? 6 : 0.2; w.stalk *= f.energy > 0.5 ? 1 - Math.min(1, late * 2) : 0; w.stretch *= f.energy > 0.3 ? 1 : 0.3; w.gaze *= 1 + 2 * f.wary;
    if (o.mode === "corner") { w.nuzzle = 0; w.stalk = 0; w.sniff *= 0.3; }
    if (whimWas) w[whimWas] = 0;
    let sum = 0; for (const k in w) sum += w[k as SymbiWhim];
    let r = rand() * sum; for (const k in w) { r -= w[k as SymbiWhim]; if (r <= 0) return k as SymbiWhim; }
    return "gaze";
  }
  function think(dt: number): void {
    const v = Math.hypot(f.vx, f.vy);
    f.energy = clamp(f.energy + (v > 380 ? -dt / 14 : v > 60 ? -dt / 90 : dt / 12), 0, 1);
    f.bond = clamp(f.bond + (f.act === "purr" ? dt / 6 : -dt / 400), 0.1, 1); f.wary = Math.max(0, f.wary - dt / 5); clicks = Math.max(0, clicks - dt * 2.2); prey = v > 160 ? 0 : Math.max(0, prey - dt / 7); // đang bị kéo đi: con trỏ di chuyển thật, không phải con mồi nhúc nhích
    // đang gõ chữ, có menu, đang bận hoặc giảm chuyển động: ngoan, không làm trò
    const free = f.act === "idle" && living && !o.calm && shape === "arrow" && dodge === 0 && !stroll && (whim !== null || v < 14) && f.life > 0.95;
    if (!free) drop();
    else if (whim) { whimT += dt; if (whimT >= WHIM_SEC[whim]) { whimWas = whim; whim = null; whimIn = 2.5 + rand() * 5.5; } }
    else if ((whimIn -= dt * (prey > 0.6 && o.mode !== "corner" ? 6 : 1)) <= 0) { begin(choose()); arrived = false; }
    f.whim = whim; f.wu = whim ? clamp(whimT / WHIM_SEC[whim], 0, 1) : 0;
    const look = whim === "gaze" ? Math.sin(f.wu * Math.PI) ** 0.4 : 0;
    f.gx = approach(f.gx, f.cx + glance.x * look, look > 0 || whim ? 9 : 40, dt); f.gy = approach(f.gy, f.cy + glance.y * look, look > 0 || whim ? 9 : 40, dt);
    // vồ: nhào tới sát con trỏ rồi lùi về; cọ: nép lại gần; đánh hơi: rướn tới một chút
    const u = f.wu, want = whim === "stalk" ? (u > POUNCE_AT && u < 0.86 ? 0.5 : 1.12) : whim === "nuzzle" ? 1 - 0.42 * Math.sin(u * Math.PI) ** 0.6 : whim === "sniff" ? 1 - 0.2 * Math.sin(u * Math.PI) : 1;
    near = approach(near, want, whim === "stalk" ? 16 : 5, dt);
  }

  /** nghỉ nằm trước khi ngủ */
  const curlAt = () => Math.min(BRAIN.curlSec, o.sleepSec * 0.6);
  const go = (a: SymbiAct) => { if (f.act !== a) { f.act = a; f.at = 0; } };
  const start = (a: SymbiAct) => { timed = a; f.act = a; f.at = 0; busy = 0.4; };
  /** có người dùng: hết nghỉ; đang ngủ thì tỉnh dậy */
  const rouse = () => {
    const slept = f.act === "sleep" || (idle >= o.sleepSec && !timed);
    idle = 0;
    if (slept) start("wake");
  };

  function decide(dt: number): SymbiAct {
    // bị kéo đi vội thì thôi vươn vai
    if (timed) { if (f.at < TIMED[timed]! && !(timed === "wake" && f.at > 0.3 && Math.hypot(f.vx, f.vy) > BRAIN.runOn)) return timed; timed = null; }
    if (forced) { forced.left -= dt; if (forced.left > 0) return forced.act; forced = null; }
    if (held && !held.far) held.at += dt;
    if (held?.far) return "grip";
    if (held && held.at > BRAIN.chargeAfter) return "charge";
    if (Math.abs(f.spin) > 0.25) return "scroll";
    if (shape === "wait" && idle < o.sleepSec) return "load";
    const v = Math.hypot(f.vx, f.vy);
    // nhào tới hay nép lại là do chính nó muốn, không phải đang đuổi theo chuột
    if (whim && v < 700) { running = false; return "idle"; }
    running = v > (running ? BRAIN.runOff : BRAIN.runOn);
    if (running) return "run";
    if (v > 14) return "move";
    return idle >= o.sleepSec ? "sleep" : idle >= curlAt() && !whim ? "rest" : "idle";
  }

  /** thân bám sau con trỏ như bị một sợi dây kéo */
  function follow(dt: number): void {
    let tx = f.x, ty = f.y;
    if (o.mode === "corner" && bounds) {
      tx = bounds.x + bounds.width - 92 * o.scale; ty = bounds.y + bounds.height - 74 * o.scale;
    } else if (dodge > 0) {
      // có menu chuột phải (mở về phía dưới phải): lùi sang trên trái
      tx = f.cx - 57 * o.scale; ty = f.cy - 33 * o.scale;
    } else {
      // chân ngang điểm trỏ, thân theo sau; đang rê thì ở phía sau hướng rê, sát mép màn hình thì đổi bên. Trong tầm thì đứng yên
      const s = o.scale, r = (o.solo || o.tether ? BRAIN.beside[o.kind ?? "venom"] : BRAIN.leash) * s * (1 + 0.2 * f.small) * near, dx = f.x - f.cx, up = f.y + BRAIN.feet * s - f.cy, tight = near < 0.995 || near > 1.005;
      drift = approach(drift, (f.cx - wasX) / dt, 10, dt);
      trail = clamp(trail, f.cx - 36 * s, f.cx + 36 * s); // rê hẳn một đoạn mới đổi bên, tay rung qua lại thì không
      if (Math.abs(drift) > 90) { if (Math.abs(f.cx - trail) > 35 * s) side = f.cx > trail ? -1 : 1; } else if (Math.abs(dx) > 8 * s) side = dx < 0 ? -1 : 1;
      if (bounds && f.cx - r < bounds.x + 34 * s) side = 1; else if (bounds && f.cx + r > bounds.x + bounds.width - 34 * s) side = -1;
      cross = approach(cross, side, 9, dt); // đổi bên thì vòng sang từ tốn chứ không phóng qua
      tx = f.cx + cross * clamp(dx * side, r * (tight ? 0.97 : 0.8), r * (tight ? 1.03 : 1.2)); ty = f.cy - BRAIN.feet * s + clamp(up, -9 * s, 9 * s);
    }
    if (bounds) {
      const m = 34 * o.scale; // phía trên chừa đủ tai và bong bóng lời
      tx = clamp(tx, bounds.x + m, bounds.x + bounds.width - m); ty = clamp(ty, bounds.y + 68 * o.scale, bounds.y + bounds.height - m);
    }
    wasX = f.cx;
    const far = Math.hypot(tx - f.x, ty - f.y), w = f.act === "dizzy" ? 3 : 11.5 + Math.min(9, far * 0.035), n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n, x0 = f.x, y0 = f.y;
    for (let i = 0; i < n; i++) {
      f.vx += ((tx - f.x) * w * w - f.vx * 1.8 * w) * h; f.vy += ((ty - f.y) * w * w - f.vy * 1.8 * w) * h;
      f.x += f.vx * h; f.y += f.vy * h;
    }
    // dây ngắn: hình con trỏ chỉ rộng chừng đó; thu dây dần chứ không giật về
    const dx = f.x - f.cx, dy = f.y - f.cy, d = Math.hypot(dx, dy), max = 72 * o.scale;
    if (!o.tether) rope = Infinity;
    else { rope = Math.max(max, Math.min(d, rope === Infinity ? d : approach(rope, max, 14, dt))); if (d > rope) { f.x = f.cx + (dx / d) * rope; f.y = f.cy + (dy / d) * rope; f.vx = approach(f.vx, (f.x - x0) / dt, 20, dt); f.vy = approach(f.vy, (f.y - y0) / dt, 20, dt); } }
    if (far < 0.3 && Math.hypot(f.vx, f.vy) < 2) { f.vx = 0; f.vy = 0; }
  }

  return {
    get frame() { return f; },
    options(n) { o = n; f.calm = n.calm; busy = 0.6; },
    room(b) { bounds = b; },
    pointer(x, y, t) {
      if (!seen) { seen = true; f.cx = f.gx = wasX = trail = x; f.cy = f.gy = y; f.x = x - 48 * o.scale; f.y = y - BRAIN.feet * o.scale; return; }
      const d = Math.hypot(x - f.cx, y - f.cy);
      if (d === 0) return;
      f.cx = x; f.cy = y; busy = 0.25; stroll = null; dodge = dodge > 0 && d > 30 ? 0 : dodge;
      // nhích nhẹ sau một lúc yên: giống con mồi, dễ khơi bản năng rình
      if (idle > 0.25 && d < 26) prey = Math.min(1, prey + 0.24); else if (d > 60) prey = 0;
      // rung một hai điểm ảnh không đánh thức
      moved += d;
      if (moved > 5) { moved = 0; rouse(); if (!(whim === "stalk" && d < 14)) drop(); } // con mồi nhúc nhích thì rình tiếp
      if (held && !held.far && Math.hypot(x - held.x, y - held.y) > BRAIN.dragPx) held.far = true;
      arrived = true;
      const s = held ? null : shake.add(x, y, t);
      if (s && !o.calm && timed !== "dizzy" && !(s === "soft" && timed === "purr")) start(s === "hard" ? "dizzy" : "purr");
    },
    button(b, down) {
      busy = 0.7;
      if (!down) { if (b === "left") held = null; return; }
      rouse();
      if (timed === "wake" || timed === "purr") timed = null;
      if (b === "left") held = { at: 0, x: f.cx, y: f.cy, far: false };
      dodge = b === "right" ? 4 : 0;
      if (hits.length < 3) hits.push(b);
      if (++clicks > 6) f.wary = Math.min(1, f.wary + 0.25);
      drop();
    },
    wheel(n) { rouse(); wheel = clamp(wheel + n, -8, 8); busy = 0.5; },
    shape(s) { if (s !== shape) { shape = s; busy = 0.5; } },
    volume() { rouse(); if (timed !== "dizzy" && timed !== "roar") start("roar"); },
    demo(d) {
      drop(); dodge = 0; idle = 0; held = null; forced = null; stroll = null; busy = 1;
      if (d === "left" || d === "right" || d === "middle") hits.push(d);
      else if (d === "roar" || d === "purr" || d === "dizzy") start(d);
      else if (d === "sleep") { timed = null; idle = o.sleepSec; }
      else if (d === "play") { timed = null; whimWas = whim ?? whimWas; idle = 1; begin(choose()); }
      else if (d === "move") stroll = { t: 0, x: f.cx, y: f.cy };
      else { timed = null; if (d === "scroll") wheel = 8; forced = { act: d, left: d === "charge" ? 1.6 : 2.4 }; }
    },
    force(w) { timed = null; forced = null; held = null; idle = 1; begin(w); },
    alive(on) { living = on; busy = 1; },
    step(dt) {
      dt = clamp(dt, 0.001, 0.25);
      f.dt = dt; f.at += dt;
      busy = Math.max(0, busy - dt); dodge = Math.max(0, dodge - dt); f.aside = dodge > 0;
      if (stroll) {
        stroll.t += dt;
        const a = stroll.t * 2.6, r = Math.min(1, stroll.t * 2) * 85;
        f.cx = stroll.x + Math.sin(a) * r; f.cy = stroll.y + Math.sin(2 * a) * r * 0.35; busy = 0.3;
        if (stroll.t > 4.8) { f.cx = stroll.x; f.cy = stroll.y; stroll = null; }
      }
      // giữ chuột, chờ máy, đang làm trò: không tính là nghỉ
      if (!held && !timed && !forced && !stroll && shape !== "wait") idle += dt;
      wheel *= Math.exp(-3.2 * dt);
      f.spin = approach(f.spin, forced?.act === "scroll" ? 2.2 : clamp(wheel * 0.7, -3.5, 3.5), 10, dt);
      if (Math.abs(f.spin) < 0.02 && Math.abs(wheel) < 0.02) { f.spin = 0; wheel = 0; }
      go(decide(dt)); think(dt);
      follow(dt);
      f.charge = f.act === "charge" ? Math.min(1, f.charge + dt / 1.2) : approach(f.charge, 0, 14, dt);
      f.life = approach(f.life, living ? 1.02 : -0.03, living ? 4.5 : 9, dt); f.life = clamp(f.life, 0, 1);
      f.curl = approach(f.curl, f.act === "sleep" ? 1 : f.act === "rest" ? 0.5 : 0, f.act === "wake" ? 6 : 2.4, dt);
      f.small = approach(f.small, shape === "hidden" ? 1 : dodge > 0 ? 0.6 : shape === "text" ? 0.45 : 0, 6, dt);
      f.hits = hits; hits = [];
      return f;
    },
    pace() {
      if (!living) return f.life > 0 ? 16 : 0;
      if (busy > 0 || whim || timed || forced || held || stroll || f.life < 1 || f.spin !== 0 || hits.length || Math.hypot(f.vx, f.vy) > 6) return 16;
      if (shape === "wait" && idle < o.sleepSec) return 25;
      // chó vẫy đuôi và thở luôn nên cần nhịp dày hơn hai con kia; rảnh lâu thì cả ba thưa dần
      const lively = o.kind === "dog" && !o.calm;
      if (idle < BRAIN.calmSec) return lively ? 16 : 33;
      if (idle < curlAt()) return lively ? 33 : 50;
      if (idle < o.sleepSec) return lively ? 50 : 80;
      return idle < o.sleepSec + BRAIN.deepSec ? 125 : 0;
    },
  };
}

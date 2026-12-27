// Mô phỏng sợi Venom: lò xo bậc hai khi phóng, dây Verlet, quấn vòng quanh con trỏ, kéo mảnh rồi đứt. Thuần:
// thời gian và ngẫu nhiên nhận từ ngoài. Mọi bộ đệm cấp phát một lần khi tạo, step() không cấp phát.
//
// Chuyển động và hình dạng phỏng theo "venom-button" (https://exteestudio.github.io/venom-button/), vẽ lại bằng 2D.
// MIT License. Copyright (c) 2026 exteestudio. Permission is hereby granted, free of charge, to any person obtaining
// a copy of this software and associated documentation files (the "Software"), to deal in the Software without
// restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
// and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
// following conditions: The above copyright notice and this permission notice shall be included in all copies or
// substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
// NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
// SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
import { loopDiff, nearest, perimeter, pointAtInto, type VenomBody, type VenomEdge, type VenomPoint, type VenomRect } from "./venom-geometry";
import { VENOM } from "./venom-scene";

export type VenomPhase = "idle" | "probe" | "seek" | "grab" | "snap" | "retract";
export type VenomKind = "reach" | "micro" | "probe" | "piece";

export const VENOM_POINTS = 12;
export const VENOM_COIL = 24;
export const VENOM_REACH = 6;
const POOL = 20, MICRO_MAX = 4, RIPPLES = 4, WEB_AT = [0.16, 0.32, 0.5, 0.68] as const;
export const VENOM_WEBS = (VENOM_REACH - 1) * WEB_AT.length;
export const VENOM_SPIKES = 14;

export interface VenomStrand {
  on: boolean; kind: VenomKind; state: "grow" | "held" | "recoil";
  /** x,y xen kẽ, điểm 0 ở gốc (mảnh đầu sau khi đứt: ở con trỏ) */
  pts: Float32Array; rad: Float32Array;
  /** vòng quấn quanh con trỏ; coilN = 0 là không có. front[i] = 1: đoạn i nằm phía trước mũi tên */
  coil: Float32Array; front: Uint8Array; coilN: number;
  /** độ tách của tơ mảnh dọc sợi (px) */
  fray: number;
  /** chỗ gốc kéo bề mặt thành hình nón; 0 là không có */
  flare: number; edge: VenomEdge;
  /** dãn = khoảng cách hai đầu / chiều dài nghỉ */
  stretch: number;
}
export interface VenomRipple { on: boolean; age: number; s: number; height: number; a: VenomEdge; b: VenomEdge }
/** gai nhọn còn lại trên mép sau khi đứt: đáy (x, y) ± (bx, by), đỉnh (tx, ty) */
export interface VenomSpike { on: boolean; age: number; life: number; s: number; lean: number; max: number; half: number; x: number; y: number; bx: number; by: number; tx: number; ty: number }
/** khối nhớt bọc đuôi mũi tên; r = 0 là không có */
export interface VenomKnot { x: number; y: number; r: number; wob: number }
/** `grab: false`: chỉ thò tua nhỏ về phía con trỏ chứ không phóng sợi quấn; `most`: số sợi quấn tối đa lúc này. Đảo không đặt hai mục này. */
export interface VenomStep { dt: number; t: number; body: VenomBody; cursor: VenomPoint | null; live: boolean; room: VenomRect; grab?: boolean; most?: number }
export interface VenomSim {
  readonly phase: VenomPhase;
  readonly strands: readonly VenomStrand[];
  /** 6 số mỗi cầu: đầu, điểm điều khiển, cuối */
  readonly webs: Float32Array;
  readonly webCount: number;
  readonly ripples: readonly VenomRipple[];
  readonly spikes: readonly VenomSpike[];
  readonly knot: VenomKnot;
  /** đang phóng, đứt hoặc rút: cần vẽ ở nhịp nhanh */
  readonly urgent: boolean;
  /** Hình bao mọi thứ sẽ vẽ; null khi không có gì. Đối tượng trả về được dùng lại ở lần gọi sau. */
  bounds(): VenomRect | null;
  /** true khi không còn gì để vẽ: vòng vẽ được phép dừng. */
  atRest(): boolean;
  /** Nhú 2–3 tua ở một chỗ ngẫu nhiên, trôi dọc mép rồi lặn. */
  probe(body: VenomBody): void;
  /** dựng một vòng gai quanh thân */
  bristle(body: VenomBody): void;
  step(i: VenomStep): void;
}

interface Strand extends VenomStrand {
  prev: Float32Array; s: number; lat: number; slot: number; pin: "anchor" | "cursor";
  u: number; ud: number; rest: number; vol: number; len: number; pinch: number;
  neckS: number; side: number; wig: number; wave: number; snapMul: number; lenMul: number;
  life: number; ttl: number; size: number; delay: number; back: number;
  /** quấn: tiến độ 0..1, -1 là không quấn */
  prog: number; turn: number;
}

const N = VENOM_POINTS, LAST = N - 1, W = VENOM_COIL, H = 1 / 120, ITER = 4, G = 900, PAD = 12, INSET = 6;
const LATS = [0, 17, -17, 32, -32, 46] as const, LAT_ORDER = [4, 2, 0, 1, 3, 5] as const;
/** Trục mũi tên chuột của Windows: từ đầu nhọn chĩa xuống hơi lệch phải. Vòng quấn nằm dọc trục, chừa đầu nhọn. */
const AX = 0.42, AY = 0.91;
const STATION = [12, 17, 22, 14.5, 19.5, 25] as const, WIDE = [10.5, 11.5, 9, 12.5, 10, 7.5] as const, TILT = [0.2, -0.4, 0.45, -0.15, 0.35, -0.45] as const;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const ease = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const toward = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);
const newEdge = (): VenomEdge => ({ x: 0, y: 0, nx: 0, ny: -1 });

function blank(): Strand {
  return {
    on: false, kind: "reach", state: "grow", pts: new Float32Array(2 * N), prev: new Float32Array(2 * N), rad: new Float32Array(N),
    coil: new Float32Array(2 * W), front: new Uint8Array(W), coilN: 0, fray: 0, flare: 0, edge: newEdge(), stretch: 1,
    s: 0, lat: 0, slot: 0, pin: "anchor", u: 0, ud: 0, rest: 0.4, vol: 0, len: 0, pinch: 0,
    neckS: 0.5, side: 1, wig: 1, wave: 0, snapMul: 1, lenMul: 1, life: 0, ttl: 0, size: 1, delay: 0, back: 0, prog: -1, turn: 1,
  };
}

export function createVenom(rand: () => number): VenomSim {
  const pool: Strand[] = Array.from({ length: POOL }, blank);
  const ripples: VenomRipple[] = Array.from({ length: RIPPLES }, () => ({ on: false, age: 0, s: 0, height: 0, a: newEdge(), b: newEdge() }));
  const webs = new Float32Array(VENOM_WEBS * 6);
  let webCount = 0;
  const spikes: VenomSpike[] = Array.from({ length: VENOM_SPIKES }, () => ({ on: false, age: 0, life: 1, s: 0, lean: 0, max: 0, half: 0, x: 0, y: 0, bx: 0, by: 0, tx: 0, ty: 0 }));
  const knot: VenomKnot = { x: 0, y: 0, r: 0, wob: 0 };
  let lastBurst = -1;
  const box: VenomRect = { x: 0, y: 0, w: 0, h: 0 };
  const tmpPts = new Float32Array(2 * N), tmpPrev = new Float32Array(2 * N), cum = new Float32Array(N);
  const bySlot: (Strand | null)[] = [null, null, null, null, null, null];
  const at = newEdge();
  let clock = 0, lastSpawn = -1, lastMicro = -1, lastSnap = -1, probeFrom = rand();

  const between = (a: number, b: number) => a + rand() * (b - a);
  const free = (): Strand | null => { for (const s of pool) if (!s.on) return s; return null; };

  function root(st: Strand, body: VenomBody): void {
    pointAtInto(body, st.s, st.edge);
  }

  function spawn(kind: VenomKind, body: VenomBody, s: number): Strand | null {
    const st = free();
    if (!st) return null;
    st.on = true; st.kind = kind; st.state = "grow"; st.pin = "anchor"; st.s = s;
    st.u = 0; st.ud = 0; st.pinch = 0; st.len = 0; st.life = 0; st.back = 0;
    st.stretch = 1; st.fray = 0; st.flare = 0; st.coilN = 0; st.prog = -1; st.rest = 0.4; st.delay = 0;
    st.neckS = between(0.42, 0.62); st.side = rand() < 0.5 ? -1 : 1; st.wig = between(0.5, 1.2); st.wave = between(0, 100);
    st.snapMul = between(0.8, 1.35); st.lenMul = between(0.9, 1.1);
    root(st, body);
    const e = st.edge;
    for (let i = 0; i < N; i++) {
      st.pts[2 * i] = st.prev[2 * i] = e.x + e.nx * (i * 0.4 - INSET);
      st.pts[2 * i + 1] = st.prev[2 * i + 1] = e.y + e.ny * (i * 0.4 - INSET);
    }
    st.rad.fill(1);
    return st;
  }

  function spawnReach(body: VenomBody, at_: number): void {
    let slot = 0;
    for (; slot < VENOM_REACH; slot++) if (!pool.some((s) => s.on && s.kind === "reach" && s.slot === slot)) break;
    if (slot === VENOM_REACH) return;
    const lat = LATS[slot]! + between(-3, 3);
    const st = spawn("reach", body, at_ + lat);
    if (!st) return;
    st.slot = slot; st.lat = lat; st.vol = Math.PI * 3.2 * 3.2 * 75; st.turn = slot % 2 ? -1 : 1;
  }

  function probe(body: VenomBody): void {
    const n = rand() < 0.5 ? 2 : 3, dir = rand() < 0.5 ? -1 : 1;
    // mỗi lần một chỗ khác: cách lần trước ít nhất một phần tư vòng
    probeFrom = (probeFrom + between(0.25, 0.75)) % 1;
    const base = probeFrom * perimeter(body);
    for (let i = 0; i < n; i++) {
      const st = spawn("probe", body, base + (i - (n - 1) / 2) * 9 + between(-2, 2));
      if (!st) return;
      st.side = dir; st.size = between(9, 17); st.ttl = between(0.8, 1.1); st.delay = i * 0.07; st.vol = Math.PI * 1.1 * 1.1 * 18;
    }
  }

  function addRipple(s: number): void {
    let slot = ripples[0]!;
    for (const r of ripples) { if (!r.on) { slot = r; break; } if (r.age > slot.age) slot = r; }
    slot.on = true; slot.age = 0; slot.s = s; slot.height = 0;
  }

  function addSpike(s: number, max: number, lean: number): void {
    let slot = spikes[0]!;
    for (const k of spikes) { if (!k.on) { slot = k; break; } if (k.age > slot.age) slot = k; }
    slot.on = true; slot.age = 0; slot.life = between(2.2, 3); slot.s = s; slot.max = max; slot.lean = lean; slot.half = between(3.8, 5.5);
  }

  /** một chùm gai: vài cái dài quanh chỗ đứt, còn lại rải khắp mép (mép trên sát màn hình nên gai nghiêng) */
  function burst(body: VenomBody, s: number): void {
    lastBurst = clock;
    for (let i = 0; i < 5; i++) addSpike(s + (i - 2) * 13 + between(-3, 3), between(11, 19), (i - 2) * 0.22 + between(-0.15, 0.15));
    const flat = body.w - 2 * Math.min(body.r, body.w / 2, body.h / 2);
    for (let i = 0; i < 5; i++) addSpike((flat * (i + 0.5)) / 5 + between(-4, 4), between(12, 16), (i < 2 ? -1 : i > 2 ? 1 : rand() < 0.5 ? -1 : 1) * between(0.6, 0.95));
    for (let side = -1; side <= 1; side += 2) addSpike(flat / 2 + side * (flat / 2 + body.h * 0.9), between(10, 16), side * between(0, 0.4));
  }

  function stepSpikes(dt: number, body: VenomBody, room: VenomRect): void {
    for (const k of spikes) {
      if (!k.on) continue;
      k.age += dt;
      if (k.age >= k.life) { k.on = false; continue; }
      pointAtInto(body, k.s, at);
      const cs = Math.cos(k.lean), sn = Math.sin(k.lean);
      const dx = at.nx * cs - at.ny * sn, dy = at.nx * sn + at.ny * cs;
      // vọt ra trong 90 ms, đứng yên, rồi thụt vào ở phần ba cuối đời
      let len = k.max * ease(0, 0.09, k.age) * (1 - ease(k.life * 0.65, k.life, k.age));
      if (dy < -0.01) len = Math.min(len, Math.max(0, at.y - room.y - 0.5) / -dy);
      k.x = at.x; k.y = at.y; k.bx = -at.ny * k.half; k.by = at.nx * k.half;
      k.tx = at.x + dx * len; k.ty = at.y + dy * len;
    }
  }

  function release(st: Strand): void {
    st.kind = "piece"; st.state = "recoil"; st.back = 0; st.pinch = 0;
  }

  /** giữ lại `L` px đầu của đường gấp khúc, rải lại lên mọi điểm */
  function truncate(st: Strand, L: number): void {
    const { pts, prev } = st;
    cum[0] = 0;
    for (let i = 1; i < N; i++) cum[i] = cum[i - 1]! + Math.hypot(pts[2 * i]! - pts[2 * i - 2]!, pts[2 * i + 1]! - pts[2 * i - 1]!);
    if (cum[LAST]! < 1e-3 || L >= cum[LAST]!) return;
    let k = 0;
    for (let j = 0; j < N; j++) {
      const target = (L * j) / LAST;
      while (k < N - 2 && cum[k + 1]! < target) k++;
      const t = clamp((target - cum[k]!) / Math.max(cum[k + 1]! - cum[k]!, 1e-6), 0, 1);
      for (let c = 0; c < 2; c++) {
        tmpPts[2 * j + c] = pts[2 * k + c]! * (1 - t) + pts[2 * k + 2 + c]! * t;
        tmpPrev[2 * j + c] = prev[2 * k + c]! * (1 - t) + prev[2 * k + 2 + c]! * t;
      }
    }
    pts.set(tmpPts); prev.set(tmpPrev);
  }

  /** ghi đoạn [a, b] (chỉ số điểm, có thể ngược) của `from` vào `to` */
  function resample(from: Float32Array, to: Float32Array, a: number, b: number): void {
    for (let j = 0; j < N; j++) {
      const f = a + ((b - a) * j) / LAST, i0 = clamp(Math.floor(f), 0, N - 2), t = f - i0;
      for (let c = 0; c < 2; c++) tmpPts[2 * j + c] = from[2 * i0 + c]! * (1 - t) + from[2 * i0 + 2 + c]! * t;
    }
    to.set(tmpPts);
  }

  /** thắt đứt ở cổ: gốc quất về bề mặt, nửa đầu co về vòng quấn rồi tuột ra */
  function split(st: Strand, body: VenomBody): void {
    if (lastBurst < 0 || clock - lastBurst > 0.7) burst(body, st.s); else addSpike(st.s + between(-6, 6), between(12, 20), between(-0.4, 0.4));
    const k = st.neckS * LAST, len = st.len, vol = st.vol;
    const tip = free();
    if (tip) {
      tip.on = true; tip.pin = "cursor"; tip.slot = st.slot; tip.lat = st.lat; tip.s = st.s; tip.turn = st.turn;
      tip.wave = st.wave; tip.neckS = st.neckS; tip.life = st.life; tip.prog = st.prog; tip.flare = 0; tip.fray = 0; tip.coilN = 0;
      resample(st.pts, tip.pts, LAST, k); resample(st.prev, tip.prev, LAST, k);
      tip.len = len * (1 - st.neckS); tip.rest = tip.len / LAST; tip.vol = vol * (1 - st.neckS); tip.stretch = 1;
      release(tip);
    }
    resample(st.pts, st.pts, 0, k); resample(st.prev, st.prev, 0, k);
    st.len = len * st.neckS; st.rest = st.len / LAST; st.vol = vol * st.neckS; st.prog = -1; st.coilN = 0; st.stretch = 1;
    release(st);
    addRipple(st.s);
    lastSnap = clock;
  }

  /** điểm trên vòng quấn; f = 0 là chỗ sợi tới. Vòng elip quanh trục mũi tên. */
  function coil(st: Strand, c: VenomPoint): void {
    const k = st.slot, turns = 1.05, prog = clamp(st.prog, 0, 1);
    const ux = AX, uy = AY, nx = -uy, ny = ux, cs = Math.cos(TILT[k]!), sn = Math.sin(TILT[k]!);
    // phía sợi tới
    const th0 = (st.edge.x - c.x) * nx + (st.edge.y - c.y) * ny > 0 ? 0 : Math.PI;
    const hw = WIDE[k]!, minor = 4;
    for (let j = 0; j < W; j++) {
      const f = j / (W - 1), th = th0 + st.turn * f * turns * 2 * Math.PI * prog + Math.sin(clock * 1.4 + st.wave) * 0.25;
      const t = STATION[k]! + f * prog * 3, a = Math.cos(th) * hw, b = Math.sin(th) * minor;
      st.coil[2 * j] = c.x + ux * t + nx * (a * cs - b * sn) + ux * (a * sn + b * cs);
      st.coil[2 * j + 1] = c.y + uy * t + ny * (a * cs - b * sn) + uy * (a * sn + b * cs);
      st.front[j] = Math.sin(th) > 0 ? 1 : 0;
    }
    st.coilN = prog > 0.04 ? W : 0;
  }

  function physics(st: Strand, h: number, i_: VenomStep, d: number, near: number, cs: number): void {
    const { body, cursor, room } = i_;
    st.life += h;
    if (st.prog >= 0) {
      if (st.state === "held") st.prog += (1 - st.prog) * toward(h, 10);
      else if (st.state === "recoil") {
        st.prog -= h * 5;
        if (st.prog <= 0) { st.prog = -1; st.coilN = 0; }
      }
      if (st.prog >= 0 && cursor) coil(st, cursor);
    }
    const pts = st.pts, prev = st.prev;
    let rx: number, ry: number;
    if (st.pin === "anchor") {
      root(st, body);
      rx = st.edge.x - st.edge.nx * INSET; ry = st.edge.y - st.edge.ny * INSET;
    } else if (st.coilN > 0) { rx = st.coil[0]!; ry = st.coil[1]!; }
    else { st.on = false; return; }

    // đầu sợi muốn tới đâu
    let pinned = false, tx = 0, ty = 0;
    if (st.kind === "reach" && st.state !== "recoil" && cursor) {
      if (st.prog < 0) st.prog = 0;
      if (st.coilN === 0) coil(st, cursor);
      // tới mép vòng quấn: chỗ bắt đầu của cuộn
      const th = (st.edge.x - cursor.x) * -AY + (st.edge.y - cursor.y) * AX > 0 ? 1 : -1;
      tx = st.coilN ? st.coil[0]! : cursor.x + AX * STATION[st.slot]! - AY * th * WIDE[st.slot]!;
      ty = st.coilN ? st.coil[1]! : cursor.y + AY * STATION[st.slot]! + AX * th * WIDE[st.slot]!;
      const L0 = Math.hypot(tx - rx, ty - ry);
      if (st.state === "grow") {
        // lò xo bậc hai: f = 4,4 Hz, giảm chấn 0,5; 45 ms đầu kéo ngược lại để lấy đà
        const z = 0.5, w = 2 * Math.PI * 4.4, goal = st.life < 0.045 ? -0.25 : 1;
        st.ud += h * ((goal - st.u) * w * w - 2 * z * w * st.ud);
        st.u += h * st.ud;
        const uc = clamp(st.u, 0, 1), L2 = L0 || 1;
        const lat = st.side * st.wig * Math.sin(Math.PI * uc) * Math.min(L2 * 0.3, 30);
        const gx = rx + (tx - rx) * st.u - ((ty - ry) / L2) * lat;
        ty = ry + (ty - ry) * st.u + ((tx - rx) / L2) * lat;
        tx = gx;
        st.rest = (Math.max(4, L0 * Math.max(st.u, 0.03)) * 1.05) / LAST;
        if (st.u > 0.85 && Math.abs(st.ud) < 1.6) st.state = "held";
      } else {
        // gốc bò dần về phía con trỏ
        st.s += loopDiff(body, st.s, cs + st.lat) * toward(h, 1.4);
        let Lr = st.rest * LAST;
        if (L0 < Lr * 1.03) Lr += (L0 * 1.03 - Lr) * toward(h, 3.5); // thu phần chùng
        else Lr += (L0 - Lr) * toward(h, 0.25); // chảy nhớt
        st.rest = Lr / LAST;
        st.stretch = L0 / Math.max(Lr, 1);
        if (!st.pinch && (st.stretch > VENOM.snap * st.snapMul || L0 > VENOM.maxLen * st.lenMul)) st.pinch = 1e-4;
      }
      pinned = true;
    } else if (st.kind === "micro" && st.state !== "recoil" && cursor) {
      st.s += loopDiff(body, st.s, cs + st.lat) * toward(h, 2);
      const dx = cursor.x - rx, dy = cursor.y - ry, dl = Math.hypot(dx, dy) || 1;
      let ux = st.edge.nx * 0.3 + (dx / dl) * 0.7, uy = st.edge.ny * 0.3 + (dy / dl) * 0.7;
      const ul = Math.hypot(ux, uy) || 1;
      ux /= ul; uy /= ul;
      const len = Math.min(INSET + (6 + 24 * near) * st.size, Math.max(INSET, dl - 10)), sway = Math.sin(clock * 3 + st.wave) * 4;
      const k = Math.min(1, st.life * 6);
      tx = rx + ux * len * k - uy * sway * k; ty = ry + uy * len * k + ux * sway * k;
      st.rest = (Math.hypot(tx - rx, ty - ry) * 1.08) / LAST;
      pinned = true;
      if (st.life > st.ttl || d >= VENOM.sense) release(st);
    } else if (st.kind === "probe" && st.state !== "recoil") {
      // nhú lên, trôi dọc mép, lặn xuống
      const f = clamp((st.life - st.delay) / st.ttl, 0, 1), wave = Math.sin(Math.PI * f);
      const glide = st.side * (f - 0.3) * 20, out = INSET + 2 + st.size * wave;
      tx = rx + st.edge.nx * out - st.edge.ny * glide; ty = ry + st.edge.ny * out + st.edge.nx * glide;
      st.rest = (Math.hypot(tx - rx, ty - ry) * 1.1) / LAST;
      pinned = true;
      if (st.life > st.ttl + st.delay) release(st);
    } else if (st.state === "recoil") {
      st.back += h;
      // co như dây chun: nhanh lúc đầu, êm khi nhập lại thân
      const L = Math.max(0, st.len * Math.exp(-h * 9) - (st.pin === "cursor" ? 160 : 110) * h);
      truncate(st, L);
      st.len = L; st.rest = L / LAST;
    } else release(st);

    if (st.pinch > 0 && st.kind === "reach") {
      st.pinch += h / 0.1;
      if (st.pinch >= 1) { split(st, body); return; }
    }

    const damp = st.state === "recoil" ? 0.9 : 0.95;
    const ex = pts[2 * LAST]! - rx, ey = pts[2 * LAST + 1]! - ry, el = Math.hypot(ex, ey) || 1;
    const amp = st.state === "recoil" ? 0 : 600 * clamp(1.35 - st.stretch, 0.15, 1) * (st.state === "grow" ? 0.4 : 1);
    const mag = (st.kind === "reach" || st.kind === "micro") && cursor ? 1400 * h * h : 0;
    const gy = st.kind === "probe" ? 0 : G * h * h;
    for (let i = 1; i < N; i++) {
      const sp = i / LAST, env = Math.sin(Math.PI * sp);
      const x = pts[2 * i]!, y = pts[2 * i + 1]!;
      const w = Math.sin(sp * 8.5 - clock * 7.5 + st.wave) * env * amp * h * h;
      let nx = x + (x - prev[2 * i]!) * damp - (ey / el) * w, ny = y + (y - prev[2 * i + 1]!) * damp + (ex / el) * w + gy;
      if (mag) {
        const mx = cursor!.x - x, my = cursor!.y - y, ml = Math.hypot(mx, my) || 1;
        nx += (mx / ml) * mag * env; ny += (my / ml) * mag * env;
      }
      prev[2 * i] = x; prev[2 * i + 1] = y; pts[2 * i] = nx; pts[2 * i + 1] = ny;
    }

    const rest = Math.max(st.rest, 0.05), end = pinned ? LAST : N;
    for (let it = 0; it < ITER; it++) {
      pts[0] = rx; pts[1] = ry;
      if (pinned) { pts[2 * LAST] = tx; pts[2 * LAST + 1] = ty; }
      for (let i = 0; i < LAST; i++) {
        const a = 2 * i, b = a + 2;
        const dx = pts[b]! - pts[a]!, dy = pts[b + 1]! - pts[a + 1]!, len = Math.hypot(dx, dy) || 1e-6;
        const wa = i === 0 ? 0 : 1, wb = i + 1 === end ? 0 : 1, sum = wa + wb;
        if (!sum) continue;
        const diff = (((len - rest) / len) * 0.95) / sum;
        pts[a] = pts[a]! + dx * diff * wa; pts[a + 1] = pts[a + 1]! + dy * diff * wa;
        pts[b] = pts[b]! - dx * diff * wb; pts[b + 1] = pts[b + 1]! - dy * diff * wb;
      }
      // chống gãy gập
      for (let i = 1; i < LAST; i++) {
        pts[2 * i] = pts[2 * i]! + ((pts[2 * i - 2]! + pts[2 * i + 2]!) / 2 - pts[2 * i]!) * 0.08;
        pts[2 * i + 1] = pts[2 * i + 1]! + ((pts[2 * i - 1]! + pts[2 * i + 3]!) / 2 - pts[2 * i + 1]!) * 0.08;
      }
    }
    for (let i = 0; i < N; i++) {
      pts[2 * i] = clamp(pts[2 * i]!, room.x, room.x + room.w);
      pts[2 * i + 1] = clamp(pts[2 * i + 1]!, room.y, room.y + room.h);
    }
    if (st.state === "recoil" && (st.len < 7 || st.back > 0.7)) {
      st.on = false;
      if (st.pin === "anchor" && st.slot >= 0 && st.vol > 400) addRipple(st.s);
    }
  }

  /** bán kính: giữ thể tích nên kéo dài thì mảnh đi; loe ở gốc, thắt cổ và kết hạt khi sắp đứt */
  function shape(st: Strand, dt: number, room: VenomRect): void {
    const p = st.pts;
    let L = 0;
    for (let i = 1; i < N; i++) L += Math.hypot(p[2 * i]! - p[2 * i - 2]!, p[2 * i + 1]! - p[2 * i - 1]!);
    st.len = L;
    const mean = clamp(Math.sqrt(st.vol / (Math.PI * Math.max(L, 8))), st.kind === "reach" ? 2.3 : 0.55, 5);
    const held = st.kind === "reach" && st.state === "held";
    const neck = (held ? clamp((st.stretch - 1.2) / 1.6, 0, 0.55) : 0) * (1 - st.pinch) + st.pinch * 0.96;
    const bead = held ? clamp((st.stretch - 1.3) / 0.6, 0, 1) : 0;
    const freq = L / (9 * Math.max(mean, 0.8));
    const cap = st.state === "recoil" ? Math.min(0.8, st.back * 3) : 0;
    const thin = st.kind === "micro" || st.kind === "probe" || st.prog >= 0;
    for (let i = 0; i < N; i++) {
      const sp = i / LAST;
      let r = mean * (st.pin === "cursor" ? 0.7 : 1 + 0.9 * Math.exp(-sp / 0.12));
      r *= thin ? 1 - (st.kind === "reach" ? 0.25 : 0.55) * ease(0.5, 1, sp) : 1 + (0.5 + cap) * Math.exp(-(1 - sp) / 0.07);
      r *= 1 - neck * Math.exp(-(((sp - st.neckS) / 0.16) ** 2));
      r *= 1 + bead * 0.35 * Math.sin(sp * Math.PI * 2 * freq + st.wave);
      st.rad[i] = Math.max(r, 0.35);
    }
    st.fray = held ? clamp((st.stretch - 0.8) * 16, 0, 8) * clamp((st.life - 0.35) * 3, 0, 1) : 0;
    const want = st.kind === "reach" && st.pin === "anchor" ? 4 + 5 * clamp(st.stretch - 1, 0, 1) : 0;
    st.flare += (want - st.flare) * toward(dt, 9);
    // mép trên đảo chỉ cách mép màn hình vài px
    if (st.coilN) for (let i = 0; i < W; i++) {
      st.coil[2 * i] = clamp(st.coil[2 * i]!, room.x, room.x + room.w);
      st.coil[2 * i + 1] = clamp(st.coil[2 * i + 1]!, room.y, room.y + room.h);
    }
  }

  /** cầu tơ giữa hai sợi kề nhau đang bám, võng về phía thân */
  function weave(): void {
    webCount = 0;
    bySlot.fill(null);
    for (const s of pool) if (s.on && s.kind === "reach" && s.state === "held") bySlot[s.slot] = s;
    let a: Strand | null = null;
    for (const slot of LAT_ORDER) {
      const b: Strand | null = bySlot[slot] ?? null;
      if (!b) continue;
      if (a && Math.min(a.life, b.life) > 0.3 && Math.max(a.stretch, b.stretch) < 2.6) {
        for (const sp of WEB_AT) {
          const j = 2 * Math.round(sp * LAST);
          const ax = a.pts[j]!, ay = a.pts[j + 1]!, bx = b.pts[j]!, by = b.pts[j + 1]!;
          const dist = Math.hypot(bx - ax, by - ay);
          if (dist > 85 || dist < 3) continue;
          let mx = (ax + bx) / 2, my = (ay + by) / 2;
          const qx = (a.pts[0]! + b.pts[0]!) / 2 - mx, qy = (a.pts[1]! + b.pts[1]!) / 2 - my, ql = Math.hypot(qx, qy) || 1;
          const sag = Math.min(ql, dist * 0.4);
          mx += (qx / ql) * sag; my += (qy / ql) * sag;
          const o = 6 * webCount++;
          webs[o] = ax; webs[o + 1] = ay; webs[o + 2] = mx; webs[o + 3] = my; webs[o + 4] = bx; webs[o + 5] = by;
        }
      }
      a = b;
    }
  }

  const count = (kind: VenomKind) => { let n = 0; for (const s of pool) if (s.on && s.kind === kind && s.state !== "recoil") n++; return n; };
  const active = (s: { on: boolean }) => s.on;
  const rushing = (s: Strand) => s.on && (s.kind === "reach" ? s.state === "grow" || s.pinch > 0 : s.kind === "piece" && s.vol > 400);
  const atRest = () => !pool.some(active) && !ripples.some(active) && !spikes.some(active);

  return {
    get phase(): VenomPhase {
      let grab = false, seek = false, probing = false;
      for (const s of pool) {
        if (!s.on || s.state === "recoil") continue;
        if (s.kind === "reach") grab = true; else if (s.kind === "micro") seek = true; else if (s.kind === "probe") probing = true;
      }
      if (grab) return "grab";
      if (lastSnap >= 0 && clock - lastSnap < 0.6 && !atRest()) return "snap";
      return seek ? "seek" : probing ? "probe" : atRest() ? "idle" : "retract";
    },
    strands: pool,
    webs,
    get webCount() { return webCount; },
    ripples,
    spikes,
    knot,
    get urgent() { return pool.some(rushing); },
    atRest,
    probe,
    bristle(body) {
      const round = perimeter(body), turn = rand();
      for (let i = 0; i < 9; i++) addSpike(((i + turn + between(-0.2, 0.2)) / 9) * round, between(6, 11), between(-0.45, 0.45));
    },
    bounds() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const add = (x: number, y: number) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; };
      for (const s of pool) {
        if (!s.on) continue;
        for (let i = 0; i < N; i++) add(s.pts[2 * i]!, s.pts[2 * i + 1]!);
        for (let i = 0; i < s.coilN; i++) add(s.coil[2 * i]!, s.coil[2 * i + 1]!);
        if (s.flare > 0.3) add(s.edge.x, s.edge.y);
      }
      for (let i = 0; i < webCount; i++) add(webs[6 * i + 2]!, webs[6 * i + 3]!);
      for (const r of ripples) if (r.on) { add(r.a.x, r.a.y); add(r.b.x, r.b.y); }
      for (const k of spikes) if (k.on) { add(k.x, k.y); add(k.tx, k.ty); }
      if (knot.r > 0) { add(knot.x - knot.r, knot.y - knot.r * 1.3); add(knot.x + knot.r, knot.y + knot.r * 1.3); }
      if (x0 === Infinity) return null;
      box.x = x0 - PAD; box.y = y0 - PAD; box.w = x1 - x0 + 2 * PAD; box.h = y1 - y0 + 2 * PAD;
      return box;
    },
    step(i) {
      const { body, cursor, live, room } = i, grab = i.grab !== false;
      const dt = clamp(i.dt, 1 / 240, 1 / 14);
      const n = cursor ? nearest(body, cursor) : null;
      const d = n ? n.dist : Infinity;
      // con trỏ mất, vào vùng tránh hoặc chui vào thân: nuốt hết sợi
      if (!live || !cursor || d < -4) {
        for (const s of pool) if (s.on && s.state !== "recoil" && (s.kind === "reach" || s.kind === "micro")) release(s);
      } else if (n) {
        if (!grab) for (const s of pool) if (s.on && s.state !== "recoil" && s.kind === "reach") release(s);
        if (d < VENOM.reach && grab) {
          const want = Math.min(i.most ?? VENOM_REACH, Math.round(2 + (VENOM_REACH - 2) * ease(VENOM.reach, VENOM.reach * 0.4, d)));
          if (count("reach") < want && clock - lastSpawn >= between(0.03, 0.06) && (lastSnap < 0 || clock - lastSnap > 0.15)) { spawnReach(body, n.s); lastSpawn = clock; }
        } else if (d < VENOM.sense && count("reach") === 0 && count("micro") < Math.ceil(MICRO_MAX * ease(VENOM.sense, VENOM.reach, d)) && clock - lastMicro > between(0.04, 0.08)) {
          const lat = between(-40, 40), st = spawn("micro", body, n.s + lat);
          if (st) { st.lat = lat; st.slot = -1; st.size = between(0.6, 1.2); st.ttl = between(0.7, 1.9); st.vol = Math.PI * 1.1 * 1.1 * 22; }
          lastMicro = clock;
        }
      }
      const near = ease(VENOM.sense, VENOM.reach, d);
      const steps = Math.max(1, Math.ceil(dt / H - 1e-6)), h = dt / steps;
      for (let k = 0; k < steps; k++) {
        clock += h;
        for (const s of pool) if (s.on) physics(s, h, i, d, near, n ? n.s : 0);
      }
      for (const s of pool) if (s.on) shape(s, dt, room);
      let wound = 0;
      for (const s of pool) if (s.on && s.coilN) wound += clamp(s.prog, 0, 1);
      knot.r = cursor ? 11 * Math.min(1, wound / 2.5) : 0;
      if (cursor) { knot.x = cursor.x + AX * 19; knot.y = cursor.y + AY * 19; knot.wob = clock; }
      stepSpikes(dt, body, room);
      for (const r of ripples) {
        if (!r.on) continue;
        r.age += dt;
        if (r.age > 0.7) { r.on = false; continue; }
        // hai gợn chạy dọc mép về hai phía
        pointAtInto(body, r.s + r.age * 90 + 4, r.a);
        pointAtInto(body, r.s - r.age * 90 - 4, r.b);
        r.height = Math.max(0, Math.min(3.5 * (1 - r.age / 0.7), r.a.y - room.y - 1));
      }
      weave();
    },
  };
}

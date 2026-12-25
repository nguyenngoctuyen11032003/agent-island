// Máy trạng thái và mô phỏng dây Verlet cho sợi Venom. Thuần: thời gian và ngẫu nhiên nhận từ ngoài.
import { loopDiff, nearest, perimeter, pointAt, type VenomBody, type VenomPoint, type VenomRect } from "./venom-geometry";
import { VENOM } from "./venom-scene";

export type VenomPhase = "idle" | "seek" | "grab" | "snap" | "retract";

/** live = có con trỏ, không ở vùng tránh, cảnh đang active. settled = mọi sợi đã co hết. */
export function nextPhase(prev: VenomPhase, i: { d: number; live: boolean; settled: boolean }): VenomPhase {
  const near = i.live && i.d < VENOM.sense;
  switch (prev) {
    case "idle": return near ? "seek" : "idle";
    case "seek": return !i.live || i.d > VENOM.seekExit ? "retract" : i.d < VENOM.reach ? "grab" : "seek";
    case "grab": return !i.live ? "retract" : i.d > VENOM.release ? "snap" : "grab";
    case "snap": return i.settled ? "idle" : "snap";
    case "retract": return near ? "seek" : i.settled ? "idle" : "retract";
  }
}

export interface VenomCount { thick: number; hairs: number; webs: boolean }
export const VENOM_PILL: VenomCount = { thick: 5, hairs: 4, webs: true };
export const VENOM_ORB: VenomCount = { thick: 4, hairs: 3, webs: true };
export const VENOM_POINTS = 10;
export interface VenomStrand { hair: boolean; pts: Float32Array; rad: Float32Array }
export interface VenomSpike { x: number; y: number; nx: number; ny: number; len: number; base: number }
export interface VenomWeb { ax: number; ay: number; bx: number; by: number }
export interface VenomMound { x: number; y: number; nx: number; ny: number; height: number; width: number }
export interface VenomSim {
  readonly phase: VenomPhase;
  readonly strands: readonly VenomStrand[];
  readonly webs: readonly VenomWeb[];
  readonly spikes: readonly VenomSpike[];
  readonly mound: VenomMound | null;
  /** Hình bao mọi thứ sẽ vẽ, đã nới 6 px; null khi không có gì để vẽ. */
  bounds(): VenomRect | null;
  /** true khi phase là idle và không còn gai: vòng vẽ được phép dừng. */
  atRest(): boolean;
  step(i: { dt: number; t: number; body: VenomBody; cursor: VenomPoint | null; live: boolean; room: VenomRect }): void;
}

const N = VENOM_POINTS, LAST = N - 1, PAD = 6, SPIKE_MAX = 5, SPREAD_MAX = 46, TIP_RING = 5, WEB_DELAY = 0.3;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

interface Strand extends VenomStrand {
  prev: Float32Array; s: number; spread: number; ring: number; width: number; reachK: number; follow: number; wave: number;
  /** độ dài nghỉ của một đốt */
  seg: number;
}
interface Spike { s: number; max: number; base: number; age: number; life: number; out: VenomSpike }

export function createVenom(count: VenomCount, rand: () => number): VenomSim {
  let phase: VenomPhase = "idle";
  let strands: Strand[] = [];
  let spikes: Spike[] = [];
  let webs: VenomWeb[] = [];
  let mound: VenomMound | null = null;
  let moundH = 0, moundV = 0, moundS = 0;
  let near = 0, grabbed = 0, lastD = Infinity;

  const span = (body: VenomBody) => Math.min(perimeter(body) / 4, SPREAD_MAX);

  function spawn(body: VenomBody, cursor: VenomPoint) {
    const total = count.thick + count.hairs;
    const root = nearest(body, cursor).s;
    strands = [];
    let thick = 0, hair = 0;
    for (let k = 0; k < total; k++) {
      // xen kẽ dày/tơ để tơ nằm giữa các sợi dày
      const isHair = hair < count.hairs && (k % 2 === 1 || thick >= count.thick);
      const ring = isHair ? (hair++, -1) : (thick++ / Math.max(1, count.thick)) * Math.PI * 2;
      const spread = (total > 1 ? (k / (total - 1)) * 2 - 1 : 0) + (rand() - 0.5) * 0.12;
      const s = root + spread * span(body);
      const p = pointAt(body, s);
      const pts = new Float32Array(2 * N);
      for (let i = 0; i < N; i++) { pts[2 * i] = p.x; pts[2 * i + 1] = p.y; }
      strands.push({
        hair: isHair, pts, prev: pts.slice(), rad: new Float32Array(N), s, spread, ring,
        width: isHair ? 0.35 : 0.8 + rand() * 0.35,
        reachK: isHair ? 0.3 + rand() * 0.15 : 0.55 + rand() * 0.35,
        follow: 9 + rand() * 8, wave: rand() * 10, seg: 0.5,
      });
    }
  }

  function burst() {
    spikes = [];
    for (const st of strands) {
      if (st.hair || spikes.length >= SPIKE_MAX) continue;
      spikes.push({ s: st.s, max: 5 + rand() * 7, base: 2.6, age: 0, life: 1.1 + rand() * 0.6, out: { x: 0, y: 0, nx: 0, ny: -1, len: 0, base: 2.6 } });
    }
  }

  function stepSpikes(dt: number, body: VenomBody, room: VenomRect) {
    spikes = spikes.filter((k) => (k.age += dt) < k.life);
    for (const k of spikes) {
      const f = k.age / k.life;
      const env = f < 0.15 ? 1 - Math.pow(1 - f / 0.15, 3) : f < 0.45 ? 1 : 1 - ((f - 0.45) / 0.55) ** 2 * (3 - 2 * ((f - 0.45) / 0.55));
      const p = pointAt(body, k.s);
      let len = k.max * clamp(env, 0, 1);
      // mép trên viên thuốc chỉ cách mép màn hình vài px: cắt gai theo chỗ trống
      if (p.nx > 0) len = Math.min(len, (room.x + room.w - p.x) / p.nx);
      if (p.nx < 0) len = Math.min(len, (room.x - p.x) / p.nx);
      if (p.ny > 0) len = Math.min(len, (room.y + room.h - p.y) / p.ny);
      if (p.ny < 0) len = Math.min(len, (room.y - p.y) / p.ny);
      k.out = { x: p.x, y: p.y, nx: p.nx, ny: p.ny, len: Math.max(0, len), base: k.base };
    }
  }

  function stepMound(dt: number, body: VenomBody, cursor: VenomPoint | null) {
    const target = phase === "seek" ? 3 + 9 * near : phase === "grab" ? 5 + 10 * Math.min(1, Math.max(0, lastD) / VENOM.release) : 0;
    moundV += ((target - moundH) * 150 - moundV * 9) * dt;
    moundH += moundV * dt;
    if (cursor && phase !== "idle") moundS = nearest(body, cursor).s;
    if (phase === "idle" || (Math.abs(moundH) < 0.3 && Math.abs(moundV) < 1 && target === 0)) { mound = null; return; }
    const p = pointAt(body, moundS);
    mound = { x: p.x, y: p.y, nx: p.nx, ny: p.ny, height: Math.max(0, moundH), width: 26 };
  }

  function stepStrand(st: Strand, dt: number, t: number, body: VenomBody, cursor: VenomPoint | null, room: VenomRect) {
    const { pts, prev } = st;
    if (cursor && phase !== "retract") {
      const target = nearest(body, cursor).s + st.spread * span(body);
      st.s += loopDiff(body, st.s, target) * Math.min(1, dt * (phase === "snap" ? 1.5 : 6));
    }
    const root = pointAt(body, st.s);
    const damp = phase === "snap" ? 0.86 : 0.92;
    for (let i = 1; i < N; i++) {
      const bend = Math.sin((Math.PI * i) / LAST) * 14;
      const x = pts[2 * i]!, y = pts[2 * i + 1]!;
      pts[2 * i] = x + (x - prev[2 * i]!) * damp + Math.sin(t * 1.6 + st.wave + i * 0.55) * bend * dt * dt * 6;
      pts[2 * i + 1] = y + (y - prev[2 * i + 1]!) * damp + (260 + Math.cos(t * 1.3 + st.wave * 1.3 + i * 0.45) * bend * 6) * dt * dt;
      prev[2 * i] = x; prev[2 * i + 1] = y;
    }
    pts[0] = root.x; pts[1] = root.y; prev[0] = root.x; prev[1] = root.y;

    let pinned = false;
    if (cursor && (phase === "seek" || phase === "grab")) {
      const inside = nearest(body, cursor);
      let tx: number, ty: number, rate: number;
      if (inside.dist <= 0) {
        const edge = pointAt(body, inside.s);
        tx = edge.x; ty = edge.y; rate = 30;
      } else if (phase === "grab") {
        const coil = Math.pow(Math.max(0, 1 - grabbed / WEB_DELAY), 1.6) * (st.hair ? 7 : 13);
        const r = st.ring < 0 ? 0 : TIP_RING;
        const a = st.wave + grabbed * 8;
        tx = cursor.x + Math.cos(st.ring) * r + Math.cos(a) * coil;
        ty = cursor.y + Math.sin(st.ring) * r + Math.sin(a) * coil * 0.8;
        rate = 20 + st.follow;
      } else {
        const dx = cursor.x - root.x, dy = cursor.y - root.y, d = Math.hypot(dx, dy) || 1;
        const dart = Math.pow(Math.max(0, Math.sin(t * 1.9 + st.wave * 3.1)), 10) * 0.28;
        const len = Math.min(d - 12, Math.max(3, d * st.reachK * 0.85 * near * (1 + dart)));
        const sway = Math.sin(t * 2.7 + st.wave) * (3 + 9 * near);
        tx = root.x + (dx / d) * len - (dy / d) * sway + root.nx * 3;
        ty = root.y + (dy / d) * len + (dx / d) * sway + root.ny * 3;
        rate = 6;
      }
      const k = ease(dt, rate);
      pts[2 * LAST] = pts[2 * LAST]! + (tx - pts[2 * LAST]!) * k;
      pts[2 * LAST + 1] = pts[2 * LAST + 1]! + (ty - pts[2 * LAST + 1]!) * k;
      prev[2 * LAST] = pts[2 * LAST]!; prev[2 * LAST + 1] = pts[2 * LAST + 1]!;
      pinned = true;
      const tip = Math.hypot(pts[2 * LAST]! - root.x, pts[2 * LAST + 1]! - root.y);
      st.seg = Math.max(0.3, (tip * (phase === "grab" ? 1.03 : 1.09)) / LAST);
    } else {
      st.seg *= Math.exp(-dt * (phase === "retract" ? 14 : 5.5));
    }

    for (let it = 0; it < 14; it++) {
      for (let i = 1; i < N; i++) {
        const ax = pts[2 * i - 2]!, ay = pts[2 * i - 1]!, bx = pts[2 * i]!, by = pts[2 * i + 1]!;
        const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
        if (d === 0) continue;
        const diff = (d - st.seg) / d;
        const aFixed = i === 1, bFixed = pinned && i === LAST;
        if (aFixed && bFixed) continue;
        const wa = aFixed ? 0 : bFixed ? 1 : 0.5, wb = 1 - wa;
        pts[2 * i - 2] = ax + dx * diff * wa; pts[2 * i - 1] = ay + dy * diff * wa;
        pts[2 * i] = bx - dx * diff * wb; pts[2 * i + 1] = by - dy * diff * wb;
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < LAST; i++) {
        pts[2 * i] = pts[2 * i]! + ((pts[2 * i - 2]! + pts[2 * i + 2]!) / 2 - pts[2 * i]!) * 0.22;
        pts[2 * i + 1] = pts[2 * i + 1]! + ((pts[2 * i - 1]! + pts[2 * i + 3]!) / 2 - pts[2 * i + 1]!) * 0.22;
      }
    }
    for (let i = 0; i < N; i++) {
      pts[2 * i] = clamp(pts[2 * i]!, room.x, room.x + room.w);
      pts[2 * i + 1] = clamp(pts[2 * i + 1]!, room.y, room.y + room.h);
    }

    const thin = phase === "grab" ? 1 - 0.5 * Math.min(1, Math.max(0, lastD) / VENOM.release) : 1;
    const grow = phase === "seek" ? 0.55 + 0.45 * near : 1;
    for (let i = 0; i < N; i++) {
      const f = i / LAST;
      st.rad[i] = st.hair ? 0.35 : Math.max(0.5, st.width * (2.6 - 1.7 * f) * thin * grow);
    }
  }

  function stepWebs() {
    webs = [];
    if (!count.webs || phase !== "grab" || grabbed < WEB_DELAY) return;
    const thick = strands.filter((s) => !s.hair);
    for (let k = 1; k < thick.length; k++) {
      const a = thick[k - 1]!.pts, b = thick[k]!.pts;
      webs.push({ ax: a[8]!, ay: a[9]!, bx: b[10]!, by: b[11]! });
    }
  }

  return {
    get phase() { return phase; },
    get strands() { return strands; },
    get webs() { return webs; },
    get spikes() { return spikes.map((k) => k.out); },
    get mound() { return mound; },
    atRest: () => phase === "idle" && spikes.length === 0,
    bounds() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const add = (x: number, y: number) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; };
      for (const st of strands) for (let i = 0; i < N; i++) add(st.pts[2 * i]!, st.pts[2 * i + 1]!);
      for (const { out: k } of spikes) { add(k.x - k.base, k.y - k.base); add(k.x + k.base, k.y + k.base); add(k.x + k.nx * k.len, k.y + k.ny * k.len); }
      if (mound) { const e = mound.width / 2 + mound.height; add(mound.x - e, mound.y - e); add(mound.x + e, mound.y + e); }
      if (x0 === Infinity) return null;
      return { x: x0 - PAD, y: y0 - PAD, w: x1 - x0 + 2 * PAD, h: y1 - y0 + 2 * PAD };
    },
    step({ dt: rawDt, t, body, cursor, live, room }) {
      const dt = clamp(rawDt, 1 / 240, 1 / 30);
      const d = cursor ? nearest(body, cursor).dist : Infinity;
      if (cursor) lastD = d;
      const settled = strands.every((s) => s.seg * LAST <= 1.5);
      const before = phase;
      phase = nextPhase(before, { d, live: live && !!cursor, settled });
      if (phase !== before) {
        if (phase === "seek" && before === "idle" && cursor) { spawn(body, cursor); near = 0; }
        if (phase === "grab") grabbed = 0;
        if (phase === "snap") { burst(); moundV -= 90; }
        if (phase === "idle") { strands = []; mound = null; moundH = 0; moundV = 0; }
      }
      if (phase === "grab") grabbed += dt;
      const want = clamp((VENOM.sense - d) / (VENOM.sense - VENOM.reach), 0, 1);
      near += (want - near) * ease(dt, 5);
      stepSpikes(dt, body, room);
      stepMound(dt, body, cursor);
      for (const st of strands) stepStrand(st, dt, t, body, cursor, room);
      stepWebs();
    },
  };
}

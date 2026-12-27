import { describe, expect, it } from "vitest";
import { BODY, createBeast, LEGS, type Beast, type BeastKind } from "../../src/core/symbi/beast";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { SYMBI_DEMOS, SYMBI_WHIMS, type SymbiFrame } from "../../src/core/symbi/types";

const JOINTS = ["hông", "ngực", "đầu", ...["trước trái", "trước phải", "sau phải", "sau trái"].flatMap((n) => [`gối ${n}`, `bàn chân ${n}`]), "chót đuôi"];
const KINDS = ["cat", "dog"] as const, seeded = () => { let r = 7; return () => (r = (r * 16807) % 2147483647) / 2147483647; };
/** chạy thẳng bằng khung tự dựng: vận tốc đúng tuyệt đối, không lẫn chuyện của não */
const FRAME: SymbiFrame = { ...createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false }).frame, life: 1 };
function glide(kind: BeastKind, path: (t: number) => [number, number], hz: number, sec: number, each: (c: Beast, f: SymbiFrame, t: number) => void): void {
  const c = createBeast(kind, seeded()); let [x0, y0] = path(0);
  for (let i = 1; i <= sec * hz; i++) { const t = i / hz, [x, y] = path(t), vx = (x - x0) * hz, vy = (y - y0) * hz, v = Math.hypot(vx, vy), f: SymbiFrame = { ...FRAME, dt: 1 / hz, x, y, vx, vy, cx: x + 50, cy: y + 21, gx: x + 50, gy: y + 21, act: v > 620 ? "run" : v > 14 ? "move" : "idle", at: t }; c.step(f, 1); each(c, f, t); x0 = x; y0 = y; }
}

describe("bộ xương thú bốn chân", () => {
  it.each(KINDS)("%s: đi 60–300 px/s mọi hướng, chân chống trượt dưới 1,5 px mỗi bước", (kind) => {
    for (const v of [60, 110, 180, 300]) for (let d = 0; d < 8; d++) {
      const a = (d * Math.PI) / 4, from: ([number, number] | null)[] = [null, null, null, null]; let slip = 0, steps = 0;
      glide(kind, (t) => [500 + Math.cos(a) * v * t, 500 + Math.sin(a) * v * t], 60, 3, (c, _f, t) => { if (t > 1) c.paws.forEach((p, i) => { if (!p.down) { from[i] = null; return; } if (!from[i]) { from[i] = [p.px, p.py]; steps++; } slip = Math.max(slip, Math.hypot(p.px - from[i]![0], p.py - from[i]![1])); }); });
      expect(slip, `${v} px/s hướng ${d}`).toBeLessThan(1.5); expect(steps).toBeGreaterThan(5);
    }
  });
  // chân vung nhanh gấp đôi thân, thân xoay kéo chân đi theo cung bán kính một thân: ngoài hai phần ấy, mỗi khung 60 Hz khớp chỉ được dời thêm 5,5 px (bản cũ: 12 tới 22)
  it.each(KINDS)("%s: không khớp nào nhảy khi đi, kiệu, phi, vòng tròn, quay đầu, dừng gấp", (kind) => {
    const paths: [string, (t: number) => [number, number]][] = [["đi", (t) => [t * 110, 0]], ["kiệu", (t) => [t * 260, 0]], ["phi", (t) => [t * 900, 0]], ["vòng", (t) => [Math.cos(t * 2.4) * 130, Math.sin(t * 2.4) * 70]], ["quay đầu", (t) => [Math.sin(t * 2) * 150, 0]], ["dừng", (t) => [t < 2 ? t * 700 : 1400 + 70 * (1 - Math.exp(-(t - 2) * 10)), 0]]];
    for (const [name, path] of paths) { let was: number[] | null = null, vm = 0, turn = 0, face = 0, worst = 0, who = "";
      glide(kind, path, 60, 4, (c, f, t) => { vm = Math.max(vm * 0.97, Math.hypot(f.vx, f.vy) / 60); turn = Math.max(turn * 0.9, Math.abs(((c.yaw - face + Math.PI * 3) % (Math.PI * 2)) - Math.PI)); face = c.yaw; const now = [c.hip, c.chest, c.head].flatMap((s) => [s.x, s.y]).concat(c.paws.flatMap((p) => [p.kx, p.ky, p.px, p.py]), [c.tail.x[9]!, c.tail.y[9]!]); if (was && t > 0.8) for (let i = 0; i < now.length; i += 2) { const j = Math.hypot(now[i]! - was[i]!, now[i + 1]! - was[i + 1]!) - vm * 2.1 - turn * 24; if (j > worst) { worst = j; who = JOINTS[i / 2]!; } } was = now; });
      expect(worst, `${name}: ${who}`).toBeLessThan(5.5); }
  });
  // chủ dự án: hai chân trái, phải ở hai làn riêng, không bắt chéo hay rối vào nhau ở mọi hướng, kể cả lúc đang quay
  it.each(KINDS)("%s: chân trái và chân phải không đổi bên, không chéo nhau khi đi, chạy, quay mọi hướng", (kind) => {
    const tilt = kind === "dog" ? 0.5 : 0.42, paths: [string, (t: number) => [number, number]][] = [["vòng", (t) => [Math.cos(t * 2.4) * 130, Math.sin(t * 2.4) * 70]], ["quay đầu", (t) => [Math.sin(t * 2) * 150, 0]], ["lên xuống", (t) => [0, Math.sin(t * 2) * 150]]];
    for (const v of [60, 110, 180, 900]) for (let d = 0; d < 8; d++) paths.push([`${v} px/s hướng ${d}`, (t) => [Math.cos((d * Math.PI) / 4) * v * t, Math.sin((d * Math.PI) / 4) * v * t]]);
    for (const [name, path] of paths) { let ground = 99, seen = 99, lifted = 99;
      glide(kind, path, 60, 4, (c, _f, t) => { if (t < 0.8) return; const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
        for (const [l, r] of [[0, 1], [3, 2]] as const) { const a = c.paws[l]!, b = c.paws[r]!, dx = b.px - a.px;
          // nhìn gần trước hay sau: trên màn hình chân nào cũng ở đúng bên của nó, kể cả chân đang nhấc
          if (Math.abs(sy) > 0.92) seen = Math.min(seen, dx * -Math.sign(sy));
          // đang nhấc mà nhìn chếch trước, sau cũng không được vắt sang bên kia
          if (Math.abs(sy) > 0.7 && !(a.down && b.down)) lifted = Math.min(lifted, dx * -Math.sign(sy));
          // hai chân cùng chống: khoảng cách ngang thân trên mặt đất
          if (a.down && b.down) ground = Math.min(ground, -dx * sy + ((b.py - a.py) / tilt) * cy); } });
      expect(seen, `${kind} ${name}: trên màn hình`).toBeGreaterThan(5); expect(lifted, `${kind} ${name}: chân đang nhấc`).toBeGreaterThan(-1); expect(ground, `${kind} ${name}: trên mặt đất`).toBeGreaterThan(2);
    }
  });
  // nhịp bốn chân: đi thẳng hướng nào bốn chân cũng nhấc lần lượt, đều nhau, không hai chân nhấc chụm như đi một bên
  it.each(KINDS)("%s: đi thẳng thì bốn chân nhấc lần lượt đều nhau, nhịp không dồn dập", (kind) => {
    for (const v of [60, 110]) for (let d = 0; d < 8; d++) {
      const a = (d * Math.PI) / 4, lifts: [number, number][] = [], was = [true, true, true, true];
      glide(kind, (t) => [500 + Math.cos(a) * v * t, 500 + Math.sin(a) * v * t], 60, 6, (c, _f, t) => c.paws.forEach((p, i) => { if (t > 3 && was[i] && !p.down) lifts.push([t, i]); was[i] = p.down; }));
      const hz = lifts.length / 4 / 3, gap = 1 / (hz * 4); expect(hz, `${v} px/s hướng ${d}: nhịp`).toBeLessThan(2.8);
      for (let k = 1; k < lifts.length; k++) expect(Math.abs(lifts[k]![0] - lifts[k - 1]![0] - gap), `${v} px/s hướng ${d}: chân ${lifts[k]![1]}`).toBeLessThan(gap * 0.5);
    }
  });
  it.each(KINDS)("%s: đi ngang thì bàn chân trước và sau hiếm khi chồng nhau thành hình số 8", (kind) => {
    for (const v of [60, 110]) for (const dir of [1, -1]) {
      let n = 0, hit = 0;
      glide(kind, (t) => [1000 + dir * v * t, 500], 60, 6, (c, _f, t) => { if (t < 3) return; n++; if (c.paws.some((a) => a.front && c.paws.some((b) => !b.front && Math.hypot(a.px - b.px, a.py - b.py) < 7.5))) hit++; });
      expect(hit / n, `${v} px/s hướng ${dir}`).toBeLessThan(0.2);
    }
  });
  // tỉ lệ mèo con: đầu vừa thân, thân đầy, chân ngắn mập
  it.each(KINDS)("%s: đứng và đi ngang thì chân ngắn, đầu không to hơn thân quá, thân dài vừa", (kind) => {
    glide(kind, (t) => [t * 60, 0], 60, 3, (c, _f, t) => { if (t < 1.5) return; const s = BODY, top = c.ground - c.head.y + c.head.r * 1.6, belly = c.ground - Math.max(c.hip.y + c.hip.r, c.chest.y + c.chest.r), long = Math.abs(c.chest.x - c.hip.x), thick = c.hip.r + c.chest.r;
      expect(belly / top, "chân lộ dưới bụng").toBeLessThan(0.24); expect(belly / s, "vẫn thấy chân").toBeGreaterThan(5);
      expect(c.head.r / c.chest.r, "đầu so với thân").toBeLessThan(1.5); expect(c.head.r / c.chest.r).toBeGreaterThan(1.1);
      expect(long / thick, "thân dài so với dày").toBeGreaterThan(0.75); expect(long / thick).toBeLessThan(1.25); });
  });
  it.each(KINDS)("%s: mọi hành động và việc tự làm, chân không dài quá xương", (kind) => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 30, mode: "follow", calm: false, kind, rand: seeded() }), c = createBeast(kind, seeded()); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0);
    const look = () => { for (const p of c.paws) expect(Math.hypot(p.px - p.jx, p.py - p.jy)).toBeLessThan((LEGS[kind] + 1.5) * BODY * 1.01); };
    for (const d of SYMBI_DEMOS) { b.demo(d); for (let i = 0; i < 80; i++) { c.step(b.step(1 / 60), 1); look(); } }
    for (const w of SYMBI_WHIMS) { b.force(w); for (let i = 0; i < 130; i++) { c.step(b.step(1 / 60), 1); look(); } }
  });
  it.each(KINDS)("%s: phi nước đại có pha bay, lưng gập rồi duỗi", (kind) => {
    let air = 0, n = 0, lo = 99, hi = 0; glide(kind, (t) => [t * 900, 0], 120, 3, (c, _f, t) => { if (t < 1) return; n++; if (!c.paws.some((p) => p.down)) air++; const l = (c.chest.x - c.hip.x) / BODY; lo = Math.min(lo, l); hi = Math.max(hi, l); });
    expect(air / n).toBeGreaterThan(0.25); expect(hi - lo).toBeGreaterThan(6);
  });
  // lỗi đã gặp: con trỏ rê chậm chéo sang trái thì mèo ngồi nguyên, quay mặt lại mà trượt theo
  it.each(KINDS)("%s: con trỏ rê chậm hướng nào thì quay mặt và bước theo hướng ấy, không ngồi mà trượt", (kind) => {
    for (const v of [70, 110, 160]) for (let d = 0; d < 8; d++) {
      const a = (d * Math.PI) / 4, b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: seeded() }), c = createBeast(kind, seeded()); let steps = 0, wrong = 0, n = 0; const was = [true, true, true, true];
      b.room({ x: 0, y: 0, width: 4000, height: 4000 }); b.pointer(2000, 2000, 0);
      for (let i = 1; i <= 260; i++) { const t = Math.max(0, i / 60 - 1); b.pointer(Math.round(2000 + Math.cos(a) * v * t), Math.round(2000 + Math.sin(a) * v * t), i * 16.7); const f = b.step(1 / 60); c.step(f, 1); if (t < 1.3) continue; n++; if (Math.abs(Math.cos(a)) > 0.5 && Math.cos(c.yaw) * Math.cos(a) < 0) wrong++; c.paws.forEach((p, k) => { if (p.down && !was[k]) steps++; was[k] = p.down; }); }
      expect(wrong / n, `${v} px/s hướng ${d}`).toBeLessThan(0.05); expect(steps, `${v} px/s hướng ${d}`).toBeGreaterThan(6);
    }
  });
  it.each(KINDS)("%s: quay đầu là xoay cả thân qua các góc trung gian, không lật gương", (kind) => {
    let was = 0, most = 0, seen = 0; glide(kind, (t) => [Math.sin(t * 2) * 150, 0], 60, 4, (c, _f, t) => { if (t > 0.5) { const d = Math.abs(((c.yaw - was + Math.PI * 3) % (Math.PI * 2)) - Math.PI); most = Math.max(most, d); if (Math.abs(Math.cos(c.yaw)) < 0.5) seen++; } was = c.yaw; });
    expect(most).toBeLessThan(0.24); expect(seen).toBeGreaterThan(8);
  });
});

/** não và thân chạy cùng nhau, chuột đi theo đường êm như tay người */
function pair(kind: BeastKind, x: number, y: number, over: { scale?: number; sleepSec?: number } = {}) {
  const scale = over.scale ?? 1, b = createSymbiBrain({ scale, sleepSec: 300, mode: "follow", calm: false, kind, rand: seeded(), ...over }), c = createBeast(kind, seeded()); b.room({ x: 0, y: 0, width: 2560, height: 1440 }); b.pointer(x, y, 0); let t = 0;
  const go = (sec: number, each?: (f: SymbiFrame) => void) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 16.7; const f = b.step(1 / 60); c.step(f, scale); each?.(f); } };
  const move = (sec: number, dx: number, dy: number, each?: (f: SymbiFrame) => void) => { const x0 = b.frame.cx, y0 = b.frame.cy, n = Math.round(sec * 60); for (let i = 1; i <= n; i++) { const u = i / n, e = u * u * (3 - 2 * u); b.pointer(Math.round(x0 + dx * e), Math.round(y0 + dy * e), t); go(1 / 60, each); } };
  return { b, c, go, move };
}
/** hông hạ thấp: đang ngồi hoặc nằm (đã trừ phần nghiêng của góc nhìn) */
const low = (c: Beast, scale: number) => (c.ground - c.hip.y) / (scale * BODY) - Math.sin(c.yaw) * 3.4 < 12;

describe("mèo và chó theo tay người dùng", () => {
  it.each(KINDS)("%s: bấm trái hay phải ngay sau khi rê đều vỗ trúng, vỗ xong mới lùi tránh menu", (kind) => {
    for (const button of ["left", "right"] as const) for (const wait of [0, 0.1, 0.2]) for (const len of [150, 500]) for (let d = 0; d < 8; d++) {
      const a = (d * Math.PI) / 4, r = pair(kind, 1280, 720); r.go(0.8); r.move(0.3, Math.cos(a) * len, Math.sin(a) * len * 0.7); r.go(wait); r.b.button(button, true); r.b.button(button, false);
      let miss = 999; r.go(0.8, (f) => { for (const p of r.c.paws) if (p.strike >= 0) miss = Math.min(miss, Math.hypot(p.px - f.cx, p.py - f.cy)); }); expect(miss, `${button} ${wait} ${len} ${d}`).toBeLessThan(4);
    }
    const r = pair(kind, 1280, 720); r.go(2); r.b.button("right", true); r.b.button("right", false); r.go(1.2); expect(r.b.frame.x).toBeLessThan(1280 - 40); expect(r.b.frame.y).toBeLessThan(720 - 20);
  });
  it.each(KINDS)("%s: đang rình mà con mồi chạy mất thì thôi rình ngay, chạy theo", (kind) => {
    for (const v of [300, 600]) { const r = pair(kind, 900, 700); r.go(1.5); for (let i = 0; i < 40 && r.b.frame.whim !== "stalk"; i++) { r.b.pointer(900 + (i % 2) * 12, 700, 5000 + i * 400); r.go(0.4); } expect(r.b.frame.whim).toBe("stalk"); let left = 9; for (let i = 1; i < 60; i++) { r.b.pointer(Math.round(900 + (v * i) / 60), 700, 30_000 + i * 16.7); r.go(1 / 60, (f) => { if (f.whim !== "stalk") left = Math.min(left, i / 60); }); } expect(left, `${v} px/s`).toBeLessThan(0.17); }
  });
  it.each(KINDS)("%s: đang ngủ mà con trỏ dời đi thì đứng dậy trong 0,4 giây rồi mới chạy, không nằm mà trượt", (kind) => {
    for (const [sec, dx] of [[0.2, 60], [0.3, 150], [0.4, 500], [0.25, 800]] as const) { const r = pair(kind, 900, 700, { sleepSec: 20 }); r.go(30); expect(r.b.frame.act).toBe("sleep"); let t = 0, first = 9, slide = 0, x = r.b.frame.x; const each = (f: SymbiFrame) => { t += 1 / 60; if (Math.hypot(f.vx, f.vy) > 20) first = Math.min(first, t); if (low(r.c, 1)) slide += Math.abs(f.x - x); x = f.x; }; r.move(sec, dx, 0, each); r.go(2.5, each); expect(first, `${dx}`).toBeLessThan(0.4); expect(slide, `${dx}`).toBeLessThan(5); expect(Math.abs(r.b.frame.x - r.b.frame.cx)).toBeLessThan(45); }
  });
  it.each(KINDS)("%s: rê 30–60 px/s, tay run ±1 px: đi đều, không khựng, không xoay qua xoay lại, không ngồi mà trượt", (kind) => {
    for (const scale of [0.5, 1, 2]) for (const v of [30, 40, 50, 60]) for (const shaky of v < 40 ? [0] : [0, 1]) for (let d = 0; d < 8; d++) {
      const a = (d * Math.PI) / 4, b = createSymbiBrain({ scale, sleepSec: 300, mode: "follow", calm: false, kind, rand: seeded() }), c = createBeast(kind, seeded()), r = seeded(); b.room({ x: 0, y: 0, width: 4000, height: 4000 }); b.pointer(2000, 2000, 0); let jx = 0, jy = 0, slide = 0, turns = 0, dir = 0, was = 0, u = 0, lo = 0, hi = 0;
      for (let i = 1; i <= 480; i++) { const t = Math.max(0, i / 60 - 1); if (t > 0 && i % 2 === 0) { jx = Math.round((r() - 0.5) * 2 * shaky); jy = Math.round((r() - 0.5) * 2 * shaky); } b.pointer(Math.round(2000 + Math.cos(a) * v * t) + jx, Math.round(2000 + Math.sin(a) * v * t) + jy, i * 16.7); const x = b.frame.x, y = b.frame.y; c.step(b.step(1 / 60), scale);
        u += Math.atan2(Math.sin(c.yaw - was), Math.cos(c.yaw - was)); was = c.yaw; if (t < 1.5) { lo = hi = u; continue; } lo = Math.min(lo, u); hi = Math.max(hi, u); if (dir >= 0 && u < hi - 0.35) { if (dir) turns++; dir = -1; lo = hi = u; } else if (dir <= 0 && u > lo + 0.35) { if (dir) turns++; dir = 1; lo = hi = u; } if (low(c, scale)) slide += Math.hypot(b.frame.x - x, b.frame.y - y); }
      expect(turns, `cỡ ${scale}, ${v} px/s, hướng ${d}`).toBeLessThanOrEqual(2); expect(slide, `cỡ ${scale}, ${v} px/s, hướng ${d}`).toBeLessThan(6 * scale);
    }
  }, 30_000);
  it.each(KINDS)("%s: nhích chuột ngắn ngang qua người thì bước sang một lần, không chạy đi rồi quay lại", (kind) => {
    for (const [scale, len] of [[1, 50], [1, 80], [2, 100], [2, 150]] as const) for (let d = 0; d < 24; d++) { const a = (d * Math.PI) / 12, r = pair(kind, 1280, 720, { scale }); r.go(1.2); const x0 = r.b.frame.x, y0 = r.b.frame.y; let x = x0, y = y0, path = 0; const each = (f: SymbiFrame) => { path += Math.hypot(f.x - x, f.y - y); x = f.x; y = f.y; }; r.move(0.5, Math.cos(a) * len, Math.sin(a) * len, each); r.go(1.2, each); expect(path - Math.hypot(x - x0, y - y0), `cỡ ${scale}, ${len} px, ${d * 15}°`).toBeLessThan(20 * scale); }
  });
  it.each(KINDS)("%s: bấm sát mép trên thì nhún người lên mà vỗ, thân không kéo dài, chân không thòng dưới bóng", (kind) => {
    for (const y of [0, 8, 15, 20, 25, 30, 40]) { const r = pair(kind, 1280, y); r.go(2.5); const tall = () => Math.max(...r.c.paws.map((p) => p.py)) - r.c.head.y, body = () => Math.hypot(r.c.chest.x - r.c.hip.x, r.c.chest.y - r.c.hip.y), h = tall(), l = body(); r.b.button("left", true); r.b.button("left", false); let miss = 999; r.go(0.6, (f) => { expect(tall() / h, `${y}`).toBeLessThan(1.25); expect(body() - l, `${y}`).toBeLessThan(6); for (const p of r.c.paws) { expect(p.py - r.c.ground).toBeLessThan(13); if (p.strike >= 0) miss = Math.min(miss, Math.hypot(p.px - f.cx, p.py - f.cy)); } }); expect(miss).toBeLessThan(4); }
  });
  it.each(KINDS)("%s: từ ngồi mà đứng dậy thì bốn chân tách ra ngay, không thành quả trứng", (kind) => {
    const r = pair(kind, 900, 500); r.go(2.5); r.b.demo("roar"); r.go(0.3); const x = r.c.paws.map((p) => p.px); expect(Math.max(...x) - Math.min(...x)).toBeGreaterThan(18);
  });
  it("mèo đi thẳng lên vẫn chếch mặt đủ để thấy hai tai", () => { for (const v of [110, 200, 300]) glide("cat", (t) => [900, 5000 - v * t], 60, 2, (c, _f, t) => { if (t > 1.2) expect(Math.min(Math.abs(c.headYaw), Math.abs(Math.PI - Math.abs(c.headYaw)))).toBeGreaterThan(0.38); }); });
});

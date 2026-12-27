import { describe, expect, it, vi } from "vitest";
import { BRAIN, createSymbiBrain, type BrainOptions, type SymbiBrain } from "../../src/core/symbi/brain";
import { BODY, createBeast, LEGS } from "../../src/core/symbi/beast";
import { Blob } from "../../src/core/symbi/blob";
import { createCues } from "../../src/core/symbi/cues";
import { ShakeDetector } from "../../src/core/symbi/shake";
import { DEFAULT_SYMBI, normalizeSymbi, SYMBI_DEMOS, SYMBI_ENERGY, SYMBI_KINDS, SYMBI_WHIMS, POUNCE_AT, WHIM_SEC, type SymbiFrame } from "../../src/core/symbi/types";
import { createVenomPet, NODES } from "../../src/core/symbi/venom-pet";
import { createPet } from "../../src/renderer/symbi/pets";
import { glideAmount, renderVoice, VOICE_FULL_ONLY, VOICE_VARIANTS, VOICES } from "../../src/core/symbi/voice";

const OPT: BrainOptions = { scale: 1, sleepSec: 30, mode: "follow", calm: false };
const seeded = () => { let r = 7; return () => (r = (r * 16807) % 2147483647) / 2147483647; };
const brainAt = (o: Partial<BrainOptions> = {}) => { const b = createSymbiBrain({ ...OPT, ...o }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0); return b; };
const run = (b: SymbiBrain, sec: number, each?: (t: number) => void) => { for (let t = 0; t < sec; t += 1 / 60) { each?.(t); b.step(1 / 60); } };

describe("cài đặt thú cưng", () => {
  it("mặc định tắt hết, không tiếng", () => expect([DEFAULT_SYMBI.pet, DEFAULT_SYMBI.hideCursor, DEFAULT_SYMBI.sound]).toEqual([false, false, "off"]));
  it("dữ liệu rác về giá trị cũ, số ngoài khoảng bị kẹp", () => {
    expect(normalizeSymbi(null)).toEqual(DEFAULT_SYMBI);
    expect(normalizeSymbi({ pet: "yes", kind: "bird", size: NaN, energy: 3, sound: [] })).toEqual(DEFAULT_SYMBI);
    expect(normalizeSymbi({ size: 999, tendrils: 0, sleepSec: 1 })).toMatchObject({ size: 200, tendrils: 4, sleepSec: 10 });
  });
  it("cài đặt cũ gọi Venom là ink: đổi tên, màu xanh mặc định cũ thành mắt trắng, màu tự chọn thì giữ", () => {
    expect(normalizeSymbi({ kind: "ink", energy: "blue", pet: true })).toMatchObject({ kind: "venom", energy: "white", pet: true });
    expect(normalizeSymbi({ kind: "ink", energy: "red" })).toMatchObject({ kind: "venom", energy: "red" });
    expect(normalizeSymbi({ kind: "venom", energy: "blue" }).energy).toBe("blue");
  });
});

describe("lắc chuột", () => {
  const strokes = (len: number, ms: number, n: number) => { const s = new ShakeDetector(), got: string[] = []; let t = 0; for (let i = 0; i < n; i++) for (let k = 1; k <= 6; k++) { t += ms / 6; const u = k / 6, r = s.add(i % 2 ? len * (1 - u) : len * u, 0, t); if (r) got.push(r); } return got; };
  it("mạnh, nhẹ và không lắc", () => {
    expect(strokes(160, 90, 8)[0]).toBe("hard");
    expect(strokes(60, 160, 10)[0]).toBe("soft");
    expect(strokes(400, 600, 6)).toEqual([]);
  });
  it("vẽ vòng tròn không tính", () => { const s = new ShakeDetector(); for (let i = 0; i < 300; i++) expect(s.add(Math.cos(i * 0.2) * 90, Math.sin(i * 0.2) * 90, i * 12)).toBeNull(); });
});

describe("não", () => {
  it("bám theo chuột, giữ khoảng cách, không ra ngoài màn hình", () => {
    const b = brainAt(); run(b, 2); b.pointer(1915, 5, 2000); run(b, 2);
    const f = b.frame; expect(Math.hypot(f.x - 1915, f.y - 5)).toBeLessThan(90); expect(f.x).toBeLessThanOrEqual(1920); expect(f.y).toBeGreaterThanOrEqual(0);
  });
  it("rung tay qua lại thì đứng nguyên một bên, rê hẳn mới đổi bên", () => {
    const b = brainAt(); let crossed = 0, was = 0; for (let i = 0; i < 360; i++) { b.pointer(Math.round(900 + Math.sin((i / 60) * Math.PI * 3) * 20), 200 + i, 2000 + i * 16.7); const f = b.step(1 / 60), q = Math.sign(f.x - f.cx); if (i > 60 && q !== was) crossed++; was = q; } expect(crossed).toBeLessThan(2);
    const c = brainAt(); for (const dir of [1, -1]) { for (let i = 0; i < 40; i++) { c.pointer(900 + dir * i * 9, 500, 9000 + i * 16.7); c.step(1 / 60); } run(c, 0.6); expect(Math.sign(c.frame.x - c.frame.cx)).toBe(-dir); }
  });
  it("nghỉ, ngủ, ngừng vẽ, rồi tỉnh khi chuột động", () => {
    for (const kind of ["cat", "venom"] as const) { const b = brainAt({ sleepSec: 15, kind }); run(b, 12); expect(b.frame.act).toBe("rest"); run(b, 5); expect(b.frame.act).toBe("sleep"); expect(b.pace()).toBe(kind === "cat" ? 16 : 125); run(b, 1); expect(b.pace()).toBe(125); // đang nằm xuống thì vẽ đủ khung, nằm yên rồi mới thưa
    run(b, BRAIN.deepSec); expect(b.pace()).toBe(0);
    b.pointer(960, 500, 90_000); expect(b.frame.act).toBe("wake"); expect(b.pace()).toBe(16); }
  });
  it("rung một điểm ảnh không đánh thức", () => { const b = brainAt({ sleepSec: 10 }); run(b, 11); b.pointer(901, 500, 11_000); b.step(0.016); expect(b.frame.act).toBe("sleep"); });
  it("kéo, nhấn giữ, cuộn, chờ máy, âm lượng", () => {
    const b = brainAt(); run(b, 1);
    b.button("left", true); run(b, 0.5); expect(b.frame.act).toBe("charge");
    b.pointer(930, 500, 1600); run(b, 0.05); expect(b.frame.act).toBe("grip"); b.button("left", false);
    b.wheel(4); run(b, 0.2); expect(b.frame.act).toBe("scroll"); run(b, 3);
    b.shape("wait"); run(b, 0.1); expect(b.frame.act).toBe("load"); b.shape("arrow");
    b.volume(); run(b, 0.1); expect(b.frame.act).toBe("roar");
  });
  it("giảm chuyển động: lắc không làm choáng", () => { const b = brainAt({ calm: true }); let t = 0; for (let i = 0; i < 60; i++) { t += 15; b.pointer(900 + (Math.floor(i / 6) % 2 ? 6 - (i % 6) : i % 6) * 30, 500, t); b.step(0.015); expect(["dizzy", "purr"]).not.toContain(b.frame.act); } });
  describe("tâm trí", () => {
    const mind = (o: Partial<BrainOptions> = {}) => { let q = 5; return brainAt({ rand: () => (q = (q * 16807) % 2147483647) / 2147483647, kind: "cat", ...o }); };
    it("rảnh thì tự kiếm việc, không làm lại đúng việc vừa xong", () => {
      const b = mind({ sleepSec: 300 }), seen: string[] = []; let last: string | null = null;
      for (let s = 0; s < 40; s++) { if (s % 10 === 9) b.pointer(900 + s, 500, s * 1000); run(b, 1, () => { const w = b.frame.whim; if (w && w !== last) seen.push(w); last = w; }); }
      expect(new Set(seen).size).toBeGreaterThan(2); seen.forEach((w, i) => { if (i) expect(w).not.toBe(seen[i - 1]); });
    });
    it("chuột nhúc nhích như con mồi thì rình rồi vồ tới sát, xong lùi về", () => {
      const b = mind(), gap = () => Math.abs(b.frame.x - b.frame.cx); run(b, 1); const stand = gap(); for (let i = 0; i < 3; i++) { b.pointer(900 + (i % 2) * 6, 500, 1000 + i * 350); run(b, 0.35); }
      let near = 999, far = 0, stalked = false; run(b, 4, () => { if (b.frame.whim === "stalk") { stalked = true; if (b.frame.wu >= POUNCE_AT) near = Math.min(near, gap()); far = Math.max(far, gap()); } }); // mèo đứng sát con trỏ sẵn: rình thì lùi ra lấy đà, vồ thì vào lại sát
      expect(stalked).toBe(true); expect(far).toBeGreaterThan(stand * 1.4); expect(near).toBeLessThan(BRAIN.leash * 0.65); run(b, 1); expect(gap()).toBeGreaterThan(stand * 0.75);
    });
    it("đang gõ chữ, giảm chuyển động hoặc chuột động thì không làm trò", () => {
      for (const o of [{ calm: true }, {}]) { const b = mind({ sleepSec: 300, ...o }); if (!o.calm) b.shape("hidden"); run(b, 30, () => expect(b.frame.whim).toBeNull()); }
      const b = mind(); run(b, 1); b.force("groom"); run(b, 0.3); expect(b.frame.whim).toBe("groom"); b.pointer(990, 560, 5000); b.step(1 / 60); expect(b.frame.whim).toBeNull();
    });
    it("chạy nhiều thì mệt, nghỉ thì hồi; bấm dồn thì cảnh giác; vuốt ve thì gắn bó", () => {
      const b = mind(); let x = 900; for (let i = 0; i < 600; i++) { x = 960 + Math.sin(i / 12) * 800; b.pointer(x, 500, i * 16); b.step(1 / 60); } const tired = b.frame.energy; expect(tired).toBeLessThan(0.7); run(b, 8); expect(b.frame.energy).toBeGreaterThan(tired);
      for (let i = 0; i < 12; i++) { b.button("left", true); b.button("left", false); run(b, 0.1); } expect(b.frame.wary).toBeGreaterThan(0.3); run(b, 6); expect(b.frame.wary).toBe(0);
      const was = b.frame.bond; b.demo("purr"); run(b, 2); expect(b.frame.bond).toBeGreaterThan(was + 0.2);
    });
  });
  it("tan hết thì thôi vẽ", () => { const b = brainAt(); run(b, 1); b.alive(false); run(b, 2); expect(b.frame.life).toBe(0); expect(b.pace()).toBe(0); });
});

describe("thân", () => {
  const extremes = (kind: string, step: (f: SymbiFrame, s: number) => void, points: () => number[], b: SymbiBrain) => {
    for (const d of SYMBI_DEMOS) { b.demo(d); for (let i = 0; i < 90; i++) { step(b.step(i % 30 === 0 ? 0.2 : 1 / 60), 1); for (const v of points()) if (!Number.isFinite(v)) throw new Error(`${kind} ${d}: ${v}`); } }
    for (let i = 0; i < 200; i++) { b.pointer(Math.sin(i) * 900 + 960, Math.cos(i * 1.7) * 500 + 540, 50_000 + i * 16); step(b.step(1 / 60), 1); for (const v of points()) if (!Number.isFinite(v)) throw new Error(`${kind} giật mạnh: ${v}`); }
  };
  it("Venom: mọi hành động đều ra số hữu hạn, tua không vượt khỏi cửa sổ", () => {
    const b = brainAt(), c = createVenomPet(8, seeded());
    extremes("venom", c.step, () => [c.x, c.y, c.r, c.hx, c.pitch, ...c.arms.flatMap((t) => [t.px[NODES - 1]!, t.py[4]!])], b);
    for (const t of c.arms) expect(Math.hypot(t.px[NODES - 1]! - c.x, t.py[NODES - 1]! - c.y)).toBeLessThan(126);
  });
  it("đổi số tua", () => { const c = createVenomPet(8, seeded()); c.count(5); expect(c.arms).toHaveLength(5); });
  it("Venom: bấm chuột thì ngọn tua chạm đúng điểm bấm trong 0,15 giây", () => {
    const b = brainAt(), c = createVenomPet(8, seeded()); run(b, 1, () => c.step(b.frame, 1)); b.button("left", true);
    let best = 999; for (let i = 0; i < 9; i++) { const f = b.step(1 / 60); c.step(f, 1); for (const a of c.arms) best = Math.min(best, Math.hypot(a.px[NODES - 1]! - f.cx, a.py[NODES - 1]! - f.cy)); }
    expect(best).toBeLessThan(12);
  });
  it.each(["cat", "dog"] as const)("%s: mọi hành động đều ra số hữu hạn", (kind) => { const b = brainAt(), c = createBeast(kind, seeded()); extremes(kind, c.step, () => [c.head.x, c.head.y, c.hip.x, c.chest.y, ...c.paws.flatMap((p) => [p.px, p.py]), ...c.tail.x, ...c.flaps.flatMap((q) => [q.x, q.y])], b); });
  // độ giật = sai phân bậc ba của vị trí so với thân (px mỗi khung ở 60 khung/giây); bản cũ: chân chạy 14,5, mắt 73 khi thả cuộn
  // chân không còn ở đây: bàn chân nay khóa trên mặt đất nên so với thân phải trôi đúng tốc độ thân; beast.test.ts đo chân theo mặt đất
  it.each(["cat", "dog"] as const)("%s: đầu, tai, thân chuyển động liền mạch khi đi, chạy, quay đầu", (kind) => {
    for (const [path, most] of [[(t: number) => t * 150, 1], [(t: number) => t * 900, 4], [(t: number) => Math.sin(t * 2.2) * 150, 1.5]] as const) {
      const b = brainAt(), c = createBeast(kind, seeded()), seen: number[][] = [];
      for (let i = 0; i < 240; i++) { b.pointer(Math.round(900 + path(i / 60)), 500, 3000 + i * 16.7); const f = b.step(1 / 60); c.step(f, 1); if (i > 90) seen.push([c.hip.x - f.x, c.hip.y - f.y, c.chest.x - f.x, c.chest.y - f.y, c.head.x - f.x, c.head.y - f.y, ...c.flaps.flatMap((q) => [q.x, q.y])]); }
      const jerk = seen.slice(3).flatMap((q, i) => q.map((x, k) => Math.abs(x - 3 * seen[i + 2]![k]! + 3 * seen[i + 1]![k]! - seen[i]![k]!))).sort((x, y) => x - y);
      expect(jerk[Math.floor(jerk.length * 0.99)]!).toBeLessThan(most);
    }
  });
  // giới hạn đặt trên số đo lúc viết (đi 0,9, chạy 1,0, quay 1,1, cuộn 0,1); bản cũ cuộn tới 11
  it("Venom: tua và đầu uốn liền mạch khi đi, chạy, quay đầu, cuộn", () => {
    for (const [path, most] of [[(t: number) => t * 150, 2], [(t: number) => t * 900, 2.5], [(t: number) => Math.sin(t * 2.2) * 150, 2.5], ["scroll", 1.5]] as const) {
      const b = brainAt(), c = createVenomPet(8, seeded()), seen: number[][] = []; if (path === "scroll") { run(b, 1, () => c.step(b.frame, 1)); b.demo("scroll"); }
      for (let i = 0; i < 240; i++) { if (path !== "scroll") b.pointer(Math.round(900 + path(i / 60)), 500, 3000 + i * 16.7); const f = b.step(1 / 60); c.step(f, 1); if (path === "scroll" ? i > 20 && i < 70 : i > 90) seen.push([c.hx - f.x, c.hy - f.y, ...c.arms.flatMap((a) => [8, NODES - 1].flatMap((n) => [a.px[n]! - f.x, a.py[n]! - f.y]))]); }
      const jerk = seen.slice(3).flatMap((q, i) => q.map((x, n) => Math.abs(x - 3 * seen[i + 2]![n]! + 3 * seen[i + 1]![n]! - seen[i]![n]!))).sort((x, y) => x - y);
      expect(jerk[Math.floor(jerk.length * 0.95)]!, String(path)).toBeLessThan(most);
    }
  });
  it.each(["cat", "dog", "venom"] as const)("%s: việc tự làm chuyển động liền mạch, bị ngắt giữa chừng đầu cũng không nhảy", (kind) => {
    for (const w of SYMBI_WHIMS) for (const cut of [0.35, 0.7, 2]) {
      const b = brainAt({ kind }), c = kind === "venom" ? createVenomPet(8, seeded()) : createBeast(kind, seeded()), at = () => ("hx" in c ? [c.hx, c.hy] : [c.head.x, c.head.y]), seen: number[][] = [];
      run(b, 1, () => c.step(b.frame, 1)); b.force(w);
      for (let i = 0; i < 150; i++) { if (i / 60 >= WHIM_SEC[w] * cut && i / 60 < WHIM_SEC[w] * cut + 1 / 60) b.pointer(890, 540, 9000); const f = b.step(1 / 60); c.step(f, 1); const p = at(); seen.push([p[0]! - f.x, p[1]! - f.y]); }
      const worst = Math.max(...seen.slice(3).flatMap((q, i) => q.map((x, n) => Math.abs(x - 3 * seen[i + 2]![n]! + 3 * seen[i + 1]![n]! - seen[i]![n]!))));
      expect(worst, `${w} ngắt ở ${cut}`).toBeLessThan(9);
    }
  });
  // chân trên màn hình không bao giờ dài hơn chân thật, và thân chỉ nhích phần còn thiếu chứ không vươn dài ra mới vỗ
  it.each(["cat", "dog"] as const)("%s: bấm trái vỗ chân trái, bấm phải vỗ chân phải, thân không vươn dài, chân không giãn", (kind) => {
    for (const [button, side] of [["left", -1], ["right", 1]] as const) for (const [x, y] of [[960, 500], [820, 500], [900, 430], [900, 580]] as const) {
      const b = brainAt({ kind }), c = createBeast(kind, seeded()); run(b, 0.5, () => c.step(b.frame, 1)); b.pointer(x, y, 2000); run(b, 1, () => c.step(b.frame, 1)); b.button(button, true); b.button(button, false);
      const used = new Set<number>(); const body = () => Math.hypot(c.chest.x - c.hip.x, c.chest.y - c.hip.y), calm = body(); let miss = 999, long = 0, tall = 0;
      run(b, 0.7, () => { c.step(b.frame, 1); for (const p of c.paws) { long = Math.max(long, Math.hypot(p.px - p.jx, p.py - p.jy) / (LEGS[kind] * BODY)); tall = Math.max(tall, body() - calm); if (p.strike >= 0) { used.add(Math.sign(p.side)); miss = Math.min(miss, Math.hypot(p.px - b.frame.cx, p.py - b.frame.cy)); } } });
      expect([...used]).toEqual([side]); expect(long).toBeLessThan(1.01); expect(tall).toBeLessThan(14); expect(miss).toBeLessThan(6);
    }
  });
  it.each(["cat", "dog"] as const)("%s: rê nhanh, dừng rồi bấm ngay vẫn vỗ trúng; bấm sát mép trên màn hình cũng trúng", (kind) => {
    const miss = (b: ReturnType<typeof brainAt>, c: ReturnType<typeof createBeast>) => { b.button("left", true); b.button("left", false); let m = 999; run(b, 0.6, () => { c.step(b.frame, 1); for (const p of c.paws) if (p.strike >= 0) m = Math.min(m, Math.hypot(p.px - b.frame.cx, p.py - b.frame.cy)); }); return m; };
    for (const speed of [1000, 2500]) { const b = brainAt({ kind }), c = createBeast(kind, seeded()); for (let i = 0; i < 24; i++) { b.pointer(300 + (i * speed) / 60, 500, 2000 + i * 16.7); c.step(b.step(1 / 60), 1); } run(b, 0.05, () => c.step(b.frame, 1)); expect(miss(b, c), `${speed}`).toBeLessThan(8); }
    const b = brainAt({ kind }), c = createBeast(kind, seeded()); b.pointer(900, 2, 1000); run(b, 2, () => c.step(b.frame, 1)); expect(miss(b, c)).toBeLessThan(8);
  });
  it("mèo: kéo chuột hay bấm lúc đang chạy thì thân không dài thành ống, không lộn ngược", () => {
    for (const drag of [true, false]) { const b = brainAt({ kind: "cat" }), c = createBeast("cat", seeded()); let lo = 999, hi = 0; if (drag) b.button("left", true);
      for (let i = 0; i < 100; i++) { b.pointer(300 + i * 13, 500, 2000 + i * 16.7); if (!drag && i === 60) { b.button("left", true); b.button("left", false); } c.step(b.step(1 / 60), 1); if (i > 40) { const q = c.chest.x - c.hip.x; lo = Math.min(lo, q); hi = Math.max(hi, Math.hypot(q, c.chest.y - c.hip.y)); } }
      expect(hi).toBeLessThan(52); expect(lo).toBeGreaterThan(0); }
  });
  it.each([20, 25, 30, 60, 144])("vỗ ở %d khung/giây: thân không tự lắc qua lắc lại", (hz) => {
    const b = brainAt({ kind: "cat" }), c = createBeast("cat", seeded()); for (let i = 0; i < hz; i++) c.step(b.step(1 / hz), 1); b.button("left", true); b.button("left", false);
    const y: number[] = []; for (let i = 0; i < hz * 0.4; i++) { c.step(b.step(1 / hz), 1); y.push(c.yaw); }
    let flips = 0; for (let i = 2; i < y.length; i++) { const p = y[i - 1]! - y[i - 2]!, q = y[i]! - y[i - 1]!; if (p * q < 0 && Math.min(Math.abs(p), Math.abs(q)) > 0.05) flips++; } expect(flips).toBeLessThan(2);
  });
  it("mèo vỗ: bàn chân giơ lên ngang đầu rồi chạm đúng điểm bấm trong 0,15 giây", () => {
    const b = brainAt({ kind: "cat" }), c = createBeast("cat", seeded()); for (let i = 0; i < 60; i++) c.step(b.step(1 / 60), 1); const rest = c.paws[0]!.py; b.button("left", true);
    let high = 0, best = 999; for (let i = 0; i < 9; i++) { c.step(b.step(1 / 60), 1); const p = c.paws[0]!; high = Math.max(high, rest - p.py); best = Math.min(best, Math.hypot(p.px - p.hx, p.py - p.hy)); }
    expect(high).toBeGreaterThan(12); expect(best).toBeLessThan(6);
  });
  it("bóng liền khối: hai hình rời ra hai đường, gần nhau thì chảy thành một, tràn lưới vẫn khép kín", () => {
    const b = new Blob(40), loops = (gap: number) => { let open = 0, n = 0; b.begin(0, 0, 1); b.dot(-gap, 0, 6, 0.1); b.dot(gap, 0, 6, 6); b.trace(() => open++, (_a, _b, x, y) => { if (!Number.isFinite(x + y)) throw new Error("hỏng"); }, () => { open--; n++; }); expect(open).toBe(0); return n; };
    expect(loops(11)).toBe(2); expect(loops(7)).toBe(1); expect(loops(18)).toBe(2);
  });
  it("lấp khe: close chỉ lấp rãnh nằm ngang, khe đứng giữ nguyên; seal lấp cả hai", () => {
    const b = new Blob(40), loops = (dx: number, dy: number, fill: () => void) => { let n = 0; b.begin(0, 0, 1); b.dot(-dx, -dy, 5, 0.1); b.dot(dx, dy, 5, 0.1); fill(); b.trace(() => {}, () => {}, () => { n++; }); return n; };
    expect([loops(0, 6, () => {}), loops(0, 6, () => b.close(2, -20, 1)), loops(6, 0, () => b.close(2, -20, 1)), loops(6, 0, () => b.seal(2, -20))]).toEqual([2, 1, 2, 1]);
  });
  it("lấp khe: túi miệng hẹp mà bụng rộng cũng lấp đầy, viền không khép thành vòng", () => {
    const b = new Blob(40), area = (r: number) => { let sum = 0, x0 = 0, y0 = 0; b.begin(0, 0, 1); for (let a = 115; a <= 425; a += 15.5) b.dot(9 * Math.cos((a * Math.PI) / 180), 9 * Math.sin((a * Math.PI) / 180), 2.5, 0.5); if (r) b.seal(r, -30); b.trace((x, y) => { x0 = x; y0 = y; }, (_a, _b, x, y) => { sum += x0 * y - x * y0; x0 = x; y0 = y; }, () => {}); return Math.abs(sum) / 2; };
    expect(area(0)).toBeLessThan(320); expect(area(3)).toBeGreaterThan(370);
  });
});

describe("âm thanh", () => {
  it("mọi tiếng: có tiếng, không vỡ, hai đầu êm, lặp lại được", () => {
    for (const k of SYMBI_KINDS) for (const v of VOICES) for (let i = 0; i < VOICE_VARIANTS[v]; i++) {
      const a = renderVoice(k, v, i); let peak = 0, sum = 0; for (const x of a) { peak = Math.max(peak, Math.abs(x)); sum += x; }
      expect(peak, `${k} ${v}`).toBeGreaterThan(0.02); expect(peak, `${k} ${v}`).toBeLessThanOrEqual(0.98); expect(Math.abs(sum / a.length), `${k} ${v}`).toBeLessThan(0.05);
      expect(Math.abs(a[0]!)).toBeLessThan(0.02); expect(Math.abs(a[a.length - 1]!)).toBeLessThan(0.05);
    }
    expect(renderVoice("cat", "tap", 1)).toEqual(renderVoice("cat", "tap", 1));
  });
  it("tắt thì im, mức nhỏ bỏ tiếng phụ, bấm dồn không thành tràng", () => {
    const f = { ...brainAt().frame, hits: ["left" as const], act: "charge" as const };
    expect(createCues()(f, "off", 0)).toEqual([]);
    expect(createCues()(f, "subtle", 0).some((v) => VOICE_FULL_ONLY.has(v))).toBe(false);
    const c = createCues(); let n = 0; for (let t = 0; t < 1000; t += 10) n += c(f, "full", t).filter((v) => v === "tap").length; expect(n).toBeLessThanOrEqual(15);
  });
});

describe("tiếng vuốt chuột", () => {
  it("rê chậm thì im, vung càng nhanh càng rõ, có trần", () => {
    expect([glideAmount(0), glideAmount(200)]).toEqual([0, 0]); expect(glideAmount(900)).toBeLessThan(glideAmount(2000)); expect(glideAmount(99_999)).toBe(1);
  });
  it("đi và chạy không có tiếng bước chân, chỉ có tiếng lướt", () => {
    for (const act of ["move", "run"] as const) expect(createCues()({ ...brainAt().frame, act }, "full", 0)).toEqual([]);
  });
});

describe("màu mắt và điểm nhấn", () => {
  // canvas giả: chỉ ghi lại các màu đã đặt
  const painted = (kind: "cat" | "dog" | "venom", energy: keyof typeof SYMBI_ENERGY) => {
    const used = new Set<string>(), grad = { addColorStop: (_: number, c: string) => used.add(c) };
    const g = new Proxy({} as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : /Gradient$/.test(String(k)) ? () => grad : k === "measureText" ? () => ({ width: 20 }) : () => undefined), set: (o, k, v) => { o[k as string] = v; if (typeof v === "string") used.add(v); return true; } }) as unknown as CanvasRenderingContext2D;
    const b = brainAt({ kind }), pet = createPet(kind, 8, seeded()); run(b, 1.2, () => pet.step(b.frame, 1)); pet.draw(g, { energy, scale: 1 }); return [...used].sort().join("|");
  };
  it("đổi màu là hình đổi theo, ở cả ba nhân vật", () => {
    vi.stubGlobal("Path2D", class { constructor() { return new Proxy({}, { get: () => () => undefined }); } });
    try { for (const kind of SYMBI_KINDS) { const all = Object.keys(SYMBI_ENERGY).map((e) => painted(kind, e as keyof typeof SYMBI_ENERGY)); expect(new Set(all).size, kind).toBe(6); } } finally { vi.unstubAllGlobals(); }
  });
});

describe("chỗ đứng cạnh con trỏ", () => {
  const make = (x = 900, y = 500, over: Partial<BrainOptions> = {}) => { const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: true, kind: "cat", rand: () => 0.5, ...over }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(x, y, 0); return b; };
  const run = (b: ReturnType<typeof make>, sec: number, path?: (t: number) => [number, number]) => { for (let i = 1; i <= sec * 60; i++) { if (path) { const [x, y] = path(i / 60); b.pointer(x, y, (i * 1000) / 60); } b.step(1 / 60); } return b.frame; };
  it("đứng yên: chân ngang điểm trỏ, thân ở ngay bên cạnh chứ không đè lên", () => {
    const f = run(make(), 3); expect(Math.abs(f.y + BRAIN.feet - f.cy)).toBeLessThan(9); expect(Math.abs(f.x - f.cx)).toBeGreaterThan(28); expect(Math.abs(f.x - f.cx)).toBeLessThan(70);
  });
  it("rê sang phải thì theo sau ở bên trái, rê sang trái thì ngược lại; dừng là tới nơi", () => {
    for (const d of [1, -1]) { const b = make(960); run(b, 1); run(b, 1, (t) => [960 + d * t * 500, 500]); expect(Math.sign(b.frame.x - b.frame.cx)).toBe(-d); run(b, 1); expect(Math.hypot(b.frame.x - b.frame.cx, b.frame.y + BRAIN.feet - b.frame.cy)).toBeLessThan(75); expect(Math.sign(b.frame.x - b.frame.cx)).toBe(-d); }
  });
  it("sát mép trái, phải: đổi bên để không đè lên điểm trỏ", () => {
    for (const x of [4, 1916]) { const f = run(make(x), 3); expect(Math.abs(f.x - x)).toBeGreaterThan(28); expect(f.x).toBeGreaterThan(20); expect(f.x).toBeLessThan(1900); }
  });
});

describe("tâm trí không giật cục", () => {
  it("rê chuột làm việc bình thường: không rình rồi bỏ dở liên tục", () => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind: "cat", rand: (() => { let q = 7; return () => (q = (q * 16807) % 2147483647) / 2147483647; })() }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0);
    let was: string | null = null, starts = 0;
    for (let i = 1; i <= 60 * 60; i++) { const t = i / 60, k = Math.floor(t / 1.5), u = Math.min(1, (t % 1.5) / 0.7), e = u * u * (3 - 2 * u), at = (n: number) => 960 + 600 * Math.sin(n * 2.4); b.pointer(at(k) + (at(k + 1) - at(k)) * e, 500, t * 1000); b.step(1 / 60); if (b.frame.whim && b.frame.whim !== was) starts++; was = b.frame.whim; }
    expect(starts).toBeLessThan(6);
  });
  it("giữ phím âm lượng hay vuốt ve mãi không làm lại từ đầu giữa chừng", () => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind: "dog" }); b.pointer(900, 500, 0); b.volume(); let back = 0, at = 0;
    for (let i = 0; i < 60; i++) { b.volume(); b.step(1 / 60); if (b.frame.act === "roar" && b.frame.at < at) back++; at = b.frame.at; } expect(back).toBe(0);
  });
});

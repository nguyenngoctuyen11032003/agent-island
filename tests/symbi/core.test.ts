import { describe, expect, it } from "vitest";
import { BRAIN, createSymbiBrain, type BrainOptions, type SymbiBrain } from "../../src/core/symbi/brain";
import { createBeast } from "../../src/core/symbi/beast";
import { Blob } from "../../src/core/symbi/blob";
import { createCues } from "../../src/core/symbi/cues";
import { CURSOR_NAMES, cursorBytes, cursorFile, drawCursor, WAIT_FRAMES } from "../../src/core/symbi/cursor-art";
import { ShakeDetector } from "../../src/core/symbi/shake";
import { DEFAULT_SYMBI, normalizeSymbi, SYMBI_DEMOS, SYMBI_KINDS, type SymbiFrame } from "../../src/core/symbi/types";
import { createVenomPet, NODES } from "../../src/core/symbi/venom-pet";
import { glideAmount, renderVoice, VOICE_FULL_ONLY, VOICES } from "../../src/core/symbi/voice";

const OPT: BrainOptions = { scale: 1, sleepSec: 30, mode: "follow", calm: false };
const seeded = () => { let r = 7; return () => (r = (r * 16807) % 2147483647) / 2147483647; };
const brainAt = (o: Partial<BrainOptions> = {}) => { const b = createSymbiBrain({ ...OPT, ...o }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0); return b; };
const run = (b: SymbiBrain, sec: number, each?: (t: number) => void) => { for (let t = 0; t < sec; t += 1 / 60) { each?.(t); b.step(1 / 60); } };

describe("cài đặt thú cưng", () => {
  it("mặc định tắt hết, không tiếng", () => expect([DEFAULT_SYMBI.pet, DEFAULT_SYMBI.cursor, DEFAULT_SYMBI.sound]).toEqual([false, false, "off"]));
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
    const f = b.frame; expect(Math.hypot(f.x - 1915, f.y - 5)).toBeLessThan(BRAIN.leash * 1.5); expect(f.x).toBeLessThanOrEqual(1920); expect(f.y).toBeGreaterThanOrEqual(0);
  });
  it("nghỉ, ngủ, ngừng vẽ, rồi tỉnh khi chuột động", () => {
    const b = brainAt({ sleepSec: 15 }); run(b, 12); expect(b.frame.act).toBe("rest"); run(b, 5); expect(b.frame.act).toBe("sleep"); expect(b.pace()).toBe(125);
    run(b, BRAIN.deepSec); expect(b.pace()).toBe(0);
    b.pointer(960, 500, 90_000); expect(b.frame.act).toBe("wake"); expect(b.pace()).toBe(16);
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
  it.each(["cat", "dog"] as const)("%s: chân, đầu, tai chuyển động liền mạch khi đi, chạy, quay đầu", (kind) => {
    for (const [path, most] of [[(t: number) => t * 150, 1], [(t: number) => t * 900, 4], [(t: number) => Math.sin(t * 2.2) * 150, 1.5]] as const) {
      const b = brainAt(), c = createBeast(kind, seeded()), seen: number[][] = [];
      for (let i = 0; i < 240; i++) { b.pointer(Math.round(900 + path(i / 60)), 500, 3000 + i * 16.7); const f = b.step(1 / 60); c.step(f, 1); if (i > 90) seen.push([...c.paws.flatMap((p) => [p.px - f.x, p.py - f.y, p.kx - f.x, p.ky - f.y]), c.head.x - f.x, c.head.y - f.y, ...c.flaps.flatMap((q) => [q.x, q.y])]); }
      const jerk = seen.slice(3).flatMap((q, i) => q.map((x, k) => Math.abs(x - 3 * seen[i + 2]![k]! + 3 * seen[i + 1]![k]! - seen[i]![k]!))).sort((x, y) => x - y);
      expect(jerk[Math.floor(jerk.length * 0.99)]!).toBeLessThan(most);
    }
  });
  it("mèo vỗ: bàn chân giơ lên ngang đầu rồi chạm đúng điểm bấm trong 0,15 giây", () => {
    const b = brainAt(), c = createBeast("cat", seeded()); for (let i = 0; i < 60; i++) c.step(b.step(1 / 60), 1); const rest = c.paws[0]!.py; b.button("left", true);
    let high = 0, best = 999; for (let i = 0; i < 9; i++) { c.step(b.step(1 / 60), 1); const p = c.paws[0]!; high = Math.max(high, rest - p.py); best = Math.min(best, Math.hypot(p.px - p.hx, p.py - p.hy)); }
    expect(high).toBeGreaterThan(12); expect(best).toBeLessThan(6);
  });
  it("bóng liền khối: hai hình rời ra hai đường, gần nhau thì chảy thành một, tràn lưới vẫn khép kín", () => {
    const b = new Blob(40), loops = (gap: number) => { let open = 0, n = 0; b.begin(0, 0, 1); b.dot(-gap, 0, 6, 0.1); b.dot(gap, 0, 6, 6); b.trace(() => open++, (_a, _b, x, y) => { if (!Number.isFinite(x + y)) throw new Error("hỏng"); }, () => { open--; n++; }); expect(open).toBe(0); return n; };
    expect(loops(11)).toBe(2); expect(loops(7)).toBe(1); expect(loops(18)).toBe(2);
  });
});

describe("âm thanh", () => {
  it("mọi tiếng: có tiếng, không vỡ, hai đầu êm, lặp lại được", () => {
    for (const k of SYMBI_KINDS) for (const v of VOICES) for (let i = 0; i < 3; i++) {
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

describe("bộ con trỏ", () => {
  it("mỗi tệp đúng định dạng, điểm nóng nằm trong ảnh và trên nét vẽ mũi tên", () => {
    for (const n of CURSOR_NAMES) {
      const b = cursorBytes(n, 32, "blue"), v = new DataView(b.buffer);
      if (cursorFile(n).endsWith(".ani")) { expect(new TextDecoder().decode(b.slice(0, 4))).toBe("RIFF"); expect(v.getUint32(4, true)).toBe(b.length - 8); expect(v.getUint32(24, true)).toBe(WAIT_FRAMES); continue; }
      expect(v.getUint16(2, true), n).toBe(2); expect(v.getUint32(14, true) + 22, n).toBe(b.length); expect(v.getUint16(10, true)).toBeLessThan(32); expect(v.getUint16(12, true)).toBeLessThan(32);
    }
    const a = drawCursor("arrow", 48, "blue"); expect(a.rgba[(a.hotY * 48 + a.hotX) * 4 + 3]).toBeGreaterThan(200);
  });
});

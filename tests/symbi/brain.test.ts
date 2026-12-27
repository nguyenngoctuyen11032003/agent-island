import { describe, expect, it } from "vitest";
import { fits, NEXT, PHASE_AT, phaseOf, pick, PRIORITY, rank, route, SEE, WHIM_RULES } from "../../src/core/symbi/acts";
import { BRAIN, createSymbiBrain, type BrainOptions, type SymbiBrain } from "../../src/core/symbi/brain";
import { TEMPER } from "../../src/core/symbi/temper";
import { POUNCE_AT, SYMBI_KINDS, SYMBI_WHIMS, WHIM_SEC, type SymbiAct, type SymbiFrame, type SymbiKind, type SymbiWhim } from "../../src/core/symbi/types";
import { probe, trip, TRIPS, type Trip } from "../../scripts/symbi/path-lab";

const seeded = (q = 7) => () => (q = (q * 16807) % 2147483647) / 2147483647;
const at = (kind: SymbiKind, o: Partial<BrainOptions> = {}, x = 900, y = 500, seed = 7) => { const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: seeded(seed), ...o }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(x, y, 0); return b; };
const run = (b: SymbiBrain, sec: number, each?: (f: SymbiFrame, t: number) => void, hz = 60) => { for (let i = 1; i <= Math.round(sec * hz); i++) { const f = b.step(1 / hz); each?.(f, i / hz); } return b.frame; };
const reach = (f: SymbiFrame) => Math.hypot(f.x - f.cx, f.y + BRAIN.feet - f.cy);
const poke = (b: SymbiBrain, n: number) => { for (let i = 0; i < n; i++) { b.button("left", true); b.button("left", false); run(b, 0.1); } };
const ACTS = Object.keys(NEXT) as SymbiAct[];

describe("bảng ưu tiên và bảng chuyển", () => {
  it("mỗi hành động có đúng một hàng; hàng cuối luôn nhận", () => { expect(PRIORITY.map((r) => r.act).sort()).toEqual([...ACTS].sort()); expect(PRIORITY.at(-1)).toEqual({ act: "idle", when: 0, not: 0 }); expect(pick(0)).toBe("idle"); });
  it("hàng trên thắng hàng dưới", () => {
    expect(pick(SEE.dizzy | SEE.drag | SEE.roll)).toBe("dizzy"); expect(pick(SEE.drag | SEE.hold | SEE.fast)).toBe("grip"); expect(pick(SEE.roll | SEE.fast)).toBe("scroll"); expect(pick(SEE.fast | SEE.going)).toBe("run"); expect(rank("dizzy")).toBeGreaterThan(rank("purr"));
  });
  it("đang kéo, giữ, cuộn, đi, làm trò hay có việc chờ thì không nằm, không ngủ", () => { for (const k of ["drag", "hold", "roll", "going", "whim", "busy"] as const) expect(["rest", "sleep"], k).not.toContain(pick(SEE.late | SEE.drowsy | SEE[k])); expect(pick(SEE.late | SEE.drowsy)).toBe("sleep"); });
  it("đang giận thì vuốt cũng không gừ; giảm chuyển động thì không choáng", () => { expect(pick(SEE.purr | SEE.cross)).toBe("idle"); expect(pick(SEE.dizzy | SEE.calm)).toBe("idle"); });
  it("ngủ chỉ ra bằng tỉnh dậy, chỉ vào từ lúc yên; từ đâu cũng tới được mọi nơi", () => {
    expect(NEXT.sleep).toEqual(["wake"]); for (const a of ACTS) { if (a !== "idle" && a !== "rest") expect(NEXT[a], a).not.toContain("sleep"); if (a !== "sleep") expect(NEXT[a], a).not.toContain("wake"); }
    for (const a of ACTS) for (const z of ACTS) { if (z === "wake") continue; let q = a, n = 0; while (q !== z && n++ < 4) { const next = route(q, z); expect(q === next || NEXT[q].includes(next), `${q} → ${next}`).toBe(true); q = next; } expect(q, `${a} → ${z}`).toBe(z); }
  });
  it("việc nào cần tâm trạng nào", () => {
    const m = { energy: 1, huff: 0, wary: 0, bond: 0.5 }; for (const w of SYMBI_WHIMS) expect(fits(w, m, false, false), w).toBe(true);
    expect(fits("stalk", { ...m, energy: 0.2 }, false, false)).toBe(false); for (const w of ["nuzzle", "stretch", "stalk"] as const) { expect(fits(w, m, false, true), w).toBe(false); expect(WHIM_RULES[w].glad).toBe(true); } expect(fits("nuzzle", m, true, false)).toBe(false);
  });
  it("mỗi việc đi đủ năm chặng, đúng thứ tự; vồ đúng mốc", () => {
    for (const w of SYMBI_WHIMS) { const seen: string[] = []; for (let u = 0; u <= 1; u += 0.005) { const p = phaseOf(w, u); if (p !== seen.at(-1)) seen.push(p); } expect(seen, w).toEqual(["notice", "wind", "act", "after", "back"]); }
    expect(PHASE_AT.stalk[1]).toBe(POUNCE_AT);
  });
  it("Umbra không ngáp, và mỗi loài thích một kiểu", () => { expect(TEMPER.venom.taste.yawn).toBe(0); const top = (k: SymbiKind) => SYMBI_WHIMS.reduce((a, w) => (TEMPER[k].taste[w] > TEMPER[k].taste[a] ? w : a)); expect(top("dog")).toBe("stretch"); expect(top("cat")).not.toBe("stretch"); });
});

describe("theo kịp con trỏ", () => {
  // đúng đường đi của s14: đi thong thả và chạy nhanh. Ba giây đầu là lúc để ý rồi mới nhấc chân, sau đó phải bám sát
  const lag = (kind: SymbiKind, w: number, r: number, worn: boolean, seed: number) => {
    const b = at(kind, {}, 900, 500, seed), far: number[] = []; let T = 0;
    const ride = (sec: number, w: number, r: number, from: number) => { for (let i = 1; i <= sec * 60; i++) { const t = i / 60; T += 1000 / 60; b.pointer(900 + Math.sin(t * w) * r, 500 + Math.sin(2 * t * w) * r * 0.35, T); const f = b.step(1 / 60); if (t > from) far.push(Math.hypot(f.x - f.cx, f.y - f.cy)); } };
    run(b, 2.5); if (worn) ride(25, 3.2, 420, Infinity); ride(8, w, r, 3); return far.sort((x, y) => x - y)[Math.floor(far.length * 0.95)]!;
  };
  for (const kind of SYMBI_KINDS) it(`${kind}: ba giây là theo kịp; mệt và đang nép cho chủ làm việc cũng không tụt lại`, () => {
    for (const worn of [false, true]) for (let seed = 1; seed <= 12; seed++) { expect(lag(kind, 1.2, 160, worn, seed * 77), `đi, mệt ${worn}, hạt ${seed}`).toBeLessThan(110); expect(lag(kind, 3.2, 420, worn, seed * 77), `chạy, mệt ${worn}, hạt ${seed}`).toBeLessThan(200); }
  });
});

describe("ba tính nết khác hẳn nhau", () => {
  const P = Object.fromEntries(SYMBI_KINDS.map((k) => [k, probe(createSymbiBrain, k)])) as Record<SymbiKind, Record<string, number>>;
  it("phản ứng: chó và mèo đi gần như ngay, chó nhanh hơn một chút, Umbra quan sát lâu nhất", () => { expect(P.dog.phanUng!).toBeLessThan(0.13); expect(P.cat.phanUng!).toBeLessThan(0.13); expect(P.cat.phanUng!).toBeGreaterThan(P.dog.phanUng!); expect(P.venom.phanUng!).toBeGreaterThan(P.cat.phanUng! + 0.15); }); // mèo trước đây ngó chừng 0,2 giây rồi mới đi: chủ dự án muốn nó bám chuột tức thì
  it("mèo và Umbra đã để ý rõ trước khi thân nhấc đi", () => { expect(P.cat.heedKhiDi!).toBeGreaterThan(0.8); expect(P.venom.heedKhiDi!).toBeGreaterThan(0.8); });
  it("cả ba dừng đúng chỗ, chó hăng thì trượt thêm một bước", () => { expect(P.dog.chayLo!).toBeLessThan(15); // trước đây chó cố ý lố 40–120 px, nhìn như trượt chân
    expect(P.cat.chayLo!).toBeLessThan(6); expect(P.venom.chayLo!).toBeLessThan(6); });
  it("Umbra lao một mạch: nhanh nhất", () => { for (const k of ["cat", "dog"] as const) expect(P.venom.tocDoDinh!, k).toBeGreaterThan(P[k].tocDoDinh! * 1.05); }); // mèo và chó nay cũng chạy hết sức nên khoảng cách ngắn lại, thời gian tới nơi ngang nhau
  it("con trỏ dời đi là đi theo, không con nào ngồi ì nhìn", () => { for (const k of SYMBI_KINDS) expect(P[k].chiNhin!, k).toBe(0); });
  it("rê đều: Umbra trườn từng nhịp dồn rồi chùng, hai con có chân đi đều", () => { expect(P.venom.nhipTruon!).toBeGreaterThan(0.12); expect(P.cat.nhipTruon!).toBeLessThan(0.05); expect(P.dog.nhipTruon!).toBeLessThan(0.05); });
  it("cả ba đi thẳng tới con trỏ, không vòng vèo", () => {
    const bow = (k: SymbiKind) => { let most = 0; for (let s = 1; s < 9; s++) { const r = trip(createSymbiBrain, k, { name: "", sec: 8, at: (t) => [600 + 260 * Math.min(1, t / 0.2), 500] }, 60, s * 77), a = r[0]!, z = r.at(-1)!; most = Math.max(most, ...r.map((p) => Math.abs((p.x - a.x) * (z.y - a.y) - (p.y - a.y) * (z.x - a.x)) / (Math.hypot(z.x - a.x, z.y - a.y) || 1))); } return most; };
    expect(bow("cat")).toBeLessThan(4); expect(bow("dog")).toBeLessThan(4); expect(bow("venom")).toBeLessThan(4);
  });
  it("bị chọc: mèo giận lâu và bỏ ra xa, chó quên ngay", () => {
    const sulk = (k: SymbiKind) => { const b = at(k); run(b, 2); const d0 = reach(b.frame); poke(b, 14); let far = 0, sec = 0; run(b, 14, (f) => { far = Math.max(far, reach(f)); if (f.huff > 0.1) sec += 1 / 60; }); return { more: far - d0, sec }; };
    const cat = sulk("cat"), dog = sulk("dog"); expect(cat.more).toBeGreaterThan(25); expect(cat.sec).toBeGreaterThan(5); expect(dog.sec).toBeLessThan(2.6); expect(dog.more).toBeLessThan(cat.more * 0.75);
  });
  it("giận: mèo ngoảnh mắt đi chỗ khác, Umbra vẫn nhìn chằm chằm", () => { for (const [k, away] of [["cat", true], ["venom", false]] as const) { const b = at(k); run(b, 2); poke(b, 14); run(b, 0.8); const f = b.frame; expect(Math.sign(f.gx - f.x) !== Math.sign(f.cx - f.x), k).toBe(away); } });
  it("chó vui hơn hẳn; lúc rảnh ba con làm những việc khác nhau", () => {
    expect(run(at("dog"), 3).glee).toBeGreaterThan(run(at("cat"), 3).glee + 0.3);
    const did = (k: SymbiKind) => { const n = Object.fromEntries(SYMBI_WHIMS.map((w) => [w, 0])) as Record<SymbiWhim, number>, b = at(k, { sleepSec: 300 }); let was: string | null = null, all = 0, x = 900; for (let r = 0; r < 60; r++) { b.pointer((x += r % 2 ? 9 : -9), 500, r * 20_000); run(b, 10, (f) => { if (f.whim && f.whim !== was) { n[f.whim]++; all++; } was = f.whim; }, 30); } return { n, all }; };
    const cat = did("cat"), dog = did("dog"), ven = did("venom"); expect(dog.all).toBeGreaterThan(cat.all * 1.15); expect(ven.n.yawn).toBe(0); expect(dog.n.stretch / dog.all).toBeGreaterThan(1.5 * cat.n.stretch / cat.all); expect(cat.n.groom / cat.all).toBeGreaterThan(1.5 * ven.n.groom / ven.all);
  });
});

describe("thân có sức chân", () => {
  const legged = ["cat", "dog"] as const;
  it.each(legged)("%s: vận tốc và gia tốc liền mạch dù toạ độ chuột nguyên", (kind) => {
    for (const t of TRIPS) { const r = trip(createSymbiBrain, kind, t, 120); let step = 0, kink = 0; for (let i = 2; i < r.length; i++) { const [p, q, z] = [r[i - 2]!, r[i - 1]!, r[i]!]; step = Math.max(step, Math.hypot(z.vx - q.vx, z.vy - q.vy)); kink = Math.max(kink, Math.hypot(z.vx - 2 * q.vx + p.vx, z.vy - 2 * q.vy + p.vy)); } expect(step, t.name).toBeLessThan(150); expect(kink, t.name).toBeLessThan(60); }
  });
  it.each(legged)("%s: rê đều thì đi đều, không rung theo từng điểm ảnh", (kind) => { for (const v of [50, 80, 110, 300]) { const r = trip(createSymbiBrain, kind, { name: "", sec: 9, at: (t) => [200 + v * t, 500] }, 60).slice(420).map((p) => p.v); expect(Math.max(...r) - Math.min(...r), String(v)).toBeLessThan(4 + v * 0.05); } });
  it.each(SYMBI_KINDS)("%s: đứng thì đứng hẳn, không lết vài px mỗi giây", (kind) => {
    for (const [v, seed] of [[4, 3], [9, 5], [16, 7], [24, 9]] as const) { const r = trip(createSymbiBrain, kind, { name: "", sec: 14, at: (t) => [500 + v * t, 500] }, 60, seed), still = r.filter((p) => p.v === 0).length / r.length; let crawl = 0, most = 0; for (const p of r) most = Math.max(most, (crawl = p.v > 0 && p.v < 26 ? crawl + 1 / 60 : 0)); expect(most, `${v} px/s`).toBeLessThan(0.12); expect(still, `${v} px/s`).toBeGreaterThan(0.3); }
    const b = at(kind); run(b, 40, (f) => { if (!f.whim && f.act === "idle" && f.at > 0.3) expect(Math.hypot(f.vx, f.vy) === 0 || Math.hypot(f.vx, f.vy) > 14 || f.at < 0.4).toBe(true); });
  });
  it.each(SYMBI_KINDS)("%s: con trỏ lượn nhanh hơn sức chân vẫn theo kịp, không nhanh vô lý", (kind) => { for (const seed of [3, 11, 29]) { const r = trip(createSymbiBrain, kind, TRIPS[5]!, 60, seed); expect(Math.max(...r.slice(60).map((p) => Math.hypot(p.x - p.cx, p.y - p.cy)))).toBeLessThan(230); expect(Math.max(...r.map((p) => p.v))).toBeLessThan(2400); } });
  it.each(legged)("%s: chạy nhanh mà con trỏ ngoặt ngược thì vòng cung, không lùi qua điểm đứng; đi chậm thì dừng rồi quay", (kind) => {
    const turn = (v: number): Trip => ({ name: "", sec: 3.2, at: (t) => [700 + (t < 0.8 ? v * t : 0.8 * v - v * (t - 0.8)), 500] }), low = (v: number) => { const r = trip(createSymbiBrain, kind, turn(v), 60, 13), go = r.findIndex((p) => p.v > v * 0.8); return Math.min(...r.slice(go, 130).map((p) => p.v)); };
    expect(low(900)).toBeGreaterThan(110); expect(low(110)).toBeLessThan(60);
  });
  it.each(SYMBI_KINDS)("%s: chạy lố cũng không văng khỏi màn hình", (kind) => { for (const [x, y] of [[1915, 500], [4, 500], [900, 1076], [900, 3], [1915, 1076]] as const) { const b = at(kind); run(b, 1); for (let i = 1; i <= 12; i++) { b.pointer(900 + ((x - 900) * i) / 12, 500 + ((y - 500) * i) / 12, 2000 + i * 16); b.step(1 / 60); } run(b, 2, (f) => { expect(f.x).toBeGreaterThanOrEqual(29); expect(f.x).toBeLessThanOrEqual(1891); expect(f.y).toBeGreaterThanOrEqual(kind === "venom" ? 59 : 45); /* mèo và chó đứng sát mép trên hơn để với tới điểm bấm mà khỏi nhảy cao; 45 px là vừa đủ chỗ cho tai */ expect(f.y).toBeLessThanOrEqual(1051); }); } });
  it.each(SYMBI_KINDS)("%s: 30, 60, 144 khung/giây ra gần như một đường", (kind) => {
    for (const t of TRIPS) { const a = trip(createSymbiBrain, kind, t, 60), b = trip(createSymbiBrain, kind, t, 30), c = trip(createSymbiBrain, kind, t, 240); let off = 0; for (let i = 1; i < b.length; i++) { const p = a[2 * i + 1]!, q = b[i]!, z = c[8 * i + 7]!; off = Math.max(off, Math.hypot(p.x - q.x, p.y - q.y), Math.hypot(p.x - z.x, p.y - z.y)); } expect(off, t.name).toBeLessThan(t.name === "lượn s14" ? 60 : 30); }
  });
  it("khung trễ 0,25 giây: không nổ, không văng", () => { for (const kind of SYMBI_KINDS) { const b = at(kind); for (let i = 0; i < 80; i++) { b.pointer(900 + Math.sin(i) * 700, 500 + Math.cos(i * 1.3) * 300, i * 250); const f = b.step(0.25); expect(Number.isFinite(f.x + f.y + f.vx + f.vy)).toBe(true); expect(Math.hypot(f.vx, f.vy)).toBeLessThan(4000); } run(b, 8); expect(reach(b.frame)).toBeLessThan(240); } });
});

describe("trở lại cạnh con trỏ", () => {
  it("vắng mặt rồi trở lại: đứng ngay cạnh con trỏ ở chỗ mới, quên việc cũ, không giật mình", () => {
    for (const kind of SYMBI_KINDS) { const b = at(kind); run(b, 2); b.pointer(1500, 200, 0); run(b, 0.2); b.button("left", true); b.button("right", true); b.wheel(4); b.alive(false, true); run(b, 0.15); expect(b.frame.life).toBe(0); b.land(300, 700); b.alive(true, true); const x0 = b.frame.x, y0 = b.frame.y; run(b, 1, (f) => { expect(["idle", "move"], kind).toContain(f.act); expect(Math.hypot(f.x - x0, f.y - y0), kind).toBeLessThan(20); expect(reach(f)).toBeLessThan(90); expect(f.hits).toEqual([]); }); expect(b.frame.life).toBe(1); }
  });
  it("trở lại ở góc màn hình (nút Start): hiện ra ngay trong màn hình", () => { { const b = at("cat"); b.land(6, 1070); b.alive(true, true); run(b, 0.5, (f) => { expect(f.x).toBeGreaterThan(25); expect(f.y).toBeLessThan(1055); expect(reach(f)).toBeLessThan(90); }); } });
});

describe("bị bấm, giữ, lắc", () => {
  const shake = (b: SymbiBrain, len: number, ms: number, n: number) => { let t = 5000; for (let i = 0; i < n; i++) for (let k = 1; k <= 6; k++) { t += ms / 6; const u = k / 6; b.pointer(900 + (i % 2 ? len * (1 - u) : len * u), 500, t); b.step(ms / 6000); } };
  it("bấm khi còn ở xa: Umbra chạy tới rồi mới vỗ; mèo, chó vỗ ngay (tiếng và hình không trễ); không bỏ quên cú bấm", () => {
    for (const kind of SYMBI_KINDS) { const b = at(kind); run(b, 1); b.pointer(1300, 500, 2000); b.button("left", true); b.button("left", false); let when = -1; run(b, 1, (f, t) => { if (f.hits.length) { expect(when).toBe(-1); when = t; } }); expect(when, kind).toBeGreaterThan(kind === "venom" ? 0.05 : 0); expect(when, kind).toBeLessThan(kind === "venom" ? 0.5 : 0.02); }
    const b = at("cat"); run(b, 1); b.button("left", true); expect(b.step(1 / 60).hits).toEqual(["left"]);
  });
  it("lắc nhẹ thì gừ, thời lượng như cũ; đang giận thì vuốt chỉ thêm bực", () => {
    const b = at("cat"); run(b, 1); shake(b, 60, 160, 9); expect(b.frame.act).toBe("purr"); let last = 0; run(b, 4, (f) => { if (f.act === "purr") last = f.at; }); expect(last).toBeGreaterThan(BRAIN.purr - 0.05); expect(last).toBeLessThanOrEqual(BRAIN.purr + 0.01);
    const c = at("cat"); run(c, 1); poke(c, 12); shake(c, 60, 160, 9); expect(c.frame.act).not.toBe("purr");
  });
  it("lắc mạnh thì choáng đủ giây, hết choáng mới giận", () => { const b = at("cat"); run(b, 1); shake(b, 160, 90, 8); expect(b.frame.act).toBe("dizzy"); expect(b.frame.huff).toBeLessThan(0.05); run(b, BRAIN.dizzy + 0.6); expect(b.frame.act).not.toBe("dizzy"); expect(b.frame.huff).toBeGreaterThan(0.6); });
  it("lôi mèo đi mãi thì nó bực, chó thì vẫn vui", () => { const tug = (k: SymbiKind) => { const b = at(k); run(b, 1); b.button("left", true); for (let i = 0; i < 300; i++) { b.pointer(900 + i * 2, 500, 2000 + i * 16); b.step(1 / 60); } expect(b.frame.act).toBe("grip"); return b.frame; }; expect(tug("cat").huff).toBeGreaterThan(0.2); expect(tug("dog").huff).toBe(0); });
  it("vồ từ xa: chạm con mồi đúng mốc 0,86, thân bay liền mạch", () => {
    const b = at("cat", {}, 900, 500, 3); run(b, 1); b.pointer(1000, 500, 3000); b.force("stalk"); const from = Math.abs(b.frame.x - 1000); let hit = 999, before = 999, was = 0, kink = 0, wasA = 0;
    run(b, WHIM_SEC.stalk, (f) => { if (f.wu < POUNCE_AT) before = Math.abs(f.x - f.cx); if (f.wu >= 0.84 && f.wu < 0.88) hit = Math.min(hit, Math.abs(f.x - f.cx)); const a = f.vx - was; kink = Math.max(kink, Math.abs(a - wasA)); wasA = a; was = f.vx; });
    expect(from).toBeGreaterThan(100); expect(before).toBeLessThanOrEqual(from); expect(hit).toBeLessThan(BRAIN.leash * 0.62); expect(kink).toBeLessThan(120);
  });
});

describe("tâm trạng đổi cách đi đứng", () => {
  const dash = (b: SymbiBrain) => { let v = 0; for (let i = 1; i <= 10; i++) { b.pointer(b.frame.cx + 40, 500, 900_000 + i * 16); b.step(1 / 60); } run(b, 2, (f) => { v = Math.max(v, Math.hypot(f.vx, f.vy)); }); return v; };
  it("mệt thì chạy chậm hẳn, nghỉ thì hồi; chó hồi nhanh hơn mèo", () => {
    const tired = (k: SymbiKind) => { const b = at(k); for (let i = 0; i < 1500; i++) { b.pointer(960 + Math.sin(i / 18) * 700, 500, 1000 + i * 16); b.step(1 / 60); } return b; };
    const b = tired("cat"), low = b.frame.energy; expect(low).toBeLessThan(0.25); b.pointer(400, 500, 800_000); run(b, 0.5); const slow = dash(b), fresh = at("cat", {}, 400); run(fresh, 1); expect(slow).toBeLessThan(dash(fresh) * 0.85);
    const back = (k: SymbiKind) => { const q = tired(k); const e = q.frame.energy; run(q, 4); return q.frame.energy - e; }; expect(back("dog")).toBeGreaterThan(back("cat") * 1.2);
  });
  it("càng gắn bó càng đứng gần; dè chừng thì xa ra", () => {
    const rest = (prep: (b: SymbiBrain) => void) => { const b = at("cat"); run(b, 0.5); prep(b); b.pointer(1300, 500, 50_000); run(b, 0.2); b.pointer(1700, 500, 51_000); let d = 0; run(b, 3, (f) => { d = f.whim ? d : reach(f); }); return d; };
    const plain = rest(() => undefined), fond = rest((b) => { for (let i = 0; i < 4; i++) { b.demo("purr"); run(b, 3); } }), sour = rest((b) => poke(b, 14)); expect(fond).toBeLessThan(plain); expect(sour).toBeGreaterThan(plain + 15);
  });
});

describe("chủ đang làm việc thì yên lặng", () => {
  /** đưa con trỏ tới từ hướng này rồi dừng hẳn */
  const arrive = (kind: SymbiKind, a: number, prep: (b: SymbiBrain) => void = () => undefined) => { const b = at(kind); run(b, 0.5); prep(b); for (let i = 1; i <= 30; i++) { const e = (i / 30) ** 2 * (3 - i / 15); b.pointer(Math.round(900 + Math.cos(a) * 260 * e), Math.round(500 + Math.sin(a) * 260 * e), 2000 + i * 16); b.step(1 / 60); } run(b, 1.5); return b; };
  it.each(["cat", "dog"] as const)("%s: gõ chữ, có chữ dưới con trỏ: cứ đứng nguyên chỗ, không làm trò", (kind) => {
    for (const shape of ["hidden", "text"] as const) for (let d = 0; d < 8; d++) { const b = arrive(kind, (d * Math.PI) / 4), x = b.frame.x, y = b.frame.y; b.shape(shape); run(b, 3, (f) => { expect(f.whim).toBeNull(); expect(Math.hypot(f.x - x, f.y - y), `${shape} hướng ${d}`).toBeLessThan(7); }); expect(b.frame.quiet).toBeGreaterThan(0.6); }
  });
  it.each(SYMBI_KINDS)("%s: đang ở bên phải con trỏ thì gõ chữ, bôi chữ, mở menu cũng không chạy sang trái", (kind) => {
    for (const mode of ["hidden", "text", "menu"] as const) { const b = arrive(kind, Math.PI), f = b.frame; expect(f.x).toBeGreaterThan(f.cx); if (mode === "menu") { b.button("right", true); b.button("right", false); } else b.shape(mode); run(b, 2.5, () => expect(f.x, mode).toBeGreaterThan(f.cx + 5)); expect(f.quiet, mode).toBeGreaterThan(0.6); expect(f.vx, mode).toBe(0); }
  });
  it.each(["cat", "dog"] as const)("%s: bấm phải: vỗ rồi nép lên trên menu, đứng đó khi con trỏ chọn trong menu, ra khỏi menu thì theo ngay", (kind) => {
    for (const a of [0, Math.PI]) { const b = arrive(kind, a), side = Math.sign(b.frame.x - b.frame.cx), mx = b.frame.cx, my = b.frame.cy; b.button("right", true); b.button("right", false); run(b, 1.5); expect(Math.sign(b.frame.x - mx)).toBe(side); expect(b.frame.y + BRAIN.feet).toBeLessThan(my); const x = b.frame.x, y = b.frame.y;
      for (let i = 1; i <= 60; i++) { b.pointer(mx + i, my + i * 3, 9000 + i * 16); b.step(1 / 60); } run(b, 1); expect(Math.hypot(b.frame.x - x, b.frame.y - y)).toBeLessThan(4); for (let i = 1; i <= 20; i++) { b.pointer(mx + 60 - i * 12, my + 180, 12_000 + i * 16); b.step(1 / 60); } run(b, 1); expect(reach(b.frame)).toBeLessThan(60); }
  });
  it("menu lật lên ở mép dưới, hay hết chỗ ở mép trên: sang bên không có menu", () => { for (const y of [30, 1050]) { const b = at("cat", {}, 900, y); run(b, 0.5); for (let i = 1; i <= 30; i++) { b.pointer(900 - i * 9, y, 2000 + i * 16); b.step(1 / 60); } run(b, 1); expect(b.frame.x).toBeGreaterThan(b.frame.cx); b.button("right", true); b.button("right", false); run(b, 2); expect(b.frame.x, String(y)).toBeLessThan(b.frame.cx - 30); } });
  it("làm việc liên tục thì im dần sau chừng nửa phút, ngơi tay thì thôi; di chuyển lặt vặt không tính", () => {
    const work = (sec: number, gap: number) => { const b = at("dog"); let q = 0; run(b, sec, (f, t) => { if (t % gap < gap * 0.6) b.pointer(900 + Math.sin(t * 2) * 200, 500 + Math.cos(t) * 60, t * 1000); q = f.quiet; if (q > 0.3) expect(f.whim).toBeNull(); }); return { b, q }; };
    expect(work(10, 1).q).toBeLessThan(0.05); const long = work(30, 1); expect(long.q).toBeGreaterThan(0.4); expect(run(long.b, 6).quiet).toBeLessThan(0.05); expect(work(40, 8).q).toBeLessThan(0.05);
  });
});

describe("ngẫu nhiên nhiều nghìn sự kiện: các luật luôn đúng", () => {
  it.each(SYMBI_KINDS.flatMap((k) => [1, 2, 3].map((s) => [k, s] as const)))("%s, hạt giống %d", (kind, seed) => {
    const r = seeded(seed * 7919), b = at(kind, { sleepSec: 10, rand: seeded(seed + 40) }); let x = 900, y = 500, t = 0, down = false, shape = "arrow", menu = 0, calm = false;
    let mx = 0, my = 0, act: SymbiAct = "idle", whim: SymbiWhim | null = null, last: SymbiWhim | null = null, huff = 0, sore = 99, events = 0, slid = 0; const seen = new Set<string>(), was = { heed: 0, huff: 0, glee: 0, quiet: 0, curl: 0, charge: 0, energy: 1, bond: 0.3, wary: 0 };
    const bad = (why: string) => { throw new Error(`${kind}/${seed} giây ${(t / 1000).toFixed(2)}: ${why}`); };
    const frame = () => {
      const f = b.step(1 / 60); t += 1000 / 60; menu = Math.max(0, menu - 1 / 60); if (Math.hypot(x - mx, y - my) > 340) menu = 0; seen.add(f.act); if (f.whim) seen.add(f.whim);
      for (const k of ["x", "y", "vx", "vy", "gx", "gy", "spin"] as const) if (!Number.isFinite(f[k])) bad(`${k} hỏng`);
      for (const k of Object.keys(was) as (keyof typeof was)[]) { if (f[k] < 0 || f[k] > 1) bad(`${k} = ${f[k]}`); if (Math.abs(f[k] - was[k]) > 0.37) bad(`${k} nhảy ${was[k].toFixed(2)} → ${f[k].toFixed(2)}`); was[k] = f[k]; }
      if (down && (f.act === "sleep" || f.act === "rest")) bad(`đang giữ chuột mà ${f.act}`);
      if (act === "sleep" && f.act !== "sleep" && f.act !== "wake") bad(`ngủ → ${f.act}`);
      if (f.act === "sleep" && act !== "sleep" && act !== "idle" && act !== "rest") bad(`${act} → ngủ`);
      sore = f.huff > huff + 0.02 ? 0 : sore + 1 / 60; huff = f.huff;
      if (sore < TEMPER[kind].cross.grudge - 0.5) { if (f.act === "purr" && act !== "purr") bad("vừa bị chọc mà gừ"); if (sore > 0.6 && f.glee > 0.06) bad(`vừa bị chọc mà vui ${f.glee.toFixed(2)}`); if (f.whim && f.whim !== whim && WHIM_RULES[f.whim].glad) bad(`vừa bị chọc mà ${f.whim}`); }
      if (f.whim && f.whim !== whim) { if (f.whim === last) bad(`lặp ${f.whim}`); last = f.whim; if (f.whim === "stalk" && f.energy < 0.39) bad("mệt lả mà vồ"); if (calm || shape !== "arrow" || menu > 0.05) bad(`đang bận mà ${f.whim}`); if (f.act !== "idle") bad(`${f.whim} khi ${f.act}`); }
      whim = f.whim; act = f.act;
      if (f.act === "idle" && !f.whim && f.at > 0.3 && Math.hypot(f.vx, f.vy) > 14) { if (++slid > 1) bad("đứng mà trôi"); } else slid = 0;
    };
    for (let i = 0; i < 2500; i++) {
      events++; const e = r();
      if (e < 0.3) { x = Math.min(1900, Math.max(10, x + (r() - 0.5) * 30)); y = Math.min(1060, Math.max(10, y + (r() - 0.5) * 20)); b.pointer(Math.round(x), Math.round(y), t); }
      else if (e < 0.45) { const tx = r() * 1900, ty = r() * 1060, n = 4 + Math.floor(r() * 30), x0 = x, y0 = y; for (let k = 1; k <= n; k++) { x = x0 + ((tx - x0) * k) / n; y = y0 + ((ty - y0) * k) / n; if (Math.hypot(tx - x0, ty - y0) / n > 30) menu = 0; b.pointer(Math.round(x), Math.round(y), t); frame(); } }
      else if (e < 0.52) { const len = r() < 0.5 ? 60 : 170, x0 = x; for (let k = 0; k < 48; k++) { x = x0 + (Math.floor(k / 6) % 2 ? len * (1 - (k % 6) / 6) : (len * (k % 6)) / 6); b.pointer(Math.round(x), Math.round(y), t); frame(); } }
      else if (e < 0.62) { down = !down; b.button("left", down); menu = 0; }
      else if (e < 0.66) { b.button("right", true); b.button("right", false); menu = 4; mx = x; my = y; }
      else if (e < 0.7) { for (let k = 0; k < 9; k++) { b.button("middle", true); b.button("middle", false); menu = 0; frame(); frame(); frame(); } }
      else if (e < 0.74) b.wheel((r() - 0.5) * 8); else if (e < 0.76) b.volume();
      else if (e < 0.82) b.shape((shape = (["arrow", "arrow", "text", "hidden", "wait"] as const)[Math.floor(r() * 5)]!) as "arrow");
      else if (e < 0.83) { calm = !calm; b.options({ scale: 1, sleepSec: 10, mode: "follow", calm, kind }); }
      else if (e < 0.9) { if (down) { down = false; b.button("left", false); } if (r() < 0.4) b.shape((shape = "arrow") as "arrow"); for (let k = 60 * (3 + r() * 14); k > 0; k--) frame(); }
      for (let k = 0, n = Math.floor(r() * 20); k < n; k++) frame();
    }
    expect(events).toBe(2500); for (const a of ["sleep", "wake", "rest", "grip", "charge", "dizzy", "purr", "run"]) expect(seen, a).toContain(a);
  }, 30_000);
  // rình là chuyện ngẫu nhiên nên không đòi mỗi hạt giống ở trên đều gặp; ở đây đếm hẳn trong năm phút tay người nhích chuột lặt vặt
  it.each(SYMBI_KINDS)("%s: chuột nhích lặt vặt năm phút thì rình vồ vài lần, và làm đủ thứ việc khác", (kind) => {
    for (const seed of [1, 2, 3]) {
      const r = seeded(seed * 77), b = at(kind, {}, 900, 500, seed), n = new Map<string, number>(); let x = 900, y = 500, t = 0, was: string | null = null;
      const go = (sec: number) => run(b, sec, (f) => { t += 1 / 60; if (f.whim && f.whim !== was) n.set(f.whim, (n.get(f.whim) ?? 0) + 1); was = f.whim; });
      while (t < 300) { go(0.3 + r() * 6); if (r() < 0.6) { x += (r() - 0.5) * 24; y += (r() - 0.5) * 16; b.pointer(Math.round(x), Math.round(y), t * 1000); } else for (let k = 0; k < 20; k++) { x += (900 - x) * 0.05 + (r() - 0.5) * 60; b.pointer(Math.round(x), Math.round(y), t * 1000); go(1 / 60); } }
      expect(n.get("stalk") ?? 0, `hạt ${seed}`).toBeGreaterThan(3); expect(n.size, `hạt ${seed}`).toBeGreaterThan(3);
    }
  });
  it("bị ngắt ở bất cứ đâu: thân đi tiếp từ đúng vị trí và vận tốc đang có", () => {
    for (const kind of SYMBI_KINDS) for (const w of SYMBI_WHIMS) for (const cut of [0.2, 0.5, 0.75, 0.95]) {
      const b = at(kind); run(b, 1); b.force(w); run(b, WHIM_SEC[w] * cut); const x = b.frame.x, vx = b.frame.vx, vy = b.frame.vy; b.pointer(700, 640, 9000); const f = b.step(1 / 240);
      expect(Math.abs(f.x - x - (vx + f.vx) / 480), `${kind} ${w} ${cut} ${vx} ${f.vx}`).toBeLessThan(0.5); expect(Math.hypot(f.vx - vx, f.vy - vy), `${kind} ${w} ${cut}`).toBeLessThan(60);
    }
  });
});

describe("nhịp vẽ", () => {
  it("đang để ý chờ đi thì vẽ đủ nhịp; đứng yên thì thưa dần; ngủ sâu thì thôi", () => {
    const b = at("venom", { sleepSec: 15 }); run(b, 1); b.pointer(1040, 500, 2000); run(b, 0.35); expect(b.frame.vx).toBe(0); expect(b.frame.heed).toBeGreaterThan(0.5); expect(b.pace()).toBe(16);
    let slow = 0; run(b, 30, () => { if (b.pace() > 16) slow++; }); expect(slow).toBeGreaterThan(300); run(b, BRAIN.deepSec); expect(b.pace()).toBe(0);
  });
});

describe("lỗi tìm được lúc rà soát", () => {
  const brain = (kind: "cat" | "dog" | "venom", scale = 1, more: Partial<Parameters<typeof createSymbiBrain>[0]> = {}) => { let r = 7; const b = createSymbiBrain({ scale, sleepSec: 300, mode: "follow", calm: false, kind, rand: () => (r = (r * 16807) % 2147483647) / 2147483647, ...more }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0); return b; };
  const run = (b: ReturnType<typeof brain>, sec: number, each?: (f: SymbiFrame) => void) => { for (let i = 0; i < sec * 60; i++) { const f = b.step(1 / 60); each?.(f); } };
  it.each(["cat", "dog", "venom"] as const)("%s: bấm sát mép trên màn hình thì vỗ ngay", (kind) => {
    for (const scale of [1 / 3, 1, 2]) { const b = brain(kind, scale); b.pointer(900, 5, 100); run(b, 4); b.button("left", true); let at = -1; for (let i = 0; i < 40 && at < 0; i++) if (b.step(1 / 60).hits.length) at = i; expect(at, String(scale)).toBeGreaterThanOrEqual(0); expect(at, String(scale)).toBeLessThan(3); }
  });
  it.each(["cat", "dog"] as const)("%s: cuộn xong bấm ngay vẫn vỗ, không bị nuốt lúc còn cuộn", (kind) => {
    const b = brain(kind); run(b, 1); for (let i = 0; i < 3; i++) b.wheel(1); run(b, 0.2); b.button("left", true); let act = ""; for (let i = 0; i < 32 && !act; i++) { const f = b.step(1 / 60); if (f.hits.length) act = f.act; } expect(act).not.toBe(""); expect(act).not.toBe("scroll");
  });
  it("bấm phải rồi để menu mở lâu: không làm trò cạnh menu", () => {
    for (const kind of ["cat", "dog", "venom"] as const) { const b = brain(kind); run(b, 2); b.button("right", true); b.button("right", false); b.step(1 / 60); b.pointer(950, 540, 5000); let whims = 0; run(b, 11, (f) => { if (f.whim) whims++; }); expect(whims, kind).toBe(0); }
  });
});

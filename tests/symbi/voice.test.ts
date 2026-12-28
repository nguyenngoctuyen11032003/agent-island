import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createBeast, SLAP } from "../../src/core/symbi/beast";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { breathSeen, createBreath, createCues, SLEEP_BREATH, strikeLast } from "../../src/core/symbi/cues";
import { slices } from "../../src/core/symbi/flow";
import { createVenomPet } from "../../src/core/symbi/venom-pet";
import { readTake, takeNames, takeSec, type Take, type TakeBank } from "../../src/core/symbi/takes";
import { SYMBI_KINDS, type SymbiFrame, type SymbiKind } from "../../src/core/symbi/types";
import { BEDS, CONTACT_MS, mouthOf, renderVoice, VOICE_RATE, VOICE_VARIANTS, VOICES, type Voice } from "../../src/core/symbi/voice";

const DIR = join(__dirname, "../../src/renderer/symbi/sounds");
const bank = (kind: SymbiKind): TakeBank => { const m = new Map<string, Take>(); if (kind !== "venom") for (const f of readdirSync(join(DIR, kind))) if (f.endsWith(".wav")) m.set(f.slice(0, -4), readTake(readFileSync(join(DIR, kind, f)))!); return m; };
const BANKS = { cat: bank("cat"), dog: bank("dog"), venom: bank("venom") };
const each = (fn: (k: SymbiKind, v: Voice, i: number, a: Float32Array, name: string) => void, real = true) => { for (const k of SYMBI_KINDS) for (const v of VOICES) for (let i = 0; i < VOICE_VARIANTS[v]; i++) fn(k, v, i, renderVoice(k, v, i, real ? BANKS[k] : undefined), `${k} ${v} ${i}${real ? "" : " (tổng hợp)"}`); };
const peakOf = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
/** độ to từng khoảng 5 ms, bỏ phần rền dưới 500 Hz như tai nghe */
const steps = (a: Float32Array, ms = 5) => { const w = (VOICE_RATE * ms) / 1000, k = 1 - Math.exp((-Math.PI * 1000) / VOICE_RATE), out: number[] = []; let lo = 0; for (let o = 0; o + w <= a.length; o += w) { let q = 0; for (let i = o; i < o + w; i++) { lo += k * (a[i]! - lo); q += (a[i]! - lo) ** 2; } out.push(Math.sqrt(q / w)); } return out; };
const frame = (over: Partial<SymbiFrame> = {}): SymbiFrame => { const b = createSymbiBrain({ scale: 1, sleepSec: 30, mode: "follow", calm: false }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0); b.step(1 / 60); return { ...b.frame, life: 1, whim: null, wu: 0, hits: [], ...over }; };

describe("mẫu thu của mèo và chó", () => {
  it("đủ tệp theo bảng, đúng độ dài, đọc được; tổng không quá 1,5 MB", () => {
    let sum = 0;
    for (const k of ["cat", "dog"] as const) {
      expect([...BANKS[k].keys()].sort()).toEqual([...takeNames(k)].sort());
      for (const [name, t] of BANKS[k]) { expect(Math.abs(t.data.length / t.rate - takeSec(k, name)), name).toBeLessThan(0.002); sum += statSync(join(DIR, k, `${name}.wav`)).size; }
    }
    expect(sum).toBeLessThan(1.5 * 1024 * 1024);
  });
  it("mọi mẫu đều cắt từ nguồn CC0 1.0 đã ghi; không tệp nào nằm ngoài danh sách", () => {
    const book = JSON.parse(readFileSync(join(__dirname, "../../scripts/symbi/nguon-am-thanh.json"), "utf8")) as { nguon: Record<string, { trang: string; trong?: string; giayPhep: string; lienKet: string; tacGia: string }> };
    const cut = JSON.parse(readFileSync(join(__dirname, "../../scripts/symbi/mau-am-thanh.json"), "utf8")) as Record<string, { nguon: string; sha256: string }>;
    const notice = readFileSync(join(__dirname, "../../THIRD_PARTY_NOTICES.md"), "utf8");
    for (const [id, n] of Object.entries(book.nguon)) {
      expect(n.giayPhep, id).toBe("CC0 1.0"); expect(n.lienKet, id).toMatch(/^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\//); expect(n.tacGia, id).toBeTruthy();
      expect(n.trang, id).toMatch(/^https:\/\/(commons\.wikimedia\.org\/wiki\/File:|archive\.org\/details\/)\S+$/); expect(notice, id).toContain(`| CC0 1.0 | ${n.trang} |`);
    }
    const files = (["cat", "dog"] as const).flatMap((k) => readdirSync(join(DIR, k)).map((f) => `${k}/${f}`)).sort();
    expect(files).toEqual(Object.keys(cut).sort()); expect(new Set(Object.values(cut).flatMap((c) => c.nguon.split("+")))).toEqual(new Set(Object.keys(book.nguon)));
    for (const f of files) expect(createHash("sha256").update(readFileSync(join(DIR, f))).digest("hex"), f).toBe(cut[f]!.sha256);
  });
  it("tệp hỏng thì trả null chứ không ném lỗi", () => { expect(readTake(new Uint8Array(0))).toBeNull(); expect(readTake(new Uint8Array(200))).toBeNull(); expect(readTake(readFileSync(join(DIR, "cat/mew-1.wav")).subarray(0, 30))).toBeNull(); });
  it("có mẫu thu thì giọng đổi hẳn; thiếu mẫu vẫn kêu bằng tiếng tổng hợp", () => {
    for (const k of ["cat", "dog"] as const) for (const v of ["call", "perk", "huff"] as const) { const i = k === "dog" && v === "huff" ? 3 : 0, a = renderVoice(k, v, i, BANKS[k]), b = renderVoice(k, v, i); expect(a).not.toEqual(b); expect(peakOf(b)).toBeGreaterThan(0.1); expect(renderVoice(k, v, i, new Map())).toEqual(b); }
  });
  it("mèo gừ thật: nhịp rung 21–30 lần mỗi giây (hoặc gấp đôi vì mỗi nhịp có hai cú sập) khi được vuốt lẫn khi ngủ", () => {
    for (const v of ["content", "rest"] as const) for (const real of [true, false]) {
      const e = steps(renderVoice("cat", v, 0, real ? BANKS.cat : undefined)), w = 400, sum = new Map<number, number>();
      // cộng phổ của từng đoạn 2 giây: nhịp gừ trôi nhẹ theo hơi thở nên không đo trọn vòng một lần
      for (let o = 0; o + w <= e.length; o += w / 2) { const s = e.slice(o, o + w), m = s.reduce((a, b) => a + b) / w; for (let f = 12; f < 60; f += 0.5) { let c = 0, q = 0; s.forEach((x, i) => { const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / w); c += (x - m) * h * Math.cos(2 * Math.PI * f * i * 0.005); q += (x - m) * h * Math.sin(2 * Math.PI * f * i * 0.005); }); sum.set(f, (sum.get(f) ?? 0) + c * c + q * q); } }
      const hz = [...sum].reduce((a, b) => (b[1] > a[1] ? b : a))[0], one = hz > 36 ? hz / 2 : hz; expect(one, `${v} ${real}`).toBeGreaterThan(21); expect(one, `${v} ${real}`).toBeLessThan(30);
    }
  });
});

describe("chất lượng tiếng", () => {
  for (const real of [true, false]) it(`${real ? "có" : "không có"} mẫu thu: không vỡ, không cụt đầu đuôi, không lệch`, () => each((_k, _v, _i, a, name) => {
    let sum = 0; for (const x of a) { if (!Number.isFinite(x)) throw new Error(name); sum += x; }
    expect(peakOf(a), name).toBeGreaterThan(0.02); expect(peakOf(a), name).toBeLessThanOrEqual(0.9); expect(Math.abs(sum / a.length), name).toBeLessThan(0.02);
    expect(Math.abs(a[0]!), name).toBeLessThan(0.02); if (!BEDS.has(_v)) expect(peakOf(a.slice(-64)), name).toBeLessThan(0.02);
    if (BEDS.has(_v)) return; // vòng lặp không có đuôi: mối nối đo ở mục "tiếng nền"
    // đuôi tắt dần: 20 ms cuối nhỏ hơn hẳn chỗ to nhất
    expect(peakOf(a.slice(-640)), name).toBeLessThan(peakOf(a) * 0.35);
  }, real), 60_000);
  it("ba con to ngang nhau ở từng tiếng (lệch dưới 3 dB, riêng tiếng ngủ dưới 5 dB)", () => {
    for (const v of VOICES) { const loud = SYMBI_KINDS.map((k) => { let s = 0; for (let i = 0; i < VOICE_VARIANTS[v]; i++) s += Math.max(...steps(renderVoice(k, v, i, BANKS[k]), 50)); return s / VOICE_VARIANTS[v]; }); expect(20 * Math.log10(Math.max(...loud) / Math.min(...loud)), v).toBeLessThan(v === "rest" ? 5 : 3); }
  }, 60_000);
  it("mèo, chó: tiếng một lần nghe được trong 15 ms đầu, không có quãng lặng đầu làm như trễ", () => {
    for (const k of ["cat", "dog"] as const) for (const v of VOICES) if (!BEDS.has(v)) for (let i = 0; i < VOICE_VARIANTS[v]; i++) { const a = renderVoice(k, v, i, BANKS[k]), top = peakOf(a) * 0.1; expect((a.findIndex((x) => Math.abs(x) >= top) / VOICE_RATE) * 1000, `${k} ${v} ${i}`).toBeLessThan(v === "groom" || v === "grip" || v === "charge" ? 20 : 15); }
  }, 60_000);
  it("meo, gâu không dồn vào một họa âm (nghe thành \"bíp\" và mất cao độ)", () => {
    // phổ từng khung 40 ms (64–5000 Hz, bước 31 Hz): phần năng lượng nằm quanh chỗ mạnh nhất, tính trung bình theo độ to
    const N = 1280, bins = Array.from({ length: 159 }, (_, i) => (i + 2) * 31.25);
    const share = (a: Float32Array) => { let near = 0, all = 0; const top = peakOf(a) * 0.12; for (let o = 0; o + N <= a.length; o += N / 2) { let q = 0; for (let i = 0; i < N; i++) q += a[o + i]! ** 2; if (Math.sqrt(q / N) < top) continue; const p = bins.map((f) => { const c = 2 * Math.cos((2 * Math.PI * f) / VOICE_RATE); let s1 = 0, s2 = 0; for (let i = 0; i < N; i++) { const s = a[o + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)) + c * s1 - s2; s2 = s1; s1 = s; } return s1 * s1 + s2 * s2 - c * s1 * s2; }), m = p.indexOf(Math.max(...p)); p.forEach((x, i) => { all += x; if (Math.abs(i - m) <= 2) near += x; }); } return near / all; };
    for (const k of ["cat", "dog"] as const) for (const v of ["call", "perk"] as const) for (let i = 0; i < VOICE_VARIANTS[v]; i++) expect(share(renderVoice(k, v, i, BANKS[k])), `${k} ${v} ${i}`).toBeLessThan(k === "cat" ? 0.85 : 0.9);
  }, 60_000);
  it("mèo, chó ngủ: êm và sạch, gần như không có gì trên 1,5 kHz", () => {
    // lọc trên 1,5 kHz bằng hai tầng bậc hai
    const w = (2 * Math.PI * 1500) / VOICE_RATE, al = Math.sin(w) / Math.SQRT2, c = Math.cos(w);
    const high = (a: Float32Array) => { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; return a.map((x) => { const y = (((1 + c) / 2) * (x - 2 * x1 + x2) + 2 * c * y1 - (1 - al) * y2) / (1 + al); x2 = x1; x1 = x; y2 = y1; y1 = y; return y; }); };
    const power = (a: Float32Array) => a.reduce((s, x) => s + x * x, 0);
    for (const k of ["cat", "dog"] as const) { const a = renderVoice(k, "rest", 0, BANKS[k]); expect(power(high(high(a))) / power(a), k).toBeLessThan(0.02); }
  });
  it("tiếng hay lặp có ít nhất 4 biến thể và không biến thể nào trùng nhau", () => {
    for (const v of ["tap", "call", "huff", "perk", "grip"] as const) { expect(VOICE_VARIANTS[v], v).toBeGreaterThanOrEqual(4); for (const k of SYMBI_KINDS) { const all = Array.from({ length: VOICE_VARIANTS[v] }, (_, i) => steps(renderVoice(k, v, i, BANKS[k]), 10).map((x) => x.toFixed(4)).join()); expect(new Set(all).size, `${k} ${v}`).toBe(all.length); } }
  }, 60_000);
  it("Umbra nũng nịu chứ không gầm gừ: gọi, cười, cọ má, dỗi đều là giọng cao, phần trầm dưới 400 Hz rất ít", () => {
    for (const v of ["call", "perk", "nuzzle", "huff"] as const) for (let i = 0; i < VOICE_VARIANTS[v]; i++) {
      const a = renderVoice("venom", v, i), k = 1 - Math.exp((-2 * Math.PI * 400) / VOICE_RATE); let l1 = 0, l2 = 0, low = 0, all = 0; for (const x of a) { l1 += k * (x - l1); l2 += k * (l1 - l2); low += l2 * l2; all += x * x; }
      expect(low / all, `${v} ${i}`).toBeLessThan(0.2);
    }
  });
  it("Umbra êm, không chói: phần trên 4 kHz rất ít ở mọi giọng", () => {
    for (const v of ["call", "content", "rest", "perk", "nuzzle", "huff"] as const) for (let i = 0; i < VOICE_VARIANTS[v]; i++) {
      const a = renderVoice("venom", v, i), k = 1 - Math.exp((-2 * Math.PI * 4000) / VOICE_RATE); let l1 = 0, l2 = 0, hi = 0, all = 0; for (const x of a) { l1 += k * (x - l1); l2 += k * (l1 - l2); hi += (x - l2) ** 2; all += x * x; }
      expect(hi / all, `${v} ${i}`).toBeLessThan(0.12);
    }
  });
});

describe("khớp với hình", () => {
  /** giây mà độ to vọt lên mạnh nhất quanh mốc */
  const strike = (a: Float32Array) => { const e = steps(a, 4); let best = 0, at = 0; for (let i = 2; i < e.length; i++) { const d = e[i]! - Math.min(e[i - 1]!, e[i - 2]!); if (d > best) { best = d; at = i; } } return at * 4; };
  it("mốc chạm lấy đúng từ hoạt ảnh", () => { expect(Math.abs(CONTACT_MS.tap.cat - SLAP.sec * SLAP.hit * 1000)).toBeLessThan(2); expect(CONTACT_MS.tap.dog).toBe(CONTACT_MS.tap.cat); expect(CONTACT_MS.tap.venom).toBe(67); expect(CONTACT_MS.pounce.venom).toBe(CONTACT_MS.tap.venom); });
  it("tiếng vỗ chạm ngay từ đầu mẫu (đỉnh trong 12 ms) và đi trước hình không quá 70 ms, ở mọi biến thể", () => {
    for (const k of SYMBI_KINDS) for (let i = 0; i < VOICE_VARIANTS.tap; i++) {
      const a = renderVoice(k, "tap", i, BANKS[k]), w = VOICE_RATE / 1000, e = Array.from({ length: Math.floor(a.length / w) }, (_, q) => peakOf(a.subarray(q * w, (q + 1) * w))), top = Math.max(...e);
      expect(e.findIndex((x) => x > top * 0.5), `${k} ${i}`).toBeLessThanOrEqual(6); expect(e.indexOf(top), `${k} ${i}`).toBeLessThanOrEqual(12); expect(CONTACT_MS.tap[k]).toBeLessThanOrEqual(70);
    }
  });
  it.each(SYMBI_KINDS)("%s: hình chạm đúng mốc CONTACT_MS (lệch dưới 12 ms)", (kind) => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: () => 0.5 }), pet = kind === "venom" ? null : createBeast(kind, () => 0.5), ooze = kind === "venom" ? createVenomPet(8, () => 0.5) : null; b.pointer(900, 500, 0);
    let hit = -1, land = -1, t = 0; const go = (sec: number) => { for (let i = 0; i < sec * 480; i++) { t += 1000 / 480; const f = b.step(1 / 480); if (f.hits.length) hit = t; (pet ?? ooze)!.step(f, 1); if (hit >= 0 && land < 0) { const u = Math.max(...(pet ? pet.paws : ooze!.arms).map((p) => p.strike)); if (u >= CONTACT_MS.tap[kind] / (pet ? 440 : 420)) land = t; } } };
    go(1.5); b.button("left", true); b.button("left", false); go(0.5); expect(hit).toBeGreaterThan(0); expect(Math.abs(land - hit - CONTACT_MS.tap[kind])).toBeLessThan(12);
  });
  it("tiếng chạm của cú vồ lệch hình không quá 30 ms", () => { for (const k of SYMBI_KINDS) for (let i = 0; i < VOICE_VARIANTS.pounce; i++) expect(Math.abs(strike(renderVoice(k, "pounce", i, BANKS[k])) - CONTACT_MS.pounce[k]), `${k} ${i}`).toBeLessThanOrEqual(30); });
  it.each(["cat", "dog"] as const)("%s vồ: chân chạm đất đúng lúc có tiếng (lệch dưới 30 ms)", (kind) => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: () => 0.5 }), c = createBeast(kind, () => 0.5), heard = createCues(true); b.pointer(900, 500, 0); let t = 0, cue = -1, land = -1, up = false;
    const go = (sec: number) => { for (let i = 0; i < sec * 240; i++) { t += 1000 / 240; const f = b.step(1 / 240); c.step(f, 1); if (heard(f, "full", t).includes("pounce")) cue = t; if (cue >= 0 && c.high > 4) up = true; if (up && land < 0 && c.high < 1) land = t; } };
    go(2); b.force("stalk"); go(3); expect(cue).toBeGreaterThan(0); expect(Math.abs(land - cue - CONTACT_MS.pounce[kind])).toBeLessThanOrEqual(30);
  });
  it("chó sủa hai tiếng ở 0 và 0,38 giây; mèo kêu một tiếng 0,7–1,15 giây", () => {
    for (let i = 0; i < VOICE_VARIANTS.call; i++) {
      const e = steps(renderVoice("dog", "call", i, BANKS.dog), 10), top = Math.max(...e), first = e.findIndex((x) => x > top * 0.2), gap = Math.min(...e.slice(24, 38)), second = 34 + e.slice(34).findIndex((x) => x > top * 0.2);
      expect(first * 10).toBeLessThanOrEqual(40); expect(gap).toBeLessThan(top * 0.15); expect(Math.abs(second * 10 - 380)).toBeLessThanOrEqual(40);
      const cat = renderVoice("cat", "call", i, BANKS.cat).length / VOICE_RATE; expect(cat).toBeGreaterThan(0.7); expect(cat).toBeLessThan(1.2);
    }
  });
  it("miệng mở theo tiếng: nằm trong 0..1, đầu cuối khép, to thì há", () => {
    for (const k of SYMBI_KINDS) for (const v of VOICES) for (let i = 0; i < VOICE_VARIANTS[v]; i++) { const m = mouthOf(k, v, i); for (let t = -0.1; t < 3; t += 0.01) { const x = m(t); expect(x >= 0 && x <= 1, `${k} ${v} ${t}`).toBe(true); } expect(m(-0.05)).toBe(0); expect(m(5)).toBe(0); }
    for (const k of SYMBI_KINDS) for (let i = 0; i < VOICE_VARIANTS.call; i++) {
      const m = mouthOf(k, "call", i), e = steps(renderVoice(k, "call", i, BANKS[k]), 25), n = e.length, x = Array.from({ length: n }, (_, q) => m((q + 0.5) * 0.025)), mean = (a: number[]) => a.reduce((s, y) => s + y, 0) / n, mx = mean(x), me = mean(e); let c = 0, a = 0, b = 0; for (let q = 0; q < n; q++) { c += (x[q]! - mx) * (e[q]! - me); a += (x[q]! - mx) ** 2; b += (e[q]! - me) ** 2; }
      expect(Math.max(...x), `${k} ${i}`).toBeGreaterThan(0.7); expect(c / Math.sqrt(a * b), `${k} ${i}`).toBeGreaterThan(0.7);
    }
    expect(mouthOf("cat", "content", 0)(1)).toBe(0); expect(mouthOf("dog", "tap", 0)(0.1)).toBe(0);
  });
});

describe("tiếng nền: ngủ, gừ, lăn", () => {
  const db = (x: number) => 20 * Math.log10(x + 1e-9), rms = (a: ArrayLike<number>, from = 0, to = a.length) => { let q = 0; for (let i = from; i < to; i++) q += a[(i + a.length) % a.length]! ** 2; return Math.sqrt(q / (to - from)); };
  const loops = (fn: (a: Float32Array, name: string, v: Voice) => void) => { for (const k of SYMBI_KINDS) for (const v of BEDS) for (const real of [true, false]) fn(renderVoice(k, v, 0, real ? BANKS[k] : undefined), `${k} ${v}${real ? "" : " (tổng hợp)"}`, v); };
  it("vòng lặp đủ dài và không nghe ra mối nối: bước nhảy, độ to, phổ hai bên đều trong mức dao động thường của chính nó", () => loops((a, name, v) => {
    const n = a.length; expect(n / VOICE_RATE, name).toBeGreaterThan(v === "coil" ? 1.2 : 4);
    const jump: number[] = []; for (let i = 1; i < n; i += 7) jump.push(Math.abs(a[i]! - a[i - 1]!)); jump.sort((x, y) => x - y); expect(Math.abs(a[0]! - a[n - 1]!), name).toBeLessThanOrEqual(jump[Math.floor(jump.length * 0.99)]!);
    const w = VOICE_RATE / 10, step = (at: number) => Math.abs(db(rms(a, at, at + w)) - db(rms(a, at - w, at))), all = Array.from({ length: Math.floor(n / w) - 1 }, (_, i) => step((i + 1) * w)).sort((x, y) => x - y); expect(step(0), name).toBeLessThanOrEqual(all[Math.floor(all.length * 0.95)]! + 1);
    const hum = (at: number) => [200, 400, 800, 1600, 3200].map((f) => { let c = 0, s = 0, q = 0; const k = 1 - Math.exp((-2 * Math.PI * f * 0.35) / VOICE_RATE); for (let i = 0; i < VOICE_RATE / 4; i++) { const x = a[(at + i + n) % n]!, p = (2 * Math.PI * f * i) / VOICE_RATE; c += k * (x * Math.cos(p) - c); s += k * (x * Math.sin(p) - s); q += c * c + s * s; } return db(Math.sqrt(q)); });
    const apart = (at: number) => { const p = hum(at), q = hum(at - VOICE_RATE / 4); return p.reduce((m, x, i) => m + Math.abs(x - q[i]!), 0) / 5; }, usual = Array.from({ length: Math.floor((n / VOICE_RATE) * 4) - 1 }, (_, i) => apart(((i + 1) * VOICE_RATE) / 4)).sort((x, y) => x - y); expect(apart(0), name).toBeLessThanOrEqual(usual[Math.floor(usual.length * 0.95)]! + 1);
  }), 60_000);
  it("nền nằm dưới tiếng vỗ, tiếng vỗ dưới tiếng gọi; lúc ngủ khẽ hơn lúc được vuốt 3–9 dB", () => {
    for (const k of SYMBI_KINDS) {
      const top = (v: Voice) => Math.max(...steps(renderVoice(k, v, 0, BANKS[k]), 50)), flat = (v: Voice) => db(rms(renderVoice(k, v, 0, BANKS[k])));
      for (const v of BEDS) expect(rms(steps(renderVoice(k, v, 0, BANKS[k]), 50)), `${k} ${v}`).toBeLessThan(top("tap") * 0.8);
      expect(top("tap"), k).toBeLessThan(top("call") * 0.7); expect(flat("content") - flat("rest"), k).toBeGreaterThan(3); expect(flat("content") - flat("rest"), k).toBeLessThan(9);
    }
  }, 60_000);
  /** chạy các khung nối nhau, ghi lại mọi lời nhắn kèm lúc nhắn */
  const play = (c: ReturnType<typeof createCues>, level: "subtle" | "full", from: number, sec: number, f: (t: number) => Partial<SymbiFrame>, fps = 30) => { const out: [number, string][] = []; for (let t = 0; t < sec; t += 1 / fps) for (const x of c(frame({ dt: 1 / fps, ...f(t) }), level, from + t * 1000)) out.push([t, x]); return out; };
  it("ngủ: cuộn tròn xong mới có tiếng, đúng một lần cho cả giấc, ở cả hai mức; tỉnh, hiện menu, tan đi thì báo tắt", () => {
    for (const level of ["subtle", "full"] as const) {
      const nap = () => { const c = createCues(), a = play(c, level, 0, 40, (t) => ({ act: "sleep", at: t })); expect(a.map((x) => x[1]), level).toEqual(["rest"]); expect(a[0]![0]).toBeGreaterThan(1.2); expect(a[0]![0]).toBeLessThan(2.5); return c; };
      expect(nap()(frame({ act: "wake" }), level, 41_000)).toEqual(["rest:stop"]); expect(nap()(frame({ act: "sleep", at: 41, aside: true }), level, 41_000)).toEqual(["rest:stop"]); expect(nap()(frame({ act: "sleep", at: 41, life: 0.8 }), level, 41_000)).toEqual(["rest:stop"]);
    }
  });
  it("đã nằm nghỉ sẵn rồi mới ngủ thì tiếng ngủ vào ngay lúc nhắm mắt, không đợi cuộn lại lần nữa", () => {
    const nap = (paws: boolean) => { const c = createCues(); play(c, "full", 0, 3, (t) => ({ act: "rest", at: t, paws })); return play(c, "full", 3000, 3, (t) => ({ act: "sleep", at: t, paws })); };
    const a = nap(true); expect(a.map((x) => x[1])).toEqual(["rest"]); expect(a[0]![0]).toBeLessThan(0.3);
    expect(nap(false)[0]![0], "Umbra giữ nhịp cũ").toBeGreaterThan(1.7);
  });
  it("mốc tiếng của việc tự làm: mèo, chó theo mốc đo trên thân mới, Umbra giữ mốc cũ", () => {
    for (const [whim, paws, umbra] of [["stretch", 0.2, 0.1], ["yawn", 0.16, 0.1], ["groom", 0.16, 0.17]] as const) for (const [beast, mark] of [[true, paws], [false, umbra]] as const) {
      const c = createCues(true); expect(c(frame({ whim, wu: mark - 0.005, paws: beast }), "full", 0), `${whim} ${beast}`).not.toContain(whim); expect(c(frame({ whim, wu: mark + 0.001, paws: beast }), "full", 100), `${whim} ${beast}`).toContain(whim);
    }
  });
  it("ngủ dở mà gõ chữ thì im; thôi gõ khi giấc còn sớm thì kêu lại, ngủ đã lâu thì thôi", () => {
    for (const [at, back] of [[5, true], [50, false]] as const) { const c = createCues(); play(c, "full", 0, at, (t) => ({ act: "sleep", at: t })); expect(c(frame({ act: "sleep", at, typing: true, dt: 0.2 }), "full", at * 1000)).toEqual(["mute"]); expect(c(frame({ act: "sleep", at: at + 0.2 }), "full", at * 1000 + 200)).toEqual(back ? ["unmute", "rest"] : ["unmute"]); }
  });
  it.each(["cat", "dog"] as const)("%s ngủ: pha thở đọc từ hình lệch dưới 0,1 giây ngay lúc tiếng ngủ vào", (kind) => {
    for (const sleepSec of [6, 10, 30]) {
      const b = createSymbiBrain({ scale: 1, sleepSec, mode: "follow", calm: false, kind, rand: () => 0.5 }), c = createCues(), pet = createBeast(kind, () => 0.5), breath = createBreath(SLEEP_BREATH[kind]), turn = (2 * Math.PI) / SLEEP_BREATH[kind], r: [number, number][] = [];
      let t = 0, sec = 0, began = NaN, was: SymbiFrame | null = null; b.pointer(900, 500, 0);
      while (t < sleepSec + 16) { const f = b.step(1 / 30); t += 1 / 30; const rest = c(f, "full", t * 1000).includes("rest"); let at = t - f.dt; for (const q of slices(was, f)) { pet.step(q, 1); at += q.dt; const x = (kind === "cat" ? pet.hip : pet.chest).r; sec = breath(x, q.dt); r.push([at, x]); } was = { ...f }; if (rest) began = t - sec; }
      // đối chiếu với đáy hơi thở thật của một lần sau đó, khi đã nằm yên hẳn
      const low = r.find(([x, v], i) => x > began + 9 && v < r[i - 1]![1] && v <= r[i + 1]![1])![0], off = ((((low - began) % turn) + turn) % turn); expect(Math.min(off, turn - off), `${sleepSec}`).toBeLessThan(0.1);
    }
  });
  it("không bao giờ hai tiếng nền cùng lúc: đổi việc thì tắt cái cũ rồi mới mở cái mới", () => {
    const c = createCues(), on = new Set<string>(), acts = ["purr", "scroll", "idle", "purr", "sleep", "wake", "scroll", "sleep"] as const; let n = 0, now = 0;
    for (let i = 0; i < 64; i++) { const act = acts[(i * 5) % acts.length]!; for (const [, x] of play(c, "full", now, 2.4, (t) => ({ act, at: t, spin: act === "scroll" ? 2 : 0, whim: act === "idle" ? "nuzzle" : null, wu: act === "idle" ? t / 2.4 : 0 }))) { const [v, how] = x.split(":") as [Voice, string?]; if (!BEDS.has(v)) continue; if (how === "stop") on.delete(v); else if (how === undefined || how === "soft") { on.add(v); n++; } expect(on.size).toBeLessThanOrEqual(1); } now += 2400; }
    expect(n).toBeGreaterThan(20);
  });
  it("được vuốt: gừ liền suốt, vuốt tiếp thì gia hạn, thôi hơn một giây mới tắt; đổi sang việc khác thì tắt ngay; dụi đầu cũng gừ", () => {
    const c = createCues(), a = play(c, "subtle", 0, 7.8, (t) => ({ act: "purr", at: t % 2.6 })).map((x) => x[1]); expect(a).toEqual(["content", "content", "content"]); expect(play(c, "subtle", 7800, 1.1, () => ({}))).toEqual([]); expect(c(frame(), "subtle", 9600)).toEqual(["content:stop"]);
    for (const act of ["dizzy", "sleep", "roar"] as const) { const x = createCues(); x(frame({ act: "purr", at: 0.1 }), "full", 0); expect(x(frame({ act }), "full", 100), act).toContain("content:stop"); }
    const d = play(createCues(true), "full", 0, 3, (t) => (t < 2.6 ? { whim: "nuzzle", wu: t / 2.6 } : {})).map((x) => x[1]); expect(d).toEqual(["nuzzle", "content", "content:stop"]);
  });
  it("lăn: một tiếng liền, nhắc tốc độ trong lúc lăn, thôi lăn thì tắt; mức nhỏ thì không có", () => {
    const c = createCues(), a = play(c, "full", 0, 2, (t) => ({ act: "scroll", spin: 0.6 + t * 1.3 })).map((x) => x[1]); expect(a.filter((x) => x === "coil")).toHaveLength(1); const speed = a.filter((x) => /^coil:\d$/.test(x)).map((x) => Number(x.slice(5))); expect(speed.at(-1)!).toBeGreaterThan(speed[0]!); expect(a.some((x) => x.endsWith("stop"))).toBe(false);
    expect(c(frame({ act: "scroll", spin: 0.1 }), "full", 2100)).toEqual(["coil:stop"]); expect(play(createCues(), "subtle", 0, 1, () => ({ act: "scroll", spin: 3 }))).toEqual([]);
  });
  it("đi, chạy, tỉnh dậy thì im", () => { for (const act of ["move", "run", "wake"] as const) expect(play(createCues(), "full", 0, 2, (t) => ({ act, at: t }))).toEqual([]); });
  it.each(SYMBI_KINDS)("%s ngủ thật trong não: có tiếng ngủ trước khi khung ngừng tới, chuột nhúc nhích là báo tắt ngay", (kind) => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 10, mode: "follow", calm: false, kind, rand: () => 0.5 }), c = createCues(), out: string[] = []; let t = 0; b.pointer(900, 500, 0);
    while (b.pace() > 0 && t < 120_000) { const ms = Math.max(8, b.pace()); t += ms; out.push(...c(b.step(ms / 1000), "subtle", t)); }
    expect(t).toBeLessThan(70_000); expect(out.filter((x) => x.startsWith("rest"))).toEqual(["rest"]);
    b.pointer(960, 500, (t += 5000)); let said: string[] = []; for (let i = 0; i < 6; i++) said = said.concat(c(b.step(1 / 60), "subtle", (t += 16))); expect(said).toContain("rest:stop");
  });
});

describe("bấm là kêu ngay", () => {
  /** một khung có cú bấm (bàn chân vừa bắt đầu vỗ) */
  const hit = (c: ReturnType<typeof createCues>, now: number, over: Partial<SymbiFrame> = {}, level: "off" | "subtle" | "full" = "full") => c(frame({ hits: ["left"], paws: true, ...over }), level, now).filter((x) => x.startsWith("tap"));
  it("mèo, chó vỗ kêu ở khung bàn chân vỗ: không thành tràng, bấm dồn thì nhẹ tay; cú bấm chỉ đánh thức loa", () => {
    const c = createCues(); c(frame({ paws: true }), "full", 0); expect(c.press("full", 1000)).toEqual(["wake"]); expect(c.press("off", 1000)).toEqual([]);
    expect(hit(c, 1000)).toEqual(["tap"]); expect(hit(c, 1050)).toEqual([]); expect(hit(c, 1100, {}, "subtle")).toEqual(["tap"]);
    expect(hit(c, 1200)).toEqual(["tap"]); expect(hit(c, 1300)).toEqual(["tap:soft"]); expect(hit(c, 4000)).toEqual(["tap"]);
  });
  it("tắt tiếng, đang gõ chữ, đang choáng, đang tan đi thì im; đang cuộn thì khẽ", () => {
    expect(hit(createCues(), 20, {}, "off")).toEqual([]);
    for (const o of [{ typing: true, dt: 0.2 }, { act: "dizzy" as const }, { life: 0.5 }]) { const c = createCues(); c(frame(), "full", 0); expect(hit(c, 20, o), JSON.stringify(o)).toEqual([]); }
    expect(hit(createCues(), 20, { act: "scroll" })).toEqual(["tap:soft"]); expect(hit(createCues(), 20, { aside: true, quiet: 1 })).toEqual(["tap"]);
    for (const o of [{ quiet: 1 }, { typing: true }]) expect(hit(createCues(), 20, o), JSON.stringify(o)).toEqual(["tap"]);
    const c = createCues(); c(frame({ typing: true, dt: 0.2, quiet: 0.8 }), "full", 0); c(frame({ quiet: 0.8 }), "full", 400); expect(hit(c, 420)).toEqual(["tap"]);
  });
  it("Umbra: kêu ngay lúc bấm, khung bàn chân vỗ không kêu lần hai; đang gõ, đang choáng, đang tan đi thì im", () => {
    const c = createCues(); expect(c.press("full", 1000)).toEqual(["tap"]); expect(c.press("full", 1050)).toEqual([]); expect(c(frame({ hits: ["left"] }), "full", 1100).filter((x) => x.startsWith("tap"))).toEqual([]);
    for (const o of [{ typing: true, dt: 0.2 }, { act: "dizzy" as const }, { life: 0.5 }]) { const q = createCues(); q(frame(), "full", 0); q(frame(o), "full", 16); expect(q.press("full", 20), JSON.stringify(o)).toEqual([]); }
  });
  // chủ dự án: tiếng không trễ VÀ khớp hành động. Mèo, chó ở gần hay xa đều vỗ ngay khung kế, tiếng đúng khung đó
  it.each(["cat", "dog"] as const)("%s: tiếng vỗ ra đúng khung bàn chân vỗ, xa mấy cũng ngay; bấm dồn lúc ở xa không bị gộp", (kind) => {
    for (const away of [0, 220, 700]) {
      const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: () => 0.5 }), c = createCues(); let t = 0, hits = -1, heard = -1, n = 0; b.pointer(900, 500, 0);
      const go = (sec: number) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1000 / 60; const f = b.step(1 / 60); if (f.hits.length && hits < 0) hits = t; for (const x of c(f, "full", t)) if (x.startsWith("tap")) { heard = t; n++; } } };
      go(3); if (away) b.pointer(900 + away, 500, t); const at = t; b.button("left", true); b.button("left", false); go(1);
      expect(n, `${away}`).toBe(1); expect(heard, `${away}`).toBe(hits); expect((hits - at) / 1000, `${away}`).toBeLessThanOrEqual(0.02);
      n = 0; for (let i = 0; i < 10; i++) { b.button("left", true); b.button("left", false); go(5 / 60); } expect(n, `dồn ${away}`).toBe(10);
    }
  });
  it.each(["cat", "dog"] as const)("%s bấm đúng lúc khung đang trễ 0,13 giây (vừa ngủ dậy): chân không chạm ngay khung đầu, trước cả tiếng", (kind) => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: () => 0.5 }), pet = createBeast(kind, () => 0.5); b.pointer(900, 500, 0);
    let was: SymbiFrame | null = null;
    const go = (dt: number) => { const f = b.step(dt); for (const q of strikeLast(slices(was, f))) pet.step(q, 1); was = { ...f }; return f; };
    for (let i = 0; i < 180; i++) go(1 / 60);
    b.button("left", true); b.button("left", false); expect(go(0.13).hits).toEqual(["left"]);
    const u = Math.max(...pet.paws.map((q) => q.strike)); expect(u).toBeGreaterThanOrEqual(0); expect(u).toBeLessThan(SLAP.hit / 2);
  });
  it.each(["cat", "dog"] as const)("%s đang lăn: có tiếng vỗ thì phải có cú vỗ; lăn mãi thì bỏ cú bấm, ngừng lăn là vỗ được lại", (kind) => {
    for (const mode of ["follow", "corner"] as const) {
      const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode, calm: false, kind, rand: () => 0.5 }), c = createCues(), pet = createBeast(kind, () => 0.5); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0);
      let t = 0, taps = 0, slaps = 0; const was = pet.paws.map(() => -1);
      const go = (sec: number, wheel = 0) => { for (let i = 0; i < Math.round(sec * 60); i++) { if (wheel && i % 6 === 0) b.wheel(wheel); t += 1000 / 60; const f = b.step(1 / 60); for (const x of c(f, "full", t)) if (x.startsWith("tap")) taps++; pet.step(f, 1); pet.paws.forEach((p, k) => { if (p.strike >= 0 && (was[k]! < 0 || p.strike < was[k]!)) slaps++; was[k] = p.strike; }); } };
      const click = () => { b.button("left", true); b.button("left", false); };
      go(3); go(0.5, 2); taps = slaps = 0; click(); go(1.4, 2); expect([taps, slaps], mode).toEqual([0, 0]);
      go(1.5); taps = slaps = 0; click(); go(0.5); expect([taps, slaps], mode).toEqual([1, 1]);
    }
  });
  it("rời ô chữ rồi bấm là kêu ngay; rê chuột liên tục rất lâu cũng không mất tiếng vỗ", () => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind: "cat", rand: () => 0.5 }), c = createCues(); let t = 0, x = 900, taps = 0;
    const go = (sec: number, move = 0) => { for (let i = 0; i < sec * 60; i++) { t += 1000 / 60; if (move) b.pointer((x = 900 + Math.sin(t / 300) * move), 500, t); for (const q of c(b.step(1 / 60), "full", t)) if (q.startsWith("tap")) taps++; } };
    const click = () => { taps = 0; b.button("left", true); b.button("left", false); go(0.2); return taps; };
    b.pointer(x, 500, 0); go(1); b.shape("text"); go(1); expect(click()).toBe(0); b.shape("arrow"); go(0.02); expect(b.frame.typing).toBe(false); expect(click()).toBe(1);
    go(25, 200); expect(click()).toBe(1);
  });
  it("lăn từ hai nấc thì có tiếng cuộn trong 60 ms, một nấc lẻ thì im", () => {
    const after = (notches: number) => { const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind: "cat", rand: () => 0.5 }), c = createCues(); let t = 0; b.pointer(900, 500, 0); for (let i = 0; i < 240; i++) c(b.step(1 / 120), "full", (t += 1000 / 120)); const from = t; b.wheel(notches); for (let i = 0; i < 120; i++) if (c(b.step(1 / 120), "full", (t += 1000 / 120)).includes("coil")) return t - from; return Infinity; };
    expect(after(2)).toBeLessThan(60); expect(after(1)).toBe(Infinity);
  });
});

describe("biết im lúc cần", () => {
  it.each(SYMBI_KINDS)("%s: đóng menu chuột phải rồi bấm trái: vẫn nghe tiếng vỗ, không bị tắt tiếng nhầm", (kind) => {
    for (const wait of [0.1, 0.8, 3.9]) {
      const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: () => 0.5 }), c = createCues(), out: string[] = []; let t = 0;
      const go = (sec: number) => { for (let i = 0; i < sec * 60; i++) { t += 1000 / 60; out.push(...c(b.step(1 / 60), "full", t)); } };
      b.pointer(900, 500, 0); go(2); b.button("right", true); b.button("right", false); go(wait); out.length = 0; b.button("left", true); b.button("left", false); out.push(...c.press("full", t)); go(1);
      expect(out, `${wait}`).toContain("tap"); expect(out, `${wait}`).not.toContain("mute");
    }
  });
  it.each(SYMBI_KINDS)("%s: đóng menu bằng cú nhấn giữ rồi kéo: vẫn có tiếng nắm", (kind) => {
    for (const wait of [0.15, 0.25]) {
      const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: () => 0.5 }), c = createCues(), out: string[] = []; let t = 0, x = 900;
      const go = (sec: number, drag = 0) => { for (let i = 0; i < sec * 60; i++) { t += 1000 / 60; if (drag) b.pointer((x += drag), 500, t); out.push(...c(b.step(1 / 60), "full", t)); } };
      b.pointer(x, 500, 0); go(2); b.button("right", true); b.button("right", false); go(1); out.length = 0; b.button("left", true); go(wait); go(0.1, 6); go(0.6); expect(out, `${wait}`).toContain("grip"); expect(out, `${wait}`).not.toContain("mute");
    }
  });
  it("mèo ngáp thì mí rũ, kêu bực thì không: hai kiểu há miệng khác nhau", () => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind: "cat", rand: () => 0.5 }), c = createBeast("cat", () => 0.5); let top = 0; b.pointer(900, 500, 0);
    const go = (sec: number) => { top = 0; for (let i = 0; i < sec * 60; i++) { c.step(b.step(1 / 60), 1); top = Math.max(top, c.gape); } };
    go(2); b.demo("roar"); go(1.5); expect(top).toBeLessThan(0.05); b.force("yawn"); go(2); expect(top).toBeGreaterThan(0.3);
  });
  it("đang gõ chữ thì im hẳn: báo tắt đúng một lần, không tiếng nào lọt, thôi gõ thì mở lại", () => {
    const c = createCues(); expect(c(frame({ act: "purr", at: 0.1 }), "full", 0)).toContain("content");
    expect(c(frame({ act: "purr", at: 0.2, typing: true, dt: 0.2 }), "full", 100)).toEqual(["mute"]);
    const all: string[] = []; for (let i = 0; i < 600; i++) all.push(...c(frame({ typing: true, quiet: 1, act: (["idle", "roar", "charge", "scroll", "grip"] as const)[Math.floor(i / 20) % 5]!, at: (i % 20) / 60, hits: i % 30 === 0 ? ["left"] : [], whim: i % 7 ? "stalk" : null, wu: (i % 60) / 60, spin: 9 }), "full", 200 + i * 16), ...c.press("full", 200 + i * 16)); expect(all.filter((x) => !x.endsWith(":stop"))).toEqual([]);
    expect(c(frame({}), "full", 20_000)[0]).toBe("unmute");
  });
  it("gõ xong mới bật tiếng cũng không kẹt ở trạng thái im", () => { const c = createCues(); c(frame({ typing: true, dt: 0.2 }), "full", 0); c(frame(), "off", 50); expect(c(frame(), "full", 100)).toContain("unmute"); });
  // tiếng gừ nền đi liền sau tiếng chào của cùng một lần dụi nên không tính là một lần kêu mới
  it("lúc rảnh kêu rất thưa: cách nhau ít nhất 40 giây ở mức đầy đủ, 90 giây ở mức nhỏ", () => {
    for (const [level, gap] of [["full", 40_000], ["subtle", 90_000]] as const) {
      const c = createCues(), at: number[] = []; let now = 0;
      for (let n = 0; n < 120; n++) for (const whim of ["nuzzle", "yawn", "groom", "stalk"] as const) { for (let u = 0; u < 1; u += 0.05) { now += 100; if (c(frame({ whim, wu: u }), level, now).some((x) => !x.endsWith(":stop") && x !== "pounce" && x !== "content")) at.push(now); } c(frame(), level, (now += 1000)); }
      expect(at.length).toBeGreaterThan(2); for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(gap);
    }
  });
  it("hành động bị ngắt thì báo tắt tiếng của nó", () => { const c = createCues(); c(frame({ act: "purr", at: 0.1 }), "full", 0); c(frame({ act: "purr", at: 0.4 }), "full", 300); expect(c(frame({ act: "dizzy", at: 0 }), "full", 320)).toContain("content:stop"); });
  it.each(SYMBI_KINDS)("%s: xoa chuột qua lại mười giây thì gừ liền một mạch, không bật tắt vụn", (kind) => {
    for (const [size, sec] of [[60, 0.25], [90, 0.225], [30, 0.3]] as const) {
      const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: () => 0.5 }), c = createCues(); let t = 0, from = -1, stops = 0; b.pointer(900, 500, 0);
      const go = (n: number, x: (s: number) => number) => { for (let i = 0; i < n * 60; i++) { t += 1000 / 60; b.pointer(Math.round(x(t / 1000)), 500, t); for (const q of c(b.step(1 / 60), "full", t)) { if (q === "content" && from < 0) from = t; if (q === "content:stop") stops++; } } };
      go(1, () => 900); go(10, (s) => 900 + size * Math.sin((s * Math.PI) / sec)); if (from > 0) expect(stops, `${size}`).toBeLessThanOrEqual(1); go(5, () => 900); if (from > 0) expect(stops, `${size}`).toBeGreaterThan(0);
    }
  });
  it("đổi mức hay đổi con lúc đang ngủ: tiếng ngủ mở lại thay vì mất hẳn", () => { const c = createCues(true), a: string[] = []; for (let t = 0; t < 4; t += 0.05) a.push(...c(frame({ act: "sleep", at: t }), "subtle", t * 1000)); expect(a).toEqual(["rest"]); c.reset(); expect(c(frame({ act: "sleep", at: 4.1 }), "full", 4100)).toEqual(["rest"]); });
  it("chuột bỏ yên trên trang chữ tới lúc thú cưng ngủ thì vẫn nghe tiếng ngủ; Windows đã giấu con trỏ vì đang gõ thì im", () => {
    for (const [shape, heard] of [["text", true], ["hidden", false]] as const) { const b = createSymbiBrain({ scale: 1, sleepSec: 10, mode: "follow", calm: false, kind: "cat", rand: () => 0.5 }), c = createCues(), out: string[] = []; b.pointer(900, 500, 0); b.shape(shape); for (let i = 0; i < 30 * 60; i++) out.push(...c(b.step(1 / 60), "full", (i * 1000) / 60)); expect(b.frame.act).toBe("sleep"); expect(out.includes("rest"), shape).toBe(heard); }
  });
});

describe("loa", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  type Event = readonly [kind: "set" | "ramp" | "to", value: number, at: number, tau?: number];
  interface Src { loop: boolean; gain: Event[] | null; started: number; from: number; stopAt: number; rate: number[]; onended: (() => void) | null; data?: Float32Array }
  /** đồng hồ giả (nếu đặt): performance.now chỉ nhích đúng bằng thời gian thiết bị thức dậy */
  let clock: { ms: number } | null = null;
  /** wake: thiết bị đang ngủ, chừng này ms mới dậy; bỏ trống là đang chạy sẵn */
  const rig = async (wake?: number, onStart?: (voice: Voice, variant: number, from: number) => void) => {
    const log = { started: 0, faded: 0, cut: 0, from: 0, ramped: 0, suspended: 0, srcs: [] as Src[] };
    const param = (ev: Event[] = []) => ({ value: 0, ev, cancelAndHoldAtTime() {}, setValueAtTime(v: number, t: number) { ev.push(["set", v, t]); }, linearRampToValueAtTime(v: number, t: number) { log.ramped++; ev.push(["ramp", v, t]); }, setTargetAtTime(v: number, t: number, tau: number) { ev.push(["to", v, t, tau]); if (v === 0 && tau >= 0.015) log.faded++; } });
    const node = () => {
      const src: Src = { loop: false, gain: null, started: -1, from: 0, stopAt: Infinity, rate: [], onended: null };
      const n = { src, gain: param(), Q: param(), frequency: param(), playbackRate: param(), type: "", curve: null, buffer: null as { duration: number } | null, loop: false, onended: null as (() => void) | null, connect: (x: { gain?: { ev: Event[] } }) => { if (!src.gain && x.gain) src.gain = x.gain.ev; return x; }, disconnect() {}, start(t = 0, from = 0) { src.loop = n.loop; src.started = t; src.from = from; src.data = (n.buffer as unknown as { d?: Float32Array } | null)?.d; src.onended = () => n.onended?.(); log.srcs.push(src); if (!n.loop) { log.started++; log.from = from; } }, stop(t = 0) { src.stopAt = t; if (t <= 0) log.cut++; } }; return n; };
    class Ctx { state = wake === undefined ? "running" : "suspended"; currentTime = 1; destination = {}; createGain = node; createWaveShaper = node; createBufferSource = node; createBiquadFilter = node; setSinkId = async () => {}; resume = () => { const at = clock?.ms ?? 0; return new Promise<void>((r) => setTimeout(() => { if (clock) clock.ms = Math.max(clock.ms, at + (wake ?? 0)); r(); }, wake ?? 0)); }; suspend = async () => { log.suspended++; }; close = async () => {}; }
    vi.stubGlobal("AudioContext", Ctx); vi.stubGlobal("AudioBuffer", class { d: Float32Array; duration: number; constructor(o: { length: number; sampleRate: number }) { this.d = new Float32Array(o.length); this.duration = o.length / o.sampleRate; } getChannelData() { return this.d; } }); vi.stubGlobal("navigator", { mediaDevices: { enumerateDevices: async () => [] } });
    const { createPlayer } = await import("../../src/renderer/symbi/player"); return { p: createPlayer(onStart), log };
  };
  /** độ to của đường tăng giảm tại giây `t`, tính như WebAudio */
  const gainAt = (ev: Event[], t: number): number => { let v = 0, at = 0, goal = 0, tau = 0; for (const [kind, x, when, k] of [...ev, ["set", 0, Infinity] as Event]) { if (kind === "ramp" && when > t) return v + ((x - v) * (t - at)) / (when - at); if (when > t) break; if (tau) v = goal + (v - goal) * Math.exp(-(when - at) / tau); tau = 0; at = when; if (kind === "to") { goal = x; tau = k!; } else v = x; } return tau ? goal + (v - goal) * Math.exp(-(t - at) / tau) : v; };
  const until = async (ok: () => boolean) => { for (let i = 0; i < 1500 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); };
  it("phát được tiếng, trả về biến thể đã chọn; bị ngắt thì tắt dần chứ không cắt ngang; đang gõ thì im", async () => {
    const { p, log } = await rig(); p.warm("cat", "full"); let v = -1; await until(() => (v = p.play("cat", "call", "full")) >= 0);
    expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(VOICE_VARIANTS.call); await until(() => log.started > 0);
    const f = log.faded; p.play("cat", "call:stop", "full"); expect(log.faded).toBeGreaterThan(f); expect(log.cut).toBe(0);
    p.play("cat", "mute", "full"); const s = log.started; expect(p.play("cat", "tap", "full")).toBe(-1); p.glide("cat", 3000, "full"); expect(log.started).toBe(s);
    p.play("cat", "unmute", "full"); await until(() => p.play("cat", "tap", "full") >= 0); expect(log.started).toBeGreaterThan(s); p.dispose();
  }, 30_000);
  it("mèo, chó vỗ: tiếng lùi 20–45 ms cho đệm chân kịp chạm; tiếng gọi phát ngay; tiếng ngủ vào đúng pha thở trên hình", async () => {
    const { p, log } = await rig(); p.warm("cat", "full"); await until(() => p.play("cat", "tap", "full") >= 0);
    const tap = log.srcs.at(-1)!.started - 1; expect(tap).toBeGreaterThanOrEqual(0.02); expect(tap).toBeLessThanOrEqual(0.045); // loa trễ sẵn 40 ms: cộng lại là đúng lúc chân chạm
    await until(() => p.play("cat", "call", "full") >= 0); expect(log.srcs.at(-1)!.started).toBe(0);
    const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now()); // đứng đồng hồ: pha vào chỉ còn phụ thuộc hơi thở, không phụ thuộc máy nhanh chậm
    onTestFinished(() => clock.mockRestore());
    await until(() => { if (log.srcs.some((x) => x.loop)) return true; breathSeen.sec = 1.5; breathSeen.at = performance.now(); p.play("cat", "rest", "full"); return log.srcs.some((x) => x.loop); });
    const from = log.srcs.find((x) => x.loop)!.from; expect(from).toBeGreaterThanOrEqual(1.5); expect(from).toBeLessThan(1.6); breathSeen.at = -Infinity; p.dispose();
  }, 60_000);
  it("thiết bị đang ngủ: dậy kịp thì kêu, dậy chậm thì bỏ tiếng ngắn; bị tắt lúc còn chờ thì không kêu", async () => {
    // Trình phát đo "dậy chậm" bằng performance.now: dùng đồng hồ thật thì máy bận biến lần dậy 10 ms thành quá hạn 90 ms.
    const fake = { ms: performance.now() }, spy = vi.spyOn(performance, "now").mockImplementation(() => fake.ms); clock = fake;
    onTestFinished(() => { clock = null; spy.mockRestore(); });
    for (const [ms, heard] of [[10, 1], [200, 0]] as const) { const { p, log } = await rig(ms); p.warm("cat", "full"); await until(() => p.play("cat", "tap", "full") >= 0); await new Promise((r) => setTimeout(r, ms + 80)); expect(log.started > 0, String(ms)).toBe(heard > 0); p.dispose(); }
    const { p, log } = await rig(30); p.warm("cat", "full"); await until(() => p.play("cat", "call", "full") >= 0); p.play("cat", "call:stop", "full"); await new Promise((r) => setTimeout(r, 80)); expect(log.started).toBe(0); p.dispose();
    // tiếng dài trễ ít thì kêu trọn từ đầu (không cụt đầu); trễ quá thì vào đúng đoạn đang diễn ra, dâng lên êm. Miệng được báo đúng lúc và đúng chỗ tiếng bắt đầu
    for (const [ms, cut] of [[30, false], [200, true]] as const) {
      const heard: [string, number][] = [], s = await rig(ms, (v, _, from) => heard.push([v, from])); s.p.warm("cat", "full"); await until(() => s.p.play("cat", "call", "full") >= 0); expect(heard).toEqual([]); await new Promise((r) => setTimeout(r, ms + 80));
      expect(s.log.started).toBe(1); expect(s.log.from > 0.15, String(ms)).toBe(cut); expect(s.log.from > 0).toBe(cut); expect(s.log.ramped).toBe(cut ? 1 : 0); expect(heard).toEqual([["call", s.log.from]]); s.p.dispose();
    }
  }, 30_000);
  it("đổi con lúc tắt tiếng rồi bật lại: tiếng tính lúc đang nạp cũng không dính giọng cũ hay giọng tổng hợp", async () => {
    const { p, log } = await rig(); p.warm("cat", "full"); await until(() => p.play("cat", "call", "full") > 0); // kiểu thứ hai trở đi chỉ tính sau khi giọng mèo đã nạp
    p.warm("dog", "off"); p.warm("dog", "full"); p.play("dog", "call", "full"); await until(() => p.play("dog", "call", "full") > 0); await until(() => p.play("dog", "call", "full") === 0);
    expect(log.srcs.at(-1)!.data).toEqual(renderVoice("dog", "call", 0, BANKS.dog)); p.dispose();
  }, 60_000);
  it("tiếng ngủ của Umbra: vào ở một chỗ bất kỳ, dâng 1,3 giây; mèo vào theo hơi thở, dâng 0,95 giây", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5); breathSeen.at = -Infinity;
    for (const [kind, up] of [["venom", 1.3], ["cat", 0.95]] as const) {
      const { p, log } = await rig(); p.warm(kind, "full"); await until(() => { if (log.srcs.some((x) => x.loop)) return true; p.play(kind, "rest", "full"); return log.srcs.some((x) => x.loop); });
      const src = log.srcs.find((x) => x.loop)!; expect(src.gain!.find((e) => e[0] === "ramp")![2], kind).toBeCloseTo(1 + up, 6); expect(src.from, kind).toBeCloseTo(kind === "venom" ? (0.5 * src.data!.length) / VOICE_RATE : 0, 3); p.dispose();
    }
    vi.restoreAllMocks();
  }, 60_000);
  it("tiếng ngủ của Umbra vào đúng pha thở trên hình khi có đo; miệng khi được vuốt nhận đúng chỗ tiếng bắt đầu", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5); onTestFinished(() => { breathSeen.at = -Infinity; vi.restoreAllMocks(); });
    const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now()), heard: [Voice, number][] = [], { p, log } = await rig(undefined, (v, _, from) => heard.push([v, from])); p.warm("venom", "full");
    await until(() => { if (log.srcs.some((x) => x.loop)) return true; breathSeen.sec = 2.5; breathSeen.at = performance.now(); p.play("venom", "rest", "full"); return log.srcs.some((x) => x.loop); });
    expect(log.srcs.find((x) => x.loop)!.from).toBeCloseTo(2.5, 3); clock.mockRestore();
    const n = log.srcs.length; await until(() => { if (log.srcs.length > n) return true; p.play("venom", "content", "full"); return log.srcs.length > n; });
    const src = log.srcs.at(-1)!; expect(src.from).toBeGreaterThan(1); expect(heard.at(-1)).toEqual(["content", src.from]); p.dispose();
  }, 60_000);
  it("thú cưng tan đi, khung thử bị khuất hay tắt tiếng thì trả thiết bị sau chừng 1,5 giây; tắt riêng một tiếng thì vẫn giữ", async () => {
    type P = Awaited<ReturnType<typeof rig>>["p"];
    for (const [name, cut, freed] of [["tan", (p: P) => p.release(), true], ["khuất", (p: P) => p.hush(), true], ["tắt tiếng", (p: P) => p.warm("cat", "off"), true], ["một tiếng", (p: P) => p.hush("tap"), false]] as const) {
      const { p, log } = await rig(); p.warm("cat", "full"); await until(() => p.play("cat", "tap", "full") >= 0);
      cut(p); for (const x of log.srcs) x.onended?.(); await new Promise((r) => setTimeout(r, 1800)); expect(log.suspended > 0, name).toBe(freed); p.dispose();
    }
  }, 60_000);
  /** mở một tiếng nền rồi trả về nguồn âm của nó */
  const bed = async (cue: Voice, level: "subtle" | "full" = "full") => { const r = await rig(); r.p.warm("cat", level); await until(() => { if (r.log.srcs.some((x) => x.loop)) return true; r.p.play("cat", cue, level); return r.log.srcs.some((x) => x.loop); }); return { ...r, src: r.log.srcs.find((x) => x.loop)! }; };
  it("ngủ: kêu lặp, vào êm 1–1,5 giây, tự nhỏ dần rồi dừng quanh 60 giây dù không còn khung hay lời nhắn nào; xong thì trả thiết bị âm thanh", async () => {
    const { p, log, src } = await bed("rest"), g = (sec: number) => gainAt(src.gain!, 1 + sec), full = g(10); expect(full).toBeGreaterThan(0.5);
    expect(g(0)).toBe(0); expect(g(0.5)).toBeLessThan(full * 0.55); expect(g(1.6)).toBeCloseTo(full, 3); expect(g(40)).toBeCloseTo(full, 3); expect(g(50)).toBeLessThan(full * 0.6); expect(g(60)).toBeLessThan(full * 0.02);
    expect(src.stopAt - 1).toBeGreaterThan(55); expect(src.stopAt - 1).toBeLessThan(65);
    const was = log.suspended; src.onended!(); await until(() => log.suspended > was); expect(log.suspended).toBeGreaterThan(was); p.dispose();
  }, 60_000);
  it("tỉnh dậy hay bị ẩn thì tiếng ngủ tan trong 0,4–0,8 giây, không cắt ngang", async () => {
    const { p, log, src } = await bed("rest"); (src.gain!.length = 0); src.gain!.push(["set", 1, 1]); p.play("cat", "rest:stop", "full"); expect(gainAt(src.gain!, 1.2)).toBeGreaterThan(0.2); expect(gainAt(src.gain!, 1.4)).toBeGreaterThan(0.03); expect(gainAt(src.gain!, 1.8)).toBeLessThan(0.03); expect(src.stopAt).toBeGreaterThan(1.8); expect(log.cut).toBe(0); p.dispose();
  }, 60_000);
  it("mức nhỏ khẽ hơn hẳn mức đầy đủ mà vẫn có tiếng ngủ", async () => {
    const a = await bed("rest", "subtle"), b = await bed("rest", "full"), x = gainAt(a.src.gain!, 10), y = gainAt(b.src.gain!, 10); expect(x).toBeGreaterThan(0.15); expect(x / y).toBeLessThan(0.55); a.p.dispose(); b.p.dispose();
  }, 60_000);
  it("một lúc chỉ một tiếng nền: mở tiếng mới thì tiếng cũ tan, gió vuốt chuột cũng nhường; vuốt tiếp chỉ gia hạn chứ không chồng thêm", async () => {
    const { p, log, src } = await bed("content"); const n = log.srcs.length, end = src.stopAt, ramps = log.ramped; p.play("cat", "content", "full"); expect(log.ramped).toBe(ramps); expect(log.srcs).toHaveLength(n); expect(src.stopAt).toBeGreaterThanOrEqual(end);
    p.glide("cat", 4000, "full"); expect(log.srcs).toHaveLength(n);
    await until(() => { if (log.srcs.length > n) return true; p.play("cat", "rest", "full"); return log.srcs.length > n; }); expect(log.srcs).toHaveLength(n + 1); expect(src.gain!.at(-1)!.slice(0, 2)).toEqual(["to", 0]); expect(src.stopAt).toBeLessThan(4); p.dispose();
  }, 60_000);
  it("vừa tỉnh dậy mà chuột đang chạy thì thiết bị âm thanh không bị ngắt giữa chừng", async () => {
    const { p, log, src } = await bed("rest"); src.onended!(); const was = log.suspended; for (let i = 0; i < 130; i++) { p.glide("cat", 3000, "full"); await new Promise((r) => setTimeout(r, 16)); } expect(log.suspended).toBe(was); p.dispose();
  }, 60_000);
  it("lăn: lời nhắc tốc độ làm vòng lăn nhanh lên; mất lời nhắc thì tự tắt", async () => {
    const { p, src } = await bed("coil"); expect(src.stopAt).toBeLessThan(3); const end = src.stopAt; p.play("cat", "coil:9", "full"); expect(src.stopAt).toBeGreaterThanOrEqual(end); expect(p.play("cat", "coil:3", "full")).toBe(-1); p.dispose();
  }, 60_000);
});

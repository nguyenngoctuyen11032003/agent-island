// Tiếng của Umbra: êm, không chói, nhiều biến thể, và khớp với những gì thấy trên hình.
import { describe, expect, it } from "vitest";
import { createCues, SLEEP_BREATH } from "../../src/core/symbi/cues";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { POUNCE_AT, WHIM_SEC } from "../../src/core/symbi/types";
import { createVenomPet, venomBreath } from "../../src/core/symbi/venom-pet";
import { BEDS, renderVoice, variantsOf, VOICE_RATE, VOICE_VARIANTS, VOICES } from "../../src/core/symbi/voice";

/** phần năng lượng nằm trong dải [from, to) Hz */
function band(a: Float32Array, from: number, to: number): number {
  const N = 1024, re = new Float64Array(N), im = new Float64Array(N); let inside = 0, all = 0;
  for (let o = -N / 2; o < a.length; o += N / 2) {
    for (let i = 0; i < N; i++) { re[i] = (a[o + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) [re[i], re[j]] = [re[j]!, re[i]!]; }
    for (let len = 2; len <= N; len <<= 1) for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) { const t = (-2 * Math.PI * k) / len, c = Math.cos(t), s = Math.sin(t), p = i + k, q = p + len / 2, x = re[q]! * c - im[q]! * s, y = re[q]! * s + im[q]! * c; re[q] = re[p]! - x; im[q] = im[p]! - y; re[p] = re[p]! + x; im[p] = im[p]! + y; }
    for (let i = 1; i < N / 2; i++) { const e = re[i]! ** 2 + im[i]! ** 2, f = (i * VOICE_RATE) / N; all += e; if (f >= from && f < to) inside += e; }
  }
  return inside / (all || 1);
}
/** độ to (RMS) trong quãng [from, to) giây */
const level = (a: Float32Array, from: number, to: number) => { const i = Math.round(from * VOICE_RATE), j = Math.min(a.length, Math.round(to * VOICE_RATE)); let q = 0; for (let k = i; k < j; k++) q += a[k]! ** 2; return Math.sqrt(q / Math.max(1, j - i)); };

describe("tiếng Umbra: êm và đa dạng", () => {
  it("không tiếng nào chói: dải 2–5 kHz dưới 5%, trên 5 kHz dưới 1%", () => {
    for (const v of VOICES) for (let i = 0; i < variantsOf("venom", v); i++) { const a = renderVoice("venom", v, i); expect(band(a, 2000, 5000), `${v} ${i}`).toBeLessThan(0.05); expect(band(a, 5000, 16_000), `${v} ${i}`).toBeLessThan(0.01); }
  }, 60_000);
  it("tiếng một lần nào cũng có ít nhất 3 biến thể khác nhau, không vỡ, hai đầu êm; mèo, chó giữ nguyên số biến thể", () => {
    for (const v of VOICES) {
      expect(variantsOf("cat", v)).toBe(VOICE_VARIANTS[v]); expect(variantsOf("dog", v)).toBe(VOICE_VARIANTS[v]);
      if (BEDS.has(v)) { expect(variantsOf("venom", v)).toBe(1); continue; }
      const n = variantsOf("venom", v), all = Array.from({ length: n }, (_, i) => renderVoice("venom", v, i));
      expect(n, v).toBeGreaterThanOrEqual(3); expect(new Set(all.map((a) => `${a.length}:${a.slice(0, 8000).reduce((s, x) => s + Math.abs(x), 0).toFixed(5)}`)).size, v).toBe(n);
      for (const a of all) { expect(a.reduce((m, x) => Math.max(m, Math.abs(x)), 0), v).toBeLessThanOrEqual(0.9); expect(Math.abs(a[0]!), v).toBeLessThan(0.02); expect(Math.abs(a.at(-1)!), v).toBeLessThan(0.02); }
    }
  }, 60_000);
});

describe("tiếng Umbra khớp với hình", () => {
  it("ngủ: vòng tiếng dài đúng hai hơi thở trên hình, pha đọc từ hình bắt đầu ở đáy hơi thở", () => {
    const breath = (2 * Math.PI) / SLEEP_BREATH.venom;
    expect(renderVoice("venom", "rest", 0).length / VOICE_RATE).toBeCloseTo(2 * breath, 2);
    const b = createSymbiBrain({ scale: 1, sleepSec: 10, mode: "follow", calm: false, rand: () => 0.5 }), pet = createVenomPet(8, () => 0.5); b.pointer(900, 500, 0);
    const seen: [number, number][] = []; for (let i = 0; i < 30 * 30; i++) { const f = b.step(1 / 30); pet.step(f, 1); if (f.act === "sleep") seen.push([venomBreath(pet.time), pet.r]); }
    const small = Math.min(...seen.map((x) => x[1])), big = Math.max(...seen.map((x) => x[1]));
    for (const [sec, r] of seen) { if (sec < 0.15 || sec > breath - 0.15) expect((r - small) / (big - small)).toBeLessThan(0.05); if (Math.abs(sec - breath / 2) < 0.15) expect((r - small) / (big - small)).toBeGreaterThan(0.95); }
  }, 60_000);
  it("được vuốt: vòng gừ dài đúng bội số của nhịp đung đưa trên hình (4,4 rad/giây)", () => {
    const turns = (renderVoice("venom", "content", 0).length / VOICE_RATE) * (4.4 / (2 * Math.PI)); expect(Math.abs(turns - Math.round(turns))).toBeLessThan(0.01);
  });
  it("vồ: tua đập ngay (xem CONTACT_MS), rồi có thêm một tiếng chạm đất đúng lúc thân đáp xuống", () => {
    const land = (0.86 - POUNCE_AT) * WHIM_SEC.stalk;
    for (let i = 0; i < variantsOf("venom", "pounce"); i++) { const a = renderVoice("venom", "pounce", i); expect(level(a, land, land + 0.05), `${i}`).toBeGreaterThan(level(a, land - 0.07, land - 0.02) * 1.6); }
  });
  it("chải mình: tiếng phồng lên theo từng gợn cơ chạy dọc thân", () => {
    // gợn giữa thân khi ripple = 0,5, tức phần lẻ của wu*3 là 0,467; tiếng vào ở wu = 0,17
    const at = (turn: number) => ((turn + 0.7 / 1.5) / 3 - 0.17) * WHIM_SEC.groom;
    for (let i = 0; i < variantsOf("venom", "groom"); i++) { const a = renderVoice("venom", "groom", i), hump = (t: number) => level(a, t - 0.12, t + 0.12); for (const turn of [1, 2]) expect(hump(at(turn)), `${i} ${turn}`).toBeGreaterThan(Math.max(hump(at(turn) - 0.5), 1e-6) * 1.5); }
  });
});


describe("cú vồ bị bỏ giữa đường bay", () => {
  const run = (at: number) => {
    const b = createSymbiBrain({ scale: 1, sleepSec: 30, mode: "follow", calm: false }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0); b.step(1 / 60);
    const base = { ...b.frame, life: 1, hits: [] }, cues = createCues();
    cues({ ...base, whim: "stalk", wu: 0.1 }, "full", 100_000);
    cues({ ...base, whim: "stalk", wu: at }, "full", 101_000);
    return cues({ ...base, whim: null, wu: 0 }, "full", 101_100);
  };
  it("Umbra: tắt tiếng đáp đất", () => { expect(run(POUNCE_AT + 0.02)).toContain("pounce:stop"); });
  it("đã đáp xong thì để tiếng kêu hết", () => { expect(run(0.95)).not.toContain("pounce:stop"); });
});

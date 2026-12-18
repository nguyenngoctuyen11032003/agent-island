import { describe, expect, it } from "vitest";
import { bandsFromLevel, bandsFromSpectrum, ORB_BARS, ORB_MODES, OrbDynamics, orbModeOf, rimRadius, Smoother, simulatedSpeech, type Bands } from "../../src/core/orb-model";

const SR = 16000, FFT = 512;
/** Phổ byte có năng lượng ở một dải Hz. */
function spec(f0: number, f1: number, v = 220): Uint8Array {
  const s = new Uint8Array(FFT / 2);
  const hz = SR / FFT;
  for (let i = 0; i < s.length; i++) if (i * hz >= f0 && i * hz <= f1) s[i] = v;
  return s;
}

describe("bandsFromSpectrum", () => {
  it("im lặng -> 0; năng lượng đúng băng thì băng đó trội", () => {
    expect(bandsFromSpectrum(new Uint8Array(FFT / 2), SR, FFT).level).toBe(0);
    const lo = bandsFromSpectrum(spec(100, 250), SR, FFT), mi = bandsFromSpectrum(spec(500, 1500), SR, FFT), hi = bandsFromSpectrum(spec(2500, 5000), SR, FFT);
    expect(lo.low).toBeGreaterThan(lo.mid); expect(lo.low).toBeGreaterThan(lo.high);
    expect(mi.mid).toBeGreaterThan(mi.low); expect(mi.mid).toBeGreaterThan(mi.high);
    expect(hi.high).toBeGreaterThan(hi.low); expect(hi.high).toBeGreaterThan(hi.mid);
  });
  it("mọi giá trị trong 0..1 kể cả phổ tối đa; thanh phổ đủ ORB_BARS và cũng trong 0..1", () => {
    const bars = new Float32Array(ORB_BARS);
    const b = bandsFromSpectrum(new Uint8Array(FFT / 2).fill(255), SR, FFT, bars);
    for (const v of [b.level, b.low, b.mid, b.high, ...bars]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    expect(bars.length).toBe(48);
  });
  it("thanh phổ theo log: giọng 1 kHz làm sáng thanh ở giữa hơn thanh đầu/cuối", () => {
    const bars = new Float32Array(ORB_BARS);
    bandsFromSpectrum(spec(800, 1300), SR, FFT, bars);
    const peak = bars.indexOf(Math.max(...bars));
    expect(peak).toBeGreaterThan(10); expect(peak).toBeLessThan(40);
  });
  it("bandsFromLevel kẹp 0..1", () => {
    expect(bandsFromLevel(5).level).toBe(1); expect(bandsFromLevel(-1).level).toBe(0);
  });
});

describe("Smoother", () => {
  it("attack nhanh hơn release", () => {
    const s = new Smoother(0.03, 0.3);
    for (let i = 0; i < 3; i++) s.step(1, 1 / 60);
    const up = s.v;
    expect(up).toBeGreaterThan(0.6);
    const peak = s.v;
    for (let i = 0; i < 3; i++) s.step(0, 1 / 60);
    expect(peak - s.v).toBeLessThan(up * 0.5);
  });
  it("kết quả không phụ thuộc tốc độ khung hình (30 vs 120 fps)", () => {
    const a = new Smoother(0.05, 0.2), b = new Smoother(0.05, 0.2);
    for (let i = 0; i < 30; i++) a.step(1, 1 / 30);
    for (let i = 0; i < 120; i++) b.step(1, 1 / 120);
    expect(Math.abs(a.v - b.v)).toBeLessThan(1e-6);
  });
});

describe("simulatedSpeech", () => {
  it("xác định, trong 0..1, và thật sự dao động (không phẳng)", () => {
    const vals: number[] = [];
    const o: Bands = { level: 0, low: 0, mid: 0, high: 0 };
    for (let t = 0; t < 6; t += 1 / 60) { simulatedSpeech(t, o); vals.push(o.level); expect(o.level).toBeGreaterThanOrEqual(0); expect(o.level).toBeLessThanOrEqual(1); expect(o.high).toBeLessThanOrEqual(1); }
    expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0.5);
    expect(simulatedSpeech(1.234).level).toBe(simulatedSpeech(1.234).level);
  });
});

const run = (d: OrbDynamics, secs: number, b: Bands, fps = 60) => { let p = d.step(1 / fps, b); for (let i = 1; i < secs * fps; i++) p = d.step(1 / fps, b); return p; };
const LOUD: Bands = { level: 0.8, low: 0.9, mid: 0.7, high: 0.5 }, QUIET: Bands = { level: 0, low: 0, mid: 0, high: 0 };

describe("OrbDynamics", () => {
  it("trọng số trạng thái luôn tổng 1 và hội tụ về trạng thái đích", () => {
    const d = new OrbDynamics();
    d.setMode("speaking");
    const p = run(d, 2, LOUD);
    expect(Object.values(p.w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(p.w.speaking).toBeGreaterThan(0.98);
    expect(ORB_MODES.length).toBe(5);
  });
  it("nghe: bán kính/độ méo/sáng tăng theo mức âm; im thì co lại", () => {
    const quiet = run(Object.assign(new OrbDynamics(), {}), 0.1, QUIET); void quiet;
    const a = new OrbDynamics(); a.setMode("listening");
    const q = { ...run(a, 2, QUIET), amp: [...run(a, 0.01, QUIET).amp] as number[] };
    const rq = q.radius, aq = q.amp[0]!;
    const l = run(a, 1, LOUD);
    expect(l.radius).toBeGreaterThan(rq + 0.05);
    expect(l.amp[0]!).toBeGreaterThan(aq + 0.08);
    expect(l.glow).toBeGreaterThan(0.8);
    expect(l.rings.length).toBeGreaterThan(0);
  });
  it("băng thấp làm méo bậc thấp mạnh hơn băng cao (hình thay đổi theo phổ)", () => {
    const lowOnly = new OrbDynamics(); lowOnly.setMode("speaking");
    const hiOnly = new OrbDynamics(); hiOnly.setMode("speaking");
    const a = run(lowOnly, 1.5, { level: 0.6, low: 0.9, mid: 0.1, high: 0 });
    const b = run(hiOnly, 1.5, { level: 0.6, low: 0, mid: 0.1, high: 0.9 });
    expect(a.amp[0]!).toBeGreaterThan(b.amp[0]!);
    expect(b.amp[3]!).toBeGreaterThan(a.amp[3]!);
  });
  it("nghĩ: xoáy nhanh hơn nghỉ, có xung vòng sóng đều dù không có âm", () => {
    const idle = new OrbDynamics(), th = new OrbDynamics(); th.setMode("thinking");
    const s0 = run(idle, 1, QUIET).swirl, s1 = run(th, 1, QUIET).swirl;
    expect(s1).toBeGreaterThan(s0 * 4);
    let rings = 0, prev = 0;
    for (let i = 0; i < 60 * 4; i++) { const p = th.step(1 / 60, QUIET); if (p.rings.length > prev) rings++; prev = p.rings.length; }
    expect(rings).toBeGreaterThanOrEqual(2);
  });
  it("chuyển trạng thái mượt: không bước nhảy bán kính > 0,03 giữa hai khung liên tiếp", () => {
    const d = new OrbDynamics();
    let last = run(d, 0.5, QUIET).radius, worst = 0;
    const seq: Array<["listening" | "speaking" | "thinking" | "error" | "idle", Bands]> = [["listening", LOUD], ["thinking", QUIET], ["speaking", LOUD], ["error", QUIET], ["idle", QUIET]];
    for (const [m, b] of seq) {
      d.setMode(m);
      for (let i = 0; i < 90; i++) { const r = d.step(1 / 60, b).radius; worst = Math.max(worst, Math.abs(r - last)); last = r; }
    }
    expect(worst).toBeLessThan(0.03);
  });
  it("ngắt lời (snap) chuyển sang nghe nhanh hơn thường và nháy sáng", () => {
    const slow = new OrbDynamics(), fast = new OrbDynamics();
    run(slow, 1.5, LOUD); slow.setMode("speaking"); fast.setMode("speaking"); run(fast, 1.5, LOUD);
    slow.setMode("listening"); fast.setMode("listening", true);
    const ps = run(slow, 0.15, LOUD), pf = run(fast, 0.15, LOUD);
    expect(pf.w.listening).toBeGreaterThan(ps.w.listening);
    const f2 = new OrbDynamics(); f2.setMode("listening", true);
    expect(f2.step(1 / 60, QUIET).flash).toBeGreaterThan(0.8);
  });
  it("lỗi: mờ + mất màu, không phản ứng với âm", () => {
    const d = new OrbDynamics(); d.setMode("error");
    const p = run(d, 2, LOUD);
    expect(p.alpha).toBeLessThan(0.6); expect(p.vivid).toBeLessThan(0.4); expect(p.glow).toBeLessThan(0.2); expect(p.barGain).toBeLessThan(0.05);
  });
  it("viền luôn lồi và dương dù biên độ cực đại ở mọi trạng thái", () => {
    const d = new OrbDynamics();
    for (const m of ORB_MODES) {
      d.setMode(m);
      const p = run(d, 1, { level: 1, low: 1, mid: 1, high: 1 });
      for (let a = 0; a < Math.PI * 2; a += 0.05) { const r = rimRadius(p, a); expect(r).toBeGreaterThan(0.25); expect(r).toBeLessThan(1); }
    }
  });
  it("không cấp phát mỗi khung: trả về cùng một đối tượng", () => {
    const d = new OrbDynamics();
    expect(d.step(0.016, QUIET)).toBe(d.step(0.016, QUIET));
  });
  it("orbModeOf", () => {
    expect(orbModeOf("listening")).toBe("listening"); expect(orbModeOf("transcribing")).toBe("thinking"); expect(orbModeOf("waiting")).toBe("idle"); expect(orbModeOf("speaking", true)).toBe("error");
  });
});

import { NoiseFloor } from "../../src/core/orb-model";
describe("NoiseFloor", () => {
  it("tiếng ồn nền ổn định (0,35) -> 0 sau vài giây; giọng nói (0,8) vẫn nổi lên mạnh", () => {
    const g = new NoiseFloor(1);
    let v = 1;
    for (let i = 0; i < 60 * 3; i++) v = g.gate(0, 0.35, 1 / 60);
    expect(v).toBe(0);
    const speech = g.gate(0, 0.8, 1 / 60);
    expect(speech).toBeGreaterThan(0.55);
  });
  it("nền tụt nhanh khi phòng yên hơn", () => {
    const g = new NoiseFloor(1);
    for (let i = 0; i < 120; i++) g.gate(0, 0.5, 1 / 60);
    g.gate(0, 0.1, 1 / 60);
    expect(g.floor(0)).toBeCloseTo(0.1, 5);
  });
  it("nói liên tục 6 giây vẫn không bị nuốt (nền nhích lên chậm)", () => {
    const g = new NoiseFloor(1);
    for (let i = 0; i < 60; i++) g.gate(0, 0.1, 1 / 60);
    let v = 0;
    for (let i = 0; i < 360; i++) v = g.gate(0, 0.8, 1 / 60);
    expect(v).toBeGreaterThan(0.1);
  });
});

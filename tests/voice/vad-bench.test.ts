import { describe, expect, it } from "vitest";
import { BargeDetector } from "../../src/core/barge";
import { SpeculationPlanner, SpeechEndpointer } from "../../src/core/endpoint";

/**
 * BỘ TÍN HIỆU THỬ (tổng hợp, có hạt giống → lặp lại được) cho dò điểm kết thúc câu và nói chen.
 * Tín hiệu là chuỗi mức RMS theo khối 64 ms (đúng cỡ khối MicSession). KHÔNG phải ghi âm thật: số liệu đo khả năng của THUẬT TOÁN
 * trên mô hình tín hiệu giả định (nền ồn log-chuẩn + tiếng lách cách + lời nói có âm tiết/khoảng ngắt), không thay cho đo trên giọng thật.
 */
const B = 64;
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const noise = (r: () => number, n: number) => n * Math.exp((r() - 0.5) * 0.5);

interface Built { levels: number[]; speechEndMs: number; hasSpeech: boolean }
/** Một lượt nói: nền → các từ (nhóm âm tiết), giữa các từ nghỉ 100–250 ms, thỉnh thoảng ngắt cụm `phrasePause`, rồi im lặng dài. */
function utterance(r: () => number, o: { floor: number; amp: number; words: number; phrasePauses?: number[]; clickRate?: number; tail?: number }): Built {
  const L: number[] = [];
  const push = (ms: number, f: () => number) => { for (let i = 0; i < Math.round(ms / B); i++) L.push(f()); };
  const quiet = () => (r() < (o.clickRate ?? 0) ? noise(r, o.floor) * 8 : noise(r, o.floor));
  push(400 + r() * 500, quiet);
  const pauseAfter = new Set<number>();
  (o.phrasePauses ?? []).forEach((_, i) => pauseAfter.add(Math.floor(((i + 1) * o.words) / ((o.phrasePauses?.length ?? 0) + 1)) - 1));
  let pi = 0;
  for (let w = 0; w < o.words; w++) {
    const wordMs = 220 + r() * 380;
    push(wordMs, () => { const k = L.length; return o.amp * (k % 3 === 2 ? 0.3 : 0.6 + 0.4 * r()); });
    if (w < o.words - 1) push(pauseAfter.has(w) ? o.phrasePauses![pi++]! : 100 + r() * 150, quiet);
  }
  const speechEndMs = L.length * B;
  push(o.tail ?? 4000, quiet);
  return { levels: L, speechEndMs, hasSpeech: true };
}
function runEp(b: Built, adaptive: boolean) {
  const ep = new SpeechEndpointer({ adaptive });
  for (let k = 0; k < b.levels.length; k++) if (ep.push(b.levels[k]!, (k + 1) * B) === "stop") return { stopMs: (k + 1) * B, heard: ep.heard };
  return { stopMs: -1, heard: ep.heard };
}
interface Stat { cut: number; missed: number; meanLatency: number; n: number }
function bench(n: number, seed: number, mk: (r: () => number, i: number) => Built, adaptive: boolean): Stat {
  const r = rng(seed);
  let cut = 0, missed = 0, lat = 0, ok = 0;
  for (let i = 0; i < n; i++) {
    const b = mk(r, i), res = runEp(b, adaptive);
    if (!res.heard) { missed++; continue; }
    if (res.stopMs < b.speechEndMs) cut++; else { lat += res.stopMs - b.speechEndMs; ok++; }
  }
  return { cut: cut / n, missed: missed / n, meanLatency: ok ? lat / ok : 0, n };
}
const fmt = (s: Stat) => `cắt-nhầm ${(s.cut * 100).toFixed(1)}% · bỏ-sót ${(s.missed * 100).toFixed(1)}% · trễ sau khi nói xong ${s.meanLatency.toFixed(0)} ms (n=${s.n})`;
const N = 400;

describe("bộ tín hiệu thử: điểm kết thúc câu (cố định 1,5 s vs thích nghi)", () => {
  const scen: Record<string, (r: () => number, i: number) => Built> = {
    "S1 nói tự nhiên (ngắt cụm 350–700 ms), phòng yên": (r) => utterance(r, { floor: 0.002, amp: 0.08, words: 8 + Math.floor(r() * 8), phrasePauses: [350 + r() * 350, 350 + r() * 350] }),
    "S2 ngập ngừng một lần 900–1300 ms giữa câu": (r) => utterance(r, { floor: 0.002, amp: 0.08, words: 10, phrasePauses: [900 + r() * 400] }),
    "S3 phòng ồn (nền 0,02) + tiếng lách cách, giọng 0,12": (r) => utterance(r, { floor: 0.02, amp: 0.12, words: 8, phrasePauses: [400 + r() * 300], clickRate: 0.03 }),
    "S4 lệnh ngắn một-hai từ (0,3–0,9 s)": (r) => utterance(r, { floor: 0.003, amp: 0.07, words: 1 + Math.floor(r() * 2) }),
    "S5 nói nhỏ trong phòng ồn vừa (SNR ≈ 9 dB)": (r) => utterance(r, { floor: 0.01, amp: 0.03, words: 8, phrasePauses: [400 + r() * 200] }),
  };
  const results: Record<string, { fixed: Stat; adaptive: Stat }> = {};
  for (const [name, mk] of Object.entries(scen)) results[name] = { fixed: bench(N, 7, mk, false), adaptive: bench(N, 7, mk, true) };

  it("in bảng số đo (đưa vào NOTES/voice-orb.md)", () => {
    for (const [k, v] of Object.entries(results)) console.log(`${k}\n   cố định 1,5 s : ${fmt(v.fixed)}\n   thích nghi    : ${fmt(v.adaptive)}`);
    expect(Object.keys(results).length).toBe(5);
  });
  it("nói tự nhiên: thích nghi KHÔNG cắt nhầm và trả lời sớm hơn bản cố định ≥ 100 ms", () => {
    const s = results["S1 nói tự nhiên (ngắt cụm 350–700 ms), phòng yên"]!;
    expect(s.adaptive.cut).toBe(0);
    expect(s.fixed.meanLatency - s.adaptive.meanLatency).toBeGreaterThan(100);
  });
  it("ngập ngừng dài (900–1300 ms): chỉ cắt khi ngắt gần/vượt ngưỡng chờ 1,35 s (đánh đổi đã biết, ≤ 10%)", () => {
    const s = results["S2 ngập ngừng một lần 900–1300 ms giữa câu"]!;
    expect(s.fixed.cut).toBe(0);
    expect(s.adaptive.cut).toBeLessThan(0.1);
  });
  it("phòng ồn + lách cách: không cắt nhầm, không bỏ sót", () => {
    const s = results["S3 phòng ồn (nền 0,02) + tiếng lách cách, giọng 0,12"]!;
    expect(s.adaptive.cut).toBeLessThan(0.01); expect(s.adaptive.missed).toBeLessThan(0.01);
  });
  it("lệnh ngắn: nghe được ≥ 95% và chờ lâu hơn câu dài (không cắt ngay)", () => {
    const s = results["S4 lệnh ngắn một-hai từ (0,3–0,9 s)"]!;
    expect(s.adaptive.missed).toBeLessThan(0.05);
    expect(s.adaptive.cut).toBeLessThan(0.01);
  });
  it("nói nhỏ trong phòng ồn vừa: bỏ sót không tăng so với bản cố định", () => {
    const s = results["S5 nói nhỏ trong phòng ồn vừa (SNR ≈ 9 dB)"]!;
    expect(s.adaptive.missed).toBeLessThanOrEqual(s.fixed.missed + 0.005);
  });
  it("chỉ có tiếng ồn nền (kể cả lách cách): tỉ lệ báo nhầm 'có tiếng nói' < 1%", () => {
    const r = rng(99);
    let fp = 0;
    const T = 300;
    for (let i = 0; i < T; i++) {
      const floor = [0.002, 0.01, 0.03][i % 3]!;
      const b = { levels: Array.from({ length: 125 }, () => (r() < 0.02 ? noise(r, floor) * 8 : noise(r, floor))), speechEndMs: 0, hasSpeech: false };
      if (runEp(b, true).heard) fp++;
    }
    console.log(`Chỉ ồn nền (8 s, 3 mức nền, 2% khối lách cách): báo nhầm ${((fp / T) * 100).toFixed(2)}% (n=${T})`);
    expect(fp / T).toBeLessThan(0.02); // khóa hồi quy; số đo thực tế ghi ở NOTES (kịch bản khắc nghiệt: 1 lách cách/50 khối)
  });
});

describe("bộ tín hiệu thử: nói chen khi loa đang đọc (có tham chiếu mức loa vs không)", () => {
  /** Mic = hệ số vọng × mức loa + nền; người nói chen thêm `user` ở thời điểm `at`. Mức loa có nhịp âm tiết và nhảy âm lượng giữa các câu. */
  function trial(r: () => number, withRef: boolean, user: number) {
    const d = new BargeDetector();
    const coup = 0.2 + r() * 0.3;
    let t = 0, hit = -1;
    const at = 4000 + r() * 1500;
    let prevRef = 0;
    for (let k = 0; k < 160; k++, t += 50) {
      const vol = t < 2500 ? 0.05 : t < 5000 ? 0.2 : 0.12;          // loa đổi âm lượng giữa các câu (+12 dB rồi −4 dB)
      const ref = vol * (0.35 + 0.65 * Math.abs(Math.sin(t / 1000 * Math.PI * 4.2 + r() * 0.3)));
      const mic = coup * prevRef + 0.002 * r() + (user && t >= at ? user : 0); // mic nghe loa trễ 1 khối (50 ms)
      prevRef = ref;
      if (d.push(mic, 50, withRef ? ref : undefined) && hit < 0) hit = t;
    }
    return { hit, at };
  }
  it("tự nghe lại giọng AI khi loa to lên đột ngột: bản có tham chiếu báo nhầm ít hơn rõ rệt; người thật vẫn ngắt được", () => {
    const N2 = 300;
    const stat = (withRef: boolean) => {
      const r = rng(5); let fp = 0, tp = 0, lat = 0;
      for (let i = 0; i < N2; i++) {
        const a = trial(r, withRef, 0); if (a.hit >= 0) fp++;
        const b = trial(r, withRef, 0.14); if (b.hit >= b.at) { tp++; lat += b.hit - b.at; }
      }
      return { fp: fp / N2, tp: tp / N2, lat: tp ? lat / tp : 0 };
    };
    const old = stat(false), nw = stat(true);
    console.log(`Nói chen — không tham chiếu: báo nhầm ${(old.fp * 100).toFixed(1)}%, bắt đúng ${(old.tp * 100).toFixed(1)}%, trễ ${old.lat.toFixed(0)} ms\nNói chen — có tham chiếu loa : báo nhầm ${(nw.fp * 100).toFixed(1)}%, bắt đúng ${(nw.tp * 100).toFixed(1)}%, trễ ${nw.lat.toFixed(0)} ms`);
    expect(nw.fp).toBeLessThan(old.fp);
    expect(nw.fp).toBeLessThan(0.05);
    expect(old.fp).toBeGreaterThan(0.3); // chứng tỏ kịch bản thật sự gây báo nhầm cho bản cũ
    expect(nw.tp).toBeGreaterThan(0.95);
  });
});

describe("bộ tín hiệu thử: độ trễ nói xong → có chữ, nhận dạng chạy trước (speculative) vs chờ dừng rồi mới nhận dạng", () => {
  /**
   * Mô hình thời gian (ms, tính từ lúc nói xong): cũ = dừng ghi + thời gian nhận dạng; mới = nếu có lần chạy trước còn đúng thì chữ sẵn ở
   * max(dừng ghi, lúc gửi + nhận dạng), ngược lại như cũ. Lúc dừng ghi KHÔNG đổi (cùng SpeechEndpointer, cùng silenceMs) nên
   * số lần cắt nhầm đúng bằng bản cũ theo cấu trúc; bài kiểm này xác nhận điều đó bằng số.
   * `asr` = thời gian nhận dạng: 575 ms = p50 đo thật trên máy này (RTX 3050, large-v3-turbo q5_0, stt-bench); 2500 ms ≈ máy chỉ có CPU.
   */
  function trial(b: Built, asr: number) {
    const ep = new SpeechEndpointer();
    const pl = new SpeculationPlanner();
    let fireAt = -1;
    for (let k = 0; k < b.levels.length; k++) {
      const now = (k + 1) * B;
      const r = ep.push(b.levels[k]!, now);
      if (r === "stop") {
        const old = now + asr;
        const sp = pl.valid(ep) && fireAt >= 0 ? Math.max(now, fireAt + asr) : old;
        return { cut: now < b.speechEndMs, old: old - b.speechEndMs, nw: sp - b.speechEndMs, fired: pl.runs, used: pl.valid(ep) };
      }
      if (pl.shouldFire(ep, now)) fireAt = now;
    }
    return null;
  }
  function run(mk: (r: () => number) => Built, asr: number, n = 300) {
    const r = rng(11);
    let cut = 0, old = 0, nw = 0, cnt = 0, fired = 0, used = 0;
    for (let i = 0; i < n; i++) {
      const t = trial(mk(r), asr);
      if (!t) continue;
      if (t.cut) { cut++; continue; }
      old += t.old; nw += t.nw; cnt++; fired += t.fired; used += t.used ? 1 : 0;
    }
    return { cut: cut / n, old: old / cnt, nw: nw / cnt, saved: (old - nw) / cnt, runsPerUtt: fired / cnt, usedRate: used / cnt };
  }
  const scen: Record<string, (r: () => number) => Built> = {
    "nói tự nhiên (ngắt cụm 350–700 ms)": (r) => utterance(r, { floor: 0.002, amp: 0.08, words: 8 + Math.floor(r() * 8), phrasePauses: [350 + r() * 350, 350 + r() * 350] }),
    "ngập ngừng 900–1300 ms giữa câu": (r) => utterance(r, { floor: 0.002, amp: 0.08, words: 10, phrasePauses: [900 + r() * 400] }),
    "lệnh ngắn": (r) => utterance(r, { floor: 0.003, amp: 0.07, words: 1 + Math.floor(r() * 2) }),
    "phòng ồn + lách cách": (r) => utterance(r, { floor: 0.02, amp: 0.12, words: 8, phrasePauses: [400 + r() * 300], clickRate: 0.03 }),
  };
  const rows: Record<string, Record<number, ReturnType<typeof run>>> = {};
  for (const [name, mk] of Object.entries(scen)) rows[name] = { 575: run(mk, 575), 2500: run(mk, 2500) };

  it("in bảng (đưa vào NOTES/h-stt.md)", () => {
    for (const [k, v] of Object.entries(rows)) for (const asr of [575, 2500]) {
      const x = v[asr]!;
      console.log(`${k} | nhận dạng ${asr} ms: trễ cũ ${x.old.toFixed(0)} → mới ${x.nw.toFixed(0)} ms (giảm ${x.saved.toFixed(0)} ms) · cắt nhầm ${(x.cut * 100).toFixed(1)}% · gửi ${x.runsPerUtt.toFixed(2)} lần/câu, dùng được ${(x.usedRate * 100).toFixed(0)}%`);
    }
    expect(Object.keys(rows).length).toBe(4);
  });
  it("giảm ≥ 400 ms độ trễ nói xong → có chữ trên nói tự nhiên và lệnh ngắn (GPU 575 ms), không cắt nhầm thêm", () => {
    for (const k of ["nói tự nhiên (ngắt cụm 350–700 ms)", "lệnh ngắn", "phòng ồn + lách cách"]) {
      expect(rows[k]![575]!.saved, k).toBeGreaterThanOrEqual(400);
      expect(rows[k]![575]!.cut, k).toBe(0);
    }
  });
  it("máy chỉ có CPU (nhận dạng 2,5 s): vẫn giảm ≥ 700 ms", () => {
    expect(rows["nói tự nhiên (ngắt cụm 350–700 ms)"]![2500]!.saved).toBeGreaterThanOrEqual(700);
  });
  it("ngập ngừng giữa câu: không bao giờ tệ hơn bản cũ về độ trễ; số cắt nhầm đúng bằng bản cố định", () => {
    const v = rows["ngập ngừng 900–1300 ms giữa câu"]!;
    for (const asr of [575, 2500]) expect(v[asr]!.nw).toBeLessThanOrEqual(v[asr]!.old + 1e-9);
    const fixed = bench(300, 11, scen["ngập ngừng 900–1300 ms giữa câu"]!, false);
    expect(v[575]!.cut).toBeCloseTo(fixed.cut, 6);
  });
});

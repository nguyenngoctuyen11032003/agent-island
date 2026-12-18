import { describe, expect, it } from "vitest";
import { SpeculationPlanner, SpeechEndpointer } from "../../src/core/endpoint";

const B = 64;
const speech = (ms: number) => Array.from({ length: Math.round(ms / B) }, (_, i) => (i % 3 === 2 ? 0.024 : 0.08));
const quiet = (ms: number) => Array.from({ length: Math.round(ms / B) }, () => 0.002);

/** Chạy chuỗi mức; trả lúc gửi chạy trước, lúc dừng và có còn đúng không. */
function drive(levels: number[]) {
  const ep = new SpeechEndpointer(), pl = new SpeculationPlanner();
  const fires: number[] = [];
  for (let k = 0; k < levels.length; k++) {
    const now = (k + 1) * B;
    if (ep.push(levels[k]!, now) === "stop") return { fires, stopAt: now, valid: pl.valid(ep), runs: pl.runs, ep };
    if (pl.shouldFire(ep, now)) fires.push(now);
  }
  return { fires, stopAt: -1, valid: pl.valid(ep), runs: pl.runs, ep };
}

describe("SpeculationPlanner: nhận dạng chạy trước", () => {
  it("chưa nghe thấy tiếng nói thì không gửi", () => {
    const r = drive(quiet(5000));
    expect(r.fires).toEqual([]);
    expect(r.valid).toBe(false);
  });
  it("nói xong rồi im: gửi đúng một lần sau ≈ 650 ms im lặng, sớm hơn lúc dừng ghi (≈ 1,5 s), và còn đúng khi dừng", () => {
    const r = drive([...quiet(500), ...speech(2000), ...quiet(3000)]);
    expect(r.fires.length).toBe(1);
    const lastVoice = r.ep.lastVoiceAt;
    expect(r.fires[0]! - lastVoice).toBeGreaterThanOrEqual(650);
    expect(r.fires[0]! - lastVoice).toBeLessThan(650 + 3 * B);
    expect(r.stopAt - r.fires[0]!).toBeGreaterThan(600); // còn cả khoảng chờ để nhận dạng chạy xong
    expect(r.valid).toBe(true);
  });
  it("ngắt giữa câu 800 ms rồi nói tiếp: gửi ở chỗ ngắt, nhưng lúc dừng kết quả đó KHÔNG còn đúng nếu không gửi lại; gửi lại ở lần im sau", () => {
    const r = drive([...quiet(500), ...speech(1500), ...quiet(800), ...speech(1500), ...quiet(3000)]);
    expect(r.fires.length).toBe(2);
    expect(r.valid).toBe(true); // lần gửi sau cùng khớp với lúc dừng
    const cut = drive([...quiet(500), ...speech(1500), ...quiet(800), ...speech(1500)]); // dừng giữa lúc đang nói (hết bản ghi)
    expect(cut.fires.length).toBe(1);
    expect(cut.valid).toBe(false); // đã nói thêm sau lần gửi → bỏ
  });
  it("giới hạn số lần gửi", () => {
    const seq: number[] = [...quiet(500)];
    for (let i = 0; i < 6; i++) { seq.push(...speech(600), ...quiet(900)); }
    const ep = new SpeechEndpointer({ silenceMs: 5000, maxMs: 60_000 }), pl = new SpeculationPlanner();
    let n = 0;
    seq.forEach((l, k) => { const now = (k + 1) * B; ep.push(l, now); if (pl.shouldFire(ep, now)) n++; });
    expect(n).toBe(3);
  });
  it("không đổi lúc dừng ghi so với bộ dò thường (không cắt ngang người nói)", () => {
    const levels = [...quiet(500), ...speech(2500), ...quiet(3000)];
    const plain = new SpeechEndpointer();
    let stopPlain = -1;
    for (let k = 0; k < levels.length && stopPlain < 0; k++) if (plain.push(levels[k]!, (k + 1) * B) === "stop") stopPlain = (k + 1) * B;
    expect(drive(levels).stopAt).toBe(stopPlain);
  });
});

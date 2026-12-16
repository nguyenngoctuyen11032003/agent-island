import { describe, expect, it } from "vitest";
import { SpeechEndpointer } from "../src/core/endpoint";

// Chạy cả hai cỡ khối: 64 ms (MicSession hiện dùng ScriptProcessor 1024 mẫu @ 16 kHz) và 256 ms (4096 mẫu, cỡ cũ).
// Các ca tiếng lạch cạch chỉ chạy ở 64 ms: khối 256 ms quá thô để phân biệt tiếng gõ 64 ms với một âm tiết.
for (const BLOCK_MS of [64, 256]) {
/** Chạy bộ dò trên chuỗi mức RMS theo từng khối; trả lúc dừng (ms) và đã nghe thấy tiếng chưa. */
function run(levels: number[], opts?: ConstructorParameters<typeof SpeechEndpointer>[0]) {
  const ep = new SpeechEndpointer(opts);
  for (let k = 0; k < levels.length; k++) {
    const r = ep.push(levels[k]!, (k + 1) * BLOCK_MS);
    if (r === "stop") return { stopMs: (k + 1) * BLOCK_MS, heard: ep.heard };
  }
  return { stopMs: -1, heard: ep.heard };
}
const blocks = (ms: number, level: number) => Array.from({ length: Math.round(ms / BLOCK_MS) }, () => level);
/** Lời nói thật: to nhỏ xen kẽ (âm tiết, khoảng ngắt giữa từ). */
const speech = (ms: number, loud = 0.08) => Array.from({ length: Math.round(ms / BLOCK_MS) }, (_, i) => (i % 3 === 2 ? loud * 0.3 : loud));
const NOISE = 0.002;

describe(`SpeechEndpointer: tự dừng khi ngừng nói (khối ${BLOCK_MS} ms)`, () => {
  it("nói ngay khi vừa bấm mic (không có khoảng lặng đầu) vẫn được nghe thấy", () => {
    // Lỗi cũ: 400 ms đầu bị coi là tiếng nền → ngưỡng = 3× tiếng nói → "không nghe thấy gì".
    const r = run([...speech(3000), ...blocks(3000, NOISE)]);
    expect(r.heard).toBe(true);
    expect(r.stopMs).toBeGreaterThan(3000);
    expect(r.stopMs).toBeLessThan(3000 + 2200);
  });

  it("có khoảng lặng đầu: dừng khoảng 1,5 s sau khi hết nói, không cắt giữa câu", () => {
    const r = run([...blocks(600, NOISE), ...speech(4000), ...blocks(3000, NOISE)]);
    expect(r.heard).toBe(true);
    expect(r.stopMs).toBeGreaterThan(4600 + 1400);
    expect(r.stopMs).toBeLessThan(4600 + 2200);
  });

  it("nói nhỏ một đoạn giữa câu không bị coi là hết câu", () => {
    const r = run([...blocks(500, NOISE), ...speech(1500), ...speech(1200, 0.02), ...speech(1500), ...blocks(3000, NOISE)]);
    expect(r.stopMs).toBeGreaterThan(500 + 4200 + 1400);
  });

  it("phòng ồn: tiếng nền không bị coi là tiếng nói mãi", () => {
    const loudRoom = 0.03;
    const r = run([...blocks(500, loudRoom), ...speech(2500, 0.2), ...blocks(4000, loudRoom)]);
    expect(r.heard).toBe(true);
    expect(r.stopMs).toBeGreaterThan(3000);
    expect(r.stopMs).toBeLessThan(3000 + 2200);
  });

  it("phòng ồn đều mà không ai nói: không bị coi là tiếng nói, dừng sau noSpeechMs", () => {
    const r = run(blocks(10_000, 0.03));
    expect(r.heard).toBe(false);
    expect(r.stopMs).toBeLessThan(8000 + BLOCK_MS + 1);
  });

  it("chỉ có im lặng: dừng sau noSpeechMs và báo chưa nghe thấy", () => {
    const r = run(blocks(10_000, NOISE));
    expect(r.heard).toBe(false);
    expect(r.stopMs).toBeGreaterThanOrEqual(8000);
    expect(r.stopMs).toBeLessThan(8000 + BLOCK_MS + 1);
  });

  it.runIf(BLOCK_MS === 64)("một tiếng lạch cạch ngắn lúc vừa mở mic không bị coi là đã nói (không dừng trước khi kịp nói)", () => {
    // Bản ghi thật: nền -46 dB, một khối -38 dB lúc 64 ms → bản cũ coi là "đã nói", 1,5 s sau tự dừng khi chưa ai nói.
    const room = 0.005;
    const blip = [0.013, ...blocks(1800, room)];
    const r = run([...blip, ...speech(2000, 0.05), ...blocks(3000, room)]);
    expect(r.heard).toBe(true);
    expect(r.stopMs).toBeGreaterThan(BLOCK_MS + 1800 + 2000 + 1400);
  });

  it.runIf(BLOCK_MS === 64)("chỉ có tiếng lạch cạch lác đác: không bị coi là tiếng nói", () => {
    const room = 0.005;
    const levels = Array.from({ length: Math.round(9000 / BLOCK_MS) }, (_, i) => (i % 9 === 4 ? 0.014 : room));
    const r = run(levels);
    expect(r.heard).toBe(false);
    expect(r.stopMs).toBeLessThan(9000);
  });

  it.runIf(BLOCK_MS === 64)("ồn lác đác sau câu không giữ bản ghi kéo dài", () => {
    const room = 0.005;
    const tail = Array.from({ length: Math.round(6000 / BLOCK_MS) }, (_, i) => (i % 6 === 0 ? 0.016 : room));
    const r = run([...blocks(800, room), ...speech(2000, 0.05), ...tail]);
    expect(r.stopMs).toBeGreaterThan(2800 + 1400);
    expect(r.stopMs).toBeLessThan(2800 + 2300);
  });

  it("nói liên tục quá maxMs thì dừng", () => {
    const r = run(speech(40_000), { maxMs: 30_000 });
    expect(r.stopMs).toBeGreaterThanOrEqual(30_000);
    expect(r.stopMs).toBeLessThan(30_000 + BLOCK_MS + 1);
  });
});
}

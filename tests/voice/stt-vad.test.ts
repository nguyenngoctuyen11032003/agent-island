import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { VAD_FRAME, parseVadModel, SileroVad } from "../../src/core/stt-vad";

const MODEL = join(homedir(), ".agent-island", "voice", "ggml-silero-v6.2.0.bin");
const has = existsSync(MODEL);

describe("Silero VAD chạy bằng TypeScript (đọc tệp mô hình ggml đã tải cho whisper)", () => {
  it("tệp hỏng / cụt / không phải mô hình → null, không ném lỗi", () => {
    expect(parseVadModel(new Uint8Array(0))).toBeNull();
    expect(parseVadModel(new Uint8Array(5000))).toBeNull();
    if (has) expect(parseVadModel(new Uint8Array(readFileSync(MODEL)).slice(0, 200_000))).toBeNull();
  });

  it.skipIf(!has)("im lặng và nhiễu trắng: xác suất có tiếng nói thấp", () => {
    const m = parseVadModel(new Uint8Array(readFileSync(MODEL)))!;
    expect(m).not.toBeNull();
    let s = 7;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
    for (const amp of [0, 0.01, 0.05]) {
      const v = new SileroVad(m);
      const p: number[] = [];
      for (let k = 0; k < 60; k++) p.push(v.frame(Float32Array.from({ length: VAD_FRAME }, () => rnd() * amp)));
      expect(Math.max(...p.slice(5))).toBeLessThan(0.35);
    }
  });

  it.skipIf(!has)("cùng đầu vào cho cùng kết quả sau reset (trạng thái LSTM và ngữ cảnh được xóa)", () => {
    const v = new SileroVad(parseVadModel(new Uint8Array(readFileSync(MODEL)))!);
    const x = Array.from({ length: 20 }, (_, k) => Float32Array.from({ length: VAD_FRAME }, (_, i) => 0.2 * Math.sin((k * VAD_FRAME + i) * 0.06) * Math.sin((k * VAD_FRAME + i) * 0.0021)));
    const a = x.map((f) => v.frame(f));
    v.reset();
    expect(x.map((f) => v.frame(f))).toEqual(a);
    expect(a.every((p) => p >= 0 && p <= 1)).toBe(true);
  });
});

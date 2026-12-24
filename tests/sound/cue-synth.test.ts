// Bộ âm báo (core/cue-synth.ts): kiểm bằng số trên chính mẫu âm mà app phát (bản WAV nghe thử dùng cùng hàm này).
import { describe, expect, it } from "vitest";
import { CUE_SAMPLE_RATE, CUE_SPECS, renderCue } from "../../src/core/cue-synth";

const IDS = ["need", "done", "error", "stopped", "limit", "reminder"] as const;
const peakOf = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const seconds = (x: Float32Array) => x.length / CUE_SAMPLE_RATE;

describe("âm báo tổng hợp", () => {
  it("đủ sáu âm, không âm nào dài quá 1,2 giây hay ngắn hơn 0,25 giây", () => {
    expect(Object.keys(CUE_SPECS).sort()).toEqual([...IDS].sort());
    for (const id of IDS) {
      expect(seconds(renderCue(id)), id).toBeGreaterThan(0.25);
      expect(seconds(renderCue(id)), id).toBeLessThanOrEqual(1.2);
    }
  });
  it("đỉnh đúng mức đặt, còn xa ngưỡng vỡ tiếng", () => {
    for (const id of IDS) {
      const p = peakOf(renderCue(id));
      expect(p, id).toBeCloseTo(CUE_SPECS[id].peak, 3);
      expect(p, id).toBeLessThanOrEqual(0.6);
    }
  });
  it("không có tiếng lách tách: mẫu đầu và cuối bằng 0, không có bước nhảy lớn", () => {
    for (const id of IDS) {
      const x = renderCue(id);
      expect(x[0], id).toBe(0);
      expect(Math.abs(x[x.length - 1]!), id).toBeLessThan(1e-4);
      expect(peakOf(x.subarray(0, 44)), id).toBeLessThan(0.03); // 1 ms đầu gần như im
      expect(peakOf(x.subarray(x.length - 44)), id).toBeLessThan(0.005);
      let jump = 0;
      for (let i = 1; i < x.length; i++) jump = Math.max(jump, Math.abs(x[i]! - x[i - 1]!));
      expect(jump, id).toBeLessThan(0.12);
      expect(x.every(Number.isFinite), id).toBe(true);
    }
  });
  it("âm “cần bạn” nổi bật nhất: to nhất và dài hơn âm “xong”", () => {
    for (const id of IDS) if (id !== "need") expect(CUE_SPECS.need.peak, id).toBeGreaterThan(CUE_SPECS[id].peak);
    expect(seconds(renderCue("need"))).toBeGreaterThan(seconds(renderCue("done")) + 0.2);
  });
  it("mỗi âm một đường giai điệu riêng (nhận ra được mà không cần nhìn)", () => {
    const contour = (id: (typeof IDS)[number]) => CUE_SPECS[id].notes.slice(1).map((n, i) => Math.sign(n.f - CUE_SPECS[id].notes[i]!.f)).join(",");
    const all = IDS.map(contour);
    expect(new Set(all).size).toBe(IDS.length);
  });
});

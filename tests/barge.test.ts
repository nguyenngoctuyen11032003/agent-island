import { describe, expect, it } from "vitest";
import { BargeDetector } from "../src/core/barge";

const feed = (d: BargeDetector, rms: number, ms: number) => { let hit = false; for (let t = 0; t < ms; t += 50) hit = d.push(rms, 50) || hit; return hit; };

describe("BargeDetector", () => {
  it("không ngắt khi chỉ có tiếng loa lọt vào mic", () => {
    const d = new BargeDetector();
    expect(feed(d, 0.02, 3000)).toBe(false);
    expect(feed(d, 0.035, 3000)).toBe(false); // loa to dần lên nhẹ
  });
  it("ngắt khi người nói to hơn hẳn nền, đủ lâu", () => {
    const d = new BargeDetector();
    feed(d, 0.02, 1000);
    expect(feed(d, 0.15, 200)).toBe(false);
    expect(feed(d, 0.15, 200)).toBe(true);
  });
  it("tiếng động ngắn (gõ phím, ho) không ngắt", () => {
    const d = new BargeDetector();
    feed(d, 0.01, 1000);
    for (let i = 0; i < 10; i++) { expect(feed(d, 0.2, 100)).toBe(false); expect(feed(d, 0.01, 300)).toBe(false); }
  });
  it("không ngắt trong lúc đo nền", () => {
    expect(feed(new BargeDetector(), 0.5, 300)).toBe(false);
  });
  it("biết mức loa và khử vọng tốt: người nói nhỏ (RMS 0,018, dưới mức sàn cũ 0,03) vẫn chen được", () => {
    const d = new BargeDetector();
    for (let t = 0; t < 2000; t += 50) expect(d.push(0.003, 50, 0.1)).toBe(false);
    let hit = false;
    for (let t = 0; t < 500; t += 50) hit = d.push(0.018, 50, 0.1) || hit;
    expect(hit).toBe(true);
  });
  it("biết mức loa: tiếng vọng còn sót nhỏ, dao động theo loa, không tự ngắt lời", () => {
    const d = new BargeDetector();
    for (let t = 0; t < 20_000; t += 50) { const ref = 0.05 + 0.1 * Math.abs(Math.sin(t / 240)); expect(d.push(0.003 + ref * 0.06, 50, ref)).toBe(false); }
  });
});

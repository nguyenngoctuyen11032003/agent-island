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
});

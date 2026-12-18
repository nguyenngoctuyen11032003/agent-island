import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/renderer/styles/voice-orb.css", "utf8");
const tsx = readFileSync("src/renderer/assistant/VoiceOrb.tsx", "utf8");

describe("cổng chuyển động của biểu tượng trò chuyện (voice-orb.css)", () => {
  const frames = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)];
  it("có đủ keyframes cho nghe/nghĩ/nói và mọi keyframes chỉ đụng transform/opacity (không layout, không paint nặng)", () => {
    expect(frames.map((f) => f[1])).toEqual(expect.arrayContaining(["aix-vo-ring", "aix-vo-think", "aix-vo-talk"]));
    for (const [, name, body] of frames) {
      const props = [...body!.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) expect(["transform", "opacity"], `${name} animate ${p}`).toContain(p);
    }
  });
  it("không màu viết cứng, không transition: all, không will-change tràn lan", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/rgba?\(|hsla?\(/i);
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css.match(/will-change/g) ?? []).toHaveLength(0);
  });
  it("tôn trọng giảm chuyển động: theo hệ thống, theo Cài đặt (data-motion) và .stage.rm", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/html\[data-motion="reduced"\]\) \.aix-vo > i \{ animation: none/);
    expect(css).toMatch(/\.stage\.rm/);
  });
  it("mọi lớp đều có tiền tố .aix- và bốn trạng thái đều có kiểu", () => {
    for (const sel of css.match(/^\.[\w-]+/gm) ?? []) expect(sel).toMatch(/^\.aix(-|$)/);
    for (const s of ["idle", "listening", "thinking", "speaking"]) expect(css).toContain(`data-state="${s}"`);
  });
  it("thành phần chỉ dựng 5 thanh (nhẹ), không timer/rAF", () => {
    expect((tsx.match(/<i \/>/g) ?? []).length).toBe(5);
    expect(tsx).not.toMatch(/requestAnimationFrame|setInterval|setTimeout/);
  });
});

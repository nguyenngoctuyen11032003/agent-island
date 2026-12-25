import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/renderer/styles/voice-sphere.css", "utf8");
const tsx = readFileSync("src/renderer/assistant/VoiceSphere.tsx", "utf8");
const draw = readFileSync("src/renderer/assistant/orb-draw.ts", "utf8");
const live = readFileSync("src/renderer/assistant/LiveView.tsx", "utf8");

describe("cổng quả cầu trò chuyện (vỏ CSS)", () => {
  it("không màu viết cứng, không will-change, không transition: all, mọi lớp tiền tố .aix", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/rgba?\(|hsla?\(/i);
    expect(css).not.toMatch(/will-change|transition:\s*all/);
    for (const sel of css.match(/^\.[\w-]+/gm) ?? []) expect(sel).toMatch(/^\.aix(-|$)/);
  });
  it("kích thước cố định (không animate width/height) và tôn trọng giảm chuyển động (hệ thống, data-motion, .stage.rm)", () => {
    expect(css).not.toMatch(/@keyframes/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/html\[data-motion="reduced"\]/);
    expect(css).toMatch(/\.stage\.rm/);
  });
});

describe("cổng quả cầu trò chuyện (VoiceSphere.tsx)", () => {
  it("đúng MỘT vòng vẽ (rAF, hoặc một timer khi 30 khung/s), không setInterval", () => {
    expect((tsx.match(/requestAnimationFrame\(/g) ?? []).length).toBe(2); // khởi động + lặp lại trong cùng một vòng loop
    expect((tsx.match(/setTimeout\(/g) ?? []).length).toBe(1);
    expect(tsx).toMatch(/clearTimeout/);
    expect(tsx).not.toMatch(/setInterval/);
  });
  it("tự dừng khi ẩn: document.hidden + IntersectionObserver + hủy khi gỡ", () => {
    expect(tsx).toMatch(/document\.hidden/);
    expect(tsx).toMatch(/IntersectionObserver/);
    expect(tsx).toMatch(/cancelAnimationFrame/);
    expect(tsx).toMatch(/visibilitychange/);
  });
  it("dpr ≤ 2, kích thước logic cố định, giảm chuyển động không có vòng lặp, tiết kiệm pin 30 fps", () => {
    expect(tsx).toMatch(/MAX_DPR = 2/);
    expect(tsx).toMatch(/SPHERE_PX = \d+/);
    expect(tsx).toMatch(/data-motion/);
    expect(tsx).toMatch(/\.rm/);
    expect(tsx).toMatch(/\.eco/);
    expect(tsx).toMatch(/1000 \/ 31/);
  });
  it("bộ vẽ không đọc DOM mỗi khung và không dùng Math.random (xác định, không nhấp nháy ngẫu nhiên)", () => {
    expect(draw).not.toMatch(/Math\.random|getComputedStyle\(.*\)\.(?!color)/);
    expect(draw.match(/getComputedStyle/g)?.length ?? 0).toBe(1); // chỉ trong resolvePalette
  });
  it("màn trò chuyện dùng VoiceSphere và nút có aria-label theo trạng thái", () => {
    expect(live).toMatch(/<VoiceSphere /);
    expect(live).toMatch(/aria-label=\{stateText\}/);
  });
});

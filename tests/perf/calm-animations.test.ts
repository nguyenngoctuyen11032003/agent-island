import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Mọi hoạt ảnh lặp ở island thu gọn phải dùng CHUNG một lưới thời gian thưa (10 khung/giây).
// Đo thật (Windows 11, cửa sổ trong suốt, 20 phiên đang chạy): bất kỳ một hoạt ảnh nào chạy 60 khung/giây đã tốn
// ~45% một lõi; hoạt ảnh lệch pha mỗi thanh một nhịp thì hợp lại thành ~60 khung/giây dù mỗi cái đã `steps()`.
const css = readFileSync(join(__dirname, "..", "..", "src", "renderer", "island.css"), "utf8");

const STEPS = 12;
const PERIOD_S = 1.2;
const GRID_S = PERIOD_S / STEPS; // 0,1 s

function keyframes(name: string): string[] {
  const m = css.match(new RegExp(`@keyframes ${name}\\s*\\{([\\s\\S]*?)\\}\\s*(?=@|\\.|\\/\\*|$)`));
  if (!m) return [];
  return [...m[1].matchAll(/([\d.]+)%\s*\{/g)].map((x) => x[1]);
}

/** Khối @media (prefers-reduced-motion: no-preference) chứa quy tắc "calm". */
function calmBlock(): string {
  const i = css.indexOf("/* calm:start */");
  const j = css.indexOf("/* calm:end */");
  return i >= 0 && j > i ? css.slice(i, j) : "";
}

describe("hoạt ảnh thu gọn dùng chung lưới thưa", () => {
  it.each(["calm-spin", "calm-bar", "calm-wave", "calm-blink"])("%s có keyframe rời rạc", (name) => {
    const stops = keyframes(name);
    expect(stops.length).toBeGreaterThanOrEqual(2);
    if (name !== "calm-blink") expect(stops.length).toBe(STEPS + 1);
  });

  it("quy tắc calm nằm trong media no-preference và không đè chế độ Giảm chuyển động của ứng dụng (.stage.rm)", () => {
    const b = calmBlock();
    expect(b).toContain("prefers-reduced-motion: no-preference");
    expect(b).toContain(".stage:not(.rm)");
    expect(b).not.toMatch(/animation\s*:[^;{}]*!important/); // shorthand !important sẽ thắng `.stage.rm *` và phá chế độ Giảm
  });

  it("mọi chỉ báo của pill, notice và hàng agent đều có quy tắc calm", () => {
    const b = calmBlock();
    for (const sel of [".rr-arc", ".rr i", ".wave.on i", ".ic-run i", ".ic-wait", ".av.running::after"]) expect(b, sel).toContain(sel);
  });

  it("icon đang chạy là phần tử HTML animate transform (lên lớp compositor), không phải path SVG", () => {
    expect(css).not.toMatch(/\.ic-run path/);
    expect(css).toMatch(/\.ic-run i\s*\{[^}]*will-change:\s*transform/);
    expect(readFileSync(join(__dirname, "..", "..", "src", "renderer", "icons.tsx"), "utf8")).not.toMatch(/className="ic-run"><path/);
  });

  it("thời lượng bằng 1,2 s, dùng steps(1, end) và độ trễ là bội của 0,1 s (cùng một lưới)", () => {
    const b = calmBlock();
    expect(b).toContain("steps(1, end)");
    const durations = [...b.matchAll(/animation(?:-duration)?\s*:[^;{}]*?(-?[\d.]+)s/g)].map((x) => Number(x[1]));
    expect(durations.length).toBeGreaterThan(0);
    for (const d of durations) if (d > 0) expect(d).toBeCloseTo(PERIOD_S, 5);
    const delays = [...b.matchAll(/animation-delay\s*:\s*(-?[\d.]+)s/g)].map((x) => Number(x[1]));
    expect(delays.length).toBeGreaterThan(0);
    for (const d of delays) {
      const k = d / GRID_S;
      expect(Math.abs(k - Math.round(k)), `độ trễ ${d}s lệch lưới`).toBeLessThan(1e-6);
    }
  });
});

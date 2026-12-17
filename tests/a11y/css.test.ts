import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeCss, parseCss, scanCssTree } from "./css-lib";

const ROOT = join(__dirname, "..", "..");
const BASELINE = join(__dirname, "css-baseline.json");

describe("quét CSS tĩnh: bộ đọc hiểu đúng các mẫu", () => {
  it("đếm font-size px cố định, bỏ qua var()/calc(var())", () => {
    const r = analyzeCss(`.a{font-size:12px}.b{font-size:calc(var(--ai-fs-body)*var(--ai-text-scale))}.c{font-size:var(--ai-fs-caption)}@media (x){.d{font-size:10.5px}}.e{font-size:1rem}`);
    expect(r.fontPx).toBe(2);
  });
  it("liệt kê transition/animation của thuộc tính chậm, bỏ qua transform/opacity", () => {
    const r = analyzeCss(`.a{transition:width .2s ease, opacity .2s}.b{transition:transform .2s,opacity .2s}.c{transition:all .3s}.d{transition-property:box-shadow,top}
      @keyframes k{from{height:0}to{height:10px;opacity:1}} @keyframes ok{from{transform:none}to{opacity:0}} .e{animation:ok 1s}`);
    expect(r.motion).toEqual(expect.arrayContaining([".a { transition: width }", ".c { transition: all }", ".d { transition: box-shadow }", ".d { transition: top }", "@keyframes k { height }"]));
    expect(r.motion.some((m) => m.includes(".b") || m.includes("ok"))).toBe(false);
  });
  it("parseCss bóc khối lồng nhau", () => {
    const rules = parseCss(`/* x */ @media (a){.m{color:red;margin:0}} .n{color:blue}`);
    expect(rules.map((x) => x.selector)).toEqual([".m", ".n"]);
  });
});

interface Base { fontPx: Record<string, number>; motion: Record<string, number> }
describe("quét CSS tĩnh: src/renderer/**/*.css so với đường cơ sở (chỉ được giảm)", () => {
  const rep = scanCssTree(ROOT);
  if (process.env.A11Y_UPDATE_BASELINE === "1") {
    const b: Base & { note: string; totals: { fontPx: number; motion: number } } = { note: "Đường cơ sở: fontPx = số khai báo font-size px cố định (cản phóng chữ 200%); motion = số transition/keyframes của width|height|box-shadow|top|left|margin|all. Chỉ được giảm.", totals: { fontPx: 0, motion: 0 }, fontPx: {}, motion: {} };
    for (const [f, r] of Object.entries(rep)) {
      if (r.fontPx) { b.fontPx[f] = r.fontPx; b.totals.fontPx += r.fontPx; }
      if (r.motion.length) { b.motion[f] = r.motion.length; b.totals.motion += r.motion.length; }
    }
    writeFileSync(BASELINE, JSON.stringify(b, null, 2) + "\n");
  }
  const base: Base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : { fontPx: {}, motion: {} };
  it("có đường cơ sở", () => { expect(existsSync(BASELINE)).toBe(true); });
  it("font-size px cố định không tăng ở file nào", () => {
    const bad = Object.entries(rep).filter(([f, r]) => r.fontPx > (base.fontPx[f] ?? 0))
      .map(([f, r]) => `${f}: ${r.fontPx} > cơ sở ${base.fontPx[f] ?? 0}\n    ` + r.fontPxItems.join("\n    "));
    expect(bad, bad.join("\n")).toEqual([]);
  });
  it("transition/animation của width|height|box-shadow|top|left|margin không tăng ở file nào", () => {
    const bad = Object.entries(rep).filter(([f, r]) => r.motion.length > (base.motion[f] ?? 0))
      .map(([f, r]) => `${f}: ${r.motion.length} > cơ sở ${base.motion[f] ?? 0}\n    ` + r.motion.join("\n    "));
    expect(bad, bad.join("\n")).toEqual([]);
  });
});

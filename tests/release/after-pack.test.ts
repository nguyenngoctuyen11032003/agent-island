import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; });

describe("bộ cài bỏ thư viện GPU (scripts/after-pack.cjs)", () => {
  it("được khai trong electron-builder.yml", () => {
    expect(readFileSync("electron-builder.yml", "utf8")).toMatch(/^afterPack: scripts\/after-pack\.cjs$/m);
  });
  it("điều kiện bỏ còn đúng: tăng tốc phần cứng tắt, không mã nào dùng WebGL/WebGPU", () => {
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("app.disableHardwareAcceleration()");
    const bad = walk("src").filter((f) => /getContext\(\s*["'](webgl2?|webgpu)["']|navigator\.gpu\b/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});

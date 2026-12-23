import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Cổng hiệu năng renderer (feat/perf-render): chỉ kiểm tra tĩnh nguồn, không cần trình duyệt.
const ROOT = resolve(__dirname, "..", "..");
const R = join(ROOT, "src", "renderer");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
function walk(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, ext, out); else if (ext.test(n)) out.push(p); }
  return out;
}
const cssFiles = walk(R, /\.css$/);

/** Ngoại lệ có chủ ý: đều không làm bố cục (đổi biến tùy chỉnh theo cuộn / ẩn hiện con trỏ / dịch nền). */
const KEYFRAME_EXEMPT: Record<string, string> = {
  "scroll-fade": "đổi biến --fade-* theo cuộn (scroll-timeline), không bố cục",
};

describe("cổng hiệu năng: hoạt ảnh CSS", () => {
  it("MỌI @keyframes trong src/renderer chỉ animate transform/opacity (trừ ngoại lệ có lý do)", () => {
    const bad: string[] = [];
    for (const f of cssFiles) {
      const code = strip(readFileSync(f, "utf8"));
      for (const k of code.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
        if (KEYFRAME_EXEMPT[k[1]!]) continue;
        const props = new Set([...k[2]!.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]!));
        props.delete("transform"); props.delete("opacity");
        if (props.size) bad.push(`${relative(ROOT, f)} ${k[1]}: ${[...props].join(",")}`);
      }
    }
    expect(bad, "Keyframes mới chỉ được animate transform/opacity (width/height/top/left/margin/box-shadow/filter làm dàn trang hoặc vẽ lại mỗi khung hình):\n" + bad.join("\n")).toEqual([]);
  });

  it("danh sách ngoại lệ keyframes ngắn và mỗi mục có lý do", () => {
    expect(Object.keys(KEYFRAME_EXEMPT).length).toBeLessThanOrEqual(4);
    for (const v of Object.values(KEYFRAME_EXEMPT)) expect(v.length).toBeGreaterThan(10);
  });

  it("will-change không bao giờ gợi ý thuộc tính bố cục (width/height/top/left)", () => {
    const bad: string[] = [];
    for (const f of cssFiles) for (const m of strip(readFileSync(f, "utf8")).matchAll(/will-change:\s*([^;}]+)/g)) if (/\b(width|height|top|left|right|bottom|margin|padding)\b/.test(m[1]!)) bad.push(`${relative(ROOT, f)}: ${m[1]}`);
    expect(bad).toEqual([]);
  });

  it("vòng xoay của chip tác tử là <svg> riêng (lớp riêng), 60 khung/giây, và tạm dừng khi viên thuốc nhàn rỗi (.pill.still)", () => {
    const css = strip(read("src/renderer/styles/roster.css"));
    expect(css).toMatch(/\.ros-ic-running > \.ros-arc\s*\{[^}]*animation:\s*ros-spin 1\.2s steps\(72, end\) infinite/);
    expect(css).not.toMatch(/ros-spin[^;]*linear/);
    // Con của SVG không lên lớp riêng: phải là <Svg> chứ không phải <path>.
    expect(read("src/renderer/icons.tsx")).toMatch(/<Svg size=\{size\} className="ros-arc">/);
    // Chỉ cung tròn xoay: xoay cả SVG làm tam giác ở giữa quay theo.
    expect(css).not.toMatch(/\.ros-ic-running\s*\{[^}]*animation/);
    expect(css).toMatch(/\.pill\.still \.ros-arc[^{]*\{\s*animation-play-state:\s*paused/);
  });
});

describe("cổng hiệu năng: đổi cỡ island (FLIP)", () => {
  const frame = read("src/renderer/island/IslandFrame.tsx");
  const css = strip(read("src/renderer/island.css"));
  it("IslandFrame bật cờ data-flip suốt lúc FLIP và gỡ khi xong / khi không FLIP (không qua state React)", () => {
    expect(frame).toContain('setAttribute("data-flip"');
    expect(frame).toContain('removeAttribute("data-flip")');
    expect(frame).toMatch(/if \(--left === 0\) setFlip\(false\)/); // xong cả ba trục mới gỡ
    expect(frame).not.toMatch(/useState/);
  });
  it("CSS: lớp ánh sáng kính lên lớp riêng khi đang FLIP/đã mở; viền phản quang mờ đi trong lúc FLIP", () => {
    expect(css).toMatch(/\.iv-frame\[data-flip\] \.island::after,\s*\.stage\.glass \.island\.expanded::after\s*\{\s*will-change:\s*transform/);
    expect(css).toMatch(/\.iv-frame\[data-flip\] \.island::before\s*\{\s*opacity:\s*0/);
  });
});

describe("cổng hiệu năng: bộ hẹn giờ của trang Cài đặt", () => {
  it("Cài đặt và các tab thăm dò dùng setVisibleInterval (dừng khi cửa sổ ẩn), không setInterval trần", () => {
    for (const f of ["src/renderer/Settings.tsx", "src/renderer/settings-tabs/notifications.tsx", "src/renderer/settings-tabs/power.tsx"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/\bsetInterval\(/);
      expect(src, f).toContain("setVisibleInterval(");
    }
  });
  it("Cài đặt chia sẻ cấu trúc bản chụp cấu hình để lần hỏi lại y hệt không render lại cả trang", () => {
    expect(read("src/renderer/Settings.tsx")).toMatch(/setD\(\(prev\) => shareStructure\(prev, x\)\)/);
  });
});

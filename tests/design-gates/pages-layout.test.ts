import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Cổng tĩnh cho bố cục các trang NGOÀI island (UX-C, ux-layout-pages): các lỗi đã sửa không được quay lại.
// Phần đo động (tràn ngang, đè nhau, dính sát…) nằm ở scripts/layout/pages.mjs (chạy app thật qua CDP); tự kiểm cảm biến: scripts/layout/pages-selftest.mjs.

const ROOT = resolve(__dirname, "..", "..");
const read = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
const R = "src/renderer";
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("bố cục trang ngoài island: gốc lỗi đã vá", () => {
  const css = stripComments(read(`${R}/styles/pages-layout.css`));

  it("cửa sổ Cài đặt có border-box toàn cục (gốc lỗi ô nhập width:100% tràn thẻ)", () => {
    expect(css).toMatch(/#root \*,\s*#root \*::before,\s*#root \*::after\s*\{\s*box-sizing:\s*border-box;?\s*\}/);
    // tệp nằm trong glob nạp tự động của cả hai cửa sổ (feature-styles.*.ts nạp styles/*.css)
    expect(read(`${R}/feature-styles.settings.ts`)).toMatch(/\.\/styles\/\*\.css/);
  });

  it("pages-layout.css chỉ dùng token (không màu, không px cho khoảng cách/cỡ chữ)", () => {
    expect(css, "màu viết cứng").not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    // viền/vạch 1px là ngoại lệ hợp lệ (cùng quy ước settings.css); mọi px khác phải qua token
    expect(css, "px cứng (ngoài 1px)").not.toMatch(/:\s*[^;{}]*\b(?!1px\b)\d+(\.\d+)?px/);
    expect(css, "không animate/transition (chỉ bố cục)").not.toMatch(/\banimation\b|\btransition\b/);
  });

  it("cột số của bảng Sức khỏe căn phải cả ô lẫn tiêu đề (ô từng thua `th, td` về độ ưu tiên)", () => {
    expect(css).toMatch(/\.hl-table td\.hl-num,\s*\.hl-table th\.hl-num\s*\{\s*text-align:\s*end/);
    const tsx = read(`${R}/health/HealthPage.tsx`);
    // mọi cột số: tiêu đề cũng mang lớp hl-num (cột PID trước đây thiếu)
    expect(tsx).toMatch(/className="hl-num">\{t\("colPid"\)\}/);
  });

  it("dấu lỗi `.err` có icon thì là flex có khoảng cách (icon không dính chữ)", () => {
    expect(css).toMatch(/\.err:has\(> svg:first-child\)\s*\{[^}]*display:\s*inline-flex[^}]*gap:\s*var\(--ai-sp-1\)/);
  });

  it("trang Công cụ / Live Activity: tiêu đề con trùng tên khối được ẩn, thân Section là một thẻ", () => {
    expect(css).toMatch(/\.tls-sec \.fcs-title,\s*\.tls-sec \.shf-set-title,\s*\.tls-sec \.qkt-title\s*\{\s*display:\s*none/);
    expect(css).toMatch(/\.lva-page > :first-child > \.lva-s-title\s*\{\s*display:\s*none/);
    expect(css).toMatch(/\.ai-section-body\s*\{[^}]*border:\s*1px solid var\(--rim\)/);
  });
});

describe("không có chức năng giả / mục 'sắp có' trong giao diện", () => {
  const walk = (d: string): string[] => readdirSync(resolve(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) ? [`${d}/${e.name}`] : []);
  it("không còn chuỗi hiển thị 'Sắp có' / 'Coming soon' trong src/renderer", () => {
    const bad: string[] = [];
    for (const f of walk(R)) {
      const src = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const m of src.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) if (/s[ắa]p c[óo]|coming soon/i.test(m[2]!)) bad.push(`${f}: ${m[2]!.slice(0, 60)}`);
    }
    expect(bad, "mục 'sắp có' là chức năng giả: làm chạy thật hoặc ẩn đi").toEqual([]);
  });

  it("Onboarding bước Kết nối không dựng thẻ 'sắp có'", () => {
    const tsx = read(`${R}/onboarding/StepConnect.tsx`).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(tsx).not.toMatch(/soon/i);
    expect(read(`${R}/onboarding/onboarding.css`)).not.toMatch(/\.ob-soon/);
  });
});

describe("Launcher: nhãn trường bản nháp đủ vi + en", () => {
  it("có fieldDurationMin (trước đây hiện thô 'DurationMin')", () => {
    const i18n = read(`${R}/launcher/i18n.ts`);
    expect((i18n.match(/fieldDurationMin:/g) ?? []).length).toBe(2);
  });
});

describe("harness đo bố cục (scripts/layout)", () => {
  it("pages-measure.mjs khai báo đủ các loại phát hiện chính và tôn trọng data-overlap-ok", () => {
    const src = read("scripts/layout/pages-measure.mjs");
    for (const k of ["page-hscroll", "hscroll-box", "clipped", "truncated", "escapes-parent", "overflow-card", "overlap", "touching", "uneven-gap", "wide-gap", "row-misaligned", "v-gap", "tiny-hit", "empty-page", "placeholder-text"]) expect(src, k).toContain(`kind: "${k}"`);
    expect(src).toContain("data-overlap-ok");
  });
  it("pages.mjs bao phủ Cài đặt, Onboarding, Launcher và tự kiểm cảm biến tồn tại", () => {
    const src = read("scripts/layout/pages.mjs");
    for (const k of ["settingsScene", "onboardingScene", "launcherScene"]) expect(src).toContain(k);
    expect(read("scripts/layout/pages-selftest.mjs")).toContain("measureLayout");
  });
});

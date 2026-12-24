// Bảo vệ lõi CSS của island (M7, vùng ui-island): token, chuyển động chỉ transform/opacity, giảm chuyển động, forced-colors, vùng bấm.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { motionReduced } from "../../src/renderer/live-motion";

const ROOT = join(__dirname, "..", "..");
const css = readFileSync(join(ROOT, "src/renderer/island.css"), "utf8");
const tokens = readFileSync(join(ROOT, "src/renderer/design/tokens.css"), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const code = strip(css);
/** Phần sau khối định nghĩa (cầu nối token, bảng màu, thang chữ): toàn bộ quy tắc thật của island. */
const body = code.slice(code.indexOf("* { box-sizing"));

describe("island.css: token", () => {
  it("biến cũ --fg --mut --line --run --wait --done --stale nối vào token --ai-*", () => {
    const root = code.match(/:root \{ color-scheme: dark;[^}]*\}/)![0];
    for (const [old, tok] of [["fg", "fg"], ["mut", "fg-muted"], ["line", "line"], ["run", "accent"], ["wait", "warning"], ["done", "success"], ["stale", "stale"]]) {
      expect(root).toContain(`--${old}: var(--ai-${tok});`);
    }
    for (const tok of ["fg", "fg-muted", "line", "accent", "warning", "success", "stale"]) expect(tokens).toContain(`--ai-${tok}:`);
  });

  it("quy tắc thật không viết cứng #hex / rgb() / rgba() (màu lẻ nằm trong bảng --is-*)", () => {
    const hits = [...body.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d/g)].map((m) => m[0]);
    expect(hits).toEqual([]);
  });

  it("mọi var(--is-*) và var(--ai-*) được dùng đều có định nghĩa", () => {
    const defined = new Set([...code.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!).concat([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!)));
    const used = new Set([...code.matchAll(/var\((--(?:is|ai)-[\w-]+)/g)].map((m) => m[1]!));
    expect([...used].filter((v) => !defined.has(v))).toEqual([]);
  });

  it("cỡ chữ đi qua thang --is-fs-* (nhân --ai-text-scale), không px viết cứng", () => {
    const hits = [...body.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1]!.trim()).filter((v) => /^\d+(\.\d+)?px$/.test(v));
    expect(hits).toEqual([]);
    expect(code).toMatch(/:root, \.stage \{[^}]*--is-fs-13: calc\(var\(--ai-fs-body\) \* var\(--ai-text-scale\)\)/);
  });
});

describe("island.css: chuyển động", () => {
  const rules = [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  /** Các transition còn animate thuộc tính ngoài transform/opacity/màu: có lý do trong NOTES/ui-island.md; thêm mới là lỗi. */
  const ALLOWED = [".ring-fg", ".timer-card .ring-fg", ".g-val", ".gtile .g-val"];
  it("transition không animate width/height/box-shadow/top/left/margin/filter (trừ danh sách đã ghi)", () => {
    const bad: string[] = [];
    for (const [, sel, decls] of rules) {
      for (const d of decls!.split(";")) {
        const [p, ...v] = d.split(":");
        if (!/^\s*transition(-property)?\s*$/.test(p ?? "")) continue;
        const val = v.join(":").replace(/var\([^)]*\)/g, "");
        if (/\b(width|height|box-shadow|top|left|right|bottom|margin|filter|all)\b/.test(val)) bad.push(`${sel!.trim().replace(/\s+/g, " ")} :: ${val.trim()}`);
        else if (/stroke-dashoffset|background-position/.test(val) && !ALLOWED.some((a) => sel!.trim().replace(/\s+/g, " ").endsWith(a))) bad.push(`${sel!.trim()} :: ${val.trim()}`);
        else if (/\bwidth\b/.test(val)) bad.push(sel!.trim());
      }
    }
    // A1-09: ba thanh tiến độ (.m-bar i, .seek i, .p-bar i) đã chuyển sang transform scaleX; không còn ngoại lệ width.
    expect(bad).toEqual([]);
  });

  it("@keyframes chỉ animate transform/opacity (ngoại lệ: scroll-fade)", () => {
    const bad: string[] = [];
    for (const k of code.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      if (k[1] === "scroll-fade") continue;
      const props = new Set([...k[2]!.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]!));
      props.delete("transform"); props.delete("opacity");
      if (props.size) bad.push(`${k[1]}: ${[...props].join(",")}`);
    }
    expect(bad).toEqual([]);
  });

  it("nhấn co dùng --ai-press-scale (0.96; 1 khi giảm chuyển động), không scale viết cứng cho :active", () => {
    const hits = [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel, d]) => /:active/.test(sel!) && /transform:\s*scale\(\.\d+\)/.test(d!)).map(([, sel]) => sel!.trim());
    // Ngoại lệ có chủ ý: viên thuốc (.pill:active scale .97) co cả nội dung rộng nên nhẹ hơn.
    expect(hits.filter((h) => h !== "button.pill:active:not(:has(.pm-slot:active))")).toEqual([]);
    expect(tokens).toContain("--ai-press-scale: 0.96");
  });

  it("có nhánh giảm chuyển động theo hệ thống, theo Cài đặt (.stage.rm) và theo html[data-motion=reduced]; fade 120 ms", () => {
    expect(code).toContain(".stage.rm *");
    expect(code).toContain('html[data-motion="reduced"] .stage *');
    expect(code).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*html:not\(\[data-motion="full"\]\) \.stage \{ --ai-press-scale: 1; \}/);
    expect(code).toContain("transition-duration: var(--ai-dur-fast) !important");
    expect(code).toContain("@keyframes ai-fade-in");
  });
});

describe("island.css: truy cập", () => {
  it("vòng focus bàn phím dùng --ai-focus 2 px, không lẫn màu cố định", () => {
    expect(code).toContain("outline: var(--ai-focus-width) solid var(--ai-focus); outline-offset: var(--ai-focus-offset);");
    expect(body).not.toMatch(/outline:\s*2px solid var\(--accent\)/);
  });

  it("vùng bấm >= 44 px (--ai-hit) cho nút của khung island", () => {
    const rule = code.match(/\.dock-btn::after, [^{]*\.ai-ib::after[^{]*\{([^}]*)\}/)![1]!;
    expect(rule).toContain("var(--hit-h, max(100%, var(--ai-hit)))");
    expect(rule).toContain("var(--hit-w, max(100%, var(--ai-hit)))");
    // Nơi khác ghi đè bằng `inset`: còn width/height/transform ở đây thì vùng ghi đè lệch 22 px sang nút bên cạnh (bấm "Mở rộng khung" ra "Cuộc trò chuyện mới").
    expect(rule).not.toMatch(/(^|[;\s])(width|height|left|top|transform)\s*:/);
    for (const cls of [".dock-btn", ".icon-btn", ".orb", ".ctl"]) expect(code).toContain(`${cls}::after`);
  });

  it("có khối forced-colors: viền thật, bỏ nền mờ, thanh tiến độ tô Highlight", () => {
    const fc = code.slice(code.indexOf("@media (forced-colors: active)"));
    expect(fc).toContain("outline: 1px solid CanvasText");
    expect(fc).toContain(".island::before, .island::after");
    expect(fc).toMatch(/\.seek i[^{]*\{ background: Highlight; \}/);
    expect(fc).toContain(".dock-btn.on");
  });

  it("dòng chữ hẹp dùng line-height >= 1.2 (dấu tiếng Việt không bị cắt)", () => {
    expect([...body.matchAll(/line-height:\s*(1\.\d+|1)\s*[;}]/g)].map((m) => Number(m[1])).filter((n) => n < 1.2 && n !== 1)).toEqual([]);
  });
});

describe("motionReduced", () => {
  it("'full' thắng hệ điều hành; 'reduced' và .stage.rm thắng; còn lại theo hệ điều hành", () => {
    expect(motionReduced({ os: true, attr: "full" })).toBe(false);
    expect(motionReduced({ os: false, attr: "reduced" })).toBe(true);
    expect(motionReduced({ os: false, stageReduced: true })).toBe(true);
    expect(motionReduced({ os: true })).toBe(true);
    expect(motionReduced({ os: false, attr: "system" })).toBe(false);
  });
});

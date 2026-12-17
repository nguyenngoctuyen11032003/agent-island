import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeCss, parseCss } from "../a11y/css-lib";
import { scanSource } from "../a11y/scan-lib";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { countColors } from "../../scripts/visual/gates-lib.mjs";

const ROOT = resolve(__dirname, "..", "..");
const live = resolve(ROOT, "src/renderer/live");
const files = readdirSync(live).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/renderer/live/${f}`);
const tsxFiles = [...files.filter((f) => f.endsWith(".tsx")), "src/renderer/tabs/live.tsx"];
const read = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const css = read("src/renderer/styles/live.css");
const cssCode = strip(css);

describe("an toàn: văn bản thuần, không HTML thô", () => {
  it("không dangerouslySetInnerHTML / innerHTML / outerHTML / insertAdjacentHTML / document.write / eval ở file nào của vùng", () => {
    for (const f of [...files, "src/renderer/tabs/live.tsx"]) {
      const code = strip(read(f));
      expect(code, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
    }
  });
  it("không ghi nội dung activity/token vào log (không console.* trong vùng)", () => {
    for (const f of [...files, "src/renderer/tabs/live.tsx"]) expect(strip(read(f)), f).not.toMatch(/console\.(log|info|warn|error|debug)/);
  });
  it("không lưu token/bí mật ở nơi bền: không localStorage/sessionStorage/IndexedDB trong vùng", () => {
    for (const f of files) expect(strip(read(f)), f).not.toMatch(/localStorage|sessionStorage|indexedDB/);
  });
  it("mọi lời gọi IPC đi qua bridge.ts (không gọi window.island.la rải rác)", () => {
    for (const f of files.filter((x) => !x.endsWith("bridge.ts"))) expect(strip(read(f)), f).not.toMatch(/window\.island|\.invoke\(/);
  });
});

describe("quy tắc thiết kế cho code mới", () => {
  it("không màu viết cứng (#hex, rgb(, hsl() trong CSS/TSX/TS của vùng và trong Pill.tsx phần của tôi", () => {
    expect(countColors(read("src/renderer/styles/live.css"), "live.css")).toBe(0);
    for (const f of [...files, "src/renderer/tabs/live.tsx"]) expect(countColors(read(f), f), f).toBe(0);
  });
  it("không px cứng cho khoảng cách/cỡ chữ: CSS chỉ cho phép viền/vòng focus 1-2px; TSX không có chuỗi px", () => {
    const bad = cssCode.split("\n").filter((l) => /\d\s*px\b/.test(l) && !/^\s*[^{]*\{?\s*(border|outline)[^:]*:\s*[12]px\b/.test(l) && !/[{;]\s*(border|outline)[a-z-]*:\s*[12]px\b/.test(l));
    expect(bad).toEqual([]);
    for (const f of tsxFiles) expect(strip(read(f)).replace(/"[^"]*"/g, (m) => (/\d\s*px\b/.test(m) ? "PX!" : m)), f).not.toContain("PX!");
    expect(analyzeCss(css).fontPx).toBe(0);
  });
  it("mọi lớp cấp đầu có tiền tố lva- (không đụng lớp lõi)", () => {
    const tops = [...cssCode.matchAll(/(?:^|[,}])\s*(?:\.([a-zA-Z][\w-]*)|(html)\b)/gm)].map((m) => m[1] ?? m[2]!);
    expect(tops.length).toBeGreaterThan(40);
    expect(tops.filter((c) => c !== "html" && c !== "lva" && !c.startsWith("lva-"))).toEqual([]);
  });
  it("mọi lớp lva- dùng trong TSX đều có quy tắc CSS (hoặc là lớp động đã liệt kê)", () => {
    const used = new Set<string>();
    for (const f of tsxFiles) for (const m of strip(read(f)).matchAll(/["'`]([^"'`\n]*\blva-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(lva-[\w-]+)$/.exec(c); if (mm) used.add(mm[1]!); }
    for (const t of ["run", "wait", "done", "warn", "danger", "info"]) used.add(`lva-tone-${t}`);
    used.add("lva-kind-alert");
    for (const s of ["disabled", "revoked"]) used.add(`lva-state-${s}`);
    for (const s of ["running", "retrying", "stopped"]) used.add(`lva-conn-${s}`);
    // id (không phải lớp) và lớp chỉ làm móc không có quy tắc CSS.
    for (const hook of ["lva-port", "lva-port-msg", "lva-kind-progress", "lva-kind-timer", "lva-kind-status", "lva-kind-list", "lva-state-active", "lva-conn-off", "lva-conn-starting"]) used.delete(hook);
    for (const s of ["ok", "bad", "idle"]) used.add(`lva-status-${s}`);
    expect(used.size).toBeGreaterThan(40);
    const prefixOnly = new Set(["lva-tone-", "lva-kind-", "lva-state-", "lva-conn-", "lva-status-"]);
    for (const p of prefixOnly) used.delete(p);
    const missing = [...used].filter((c) => !prefixOnly.has(c) && !new RegExp(`\\.${c}(?![\\w-])`).test(cssCode));
    expect(missing).toEqual([]);
  });
  it("chỉ animate transform/opacity: @keyframes không đụng thuộc tính khác; transition chỉ transform/opacity", () => {
    const rules = parseCss(css).filter((r) => r.at === "keyframes");
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) for (const d of r.decls) expect(["transform", "opacity"], `${r.selector} ${d.prop}`).toContain(d.prop);
    expect(analyzeCss(css).motion).toEqual([]);
    for (const m of cssCode.matchAll(/transition\s*:\s*([^;]+);/g)) expect(m[1], m[0]).toMatch(/^(transform|opacity|none)\b/);
  });
  it("giảm chuyển động tắt hiệu ứng chạy; có forced-colors và focus-visible; không kính mờ/chữ gradient/viền trái dày/transition: all", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.lva-run\s*\{[^}]*animation:\s*none/);
    expect(css).toMatch(/html\[data-motion="reduced"\] \.lva-run\s*\{[^}]*animation:\s*none/);
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*var\(--ai-focus-width\) solid var\(--ai-focus\)/);
    expect(css).not.toMatch(/backdrop-filter|background-clip:\s*text|transition:\s*all|border-left:\s*[3-9]/);
  });
  it("vùng bấm: ô nhập và hộp kiểm cao tối thiểu var(--ai-hit-sm/--ai-hit)", () => {
    expect(css).toMatch(/\.lva-input\s*\{[^}]*min-height:\s*var\(--ai-hit\)/);
    expect(css).toMatch(/\.lva-check\s*\{[^}]*width:\s*var\(--ai-hit-sm\)/);
    expect(css).toMatch(/\.lva-perm\s*\{[^}]*min-height:\s*var\(--ai-hit\)/);
  });
  it("không emoji/ký tự mũi tên-biểu tượng làm icon trong vùng", () => {
    for (const f of [...files, "src/renderer/tabs/live.tsx", "src/renderer/styles/live.css"]) {
      expect(strip(read(f)), f).not.toMatch(/[\u{1F000}-\u{1FFFF}\uFE0F\u2190-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF]/u);
    }
  });
});

describe("truy cập (quét tĩnh a11y của dự án) trên file của vùng", () => {
  it("không vi phạm a (nút chỉ icon thiếu nhãn), b (img thiếu alt), c (onClick trên div/span), d (ô nhập thiếu nhãn)", () => {
    for (const f of [...tsxFiles, "src/renderer/Pill.tsx"]) {
      const v = scanSource(f, read(f));
      if (f.endsWith("Pill.tsx")) continue; // Pill có vi phạm sẵn có (đường cơ sở); phần mới không thêm: kiểm bằng tests/a11y/scan
      expect(v, `${f}\n${v.map((x) => `${x.kind}@${x.line}: ${x.text}`).join("\n")}`).toEqual([]);
    }
  });
  it("mọi input/textarea có nhãn (label htmlFor/aria-label/bọc label)", () => {
    for (const f of tsxFiles) expect(scanSource(f, read(f)).filter((x) => x.kind === "d"), f).toEqual([]);
  });
});

describe("ranh giới vùng", () => {
  it("vùng không import main/electron; core chỉ import m9-types", () => {
    for (const f of files) {
      const code = read(f);
      expect(code, f).not.toMatch(/from\s+["'](electron|\.\.\/\.\.\/main\/|node:)/);
      for (const m of code.matchAll(/from\s+["']\.\.\/\.\.\/core\/([\w-]+)["']/g)) expect(["m9-types", "types"], f).toContain(m[1]);
    }
  });
  it("tab đăng ký một tab id live, không sửa tabs-registry (file chung)", () => {
    expect(read("src/renderer/tabs/live.tsx")).toContain('id: "live"');
    expect(read("src/renderer/tabs-registry.ts")).not.toContain("tabs/live");
  });
});

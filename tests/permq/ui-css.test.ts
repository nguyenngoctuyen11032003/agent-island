import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WCAG_AA_NORMAL } from "../../src/core/ent-types";
import { contrastRatio } from "../../src/renderer/ent/contrast";
import dict from "../../src/renderer/i18n/permq";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
const css = readFileSync(join(ROOT, "styles", "permq.css"), "utf8");
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const src = (f: string) => readFileSync(join(ROOT, f), "utf8");
const tsx = [src("permq/PermQueue.tsx"), src("permq/PermParts.tsx"), src("Notice.tsx")].join("\n");

const vars = new Map<string, string>();
for (const m of stripCss(css).matchAll(/(--pq-[\w-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) vars.set(m[1]!, m[2]!);

describe("styles/permq.css", () => {
  it("selector cấp đầu luôn bắt đầu bằng lớp .pq- (không đụng lớp lõi)", () => {
    const tops = [...stripCss(css).matchAll(/(?:^|[,}])\s*([.#]?[a-zA-Z][\w-]*)/gm)].map((m) => m[1]!).filter((x) => x.startsWith("."));
    expect(tops.length).toBeGreaterThan(25);
    expect(tops.filter((c) => !c.startsWith(".pq"))).toEqual([]);
  });
  it("mọi lớp pq- dùng trong TSX đều có quy tắc CSS", () => {
    const used = new Set<string>();
    for (const m of tsx.matchAll(/["'`]([^"'`\n]*\bpq-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(pq-[\w-]+)$/.exec(c); if (mm) used.add(mm[1]!); }
    expect(used.size).toBeGreaterThan(30);
    const missing = [...used].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    // pq-dlg-title/desc là id/lớp có quy tắc riêng; id dùng cho aria (pq-dlg-title, pq-dlg-desc) không phải lớp ngoài các lớp trên
    expect(missing).toEqual([]);
  });
  it("tương phản chữ/nền của các khối ≥ 4,5:1 (đọc từ biến --pq-*)", () => {
    const pairs: Array<[string, string]> = [
      ["--pq-danger-fg", "--pq-danger-bg"], ["--pq-warn-fg", "--pq-warn-bg"], ["--pq-info-fg", "--pq-info-bg"], ["--pq-mut", "--pq-surface"],
      ["--pq-fg", "--pq-surface"], ["--pq-mut", "--pq-info-bg"], ["--pq-danger-fg", "--pq-surface"], ["--pq-warn-fg", "--pq-surface"],
    ];
    for (const [fg, bg] of pairs) {
      expect(vars.has(fg) && vars.has(bg), `${fg}/${bg} phải khai báo`).toBe(true);
      expect(contrastRatio(vars.get(fg)!, vars.get(bg)!), `${fg} trên ${bg}`).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
    // chữ trên nền tối cố định #111115 của danh sách xác nhận, và vòng focus thấy được trên nền island tối
    expect(contrastRatio("#d9d9e0", "#111115")).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    expect(contrastRatio(vars.get("--pq-mut")!, "#111115")).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    expect(contrastRatio(vars.get("--pq-focus")!, "#131318")).toBeGreaterThanOrEqual(3);
  });
  it("có focus-visible, giảm chuyển động, không hoạt ảnh lặp / chữ gradient / kính mờ / transition: all", () => {
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*2px solid/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).not.toMatch(/animation:[^;]*infinite/);
    expect(css).not.toMatch(/background-clip:\s*text/);
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css).not.toMatch(/@keyframes/);
  });
  it("nút điều hướng ≥ 28px", () => {
    expect(css).toMatch(/\.pq-navbtn\s*\{[^}]*width:\s*28px[^}]*height:\s*28px/);
  });
});

describe("i18n permq", () => {
  it("vi và en có cùng khóa, không chuỗi rỗng, không nhắc 'người tích hợp'", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const lang of ["vi", "en"] as const) for (const [k, v] of Object.entries(dict[lang])) {
      expect(v.trim().length, `${lang}.${k}`).toBeGreaterThan(0);
      expect(v, `${lang}.${k}`).not.toMatch(/người tích hợp|integration step/i);
    }
  });
  it("biến {…} của bản en khớp bản vi", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
    for (const k of Object.keys(dict.vi) as Array<keyof typeof dict.vi>) expect(vars(dict.en[k]), k).toEqual(vars(dict.vi[k]));
  });
  it("mọi khóa tq dùng trong TSX/model đều tồn tại", () => {
    const used = new Set<string>();
    for (const f of ["permq/PermQueue.tsx", "permq/PermParts.tsx", "Notice.tsx", "permq/model.ts"]) for (const m of src(f).matchAll(/\bt(?:q)?\(\s*"(\w+)"/g)) used.add(m[1]!);
    for (const m of src("permq/model.ts").matchAll(/"((?:cat_|scope|exp)\w+)"/g)) used.add(m[1]!);
    const known = new Set(Object.keys(dict.vi));
    // Notice.tsx cũng gọi t() của lõi (allow, deny…): chỉ kiểm khóa trông như của permq (có trong dict hoặc nằm trong tập đã biết dùng tq)
    const core = new Set(["allow", "deny", "toTerminal", "holdAllow", "plan", "approvePlan", "open", "truncatedCmd", "answer", "dontAnswer", "otherAnswer", "dangerous", "always", "alwaysHint", "idle", "start", "launchPlaceholder"]);
    const unknown = [...used].filter((k) => !known.has(k) && !core.has(k));
    expect(unknown).toEqual([]);
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import ns, { tr, type OnbKey } from "../../src/renderer/onboarding/i18n";
import { varsOf } from "../../src/renderer/i18n/format";

const DIR = "src/renderer/onboarding";
const files = readdirSync(DIR);
const read = (f: string) => readFileSync(join(DIR, f), "utf8");
const tsx = files.filter((f) => f.endsWith(".tsx"));
const css = read("onboarding.css").replace(/\/\*[\s\S]*?\*\//g, "");
const shell = readFileSync("src/renderer/Onboarding.tsx", "utf8");
const ts = files.filter((f) => f.endsWith(".ts") && f !== "i18n.ts");
const sources = [...tsx.map((f) => [f, read(f)] as const), ...ts.map((f) => [f, read(f)] as const), ["Onboarding.tsx", shell] as const];
const placeholders = (s: string) => varsOf(s);

describe("chuỗi vi + en", () => {
  const vi = ns.vi as Record<string, string>;
  const en = ns.en as Record<string, string>;
  it("vi và en có đúng cùng bộ khóa, không rỗng", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    for (const [k, v] of [...Object.entries(vi), ...Object.entries(en)]) expect(v.trim().length, k).toBeGreaterThan(0);
  });
  it("khóa không chứa dấu chấm (quy ước defineNs) và chỗ trống {x} khớp giữa hai ngôn ngữ", () => {
    for (const k of Object.keys(vi)) { expect(k).not.toContain("."); expect(placeholders(en[k]!), k).toEqual(placeholders(vi[k]!)); }
  });
  it("bản vi dùng tiếng Việt có dấu, bản en không lẫn dấu tiếng Việt (trừ tên ngôn ngữ)", () => {
    const diacritic = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;
    for (const [k, v] of Object.entries(vi)) if ((v.match(/[A-Za-zÀ-ỹ]{2,}/g)?.length ?? 0) >= 4 && !["langVi", "langEn", "kTitle", "xTitle"].includes(k)) expect(diacritic.test(v), `vi.${k}`).toBe(true);
    for (const [k, v] of Object.entries(en)) if (!["langVi"].includes(k)) expect(diacritic.test(v), `en.${k}`).toBe(false);
  });
  it("không emoji / ký tự đặc biệt làm icon trong chuỗi", () => {
    const bad = /[\u{1F300}-\u{1FAFF}☀-➿⬀-⯿✓✔✕⚠]/u;
    for (const [k, v] of [...Object.entries(vi), ...Object.entries(en)]) expect(bad.test(v), k).toBe(false);
  });
  it("tr(): thay chỗ trống, thiếu khóa trả chính khóa", () => {
    expect(tr("vi", "announce", { n: 2, total: 5, name: "Bạn làm gì?" })).toBe("Bước 2 trên 5: Bạn làm gì?");
    expect(tr("en", "announce", { n: 2, total: 5, name: "x" })).toBe("Step 2 of 5: x");
    expect(tr("en", "nope" as OnbKey)).toBe("nope");
  });
  it("mọi khóa t(\"…\") dùng trong mã đều tồn tại", () => {
    const used = new Set<string>();
    for (const [, src] of sources) for (const m of src.matchAll(/\bt\(\s*"([A-Za-z0-9]+)"/g)) used.add(m[1]!);
    for (const m of shell.matchAll(/"([a-zA-Z0-9]+)"(?=[,\]])/g)) if (/^(w|r|c|f|t|step)[A-Z]/.test(m[1]!)) used.add(m[1]!);
    expect(used.size).toBeGreaterThan(40);
    for (const k of used) expect(k in ns.vi, k).toBe(true);
  });
  it("mọi khóa trong từ điển đều được dùng ở đâu đó (không chuỗi mồ côi)", () => {
    const all = sources.map(([, s]) => s).join("\n");
    const orphans = Object.keys(ns.vi).filter((k) => !new RegExp(`["'\`]${k}["'\`]`).test(all));
    expect(orphans).toEqual([]);
  });
});

describe("CSS onboarding: token, chuyển động, truy cập", () => {
  it("không viết cứng màu (#hex, rgb/hsl)", () => {
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    expect(css.match(/\b(?:rgba?|hsla?)\(/g) ?? []).toEqual([]);
  });
  it("không viết cứng px cho khoảng cách (chỉ 1px/2px viền-viền-vòng focus)", () => {
    const px = [...css.matchAll(/(?<![\w-])(\d+(?:\.\d+)?)px/g)].map((m) => m[1]!);
    for (const p of px) expect(["1", "2"], `${p}px`).toContain(p);
  });
  it("mọi lớp đều có tiền tố ob- (hoặc is-/ai-… dùng chung)", () => {
    const classes = [...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]!).filter((c) => !/^\d/.test(c));
    for (const c of classes) expect(/^(ob(-|$)|is-)/.test(c), `.${c}`).toBe(true);
  });
  it("chỉ animate transform và opacity", () => {
    for (const m of css.matchAll(/transition\s*:\s*([^;]+);/g)) for (const part of m[1]!.split(",")) expect(/^\s*(transform|opacity|none)\b/.test(part), part).toBe(true);
    for (const m of css.matchAll(/@keyframes[^{]+\{([\s\S]*?\}\s*)\}/g)) {
      const props = [...m[1]!.matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
      for (const p of props) expect(["opacity", "transform"], p).toContain(p);
    }
    expect(css).not.toMatch(/transition\s*:\s*all/);
  });
  it("có giảm chuyển động và forced-colors", () => {
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(css).toMatch(/html\[data-motion="reduced"\]/);
    expect(css).toMatch(/forced-colors:\s*active/);
  });
  it("chữ nhân theo --ai-text-scale (phóng 200%) và vùng bấm tối thiểu --ai-hit", () => {
    expect(css).toMatch(/--ai-text-scale/);
    expect(css).toMatch(/min-height:\s*var\(--ai-hit\)/);
  });
});

describe("mã giao diện: truy cập và quy ước", () => {
  it("khung có aria-live polite, thanh tiến độ có aria-valuenow, tiêu đề nhận focus (tabIndex -1)", () => {
    expect(shell).toMatch(/aria-live="polite"/);
    expect(shell).toMatch(/role="progressbar"/);
    expect(shell).toMatch(/aria-valuenow=/);
    expect(shell).toMatch(/tabIndex=\{-1\}/);
    expect(shell).toMatch(/heading\.current\?\.focus\(\)/);
  });
  it("không emoji/ký tự đặc biệt trong mã .tsx", () => {
    const bad = /[\u{1F300}-\u{1FAFF}☀-➿⬀-⯿]/u;
    for (const [f, src] of sources) expect(bad.test(src), f).toBe(false);
  });
  it("không chuỗi tiếng Việt viết cứng trong JSX (chỉ qua t())", () => {
    const vi = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;
    for (const [f, src] of sources) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.trim().startsWith("//")).map((l) => l.replace(/\/\/.*$/, "")).join("\n");
      expect(vi.test(code), f).toBe(false);
    }
  });
  it("không màu viết cứng và không style inline ngoài transform tiến độ", () => {
    for (const [f, src] of sources) {
      expect(src.match(/#[0-9a-fA-F]{6}\b/g) ?? [], f).toEqual([]);
      for (const m of src.matchAll(/style=\{\{([^}]*)\}\}/g)) expect(m[1]!.trim().startsWith("transform"), `${f}: ${m[1]}`).toBe(true);
    }
  });
  it("nút chỉ có icon (nếu có) dùng IconButton; không <button> không nhãn", () => {
    for (const [f, src] of sources) for (const m of src.matchAll(/<button\b[^>]*>\s*<Icon\b[^>]*\/>\s*<\/button>/g)) expect.fail(`${f}: nút chỉ icon không nhãn: ${m[0]}`);
  });
  it("lớp CSS dùng trong mã đều có định nghĩa trong onboarding.css hoặc là lớp dùng chung ai-*", () => {
    const defined = new Set([...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]!));
    for (const [f, src] of sources) for (const m of src.matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\})/g)) {
      const raw = (m[1] ?? m[2] ?? "").replace(/\$\{[^}]*\}/g, " ");
      for (const c of raw.split(/\s+/).filter(Boolean)) if (/^ob-/.test(c)) expect(defined.has(c), `${f}: .${c}`).toBe(true);
    }
  });
});

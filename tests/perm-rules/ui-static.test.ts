import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { PERM_CHANNELS } from "../../src/core/agent-types";
import dict from "../../src/renderer/i18n/perm";
import { PermSettings } from "../../src/renderer/perm/PermSettings";
import { fakeApi, html } from "./ui-helpers";
import { declOf, ratio } from "../agents/css-tokens";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const css = read("styles", "perm.css");
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const PERM_DIR = join(ROOT, "perm");
const SRC = readdirSync(PERM_DIR).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(join(PERM_DIR, f), "utf8")] as const);

// ---------------------------------------------------------------- i18n

describe("i18n perm", () => {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  it("vi và en cùng bộ khóa, không rỗng, khóa không có dấu chấm", () => {
    const vi_ = Object.keys(dict.vi).sort(), en = Object.keys(dict.en).sort();
    expect(en.filter((k) => !vi_.includes(k)), "thừa ở en").toEqual([]);
    expect(vi_.filter((k) => !en.includes(k)), "thiếu ở en").toEqual([]);
    expect(vi_.length).toBeGreaterThan(100);
    for (const lang of ["vi", "en"] as const) for (const [k, s] of Object.entries(dict[lang])) { expect(s, `${lang}.${k}`).not.toBe(""); expect(k.includes(".")).toBe(false); }
  });
  it("biến {n}, {cmd}… giống nhau ở hai ngôn ngữ", () => {
    for (const k of Object.keys(dict.vi)) expect(vars((dict.en as Record<string, string>)[k]!), k).toBe(vars((dict.vi as Record<string, string>)[k]!));
  });
  it("tiếng Việt có dấu; tiếng Anh không lẫn dấu tiếng Việt", () => {
    expect(dict.vi.rulesTitle).toMatch(/[ắặẳẵàáâãèéêìíòóôõùúăđĩũơư]/i);
    for (const [k, s] of Object.entries(dict.en)) expect(s, k).not.toMatch(/[ắặẳẵàáâãèéêìíòóôõùúăđĩũơư]/i);
  });
  it("mọi khóa tp('…') trong mã nguồn đều có trong từ điển", () => {
    const used = new Set<string>();
    for (const [, src] of SRC) for (const m of src.matchAll(/\bt\(\s*"(\w+)"/g)) used.add(m[1]!);
    for (const k of ["rAllow", "rDeny", "dMassDelete"]) used.add(k);
    expect(used.size).toBeGreaterThan(60);
    expect([...used].filter((k) => !(k in dict.vi))).toEqual([]);
  });
  it("không nhắc 'người tích hợp' trong chuỗi giao diện", () => {
    for (const lang of ["vi", "en"] as const) for (const s of Object.values(dict[lang])) expect(s.toLowerCase()).not.toMatch(/người tích hợp|integrator/);
  });
  it("không chuỗi tiếng Việt cứng trong TSX (chữ có dấu chỉ nằm trong bình luận)", () => {
    for (const [f, src] of SRC.filter(([n]) => n.endsWith(".tsx"))) {
      const noComments = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(noComments, f).not.toMatch(/[ắặẳẵàáâãèéêìíòóôõùúăđĩũơư]/i);
    }
  });
  it("mọi kênh PERM_CHANNELS mà UI gọi đều tồn tại trong hợp đồng", () => {
    const api = read("perm", "api.ts");
    const names = [...api.matchAll(/call\("(\w+)"/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThanOrEqual(8);
    const all = Object.values(PERM_CHANNELS) as string[];
    for (const n of names) expect(all.some((c) => c === n || c === `perm:${n}` || c.endsWith(`:${n}`)), n).toBe(true);
  });
});

// ---------------------------------------------------------------- CSS

// M7: CSS dùng var(--ai-*); đọc giá trị token (tối + sáng) qua tests/agents/css-tokens.ts rồi kiểm tương phản bằng số.
const colorOf = (sel: string): string => { const v = declOf(css, sel, "color"); if (!v) throw new Error(`không thấy color của ${sel}`); return v; };
const bgOf = (sel: string): string => { const v = declOf(css, sel, "background"); if (!v) throw new Error(`không thấy background của ${sel}`); return v; };

describe("styles/perm.css", () => {
  it("mọi lớp perm-… dùng trong TSX đều có quy tắc CSS", () => {
    const used = new Set<string>();
    for (const [, src] of SRC) for (const m of src.matchAll(/["'`]([^"'`\n]*\bperm-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(perm-[\w-]+)$/.exec(c); if (mm) used.add(mm[1]!); }
    for (const t of ["ok", "bad", "auto", "neutral"]) used.add(`perm-res-${t}`); // perm-res-${tone}
    expect(used.size).toBeGreaterThan(30);
    const missing = [...used].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    // id (perm-add-err, perm-safe-h) không phải lớp CSS
    expect(missing.filter((c) => !/^perm-(add-err|safe-h)$/.test(c))).toEqual([]);
  });
  it("selector cấp đầu luôn bắt đầu bằng lớp perm- (không đụng lớp lõi)", () => {
    const tops = [...stripCss(css).matchAll(/(?:^|[,}])\s*([.#]?[a-zA-Z][\w-]*)/gm)].map((m) => m[1]!).filter((x) => x.startsWith("."));
    expect(tops.length).toBeGreaterThan(40);
    expect(tops.filter((c) => !c.startsWith(".perm-"))).toEqual([]);
  });
  it("tuân thủ quy tắc thiết kế: không hoạt ảnh lặp, không transition: all, không kính mờ", () => {
    expect(css).not.toMatch(/animation:[^;]*infinite/);
    expect(css).not.toMatch(/@keyframes/);
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/background-clip:\s*text/);
  });
  it("có focus ring thấy được, giảm chuyển động, tương phản cao, nút tối thiểu 28px", () => {
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*(?:2px|var\(--ai-focus-width\)) solid/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/\.perm-btn \{[^}]*min-height:\s*var\(--ai-sp-8\)/); // 32 px nhìn thấy; vùng bấm 44 px bằng ::after
    expect(css).toMatch(/\.perm-btn::after/);
    expect(css).toMatch(/html\[data-motion="reduced"\]/);
    expect(css).toMatch(/\.perm-select, \.perm-input \{[^}]*min-height:\s*var\(--ai-sp-8\)/);
  });
  it("chống tràn ở cửa sổ hẹp: chữ dài xuống dòng, bảng cuộn trong khung", () => {
    expect(css).toMatch(/overflow-wrap:\s*anywhere/);
    expect(css).toMatch(/\.perm-table-wrap \{[^}]*overflow:\s*auto/);
  });
  it("không còn màu viết cứng (#hex / rgb()) trong CSS của vùng", () => {
    expect(stripCss(css)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
  for (const scheme of ["dark", "light"] as const) {
    it(`tương phản chữ/nền ≥ 4,5:1 cho mọi cặp màu chính (${scheme})`, () => {
      const BG = "var(--ai-bg)", CARD = "var(--ai-surface-1)", CARD2 = "var(--ai-surface-2)";
      const pairs: Array<[string, string, string]> = [
        [colorOf(".perm-note"), BG, "chữ phụ/nền cài đặt"],
        [colorOf(".perm-note"), CARD, "chữ phụ/nền thẻ"],
        [colorOf(".perm-note"), CARD2, "chữ phụ/nền thẻ 2"],
        [colorOf(".perm-err"), BG, "lỗi/nền"],
        [colorOf(".perm-err"), CARD, "lỗi/thẻ"],
        [colorOf(".perm-ok"), BG, "thành công/nền"],
        [colorOf(".perm-empty"), bgOf(".perm-empty"), "trống"],
        [colorOf(".perm-tag"), bgOf(".perm-tag"), "thẻ"],
        [colorOf(".perm-tag-warn"), bgOf(".perm-tag-warn"), "thẻ cảnh báo"],
        [colorOf(".perm-banner-t"), bgOf(".perm-banner"), "banner tiêu đề"],
        [colorOf(".perm-banner-d"), bgOf(".perm-banner"), "banner mô tả"],
        [colorOf(".perm-btn"), bgOf(".perm-btn"), "nút"],
        [colorOf(".perm-btn-danger"), bgOf(".perm-btn"), "nút nguy hiểm"],
        [colorOf(".perm-chip"), bgOf(".perm-chip"), "chip"],
        [colorOf(".perm-chip-x"), bgOf(".perm-chip"), "dấu x trên chip"],
        [colorOf(".perm-res"), bgOf(".perm-res"), "kết quả mặc định"],
        [colorOf(".perm-res-ok"), bgOf(".perm-res-ok"), "kết quả cho phép"],
        [colorOf(".perm-res-bad"), bgOf(".perm-res-bad"), "kết quả từ chối"],
        [colorOf(".perm-res-auto"), bgOf(".perm-res-auto"), "kết quả tự duyệt"],
        [colorOf(".perm-meta"), bgOf(".perm-rule"), "meta quy tắc"],
        [colorOf(".perm-count"), BG, "đếm"],
        [colorOf(".perm-sel"), BG, "nhãn chọn"],
        [colorOf(".perm-select"), bgOf(".perm-select"), "ô chọn"],
        [colorOf(".perm-table th"), bgOf(".perm-table th"), "tiêu đề cột"],
        [colorOf(".perm-td-time"), BG, "giờ"],
      ];
      for (const [fg, bg, name] of pairs) expect(ratio(fg, bg, scheme), `${name} ${fg} trên ${bg}`).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("có ba trạng thái dùng thành phần design/ (Skeleton/ErrorState/EmptyState) và không dùng spinner", () => {
    const rules = readFileSync(join(PERM_DIR, "RulesView.tsx"), "utf8"), log = readFileSync(join(PERM_DIR, "LogView.tsx"), "utf8");
    for (const f of [rules, log]) for (const c of ["Skeleton", "ErrorState", "EmptyState"]) expect(f).toContain(c);
    expect(rules + log).not.toMatch(/spinner/i);
  });
});

// ---------------------------------------------------------------- PermSettings

describe("PermSettings", () => {
  const base = { saveFailMessage: "lỗi lưu", setMsg: vi.fn(), api: fakeApi() };
  it("render đủ hai phần (quy tắc, an toàn, nhật ký) ở cả hai ngôn ngữ, công tắc an toàn mặc định tắt", () => {
    for (const lang of ["vi", "en"] as const) {
      const s = html(createElement(PermSettings, { ...base, lang, settings: {}, setFeature: vi.fn(async () => {}) }), lang);
      expect(s).toContain(lang === "vi" ? "Quy tắc" : "rules");
      expect(s).toContain(lang === "vi" ? "Lệnh an toàn tự duyệt" : "Safe commands auto-approve");
      expect(s).toContain(lang === "vi" ? "Nhật ký quyết định" : "Decision log");
      expect(s).toContain('aria-checked="false"'); // safeList.enabled mặc định false
    }
  });
  it("đọc cài đặt đã lưu (bật + danh sách riêng)", () => {
    const s = html(createElement(PermSettings, { ...base, lang: "vi", settings: { features: { agents: { safeList: { enabled: true, commands: ["pwd"] }, decisionLog: { enabled: false, keepDays: 7 } } } }, setFeature: vi.fn(async () => {}) }));
    expect(s).toContain("<code>pwd</code>");
    expect(s).toContain('aria-checked="true"');
  });
});

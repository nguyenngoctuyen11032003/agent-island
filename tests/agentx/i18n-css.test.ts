import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import dict from "../../src/renderer/i18n/agentx";
import { teMaybe } from "../../src/renderer/agents/i18n";
import { cssVars, declOf, ratio } from "../agents/css-tokens";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(n)) out.push(p); }
  return out;
}
const MINE = [...walk(join(ROOT, "agents")), join(ROOT, "AgentsTab.tsx"), join(ROOT, "Timeline.tsx"), join(ROOT, "UsageRings.tsx")];
const SRC = MINE.map((f) => readFileSync(f, "utf8")).join("\n");
const css = readFileSync(join(ROOT, "styles", "agentx.css"), "utf8");
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("i18n agentx", () => {
  it("vi và en có đúng cùng bộ khóa, không rỗng, khóa không chứa dấu chấm", () => {
    const vi = Object.keys(dict.vi).sort(), en = Object.keys(dict.en).sort();
    expect(en).toEqual(vi);
    for (const lang of ["vi", "en"] as const) for (const [k, s] of Object.entries(dict[lang])) { expect(s, `${lang}.${k}`).not.toBe(""); expect(k.includes(".")).toBe(false); }
  });
  it("biến {n}, {pct}… giống nhau ở hai ngôn ngữ", () => {
    for (const k of Object.keys(dict.vi)) expect(vars((dict.en as Record<string, string>)[k]!), k).toBe(vars((dict.vi as Record<string, string>)[k]!));
  });
  it("bản tiếng Việt có dấu ở các chuỗi chính", () => {
    for (const k of ["insRegion", "insCtx", "sumNeeds", "focus_closed", "renameHint"] as const) expect(dict.vi[k]).toMatch(/[ạảãàáâấầẩẫậăắằẳẵặđêếềểễệôốồổỗộơớờởỡợưứừửữự]/i);
  });
  it("mọi khóa te(\"…\") / khóa dựng sẵn trong mã nguồn đều tồn tại", () => {
    const refs = new Set<string>();
    for (const m of SRC.matchAll(/\bte\(\s*"(\w+)"/g)) refs.add(m[1]!);
    for (const m of SRC.matchAll(/\bte\(\s*(?:row\.pinned|p\.groupBy)[^"]*"(\w+)"\s*:\s*"(\w+)"/g)) { refs.add(m[1]!); refs.add(m[2]!); }
    for (const m of SRC.matchAll(/te\([^)]*\?\s*"(\w+)"\s*:\s*"(\w+)"/g)) { refs.add(m[1]!); refs.add(m[2]!); }
    for (const k of ["insSrcStatusline", "insSrcTranscript", "insSrcHook", "usageSrcStatusline", "usageSrcTranscript", "pinAria", "unpinAria", "pin", "unpin"]) refs.add(k);
    expect(refs.size).toBeGreaterThan(30);
    for (const k of refs) expect(teMaybe("vi", k), k).not.toBeNull();
    for (const c of ["closed", "notfound", "remote", "blocked", "unsupported", "error", "ambiguous"]) expect(teMaybe("en", `focus_${c}`)).not.toBeNull();
  });
  it("không chuỗi nào nói tính năng đang chờ người tích hợp", () => {
    for (const lang of ["vi", "en"] as const) for (const s of Object.values(dict[lang])) expect(s).not.toMatch(/người tích hợp|integration step/i);
  });
});

describe("styles/agentx.css", () => {
  it("mọi lớp ax-… dùng trong TSX đều có quy tắc CSS", () => {
    const used = new Set<string>();
    for (const m of SRC.matchAll(/["'`]([^"'`\n]*\bax-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(ax-[\w-]+)$/.exec(c); if (mm) used.add(mm[1]!); }
    expect(used.size).toBeGreaterThan(25);
    const missing = [...used].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    // lớp dựng theo mẫu (ax-agent-<id>) và móc không có kiểu riêng
    expect(missing.filter((c) => !/^ax-agent-/.test(c))).toEqual([]);
  });
  it("selector cấp đầu luôn bắt đầu bằng lớp ax- (không đụng lớp lõi)", () => {
    const tops = [...stripCss(css).matchAll(/(?:^|[,}])\s*([.#]?[a-zA-Z@][\w-]*)/gm)].map((m) => m[1]!).filter((x) => x.startsWith("."));
    expect(tops.length).toBeGreaterThan(40);
    expect(tops.filter((c) => !c.startsWith(".ax-"))).toEqual([]);
  });
  it("tuân thủ quy tắc thiết kế: không chữ gradient, không kính mờ, không viền trái dày, không hoạt ảnh lặp, không transition: all", () => {
    expect(css).not.toMatch(/background-clip:\s*text/);
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/border-left:\s*[3-9]px/);
    expect(css).not.toMatch(/animation:[^;]*infinite/);
    expect(css).not.toMatch(/@keyframes/);
    expect(css).not.toMatch(/transition:\s*all/);
  });
  it("có vòng focus thấy được, giảm chuyển động, tương phản cao, nút tối thiểu 28px", () => {
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*(?:2px|var\(--ai-focus-width\)) solid/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/\.ax-toggle \{[^}]*min-height:\s*var\(--ai-sp-8\)/);
    expect(css).toMatch(/\.ax-ins-x \{[^}]*min-height:\s*var\(--ai-sp-8\)/);
  });
});

// ---- tương phản WCAG (M7): CSS dùng var(--ai-*); đọc giá trị token qua tests/agents/css-tokens.ts. Nền island là đen (--ai-bg); lớp phủ trong suốt được trộn lên nền. ----
describe("tương phản chữ ≥ 4,5:1 (token --ai-*)", () => {
  const BG = "var(--ai-bg)";
  const pairs: Array<[string, string, string]> = [
    ["cảnh báo (chữ)", ".ax-ins-main", ".ax-ins-item"],
    ["cảnh báo nghiêm trọng (chữ)", ".ax-ins-item.crit .ax-ins-main", ".ax-ins-item.crit"],
    ["cảnh báo: dòng phụ", ".ax-ins-sess", ".ax-ins-item"],
    ["cảnh báo: nguồn dữ liệu", ".ax-ins-src", ".ax-ins-item"],
    ["nút bỏ qua", ".ax-ins-x", ".ax-ins-x"],
    ["tóm tắt: hoàn tất", ".ax-sum-badge", ".ax-sum-badge"],
    ["tóm tắt: lỗi", ".ax-sum.error .ax-sum-badge", ".ax-sum.error .ax-sum-badge"],
    ["tóm tắt: cần bạn", ".ax-sum.needs-you .ax-sum-badge", ".ax-sum.needs-you .ax-sum-badge"],
    ["tóm tắt: không rõ", ".ax-sum.unknown .ax-sum-badge", ".ax-sum.unknown .ax-sum-badge"],
    ["chip", ".ax-chip", ".ax-chip"],
    ["chip môi trường", ".ax-env", ".ax-env"],
    ["chip ghim", ".ax-pin-tag", ".ax-pin-tag"],
    ["nút lọc", ".ax-toggle", ".ax-toggle"],
    ["nút lọc đang bật", ".ax-toggle.on", ".ax-toggle.on"],
    ["đếm 'cần tôi'", ".ax-badge", ".ax-badge"],
    ["ô chọn / ô đổi tên", ".ax-rename", ".ax-rename"],
  ];
  const vars = cssVars(css);
  const raw = (sel: string, prop: string): string => { const v = declOf(css, sel, prop); if (!v) throw new Error(`không thấy ${prop} của ${sel}`); return v; };
  for (const [name, fgSel, bgSel] of pairs) {
    it(name, () => {
      const fg = raw(fgSel, "color"), bg = declOf(css, bgSel, "background") ?? BG;
      expect(ratio(fg, bg, "dark", vars), `${fgSel} ${fg} trên ${bg}`).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("chữ phụ / tiêu đề nhóm / ghi chú ẩn phiên trên nền island", () => {
    for (const sel of [".ax-group-h", ".ax-hidden-note", ".ax-sum-line", ".ax-tl-sum-h"]) expect(ratio(raw(sel, "color"), BG, "dark", vars), sel).toBeGreaterThanOrEqual(4.5);
  });
  it("không còn màu viết cứng (#hex / rgb()) trong CSS của vùng; có nhánh giảm chuyển động của cài đặt", () => {
    expect(stripCss(css)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(css).toMatch(/html\[data-motion="reduced"\]/);
  });
});

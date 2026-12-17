import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import dict from "../../src/renderer/i18n/agentx";
import { teMaybe } from "../../src/renderer/agents/i18n";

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
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*2px solid/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/\.ax-toggle \{[^}]*min-height:\s*28px/);
    expect(css).toMatch(/\.ax-ins-x \{[^}]*min-height:\s*28px/);
  });
});

// ---- tương phản WCAG: cặp màu chữ/nền ghi trong CSS, nền island là đen (#000) trộn lớp phủ trong suốt ----
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: number[]) => 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const over = (fg: number[], a: number, bg: number[]) => fg.map((c, i) => Math.round(c * a + bg[i]! * (1 - a)));
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const BLACK = [0, 0, 0];

describe("tương phản chữ ≥ 4,5:1", () => {
  const pairs: Array<[string, string, number[]]> = [
    ["cảnh báo (chữ)", "#ffd29a", over([255, 176, 32], 0.12, BLACK)],
    ["cảnh báo nghiêm trọng (chữ)", "#ffb3b3", over([255, 90, 90], 0.14, BLACK)],
    ["cảnh báo: dòng phụ", "#d6d6df", over([255, 176, 32], 0.12, BLACK)],
    ["cảnh báo: nguồn dữ liệu", "#b8b8c4", over([255, 176, 32], 0.12, BLACK)],
    ["cảnh báo nghiêm trọng: nguồn dữ liệu", "#b8b8c4", over([255, 90, 90], 0.14, BLACK)],
    ["nút bỏ qua", "#f2f2f5", over([255, 255, 255], 0.1, over([255, 176, 32], 0.12, BLACK))],
    ["tóm tắt: hoàn tất", "#8ff0b8", over([61, 220, 132], 0.16, BLACK)],
    ["tóm tắt: lỗi", "#ffb3b3", over([255, 90, 90], 0.18, BLACK)],
    ["tóm tắt: cần bạn", "#ffd29a", over([255, 176, 32], 0.18, BLACK)],
    ["tóm tắt: không rõ", "#d6d6df", over([255, 255, 255], 0.1, BLACK)],
    ["tóm tắt: dòng kết quả", "#b8b8c4", BLACK],
    ["chip", "#c9c9d4", over([255, 255, 255], 0.09, BLACK)],
    ["chip môi trường", "#b9e2ff", over([120, 200, 255], 0.16, BLACK)],
    ["chip ghim", "#b5d9ff", over([74, 163, 255], 0.2, BLACK)],
    ["nút lọc", "#d8d8e0", over([255, 255, 255], 0.09, BLACK)],
    ["nút lọc đang bật", "#04111f", hex("#4aa3ff")],
    ["đếm 'cần tôi'", "#1a1100", hex("#ffb020")],
    ["tiêu đề nhóm", "#b8b8c4", BLACK],
    ["ô chọn / ô đổi tên", "#f2f2f5", hex("#14141a")],
    ["ghi chú ẩn phiên", "#9a9aa4", BLACK],
  ];
  for (const [name, fg, bg] of pairs) {
    it(name, () => {
      expect(css.toLowerCase()).toContain(fg.toLowerCase()); // màu có thật trong CSS (không kiểm số giả)
      expect(ratio(hex(fg), bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

// Kiểm tĩnh mã nguồn vùng ui-pair-ui: luật CSS M7 (token, tiền tố, chỉ animate transform/opacity), nút icon có nhãn, không emoji, không mạng/telemetry.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(__dirname, "../../src/renderer/phone");
const files = readdirSync(DIR).map((f) => ({ f, text: readFileSync(join(DIR, f), "utf8") }));
const src = files.filter((x) => /\.tsx?$/.test(x.f));
const css = readFileSync(join(DIR, "phone.css"), "utf8");
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("CSS phone.css", () => {
  const c = stripComments(css);
  it("không màu viết cứng (#hex, rgb(), hsl()), không tên màu cơ bản", () => {
    expect(c).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(c).not.toMatch(/\b(rgba?|hsla?)\(/);
    expect(c).not.toMatch(/:\s*(white|black|red|green|blue|gray|grey)\b/i);
  });
  it("mọi lớp có tiền tố phs- (trừ .srow của trang Cài đặt trong một quy tắc ghi đè)", () => {
    const classes = [...c.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]!).filter((n) => !/^\d/.test(n));
    const bad = [...new Set(classes.filter((n) => !n.startsWith("phs-") && n !== "srow"))];
    expect(bad).toEqual([]);
  });
  it("khoảng cách/cỡ chữ dùng token: không px ngoài 0 và 1px (viền)", () => {
    const px = [...c.matchAll(/(-?[\d.]+)px/g)].map((m) => m[1]);
    expect(px.filter((n) => n !== "1" && n !== "0")).toEqual([]);
  });
  it("chỉ animate transform/opacity", () => {
    for (const m of c.matchAll(/transition\s*:\s*([^;]+);/g)) expect(m[1]).toMatch(/^(none|transform|opacity)\b/);
    expect(c).not.toMatch(/transition\s*:\s*all/);
    expect(c).not.toMatch(/animation\s*:/);
  });
  it("có forced-colors, giảm chuyển động, vùng bấm theo --ai-hit, phóng chữ qua --ai-text-scale", () => {
    expect(c).toMatch(/@media \(forced-colors: active\)/);
    expect(c).toMatch(/prefers-reduced-motion: reduce/);
    expect(c).toContain("min-height: var(--ai-hit)");
    expect(c).toContain("--ai-text-scale");
    expect(c).toContain("flex-wrap: wrap");
    expect(c).toContain("overflow-wrap: anywhere");
  });
  it("mọi var(--ai-*) dùng đều tồn tại trong tokens.css", () => {
    const tokens = readFileSync(join(__dirname, "../../src/renderer/design/tokens.css"), "utf8");
    const defined = new Set([...tokens.matchAll(/(--ai-[\w-]+)\s*:/g)].map((m) => m[1]));
    const used = [...new Set([...c.matchAll(/var\((--ai-[\w-]+)/g)].map((m) => m[1]!))];
    expect(used.filter((v) => !defined.has(v))).toEqual([]);
  });
});

describe("TSX/TS", () => {
  it("mọi IconButton có label (aria-label + tooltip)", () => {
    for (const { f, text } of src) for (const m of text.matchAll(/<IconButton\b[^>]*?\/?>/gs)) expect(m[0], `${f}: ${m[0].slice(0, 60)}`).toMatch(/\blabel=/);
  });
  it("không emoji/ký tự đặc biệt làm icon trong mã và chuỗi", () => {
    for (const { f, text } of files) expect(text, f).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}\u{FE0F}]/u);
  });
  it("không dangerouslySetInnerHTML, không console, không fetch/XMLHttpRequest/WebSocket (không mạng ngoài, không telemetry)", () => {
    for (const { f, text } of src) {
      expect(stripComments(text).replace(/^\s*\/\/.*$/gm, ""), f).not.toMatch(/dangerouslySetInnerHTML|console\.|\bfetch\(|XMLHttpRequest|new WebSocket|navigator\.sendBeacon/);
    }
  });
  it("giao diện không có lựa chọn 'tất cả giao diện' (0.0.0.0) và không ghi mã ghép vào localStorage", () => {
    for (const { f, text } of src.filter((x) => x.f !== "model.ts")) expect(text, f).not.toMatch(/0\.0\.0\.0/);
    for (const { f, text } of src) expect(text, f).not.toMatch(/localStorage|sessionStorage/);
  });
  it("chỉ client.ts chạm window.island", () => {
    for (const { f, text } of src.filter((x) => x.f !== "client.ts")) expect(text, f).not.toMatch(/window\.island|globalThis\)?\.?window/);
  });
  it("component không viết cứng màu", () => {
    for (const { f, text } of src.filter((x) => x.f.endsWith(".tsx"))) expect(stripComments(text), f).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
  it("chuỗi hiển thị đi qua i18n: không có câu tiếng Việt viết cứng trong tsx", () => {
    for (const { f, text } of src.filter((x) => x.f.endsWith(".tsx"))) expect(text, f).not.toMatch(/>\s*[A-ZĐ][^<>{}]*[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ][^<>{}]*</i);
  });
});

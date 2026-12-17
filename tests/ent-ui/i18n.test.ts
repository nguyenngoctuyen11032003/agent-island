import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import dict from "../../src/renderer/i18n/ent";
import { makeTe, teMaybe } from "../../src/renderer/ent/i18n";
import { COUNTDOWN_KEYS_FOR_TEST } from "./keys";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(n)) out.push(p); }
  return out;
}
const TOOLS_TAB = join(ROOT, "ToolsTab.tsx");
const MINE = [...walk(join(ROOT, "ent")), join(ROOT, "MediaTab.tsx"), TOOLS_TAB, join(ROOT, "settings-tabs", "ent.tsx")];
const MEDIA_TAB = join(ROOT, "MediaTab.tsx");
const SRC = MINE.map((f) => readFileSync(f, "utf8")).join("\n");
// MediaTab.tsx và ToolsTab.tsx dùng t = chuỗi lõi (useT) và te = chuỗi "ent": chỉ te(...) của chúng là khóa ent.
const SRC_ENT_T = MINE.filter((f) => f !== MEDIA_TAB && f !== TOOLS_TAB).map((f) => readFileSync(f, "utf8")).join("\n");
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("i18n ent", () => {
  it("vi và en có đúng cùng bộ khóa, không rỗng, khóa không chứa dấu chấm", () => {
    const vi = Object.keys(dict.vi).sort(), en = Object.keys(dict.en).sort();
    expect(en.filter((k) => !vi.includes(k)), "thừa ở en").toEqual([]);
    expect(vi.filter((k) => !en.includes(k)), "thiếu ở en").toEqual([]);
    for (const lang of ["vi", "en"] as const) for (const [k, s] of Object.entries(dict[lang])) { expect(s, `${lang}.${k}`).not.toBe(""); expect(k.includes("."), k).toBe(false); }
  });
  it("biến {n}, {name}… giống nhau ở hai ngôn ngữ", () => {
    for (const k of Object.keys(dict.vi)) expect(vars((dict.en as Record<string, string>)[k]!), k).toBe(vars((dict.vi as Record<string, string>)[k]!));
  });
  it("bản tiếng Việt có dấu ở các chuỗi chính", () => {
    for (const k of ["page", "offsetEarlier", "mixerWhyNotWindows", "hudNoFps", "rvFlip", "s_gameNote1"] as const) expect(dict.vi[k]).toMatch(/[ạảãàáâấầẩẫậăắằẳẵặđêếềểễệôốồổỗộơớờởỡợưứừửữự]/i);
  });
  it("mọi khóa mã nguồn tham chiếu trực tiếp đều tồn tại (t(\"…\"))", () => {
    const refs = new Set<string>();
    for (const m of SRC_ENT_T.matchAll(/\bt\(\s*"(\w+)"/g)) refs.add(m[1]!);
    for (const m of SRC.matchAll(/\bte\(\s*"(\w+)"/g)) refs.add(m[1]!);
    for (const m of SRC_ENT_T.matchAll(/\bt\(\s*`([\w${}.]+)`/g)) { if (!m[1]!.includes("$")) refs.add(m[1]!); }
    expect(refs.size).toBeGreaterThan(80);
    for (const k of refs) expect(teMaybe("vi", k), k).not.toBeNull();
  });
  it("không có khóa mồ côi: mỗi khóa được dùng (trực tiếp, theo tiền tố động hoặc ở bảng khóa)", () => {
    const dynamic = ["break_", "breakBody_", "src_", "cd_", "hud_", "gr_"];
    const unused = Object.keys(dict.vi).filter((k) => !SRC.includes(`"${k}"`) && !SRC.includes(`"ent.${k}"`) && !dynamic.some((p) => k.startsWith(p) && (SRC.includes(`\`${p}`) || SRC.includes(`"${p}`))));
    expect(unused).toEqual([]);
  });
  it("khóa động có đủ cho cả hai ngôn ngữ", () => {
    for (const lang of ["vi", "en"] as const) for (const k of COUNTDOWN_KEYS_FOR_TEST) expect(teMaybe(lang, k), `${lang}.${k}`).not.toBeNull();
  });
  it("makeTe: chèn biến, thiếu biến giữ chỗ, khóa lạ trả chính khóa", () => {
    const t = makeTe("vi");
    expect(t("cd_left_dh", { d: 2, h: 3 })).toBe("Còn 2 ngày 3 giờ");
    expect(t("cd_left_dh")).toBe("Còn {d} ngày {h} giờ");
    expect(makeTe("en")("edgePending", { n: 1 })).toBe("1 waiting");
    expect(t("nope" as never)).toBe("nope");
  });
  it("tên trang Cài đặt", () => { expect(dict.vi.page).toBe("Giải trí"); expect(dict.en.page).toBe("Entertainment"); });
});

describe("không có chuỗi cứng trong giao diện (mọi chữ qua t())", () => {
  // Văn bản JSX thuần chữ cái (không nằm trong {…}) và thuộc tính hiển thị viết thẳng.
  const jsxText = /(?<![=\-])>\s*([^<>{}=;()\s][^<>{}=;()]*\p{L}{2,}[^<>{}=;()]*)\s*<\//gu;
  const attr = /\b(?:aria-label|title|placeholder|alt|aria-valuetext)="([^"{}]*\p{L}{2,}[^"{}]*)"/gu;
  it("bộ dò chữ cứng bắt được lỗi thật và bỏ qua mã", () => {
    const find = (src: string) => [...src.matchAll(jsxText)].map((m) => m[1]);
    expect(find("<b>Xin chào</b>")).toEqual(["Xin chào"]);
    expect([...'<button aria-label="Đóng lại">x</button>'.matchAll(attr)]).toHaveLength(1);
    expect(find("const f = (a: Array<number>) => a.map((x) => x)")).toEqual([]);
    expect(find("<b>{t(\"a\")}</b><i>{n}%</i><span>+</span>")).toEqual([]);
  });
  it("TSX của vùng M5-ui không có chữ viết thẳng", () => {
    const hits: string[] = [];
    for (const f of MINE.filter((x) => x.endsWith(".tsx"))) {
      const src = readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
      for (const m of src.matchAll(jsxText)) if (!/^[\d\s.,:;%+\-\u2212/]+$/.test(m[1]!)) hits.push(`${f.split(/[\\/]/).slice(-2).join("/")}: ${m[1]!.trim()}`);
      for (const m of src.matchAll(attr)) hits.push(`${f.split(/[\\/]/).slice(-2).join("/")}: attr ${m[1]}`);
    }
    expect(hits).toEqual([]);
  });
});

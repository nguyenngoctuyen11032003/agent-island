import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import dict from "../../src/renderer/i18n/profiles";
import { makeTp, tpMaybe } from "../../src/renderer/profiles/i18n";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(n)) out.push(p); }
  return out;
}
const MINE = [...walk(join(ROOT, "profiles")), join(ROOT, "settings-tabs", "profiles.tsx")];
const SRC = MINE.map((f) => readFileSync(f, "utf8")).join("\n");
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("i18n profiles", () => {
  it("vi và en có đúng cùng bộ khóa (không thiếu, không thừa), không rỗng, khóa không chứa dấu chấm", () => {
    const vi = Object.keys(dict.vi).sort();
    const en = Object.keys(dict.en).sort();
    expect(en.filter((k) => !vi.includes(k)), "thừa ở en").toEqual([]);
    expect(vi.filter((k) => !en.includes(k)), "thiếu ở en").toEqual([]);
    for (const lang of ["vi", "en"] as const) for (const [k, s] of Object.entries(dict[lang])) { expect(s, `${lang}.${k}`).not.toBe(""); expect(k.includes("."), k).toBe(false); }
  });
  it("biến {n}, {name}… giống nhau ở hai ngôn ngữ", () => {
    for (const k of Object.keys(dict.vi)) expect(vars((dict.en as Record<string, string>)[k]!), k).toBe(vars((dict.vi as Record<string, string>)[k]!));
  });
  it("bản tiếng Việt có dấu (không bị gõ nhầm không dấu) ở các chuỗi chính", () => {
    for (const k of ["wrong", "excludeApp", "because", "ac_open", "s_master"] as const) expect(dict.vi[k]).toMatch(/[ạảãàáâấầẩẫậăắằẳẵặđêếềểễệôốồổỗộơớờởỡợưứừửữự]/i);
  });
  it("mọi khóa mã nguồn tham chiếu trực tiếp đều tồn tại (t(\"…\"))", () => {
    const refs = new Set<string>();
    for (const m of SRC.matchAll(/\bt\(\s*"(\w+)"/g)) refs.add(m[1]!);
    for (const m of SRC.matchAll(/\bt\(\s*`([\w${}.]+)`/g)) { if (!m[1]!.includes("$")) refs.add(m[1]!); }
    expect(refs.size).toBeGreaterThan(60);
    for (const k of refs) expect(tpMaybe("vi", k), k).not.toBeNull();
  });
  it("không có khóa mồ côi: mỗi khóa được dùng trong mã nguồn (trực tiếp hoặc theo tiền tố động)", () => {
    const dynamic = ["because_", "sig_", "pol_", "pf_", "ovBtn_", "dur_", "day_", "dayFull_", "err_", "ac_what_", "ic_", "bi_"];
    const unused = Object.keys(dict.vi).filter((k) => !SRC.includes(`"${k}"`) && !dynamic.some((p) => k.startsWith(p) && SRC.includes(`\`${p}`)));
    expect(unused).toEqual([]);
  });
  it("khóa động của model có đủ cho cả hai ngôn ngữ", () => {
    const need = [
      ...["override", "present", "meeting", "game", "movie", "focus", "wfocus", "sleep", "away", "locked", "capture", "privacy", "battery", "default"].map((g) => `because_${g}`),
      ...["present", "meeting", "game", "movie", "capture"].map((g) => `because_${g}_app`),
      ...["30", "60", "120", "eod"].flatMap((c) => [`dur_${c}`, `ovBtn_${c}`]),
      ...[0, 1, 2, 3, 4, 5, 6].flatMap((d) => [`day_${d}`, `dayFull_${d}`]),
      ...["name_empty", "name_long", "name_dup", "id_dup", "exe_invalid"].map((e) => `err_${e}`),
    ];
    for (const lang of ["vi", "en"] as const) for (const k of need) expect(tpMaybe(lang, k), `${lang}.${k}`).not.toBeNull();
  });
  it("makeTp: chèn biến, thiếu biến giữ nguyên chỗ, khóa lạ trả về chính khóa", () => {
    const t = makeTp("vi");
    expect(t("hiddenChip", { n: 5 })).toBe("5 tin chờ trong hộp thư");
    expect(t("hiddenChip")).toBe("{n} tin chờ trong hộp thư");
    expect(makeTp("en")("hiddenChip", { n: 1 })).toBe("1 waiting in the inbox");
    expect(t("nope" as never)).toBe("nope");
  });
  it("namespace khớp kiểu defineNs: tên trang Cài đặt có sẵn", () => {
    expect(dict.vi.page).toBe("Hồ sơ");
    expect(dict.en.page).toBe("Profiles");
  });
});

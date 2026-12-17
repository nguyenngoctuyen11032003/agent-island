import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LA_CONNECTOR_IDS, LA_PERMISSIONS, LA_TONES } from "../../src/core/m9-types";
import { dict, fmt, langOf, makeTl, type TlKey } from "../../src/renderer/live/i18n";
import { permKey } from "../../src/renderer/live/model";

const DIR = resolve(__dirname, "..", "..", "src", "renderer", "live");
const files = readdirSync(DIR).filter((f) => /\.tsx?$/.test(f));
const src = files.map((f) => readFileSync(resolve(DIR, f), "utf8")).join("\n");
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("i18n live: vi và en", () => {
  it("cùng bộ khóa, không rỗng, cùng biến chèn", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const k of Object.keys(dict.vi) as TlKey[]) {
      expect(dict.vi[k].trim(), `vi.${k}`).not.toBe("");
      expect(dict.en[k].trim(), `en.${k}`).not.toBe("");
      expect(vars(dict.en[k]), k).toEqual(vars(dict.vi[k]));
      expect(k.includes("."), k).toBe(false);
    }
  });
  it("chèn biến; khóa lạ trả về chính nó; en khác vi", () => {
    expect(makeTl("vi")("timerLeft", { time: "2:05" })).toBe("Còn 2:05");
    expect(makeTl("en")("timerLeft", { time: "2:05" })).toBe("2:05 left");
    expect(makeTl("vi")("khong-co" as TlKey)).toBe("khong-co");
    expect(fmt("a {x}", { y: 1 })).toBe("a {x}");
    expect(langOf(true)).toBe("vi");
    expect(langOf(false)).toBe("en");
    expect(dict.en.empty).not.toBe(dict.vi.empty);
  });
  it("khóa gọi bằng chuỗi hằng trong code đều tồn tại", () => {
    const used = new Set([...src.matchAll(/\bt\(\s*"([A-Za-z_0-9]+)"/g)].map((m) => m[1]!));
    expect(used.size).toBeGreaterThan(80);
    expect([...used].filter((k) => !(k in dict.vi))).toEqual([]);
  });
  it("khóa dựng theo mẫu cũng có đủ: tone_, state_, cs_, conn_, age_, tk_, perm_", () => {
    const need: string[] = [];
    for (const x of LA_TONES) need.push(`tone_${x}`);
    for (const x of ["active", "disabled", "revoked"]) need.push(`state_${x}`);
    for (const x of ["off", "starting", "running", "retrying", "stopped"]) need.push(`cs_${x}`);
    for (const x of LA_CONNECTOR_IDS) need.push(`conn_${x}`);
    for (const x of ["now", "s", "m", "h", "d"]) need.push(`age_${x}`);
    for (const x of ["created", "rotated", "imported"]) need.push(`tk_${x}`);
    for (const p of LA_PERMISSIONS) need.push(permKey(p), permKey(p, "_d"));
    expect(need.filter((k) => !(k in dict.vi))).toEqual([]);
  });
  it("không còn khóa mồ côi (mọi khóa đều được dùng ở đâu đó trong vùng)", () => {
    const dynamic = [/^tone_/, /^state_/, /^cs_/, /^conn_/, /^age_/, /^tk_(created|rotated|imported)$/, /^perm_/];
    const unused = (Object.keys(dict.vi) as string[]).filter((k) => !dynamic.some((re) => re.test(k)) && !new RegExp(`"${k}"`).test(src.replace(/export const dict[\s\S]*?\n\}\);/, "")));
    expect(unused).toEqual([]);
  });
  it("không viết cứng chữ có dấu tiếng Việt trong TSX (chuỗi đi qua i18n)", () => {
    for (const f of files.filter((x) => x.endsWith(".tsx"))) {
      const code = readFileSync(resolve(DIR, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(code.match(/[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/g) ?? [], f).toEqual([]);
    }
  });
});

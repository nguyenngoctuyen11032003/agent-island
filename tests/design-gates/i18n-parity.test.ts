import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CORE } from "../../src/renderer/i18n";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { listFiles } from "../../scripts/visual/gates-lib.mjs";

// Bổ sung cho tests/rails/i18n.test.ts (vốn chỉ kiểm CORE + 14 namespace đã đăng ký):
//  - mọi tệp i18n khai báo vi/en trong src/renderer, kể cả namespace chưa đăng ký (perm, permq, adapters, remote, agentx…) và tệp mới;
//  - biến chèn {tên} (và {tên, plural, ...} kiểu ICU của i18n/format.ts) phải giống nhau giữa vi và en (thiếu biến ở một bên làm hiện chữ trơ hoặc mất số liệu).
const ROOT = resolve(__dirname, "..", "..");
type Dict = { vi: Record<string, string>; en: Record<string, string> };
const isDict = (v: unknown): v is Dict => {
  const d = v as Dict | null;
  return !!d && typeof d === "object" && !!d.vi && !!d.en && typeof d.vi === "object" && typeof d.en === "object" && Object.values(d.vi).every((x) => typeof x === "string");
};
const vars = (s: string) => [...s.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)(?:\}|\s*,\s*plural)/g)].map((m) => m[1]).sort();

// Tệp khai báo từ điển: có dòng "vi: {" hoặc "en: {" ở đầu dòng (cùng cách nhận dạng với defineNs).
const FILES: string[] = (listFiles(ROOT, "src/renderer", (n: string) => /\.tsx?$/.test(n)) as string[]).filter((f) => /^\s*vi\s*:\s*\{/m.test(readFileSync(resolve(ROOT, f), "utf8")) && /^\s*en\s*:\s*\{/m.test(readFileSync(resolve(ROOT, f), "utf8")));

describe("i18n vi/en: phát hiện tệp", () => {
  it("tìm thấy các tệp từ điển (kể cả namespace M6 chưa đăng ký)", () => {
    expect(FILES.length).toBeGreaterThanOrEqual(19);
    for (const must of ["src/renderer/i18n.ts", "src/renderer/i18n/permq.ts", "src/renderer/i18n/perm.ts", "src/renderer/i18n/adapters.ts", "src/renderer/i18n/remote.ts", "src/renderer/i18n/agentx.ts"]) expect(FILES).toContain(must);
  });
});

describe("i18n vi/en: khóa, rỗng, biến chèn", () => {
  const cases: Array<[string, () => Promise<Dict[]>]> = FILES.map((f) => [f, async () => {
    if (f === "src/renderer/i18n.ts") return [CORE as unknown as Dict];
    const mod = (await import(/* @vite-ignore */ resolve(ROOT, f))) as Record<string, unknown>;
    return Object.values(mod).filter(isDict);
  }]);

  for (const [file, load] of cases) {
    it(`${file}: vi có en và ngược lại, không rỗng, cùng biến {…}`, async () => {
      const dicts = await load();
      expect(dicts.length, `${file} khai báo vi/en nhưng không xuất từ điển nào`).toBeGreaterThan(0);
      for (const d of dicts) {
        const vi = Object.keys(d.vi), en = Object.keys(d.en);
        expect(vi.filter((k) => !(k in d.en)), `${file}: khóa có ở vi, thiếu ở en`).toEqual([]);
        expect(en.filter((k) => !(k in d.vi)), `${file}: khóa có ở en, thiếu ở vi`).toEqual([]);
        for (const k of vi) {
          expect(String(d.vi[k]).trim(), `${file} vi.${k} rỗng`).not.toBe("");
          expect(String(d.en[k]).trim(), `${file} en.${k} rỗng`).not.toBe("");
          expect(vars(d.en[k]!), `${file}: biến chèn của "${k}" khác nhau giữa vi và en`).toEqual(vars(d.vi[k]!));
        }
      }
    });
  }
});

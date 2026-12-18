import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { forAll, g, makeRng, envSeed } from "../_pbt";
import {
  analyze, baselineText, classify, coreModuleOf, evaluateDiff, evaluateRatchet, formatReport, importedSpecifiers, isTypeOnly, listCoreModules,
  main, parseNameStatus, parseWaiver, referenceMap, stripComments,
} from "../../../scripts/core-test-gate.mjs";
import { SEED, captureConsole, cleanTmp, commitAll, tmpRepo, tmpTree } from "./helpers";

afterAll(cleanTmp);
// Chỉ dùng tên module GIẢ (zz-*) trong test này: cổng thật chỉ đếm module có trong src/core nên không bị nhiễu bởi chuỗi trong tệp này.
const seed = envSeed() ?? SEED;

describe("core-test-gate: nhận diện tham chiếu", () => {
  it("nhận import/export-from/import()/require/vi.mock/side-effect", () => {
    const src = [
      `import { a } from "../../src/core/zz-a";`,
      `import b, { c } from '../src/core/zz-b.ts'`,
      `export { d } from "../src/core/zz-c.js";`,
      `import "../src/core/zz-d";`,
      `const e = await import("../../src/core/zz-e");`,
      `const f = require("../src/core/zz-f");`,
      `vi.mock("../../src/core/zz-g", () => ({}));`,
      `const h = await vi.importActual("../src/core/zz-h");`,
    ].join("\n");
    const mods = importedSpecifiers(src).map(coreModuleOf).sort();
    expect(mods).toEqual(["zz-a", "zz-b", "zz-c", "zz-d", "zz-e", "zz-f", "zz-g", "zz-h"]);
  });
  it("import type và chú thích KHÔNG tính; chuỗi không phải import cũng không", () => {
    const src = [
      `import type { A } from "../src/core/zz-t";`,
      `// import { x } from "../src/core/zz-c1";`,
      `/* import { y } from "../src/core/zz-c2"; */`,
      `const p = "src/core/zz-s.ts";`,
      `readFileSync("src/core/zz-r.ts", "utf8");`,
    ].join("\n");
    expect(importedSpecifiers(src).map(coreModuleOf).filter(Boolean)).toEqual([]);
  });
  it("import nhiều dòng và có `type` trong ngoặc vẫn đọc đúng", () => {
    const src = `import {\n  a,\n  b,\n} from "../src/core/zz-multi";`;
    expect(importedSpecifiers(src).map(coreModuleOf)).toEqual(["zz-multi"]);
  });
  it("coreModuleOf: chỉ nhận src/core/<tên>[.ext]", () => {
    expect(coreModuleOf("../../src/core/zz-a")).toBe("zz-a");
    expect(coreModuleOf("../../src/core/zz-a.ts")).toBe("zz-a");
    expect(coreModuleOf("src\\core\\zz-a.js")).toBe("zz-a");
    expect(coreModuleOf("../src/main/zz-a")).toBeNull();
    expect(coreModuleOf("../src/core/sub/zz-a")).toBeNull();
    expect(coreModuleOf("zz-a")).toBeNull();
  });
  it("stripComments giữ nguyên // nằm trong chuỗi URL", () => {
    expect(stripComments(`const u = "http://x.test/y"; // bỏ\n/* khối */ const z = 1;`)).toContain("http://x.test/y");
    expect(stripComments(`/* khối */ a`)).not.toContain("khối");
  });
  it("isTypeOnly: chỉ kiểu → true; có hằng/hàm/class/tái xuất → false", () => {
    expect(isTypeOnly(`export type A = 1;\nexport interface B { x: number }`)).toBe(true);
    expect(isTypeOnly(`export type { A } from "./a";`)).toBe(true);
    expect(isTypeOnly(`export type A = 1;\nexport const K = 2;`)).toBe(false);
    expect(isTypeOnly(`export function f() {}`)).toBe(false);
    expect(isTypeOnly(`export class C {}`)).toBe(false);
    expect(isTypeOnly(`export * from "./a";`)).toBe(false);
    expect(isTypeOnly(`// export const K = 1;\nexport type A = 1;`)).toBe(true);
  });
});

describe("core-test-gate: bảng chốt (ratchet)", () => {
  const modules = ["zz-a", "zz-b", "zz-c", "zz-d"];
  it("khớp hệt bảng → đạt", () => expect(evaluateRatchet(modules, ["zz-b", "zz-c"], ["zz-c", "zz-b"]).ok).toBe(true));
  it("module MỚI chưa test (không có trong bảng) → đỏ", () => {
    const r = evaluateRatchet(modules, ["zz-b", "zz-d"], ["zz-b"]);
    expect(r.ok).toBe(false);
    expect(r.added).toEqual(["zz-d"]);
  });
  it("module trong bảng đã có test → bảng cũ, phải rút (khóa bậc thang)", () => {
    const r = evaluateRatchet(modules, ["zz-b"], ["zz-b", "zz-c"]);
    expect(r.ok).toBe(false);
    expect(r.stale).toEqual(["zz-c"]);
  });
  it("module trong bảng đã bị xóa → phải rút", () => {
    const r = evaluateRatchet(["zz-a"], [], ["zz-gone"]);
    expect(r.gone).toEqual(["zz-gone"]);
    expect(r.ok).toBe(false);
  });
  it("thuộc tính: đạt ⇔ tập chưa-test bằng đúng bảng chốt (mọi tổ hợp, mọi thứ tự)", async () => {
    const pool = Array.from({ length: 8 }, (_, i) => `zz-${i}`);
    await forAll(g.record({ unt: g.array(g.int(0, 7), 0, 8), base: g.array(g.int(0, 7), 0, 8) }), ({ unt, base }) => {
      const U = [...new Set(unt)].map((i) => pool[i]!);
      const B = [...new Set(base)].map((i) => pool[i]!);
      const r = evaluateRatchet(pool, U, B);
      const same = U.length === B.length && U.every((m) => B.includes(m));
      return r.ok === same;
    }, { runs: 300, seed, name: "ratchet" });
  });
  it("baselineText luôn sắp xếp và khép kín JSON", () => {
    const j = JSON.parse(baselineText(["zz-b", "zz-a"]));
    expect(j.untested).toEqual(["zz-a", "zz-b"]);
    expect(typeof j._doc).toBe("string");
  });
});

describe("core-test-gate: diff (PR sửa core phải kèm test)", () => {
  const ch = (s: string) => parseNameStatus(s);
  it("parseNameStatus đọc A/M/D, bỏ dòng trống, đổi \\ thành /", () => {
    expect(ch("A\tsrc/core/zz-a.ts\nM\ttests\\zz\\a.test.ts\n\nD\tsrc/core/zz-old.ts\n")).toEqual([
      { status: "A", path: "src/core/zz-a.ts" }, { status: "M", path: "tests/zz/a.test.ts" }, { status: "D", path: "src/core/zz-old.ts" },
    ]);
  });
  it("sửa core mà không đụng tests/ → đỏ", () => {
    const r = evaluateDiff(ch("M\tsrc/core/zz-a.ts\nM\tsrc/main/x.ts\nM\tdocs/x.md"));
    expect(r.ok).toBe(false);
    expect(r.core).toEqual(["src/core/zz-a.ts"]);
  });
  it("sửa core kèm thêm/sửa tệp dưới tests/ → đạt", () => {
    expect(evaluateDiff(ch("M\tsrc/core/zz-a.ts\nA\ttests/zz/a.test.ts")).ok).toBe(true);
    expect(evaluateDiff(ch("A\tsrc/core/zz-a.ts\nM\ttests/zz/helpers.ts")).ok).toBe(true);
  });
  it("XÓA test không tính là kèm test", () => {
    expect(evaluateDiff(ch("M\tsrc/core/zz-a.ts\nD\ttests/zz/a.test.ts")).ok).toBe(false);
  });
  it("chỉ xóa module core thì không đòi test; không sửa core thì đạt", () => {
    expect(evaluateDiff(ch("D\tsrc/core/zz-a.ts")).ok).toBe(true);
    expect(evaluateDiff(ch("M\tsrc/main/x.ts\nM\tREADME.md")).ok).toBe(true);
    expect(evaluateDiff([]).ok).toBe(true);
  });
  it("miễn trừ cần lý do ≥ 10 ký tự trong mô tả PR; có lý do thì đạt và ghi rõ", () => {
    expect(parseWaiver("Mô tả\nMiễn test core: chỉ sửa chú thích tiếng Việt\nhết")).toBe("chỉ sửa chú thích tiếng Việt");
    expect(parseWaiver("Miễn test core: ngắn")).toBeNull();
    expect(parseWaiver("Miễn test core:")).toBeNull();
    expect(parseWaiver("không có dòng miễn trừ")).toBeNull();
    expect(parseWaiver(undefined)).toBeNull();
    const r = evaluateDiff(ch("M\tsrc/core/zz-a.ts"), "chỉ sửa chú thích tiếng Việt");
    expect(r.ok).toBe(true);
    expect(r.waived).toBe(true);
    expect(r.reason).toContain("chỉ sửa chú thích");
  });
});

describe("core-test-gate: báo cáo + phân loại", () => {
  it("báo cáo nêu số liệu và module mới chưa test", () => {
    const modules = ["zz-a", "zz-b", "zz-c"];
    const refs = new Map([["zz-a", ["tests/a.test.ts"]], ["zz-b", []], ["zz-c", []]]);
    const cls = classify(modules, refs, new Set(["zz-c"]));
    expect(cls).toMatchObject({ tested: ["zz-a"], untested: ["zz-b"], typeOnly: ["zz-c"] });
    const text = formatReport({ modules, cls, ratchet: evaluateRatchet(modules, cls.untested, []), baselineSize: 0, diff: null });
    expect(text).toContain("3 module");
    expect(text).toContain("zz-b");
    expect(text).toContain("MỚI");
  });
  it("thuộc tính: referenceMap không phụ thuộc thứ tự tệp test", async () => {
    const mods = ["zz-0", "zz-1", "zz-2", "zz-3"];
    await forAll(g.array(g.array(g.int(0, 3), 0, 4), 0, 6), (files) => {
      const fs = files.map((idx, n) => ({ path: `tests/f${n}.test.ts`, text: idx.map((i) => `import { x } from "../src/core/${mods[i]}";`).join("\n") }));
      const a = referenceMap(mods, fs);
      const b = referenceMap(mods, g.shuffle(fs, makeRng(seed)));
      return mods.every((m) => [...(a.get(m) ?? [])].sort().join() === [...(b.get(m) ?? [])].sort().join())
        && mods.every((m, k) => (a.get(m)!.length > 0) === files.some((idx) => idx.includes(k)));
    }, { runs: 200, seed, name: "referenceMap" });
  });
});

describe("core-test-gate: trên cây thư mục tạm", () => {
  const tree = (extra: Record<string, string> = {}) => tmpTree({
    "src/core/zz-tested.ts": "export function a() { return 1; }\n",
    "src/core/zz-untested.ts": "export function b() { return 2; }\n",
    "src/core/zz-types.ts": "export type T = number;\n",
    "src/core/readme.txt": "không phải mã\n",
    "tests/zz/tested.test.ts": `import { a } from "../../src/core/zz-tested";\n`,
    ...extra,
  });

  it("listCoreModules/analyze: chỉ .ts một cấp; module chỉ kiểu được miễn", () => {
    const root = tree();
    expect(listCoreModules(root)).toEqual(["zz-tested", "zz-types", "zz-untested"]);
    const { cls } = analyze(root);
    expect(cls).toMatchObject({ tested: ["zz-tested"], untested: ["zz-untested"], typeOnly: ["zz-types"] });
  });

  it("main: --write-baseline --init tạo bảng, sau đó đạt (0)", () => {
    const root = tree();
    expect(captureConsole(() => main([], { root, env: {} })).result).toBe(1); // chưa có bảng → không thể đạt
    expect(captureConsole(() => main(["--write-baseline"], { root, env: {} })).result).toBe(2); // thiếu --init
    expect(captureConsole(() => main(["--write-baseline", "--init"], { root, env: {} })).result).toBe(0);
    const { result, out } = captureConsole(() => main([], { root, env: {} }));
    expect(result).toBe(0);
    expect(out).toContain("zz-untested");
  });

  it("main: thêm module mới chưa test → đỏ (1) và nêu tên; viết test thì xanh lại nhưng bảng chốt cũ cũng phải rút", () => {
    const root = tree();
    captureConsole(() => main(["--write-baseline", "--init"], { root, env: {} }));
    writeFiles(root, { "src/core/zz-new.ts": "export const N = 1;\n" });
    const red = captureConsole(() => main([], { root, env: {} }));
    expect(red.result).toBe(1);
    expect(red.out).toMatch(/zz-new/);
    // --write-baseline KHÔNG được thêm module mới vào bảng
    const refuse = captureConsole(() => main(["--write-baseline"], { root, env: {} }));
    expect(refuse.result).toBe(1);
    expect(refuse.out).toMatch(/không được tăng/);
    // viết test cho zz-new → hết đỏ
    writeFiles(root, { "tests/zz/new.test.ts": `import { N } from "../../src/core/zz-new";\n` });
    expect(captureConsole(() => main([], { root, env: {} })).result).toBe(0);
  });

  it("main: module trong bảng được thêm test → đỏ nhẹ 'bảng cũ' cho tới khi rút bằng --write-baseline (chỉ giảm)", () => {
    const root = tree();
    captureConsole(() => main(["--write-baseline", "--init"], { root, env: {} }));
    writeFiles(root, { "tests/zz/untested.test.ts": `import { b } from "../../src/core/zz-untested";\n` });
    const stale = captureConsole(() => main([], { root, env: {} }));
    expect(stale.result).toBe(1);
    expect(stale.out).toMatch(/bảng chốt/);
    expect(captureConsole(() => main(["--write-baseline"], { root, env: {} })).result).toBe(0);
    expect(captureConsole(() => main([], { root, env: {} })).result).toBe(0);
    const j = JSON.parse(captureConsole(() => main(["--json"], { root, env: {} })).out);
    expect(j.untested).toEqual([]);
    expect(j.baseline).toBe(0);
  });

  it("main: tham số lạ / thiếu giá trị --diff → 2", () => {
    const root = tree();
    expect(captureConsole(() => main(["--lung-tung"], { root, env: {} })).result).toBe(2);
    expect(captureConsole(() => main(["--diff"], { root, env: {} })).result).toBe(2);
  });
});

/** Ghi tệp vào cây tạm (không commit). */
function writeFiles(root: string, files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
}

describe("core-test-gate: --diff trên kho git tạm", () => {
  const base = { "src/core/zz-a.ts": "export function a() { return 1; }\n", "tests/zz/a.test.ts": `import { a } from "../../src/core/zz-a";\n`, "docs/x.md": "x\n" };
  const setup = () => { const root = tmpRepo(base); captureConsole(() => main(["--write-baseline", "--init"], { root, env: {} })); return root; };
  const git2 = (root: string) => { /* bảng chốt vừa tạo là tệp chưa theo dõi: đưa vào commit gốc để không lẫn vào diff */ commitAll(root, { "scripts/core-test-baseline.json": baselineText([]) }, "bảng chốt"); };

  it("sửa core, không đụng tests → đỏ (1); kèm test → xanh (0); miễn trừ có lý do → xanh và ghi lý do", () => {
    const root = setup(); git2(root);
    // nhánh làm việc
    commitAll(root, { "src/core/zz-a.ts": "export function a() { return 2; }\n" }, "sửa core");
    // so với commit "bảng chốt" (HEAD~1) mà không dùng tên nhánh để khỏi phụ thuộc cấu hình git
    const red = captureConsole(() => main(["--diff", "HEAD~1"], { root, env: {} }));
    expect(red.result).toBe(1);
    expect(red.out).toMatch(/Diff: ĐỎ/);
    expect(red.out).toContain("src/core/zz-a.ts");

    const waived = captureConsole(() => main(["--diff", "HEAD~1"], { root, env: { CORE_GATE_WAIVER: "Mô tả PR\nMiễn test core: chỉ đổi giá trị trả về trong ví dụ giả" } }));
    expect(waived.result).toBe(0);
    expect(waived.out).toMatch(/được miễn/);

    commitAll(root, { "tests/zz/a2.test.ts": `import { a } from "../../src/core/zz-a";\n` }, "thêm test");
    const green = captureConsole(() => main(["--diff", "HEAD~2"], { root, env: {} }));
    expect(green.result).toBe(0);
    expect(green.out).toMatch(/Diff: đạt/);
  });

  it("sửa thứ khác ngoài core → xanh; base không tồn tại → 2 (lỗi cấu hình, không phải đỏ giả)", () => {
    const root = setup(); git2(root);
    commitAll(root, { "docs/x.md": "y\n" }, "docs");
    expect(captureConsole(() => main(["--diff", "HEAD~1"], { root, env: {} })).result).toBe(0);
    const bad = captureConsole(() => main(["--diff", "khong-co-nhanh-nay"], { root, env: {} }));
    expect(bad.result).toBe(2);
    expect(bad.out).toMatch(/git diff/);
  });
});

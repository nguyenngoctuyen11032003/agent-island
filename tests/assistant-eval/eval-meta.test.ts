import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EVAL_GROUPS } from "./harness";

/** Giữ bộ eval không teo: ≥ 40 ca, mã duy nhất, mỗi nhóm có ca, không ca nào bị `.skip`/`.only`. */
describe("bộ eval trợ lý: kiểm kê", () => {
  const files = readdirSync(__dirname).filter((f) => f.endsWith(".test.ts") && f !== "eval-meta.test.ts");
  const src = files.map((f) => readFileSync(join(__dirname, f), "utf8")).join("\n");
  const cases = [...src.matchAll(/evalCase\(\s*"([\w-]+)",\s*"([\w.-]+)"/g)].map((m) => ({ group: m[1]!, id: m[2]! }));
  it("có ít nhất 40 ca", () => { expect(cases.length).toBeGreaterThanOrEqual(40); });
  it("mã ca không trùng", () => { expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length); });
  it("mọi nhóm đều có ca và tên nhóm hợp lệ", () => {
    for (const g of EVAL_GROUPS) expect(cases.some((c) => c.group === g), g).toBe(true);
    for (const c of cases) expect(EVAL_GROUPS as readonly string[], c.id).toContain(c.group);
  });
  it("không có .skip / .only / todo", () => { expect(src).not.toMatch(/\b(?:it|describe|evalCase)\.(?:skip|only|todo)\b/); });
});

import { describe, expect, it } from "vitest";
import { forAll, g, makeRng } from "./index";

describe("qa/_pbt", () => {
  it("cùng hạt giống cho cùng dãy số", () => {
    const a = makeRng(42), b = makeRng(42);
    expect(Array.from({ length: 5 }, () => a.next())).toEqual(Array.from({ length: 5 }, () => b.next()));
  });
  it("bất biến đúng thì qua", async () => {
    await forAll(g.array(g.int(-50, 50)), (xs) => [...xs].sort((p, q) => p - q).length === xs.length, { runs: 50, seed: 1 });
  });
  it("bất biến sai thì ném lỗi kèm hạt giống và ví dụ đã co nhỏ", async () => {
    let err = "";
    try { await forAll(g.array(g.int(0, 100)), (xs) => xs.every((x) => x < 90), { runs: 200, seed: 7, name: "không có số ≥ 90" }); } catch (e) { err = (e as Error).message; }
    expect(err).toContain("QA_SEED=7");
    expect(err).toMatch(/\[(9\d|100)\]|\[\d+\]/); // co nhỏ về mảng một phần tử
  });
  it("shuffle giữ nguyên tập phần tử", () => {
    const r = makeRng(3);
    const a = [1, 2, 3, 4, 5, 6];
    expect(g.shuffle(a, r).sort()).toEqual(a);
  });
});

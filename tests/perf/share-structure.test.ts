import { describe, expect, it } from "vitest";
import { shallowEqual, shareStructure } from "../../src/core/share-structure";

describe("shareStructure (A8-09)", () => {
  it("bản y hệt giữ nguyên tham chiếu gốc", () => {
    const a = { x: [1, { y: 2 }], z: "s" };
    expect(shareStructure(a, JSON.parse(JSON.stringify(a)))).toBe(a);
  });
  it("chỉ nhánh đổi được tạo mới, nhánh còn lại giữ tham chiếu", () => {
    const a = { sessions: [{ id: "1", s: "run" }, { id: "2", s: "idle" }], settings: { m: { a: true } }, now: 1 };
    const n = shareStructure(a, { sessions: [{ id: "1", s: "run" }, { id: "2", s: "done" }], settings: { m: { a: true } }, now: 2 });
    expect(n).not.toBe(a);
    expect(n.settings).toBe(a.settings);
    expect(n.sessions[0]).toBe(a.sessions[0]);
    expect(n.sessions[1]).not.toBe(a.sessions[1]);
  });
  it("khác độ dài / khác khóa thì tạo mới", () => {
    const a = { l: [1, 2], o: { a: 1 } };
    const n = shareStructure(a, { l: [1], o: { a: 1, b: 2 } });
    expect(n.l).toEqual([1]);
    expect(n.o).toEqual({ a: 1, b: 2 });
  });
  it("kiểu khác nhau và null không lỗi", () => {
    expect(shareStructure({ a: 1 }, null)).toBeNull();
    expect(shareStructure(null, { a: 1 })).toEqual({ a: 1 });
    expect(shareStructure([1], { 0: 1 })).toEqual({ 0: 1 });
  });
  it("shallowEqual", () => {
    expect(shallowEqual({ a: 1, b: 2 }, { a: 1, b: 2 })).toBe(true);
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallowEqual([1, 2], [1, 3])).toBe(false);
    expect(shallowEqual(undefined, undefined)).toBe(true);
  });
});

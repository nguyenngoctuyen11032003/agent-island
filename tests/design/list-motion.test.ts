import { describe, expect, it } from "vitest";
import { LIST_MOTION_MAX, LIST_SHIFT_MAX, planListMotion } from "../../src/renderer/design/list-motion";

const m = (o: Record<string, number>) => new Map(Object.entries(o));

describe("planListMotion: hàng thêm/bớt/đổi chỗ", () => {
  it("lần đầu hoặc trước đó trống: không chạy gì", () => {
    expect(planListMotion(new Map(), m({ a: 0, b: 60 }))).toEqual([]);
  });
  it("hàng mới hiện vào, hàng cũ trượt từ chỗ cũ, hàng đứng yên thì thôi", () => {
    expect(planListMotion(m({ a: 0, b: 60 }), m({ a: 0, n: 60, b: 120 }))).toEqual([{ key: "n", kind: "enter" }, { key: "b", kind: "move", dy: -60 }]);
  });
  it("bớt hàng: hàng dưới trượt lên", () => {
    expect(planListMotion(m({ a: 0, b: 60 }), m({ b: 0 }))).toEqual([{ key: "b", kind: "move", dy: 60 }]);
  });
  it("dịch quá xa thì chỉ trượt đoạn cuối; danh sách quá dài thì đổi tức thì", () => {
    expect(planListMotion(m({ a: 0 }), m({ a: 900 }))).toEqual([{ key: "a", kind: "move", dy: -LIST_SHIFT_MAX }]);
    const long = (d: number) => new Map(Array.from({ length: LIST_MOTION_MAX + 1 }, (_, i) => [`k${i}`, i * 40 + d] as const));
    expect(planListMotion(long(0), long(40))).toEqual([]);
  });
});

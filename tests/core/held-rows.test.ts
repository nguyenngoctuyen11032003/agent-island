// AG-02 / AG-06: trong lúc đang trỏ, danh sách không đổi thứ tự và không chen mục mới lên trên.
import { describe, expect, it } from "vitest";
import { heldOrder, keepWhileHeld } from "../../src/core/held-rows";

const id = (x: { k: string }) => x.k;
const r = (k: string, v = 0) => ({ k, v });

describe("heldOrder", () => {
  it("không giữ: đúng thứ tự thật", () => {
    expect(heldOrder(null, [r("b"), r("a")], id).map((x) => x.item.k)).toEqual(["b", "a"]);
  });
  it("đang giữ: giữ chỗ cũ với dữ liệu mới, mục biến mất đánh dấu gone, mục mới xuống cuối", () => {
    const out = heldOrder([r("a"), r("b"), r("c")], [r("d"), r("c", 9), r("a", 7)], id);
    expect(out.map((x) => [x.item.k, x.item.v, x.gone])).toEqual([["a", 7, false], ["b", 0, true], ["c", 9, false], ["d", 0, false]]);
  });
});

describe("keepWhileHeld (hàng đợi quyền)", () => {
  const a = { id: 1 }, b = { id: 2 };
  it("không giữ: theo dữ liệu thật", () => { const live = [a, b]; expect(keepWhileHeld(null, live)).toBe(live); });
  it("đang giữ: yêu cầu mới không chen vào", () => { const held = [a]; expect(keepWhileHeld(held, [a, b])).toBe(held); });
  it("yêu cầu đang giữ đã được trả lời: không bao giờ vẽ thẻ đã mất", () => { const live = [b]; expect(keepWhileHeld([a], live)).toBe(live); });
});

import { describe, expect, it } from "vitest";
import { cutEnded, ENDED_PAGE } from "../../src/renderer/agents/ended-cut";

describe("cutEnded", () => {
  const list = Array.from({ length: ENDED_PAGE * 2 + 5 }, (_, i) => i);
  it("trang đầu cắt đúng N", () => { const r = cutEnded(list, 1); expect(r.shown).toHaveLength(ENDED_PAGE); expect(r.rest).toBe(ENDED_PAGE + 5); });
  it("mở thêm trang", () => { expect(cutEnded(list, 3)).toEqual({ shown: list, rest: 0 }); });
  it("danh sách ngắn không ẩn gì", () => { expect(cutEnded([1, 2], 1)).toEqual({ shown: [1, 2], rest: 0 }); });
});

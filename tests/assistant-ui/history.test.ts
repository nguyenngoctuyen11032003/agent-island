import { describe, expect, it } from "vitest";
import type { ConversationSummary } from "../../src/core/chat-types";
import { bucketOf, cleanTitle, groupHistory } from "../../src/renderer/assistant/history";

const now = new Date(2026, 11, 16, 10, 0).getTime();
const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).getTime();
const c = (id: string, updatedAt: number, title = id, preview = ""): ConversationSummary => ({ id, title, updatedAt, count: 2, preview });

describe("history", () => {
  it("nhóm theo ngày lịch", () => {
    expect(bucketOf(at(16, 0), now)).toBe("today");
    expect(bucketOf(at(15, 23), now)).toBe("yesterday");
    expect(bucketOf(at(15, 0), now)).toBe("yesterday");
    expect(bucketOf(at(14, 23), now)).toBe("older");
  });
  it("sắp mới nhất trước, bỏ nhóm rỗng, tìm không dấu theo tiêu đề + xem trước", () => {
    const list = [c("a", at(10, 1), "Họp tuần"), c("b", at(16, 9), "Đi chợ"), c("d", at(16, 8), "x", "mua rau")];
    const g = groupHistory(list, "", now);
    expect(g.map((x) => x.id)).toEqual(["today", "older"]);
    expect(g[0]!.items.map((x) => x.id)).toEqual(["b", "d"]);
    expect(groupHistory(list, "hop", now)[0]!.items.map((x) => x.id)).toEqual(["a"]);
    expect(groupHistory(list, "RAU", now)[0]!.items.map((x) => x.id)).toEqual(["d"]);
    expect(groupHistory(list, "không có", now)).toEqual([]);
  });
  it("làm sạch tên", () => {
    expect(cleanTitle("  a   b ")).toBe("a b");
    expect(cleanTitle("   ")).toBeNull();
    expect(cleanTitle("x".repeat(100))).toHaveLength(80);
  });
});

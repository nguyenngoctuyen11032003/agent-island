import { describe, expect, it } from "vitest";
import type { InboxListResult, InboxQuery } from "../../src/core/inbox-ipc";
import { fetchPages } from "../../src/renderer/inbox/pages";

const counts = { total: 1000, unread: 0, urgentUnread: 0, silenced: 0, held: 0 };
function fake(total: number) {
  const calls: InboxQuery[] = [];
  const list = async (q: InboxQuery): Promise<InboxListResult> => {
    calls.push(q);
    const o = q.offset ?? 0;
    const items = Array.from({ length: Math.max(0, Math.min(q.limit, total - o)) }, (_, i) => ({ id: `i${o + i}` })) as never;
    return { items, counts, query: q };
  };
  return { list, calls };
}

describe("A3-01 nối trang theo offset", () => {
  it("lấy 3 trang liên tiếp, không vượt trần IPC, giữ thứ tự", async () => {
    const f = fake(1000);
    const r = await fetchPages(f.list, { filter: "all" }, 3, 200);
    expect(r.items).toHaveLength(600);
    expect(r.items[0]!.id).toBe("i0");
    expect(r.items[599]!.id).toBe("i599");
    expect(f.calls.map((c) => [c.offset ?? 0, c.limit])).toEqual([[0, 200], [200, 200], [400, 200]]);
  });
  it("vượt 400 tin vẫn đủ (không rơi về 100)", async () => {
    const f = fake(1000);
    const r = await fetchPages(f.list, { filter: "all" }, 4, 200);
    expect(r.items).toHaveLength(800);
    expect(f.calls.every((c) => c.limit <= 500)).toBe(true);
  });
  it("dừng khi trang ngắn (hết tin)", async () => {
    const f = fake(250);
    const r = await fetchPages(f.list, { filter: "all" }, 5, 200);
    expect(r.items).toHaveLength(250);
    expect(f.calls).toHaveLength(2);
  });
});

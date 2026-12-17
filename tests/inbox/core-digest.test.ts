import { describe, expect, it } from "vitest";
import { buildDigest, type DigestItem } from "../../src/core/inbox-digest";
import { mulberry32 } from "./helpers/source-contract";

const T0 = Date.UTC(2026, 11, 17, 8, 0, 0);
const held = (p: Partial<DigestItem> = {}): DigestItem => ({
  id: "i1", logicalSource: "zalo", senderKey: "s-an", senderName: "An", priority: 2, receivedAt: T0 + 1000, verdict: "hold", state: "new", sensitivity: "none", ...p,
});

describe("Bạn đã bỏ lỡ", () => {
  it("chỉ item hold trong khoảng, chưa đọc; gom theo người + nguồn; xếp theo mức khẩn", () => {
    const items: DigestItem[] = [
      held({ id: "a1" }), held({ id: "a2", receivedAt: T0 + 2000 }),
      held({ id: "b1", senderKey: "s-binh", senderName: "Bình", priority: 4 }),
      held({ id: "t1", logicalSource: "telegram", priority: 3 }),                 // cùng người khác nguồn ⇒ nhóm riêng
      held({ id: "x-show", verdict: "show" }), held({ id: "x-inbox", verdict: "inbox-only" }), held({ id: "x-silent", verdict: "silent" }),
      held({ id: "x-read", state: "read" }), held({ id: "x-handled", state: "handled" }),
      held({ id: "x-before", receivedAt: T0 - 1 }), held({ id: "x-after", receivedAt: T0 + 3_600_001 }),
    ];
    const d = buildDigest(items, { since: T0, until: T0 + 3_600_000 });
    expect(d.since).toBe(T0);
    expect(d.total).toBe(4);
    expect(d.groups.map((g) => [g.label, g.sourceLabel, g.count, g.topPriority])).toEqual([
      ["Bình", "Zalo", 1, 4], ["An", "Telegram", 1, 3], ["An", "Zalo", 2, 2],
    ]);
    expect(d.groups[2]!.itemIds).toEqual(["a2", "a1"]); // cùng mức: mới hơn trước
    expect(new Set(d.groups.map((g) => g.key)).size).toBe(3);
  });
  it("không đếm hai lần: id lặp, hoặc đã vào bản tóm tắt trước (already)", () => {
    const d = buildDigest([held({ id: "a" }), held({ id: "a" }), held({ id: "b" })], { since: T0, until: T0 + 10_000, already: new Set(["b"]) });
    expect(d.total).toBe(1);
    expect(d.groups[0]!.itemIds).toEqual(["a"]);
  });
  it("tin nhạy cảm: nhãn 'Tin từ <app>', không lộ tên người gửi, gom riêng", () => {
    const d = buildDigest([held({ id: "o1", sensitivity: "otp", senderName: "Ngân hàng X", senderKey: "s-bank" }), held({ id: "o2", sensitivity: "bank", senderName: "Ngân hàng Y", senderKey: "s-bank2" })], { since: T0, until: T0 + 10_000 });
    expect(d.groups).toHaveLength(1);
    expect(d.groups[0]!.label).toBe("Tin từ Zalo");
    expect(JSON.stringify(d)).not.toContain("Ngân hàng");
  });
  it("rỗng ⇒ total 0, không nhóm", () => {
    expect(buildDigest([], { since: T0, until: T0 + 1 })).toEqual({ since: T0, total: 0, groups: [] });
  });
  it("property (P10 phần thuần): nhiều đợt yên lặng liên tiếp ⇒ mỗi item hold vào tóm tắt đúng một lần; tổng = số item; thứ tự đầu vào không đổi kết quả", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = mulberry32(seed);
      const items: DigestItem[] = Array.from({ length: 60 }, (_, i) => held({
        id: `i${i}`, logicalSource: ["zalo", "gmail", "teams"][Math.floor(r() * 3)]!, senderKey: `s${Math.floor(r() * 5)}`, senderName: `P${Math.floor(r() * 5)}`,
        priority: Math.floor(r() * 5) as 0 | 1 | 2 | 3 | 4, receivedAt: T0 + Math.floor(r() * 3 * 3600_000), verdict: r() < 0.7 ? "hold" : "show",
        sensitivity: r() < 0.1 ? "otp" : "none",
      }));
      const already = new Set<string>();
      const seen: string[] = [];
      for (const [a, b] of [[0, 1], [1, 2], [2, 3]] as const) {
        const win = { since: T0 + a * 3600_000, until: T0 + b * 3600_000, already };
        const d = buildDigest(items, win);
        const shuffled = buildDigest([...items].sort(() => r() - 0.5), win);
        expect(shuffled, `seed=${seed}`).toEqual(d);
        const ids = d.groups.flatMap((g) => g.itemIds);
        expect(ids.length, `seed=${seed}`).toBe(d.total);
        expect(d.groups.reduce((n, g) => n + g.count, 0)).toBe(d.total);
        for (const id of ids) { seen.push(id); already.add(id); }
      }
      const wantHeld = items.filter((x) => x.verdict === "hold" && x.receivedAt >= T0 && x.receivedAt <= T0 + 3 * 3600_000).map((x) => x.id).sort();
      expect([...seen].sort(), `seed=${seed}`).toEqual(wantHeld);
    }
  });
});

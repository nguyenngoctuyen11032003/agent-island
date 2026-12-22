import { describe, expect, it } from "vitest";
import type { Activity } from "../../src/core/activity";
import { mergeSessionNotices } from "../../src/core/notice-merge";
import { arbitrate } from "../../src/core/arbiter";

const note = (kind: "ask" | "done", id: string, at: number, name = `Phiên ${id}`): Activity => ({
  moduleId: "agents", key: `${kind}:${id}`, priority: 2, persistent: false, createdAt: at, expiresAt: at + 15_000,
  summary: { icon: kind === "ask" ? "agent" : "check", text: name, sub: `việc của ${id}`, tone: kind === "ask" ? "wait" : "done" },
  data: { sessionId: id, source: "cli", ackKey: `${kind}:${id}:${at}`, ...(kind === "ask" ? { ask: true } : {}) },
});
const wait = (id: string, at: number): Activity => ({ moduleId: "agents", key: `wait:${id}`, priority: 4, persistent: true, createdAt: at, summary: { icon: "agent", text: id, tone: "wait" }, data: { sessionId: id, ackKey: `wait:${id}:${at}` } });
const other: Activity = { moduleId: "calendar", key: "ev", priority: 2, persistent: false, createdAt: 1, expiresAt: 99, summary: { icon: "calendar", text: "Họp" } };

describe("G2-6 popup gộp N phiên cùng xong/hỏi thành MỘT thẻ có số đếm", () => {
  it("1 phiên: không đổi gì", () => {
    const a = [note("ask", "a", 100)];
    expect(mergeSessionNotices(a, "vi")).toEqual(a);
  });
  it("N phiên hỏi → 1 thẻ 'N phiên đang hỏi bạn', mang đủ ackKey, phiên cũ nhất làm đầu thẻ", () => {
    const m = mergeSessionNotices([note("ask", "b", 200), note("ask", "a", 100), note("ask", "c", 300)], "vi");
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ key: "ask:multi", priority: 2, persistent: false, createdAt: 300, summary: { text: "3 phiên đang hỏi bạn", tone: "wait" } });
    expect(m[0]!.data).toMatchObject({ sessionId: "a", count: 3, ask: true, sessions: ["a", "b", "c"], ackKeys: ["ask:a:100", "ask:b:200", "ask:c:300"] });
    expect(m[0]!.expiresAt).toBe(300 + 15_000);
    expect(m[0]!.summary.sub).toContain("Phiên a");
  });
  it("N phiên xong → 1 thẻ 'N phiên đã xong'; en dịch đúng", () => {
    const m = mergeSessionNotices([note("done", "a", 1), note("done", "b", 2)], "en");
    expect(m).toHaveLength(1);
    expect(m[0]!.summary.text).toBe("2 sessions finished");
    expect(m[0]!.data).toMatchObject({ count: 2 });
    expect(mergeSessionNotices([note("ask", "a", 1), note("ask", "b", 2)], "en")[0]!.summary.text).toBe("2 sessions asking you");
  });
  it("hỏi và xong gộp riêng (hai thẻ), không trộn", () => {
    const m = mergeSessionNotices([note("ask", "a", 1), note("ask", "b", 2), note("done", "c", 3), note("done", "d", 4)], "vi");
    expect(m.map((x) => x.key).sort()).toEqual(["ask:multi", "done:multi"]);
  });
  it("không đụng vào chờ (mức 4), hoạt động module khác, thứ tự còn lại", () => {
    const w = wait("w", 5);
    const m = mergeSessionNotices([w, note("ask", "a", 1), other, note("ask", "b", 2)], "vi");
    expect(m).toContain(w);
    expect(m).toContain(other);
    expect(m).toHaveLength(3);
  });
  it("sub gọn: tối đa 3 tên + dấu …", () => {
    const m = mergeSessionNotices(["a", "b", "c", "d", "e"].map((x, i) => note("done", x, i + 1)), "vi");
    expect(m[0]!.summary.sub!.split(" · ")).toHaveLength(3);
    expect(m[0]!.summary.sub!.endsWith("…")).toBe(true);
  });
  it("trọng tài: 20 phiên xong dồn → đúng 1 thẻ hiện, không có hàng đợi dư", () => {
    const acts = mergeSessionNotices(Array.from({ length: 20 }, (_, i) => note("done", `s${i}`, 100 + i)), "vi");
    const r = arbitrate({ activities: acts, now: 200, dnd: false });
    expect(r.primary?.key).toBe("done:multi");
    expect(r.overflow).toBe(0);
  });
});

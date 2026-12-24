import { describe, expect, it } from "vitest";
import { arbitrate, nextWake } from "../src/core/arbiter";
import type { Activity, Priority } from "../src/core/activity";

const act = (moduleId: string, key: string, priority: Priority, createdAt: number, extra: Partial<Activity> = {}): Activity => ({
  moduleId, key, priority, persistent: priority >= 3, createdAt, summary: { icon: "x", text: key }, ...extra,
});

describe("arbiter", () => {
  const now = 100_000;
  it("cuộc gọi + agent xin quyền + nhạc: đúng thứ tự, nhạc không cướp chỗ", () => {
    const r = arbitrate({ now, dnd: false, activities: [
      act("media", "m", 1, now - 5000), act("calls", "c", 3, now - 3000), act("agents", "perm", 4, now - 1000),
    ] });
    expect(r.primary!.key).toBe("perm");
    expect(r.mode).toBe("notice");
    expect(r.secondary!.key).toBe("c");
    expect(r.queue.map((a) => a.key)).toEqual(["m"]);
    expect(r.overflow).toBe(1);
  });
  it("hoạt động mới mức thấp hơn không cướp chỗ mức cao hơn", () => {
    const r = arbitrate({ now, dnd: false, activities: [act("calls", "c", 3, now - 9000), act("media", "m", 1, now - 10)] });
    expect(r.primary!.key).toBe("c");
    expect(r.mode).toBe("compact");
  });
  it("mức 2 bung ngắn rồi về compact", () => {
    const a = act("agents", "done", 2, now - 1000, { expiresAt: now + 60_000 });
    expect(arbitrate({ now, dnd: false, activities: [a] }).mode).toBe("notice");
    expect(arbitrate({ now: now + 7000, dnd: false, activities: [a] }).mode).toBe("compact");
  });
  it("hết hạn thì biến mất, không mất hoạt động persistent", () => {
    const gone = act("agents", "x", 2, now - 9000, { expiresAt: now - 1 });
    const keep = act("calls", "c", 3, now - 9000);
    const r = arbitrate({ now, dnd: false, activities: [gone, keep] });
    expect(r.primary!.key).toBe("c");
    expect(r.queue.length).toBe(0);
  });
  it("không làm phiền chỉ cho qua mức 4", () => {
    const r = arbitrate({ now, dnd: true, activities: [act("media", "m", 1, now), act("agents", "d", 2, now), act("agents", "p", 4, now)] });
    expect(r.primary!.key).toBe("p");
    expect(r.secondary).toBeUndefined();
    expect(arbitrate({ now, dnd: true, activities: [act("media", "m", 1, now)] }).mode).toBe("none");
  });
  it("mức 0 chỉ hiện khi bung thủ công", () => {
    const a = act("system", "cpu", 0, now);
    expect(arbitrate({ now, dnd: false, activities: [a] }).mode).toBe("none");
    expect(arbitrate({ now, dnd: false, activities: [a], manual: true }).primary!.key).toBe("cpu");
  });
  it("nextWake trả thời điểm hết hạn gần nhất", () => {
    expect(nextWake([act("a", "1", 2, now, { expiresAt: now + 9000 }), act("a", "2", 1, now, { expiresAt: now + 3000 })], now)).toBe(now + 3000);
  });
  it("DND vẫn cho qua hoạt động của module đã bật DND", () => {
    const acts = [act("pomodoro", "focus", 3, now - 1000), act("media", "m", 1, now - 500), act("calls", "c", 3, now - 200)];
    const r = arbitrate({ now, dnd: true, dndOwners: ["pomodoro"], activities: acts });
    expect(r.primary!.key).toBe("focus");
    expect(r.secondary).toBeUndefined();
    expect(r.overflow).toBe(0);
    expect(arbitrate({ now, dnd: true, activities: acts }).primary).toBeUndefined();
  });
});

describe("AG-05: thẻ chờ đã xem nhường chỗ cho phiên chờ chưa xem", () => {
  const now = 100_000;
  const wait = (key: string, at: number, seen = false) => act("agents", key, 4, at, { data: { sessionId: key, ...(seen ? { seen: true } : {}) } });
  it("chưa xem trước, trong đó chờ lâu nhất đứng đầu; đã xem hết thì lại theo thời gian chờ", () => {
    const first = arbitrate({ now, dnd: false, activities: [wait("t3", now - 1000), wait("t1", now - 9000, true), wait("t2", now - 5000)] });
    expect(first.primary!.key).toBe("t2");
    expect(first.queue.map((a) => a.key)).toEqual(["t3", "t1"]);
    expect(arbitrate({ now, dnd: false, activities: [wait("t2", now - 5000, true), wait("t1", now - 9000, true)] }).primary!.key).toBe("t1");
  });
});

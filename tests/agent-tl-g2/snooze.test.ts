import { describe, expect, it } from "vitest";
import { createSnoozer, needStamp } from "../../src/core/snooze";

/** Đồng hồ + bộ hẹn giờ giả. */
function rig() {
  const st = { now: 1_000_000, timers: [] as Array<{ at: number; fn: () => void; id: number; dead: boolean }>, next: 1, due: [] as Array<[string, number]> };
  const sn = createSnoozer({
    now: () => st.now,
    setTimer: (fn, ms) => { const t = { at: st.now + ms, fn, id: st.next++, dead: false }; st.timers.push(t); return t; },
    clearTimer: (h) => { (h as { dead: boolean }).dead = true; },
    onDue: (id, stamp) => st.due.push([id, stamp]),
  });
  const advance = (ms: number) => { st.now += ms; for (const t of [...st.timers].sort((a, b) => a.at - b.at)) if (!t.dead && t.at <= st.now) { t.dead = true; t.fn(); } };
  return { st, sn, advance };
}

describe("G2-4 nhắc lại sau N phút (RAM, đúng hạn, không làm mất tin)", () => {
  it("hẹn xong thì until() trả mốc; đúng hạn thì onDue chạy MỘT lần và mục bị xóa", () => {
    const { st, sn, advance } = rig();
    const until = sn.snooze("a", 500, 15)!;
    expect(until).toBe(st.now + 15 * 60_000);
    expect(sn.until("a", 500)).toBe(until);
    advance(14 * 60_000);
    expect(st.due).toEqual([]);
    expect(sn.until("a", 500)).toBe(until);
    advance(60_000 + 1);
    expect(st.due).toEqual([["a", 500]]);
    expect(sn.until("a", 500)).toBeUndefined();
    advance(60 * 60_000);
    expect(st.due).toHaveLength(1);
  });
  it("tin MỚI (mốc khác) của cùng phiên không bị nhắc lại nuốt: until() = undefined ngay", () => {
    const { sn } = rig();
    sn.snooze("a", 500, 30);
    expect(sn.until("a", 999)).toBeUndefined();
  });
  it("hẹn lại thay thế hẹn cũ (chỉ một hẹn mỗi phiên, hẹn cũ không bắn)", () => {
    const { st, sn, advance } = rig();
    sn.snooze("a", 1, 5);
    sn.snooze("a", 1, 30);
    advance(6 * 60_000);
    expect(st.due).toEqual([]);
    advance(25 * 60_000);
    expect(st.due).toEqual([["a", 1]]);
  });
  it("bỏ hẹn (cancel) thì không bắn; số phút ngoài khoảng bị kẹp, rác bị từ chối", () => {
    const { st, sn, advance } = rig();
    sn.snooze("a", 1, 5); sn.cancel("a");
    advance(10 * 60_000);
    expect(st.due).toEqual([]);
    expect(sn.snooze("b", 1, 10_000)).toBe(st.now + 180 * 60_000);
    expect(sn.snooze("c", 1, 0.2)).toBe(st.now + 60_000);
    for (const bad of [NaN, Infinity, -5, "5" as never]) expect(sn.snooze("d", 1, bad)).toBeNull();
    expect(sn.snooze("", 1, 5)).toBeNull();
  });
  it("giới hạn số mục (không phình RAM) và clear() hủy hết", () => {
    const { st, sn, advance } = rig();
    for (let i = 0; i < 400; i++) sn.snooze(`s${i}`, 1, 5);
    expect(sn.size).toBeLessThanOrEqual(200);
    sn.clear();
    advance(10 * 60_000);
    expect(st.due).toEqual([]);
    expect(sn.size).toBe(0);
  });
});

describe("needStamp: mốc của tin đang cần bạn", () => {
  it("chờ → waitingSince (không phải lần động tĩnh cuối); xong có hỏi/lỗi → doneAt; còn lại undefined", () => {
    expect(needStamp({ state: "waiting", waitingSince: 10, lastEventAt: 99 })).toBe(10);
    expect(needStamp({ state: "waiting", lastEventAt: 99 })).toBe(99);
    expect(needStamp({ state: "done", doneAt: 20, lastEventAt: 99, followUp: { at: 19, kind: "question", excerpt: "?" } })).toBe(20);
    expect(needStamp({ state: "done", doneAt: 20, lastEventAt: 99, failure: { at: 20 } })).toBe(20);
    expect(needStamp({ state: "done", doneAt: 20, lastEventAt: 99 })).toBeUndefined();
    expect(needStamp({ state: "running", lastEventAt: 99 })).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { initRemind, remindStep, type RemindItem } from "../../src/core/inbox-remind";

// E-I1: nhắc lịch (kind "reminder") đã được module Lịch nhắc đa mốc, hộp thư không được nhắc lại sau 15/30/30 phút
// (sau khi đã Tham gia/Bỏ qua, hoặc khi họp đã bắt đầu/đã qua).
const MIN = 60_000, T0 = Date.UTC(2026, 11, 17, 8, 0, 0);
const base = (kind: string): RemindItem => ({ priority: 4, kind, state: "new", silenced: false, receivedAt: T0, remind: { count: 0 } });

describe("E-I1: không nhắc lại tin kind reminder", () => {
  it("initRemind không lên lịch cho reminder; tin khẩn khác vẫn có lịch", () => {
    expect(initRemind(base("reminder")).nextAt).toBeUndefined();
    expect(initRemind(base("message")).nextAt).toBe(T0 + 15 * MIN);
  });
  it("tin reminder đã có lịch từ bản cũ: không bắn và tự gỡ hạn", () => {
    const it = { ...base("reminder"), remind: { count: 0, nextAt: T0 + 15 * MIN } };
    for (let t = T0; t <= T0 + 2 * 3_600_000; t += MIN) expect(remindStep(it, t).fire).toBe(false);
    expect(remindStep(it, T0 + 20 * MIN).remind.nextAt).toBeUndefined();
  });
  it("tin tin nhắn thường vẫn được nhắc 3 lần như cũ", () => {
    let it = { ...base("message"), remind: initRemind(base("message")) };
    let n = 0;
    for (let t = T0; t <= T0 + 3 * 3_600_000; t += MIN) { const r = remindStep(it, t); if (r.fire) n++; it = { ...it, remind: r.remind }; }
    expect(n).toBe(3);
  });
});

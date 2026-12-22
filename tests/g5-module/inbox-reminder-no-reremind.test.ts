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

import { buildDigest, type DigestItem } from "../../src/core/inbox-digest";
describe("nhãn digest theo ngôn ngữ (mục 12)", () => {
  const it1: DigestItem = { id: "1", logicalSource: "calendar", priority: 3, receivedAt: 5, verdict: "hold", state: "new", sensitivity: "bank" };
  const it2: DigestItem = { id: "2", logicalSource: "zalo", priority: 3, receivedAt: 6, verdict: "hold", state: "new", sensitivity: "otp" };
  it("tiếng Việt giữ nguyên; tiếng Anh dịch nhãn nhóm nhạy cảm và tên nguồn có tên Việt", () => {
    const vi = buildDigest([it1, it2], { since: 0, until: 10 });
    expect(vi.groups.map((g) => g.label).sort()).toEqual(["Tin từ Lịch", "Tin từ Zalo"]);
    const en = buildDigest([it1, it2], { since: 0, until: 10, lang: "en" });
    expect(en.groups.map((g) => g.label).sort()).toEqual(["Message from Calendar", "Message from Zalo"]);
    expect(en.groups.find((g) => g.key.startsWith("calendar"))!.sourceLabel).toBe("Calendar");
  });
});

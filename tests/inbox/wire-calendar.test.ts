import { describe, expect, it } from "vitest";
import { createCalendarSource, reminderToRaw } from "../../src/main/inbox/sources/calendar";
import type { RawInboxItem } from "../../src/core/inbox-types";
import type { SourceContext } from "../../src/main/inbox/source";

const r = (o = {}) => ({ key: "cal1|uid9|1000000", title: "Họp tuần", start: 1_000_000, end: 1_600_000, allDay: false, location: "P.301", joinable: true, at: 900_000, ...o });
describe("nguồn lịch", () => {
  it("nhắc lịch → tin reminder, id ổn định theo sự kiện, sát giờ (≤ 2 phút) thì mức 4", () => {
    const a = reminderToRaw(r({ at: 700_000 })), b = reminderToRaw(r({ at: 800_000 }));
    expect(a.kind).toBe("reminder");
    expect(a.externalId).toBe(b.externalId);
    expect(a.hintPriority).toBe(3);                                   // còn 300 s: mức 3
    expect(reminderToRaw(r({ at: 1_000_000 - 60_000 })).hintPriority).toBe(4); // còn 60 s: mức 4
    expect(reminderToRaw(r({ key: "cal2|uid9|1000000" })).externalId).not.toBe(a.externalId);
  });
  it("tin đến trước start được giữ, phát sau start", async () => {
    const out: RawInboxItem[] = []; const s = createCalendarSource();
    s.push(r());
    const ctx: SourceContext = { sourceId: "calendar", now: () => 1, cursor: undefined, signal: new AbortController().signal, emit: async (x) => { out.push(x); return { durable: true, outcome: "stored" }; }, emitBatch: async () => [], markReadAtSource: async () => {}, reportHealth: () => {}, touchSuccess: () => {}, log: () => {} };
    await s.start(ctx);
    expect(out).toHaveLength(1);
  });
});

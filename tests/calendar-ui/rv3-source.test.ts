import { describe, expect, it } from "vitest";
import type { CalendarState } from "../../src/core/calendar-model";
import { calendarNames, hasCalendarSource } from "../../src/renderer/calendar/m3-model";

const base: CalendarState = { calendars: [], items: [], reminders: [], inMeeting: false, loading: false, encryption: true, running: true, now: 0 };

describe("rv3: tab Lịch nhận cả lịch của tài khoản (Google/Microsoft/CalDAV)", () => {
  it("không có lịch iCal nhưng có tài khoản → đã có nguồn (trước đây hiện 'chưa có lịch nào')", () => {
    const s: CalendarState = { ...base, accounts: [{ id: "a1", provider: "google", label: "me@x.com", status: "ok", scopes: ["read"], calendars: [{ id: "a1:abc", name: "Công việc", color: "#fff", enabled: true }] }] };
    expect(hasCalendarSource(s)).toBe(true);
  });
  it("không có gì → chưa có nguồn; state rỗng/thiếu cũng vậy", () => {
    expect(hasCalendarSource(base)).toBe(false);
    expect(hasCalendarSource({ ...base, accounts: [] })).toBe(false);
    expect(hasCalendarSource(undefined)).toBe(false);
  });
  it("có lịch iCal → có nguồn", () => {
    expect(hasCalendarSource({ ...base, calendars: [{ id: "c1", name: "N", color: "#000", enabled: true, masked: "x", status: "ok", stale: false, count: 0 }] })).toBe(true);
  });
  it("tên lịch gồm cả lịch iCal lẫn lịch của tài khoản", () => {
    const s: CalendarState = {
      ...base,
      calendars: [{ id: "c1", name: "iCal A", color: "#000", enabled: true, masked: "x", status: "ok", stale: false, count: 0 }],
      accounts: [{ id: "a1", provider: "graph", label: "m", status: "ok", scopes: ["read"], calendars: [{ id: "a1:z", name: "Outlook", color: "#fff", enabled: true }] }],
    };
    expect([...calendarNames(s)]).toEqual([["c1", "iCal A"], ["a1:z", "Outlook"]]);
  });
});

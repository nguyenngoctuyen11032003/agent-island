import { describe, expect, it } from "vitest";
import type { CalendarSummary } from "../../src/core/calendar-model";
import { addErrorKey, CAL_PALETTE, nextColor, statusLine } from "../../src/renderer/calendar/settings-model";

const t = (k: string) => k;
const time = (ms: number) => `T${ms}`;
const cal = (p: Partial<CalendarSummary>): CalendarSummary => ({ id: "a".repeat(16), name: "", color: "#4f8cff", enabled: true, masked: "https://x/••••.ics", status: "ok", stale: false, count: 3, ...p });

describe("trang Cài đặt Lịch", () => {
  it("màu kế tiếp: màu chưa dùng đầu tiên, hết thì quay vòng", () => {
    expect(nextColor([])).toBe(CAL_PALETTE[0]);
    expect(nextColor(["#4F8CFF"])).toBe(CAL_PALETTE[1]);
    expect(nextColor([...CAL_PALETTE, "#000000"])).toBe(CAL_PALETTE[9 % CAL_PALETTE.length]);
  });
  it("lỗi thêm lịch → khóa chuỗi e_*", () => {
    expect(addErrorKey("scheme")).toBe("calendar.e_scheme");
    expect(addErrorKey("invalid")).toBe("calendar.e_invalid");
    expect(addErrorKey("limit")).toBe("calendar.e_limit");
  });
  it("dòng trạng thái", () => {
    expect(statusLine(cal({ status: "loading" }), t, time)).toEqual({ text: "calendar.s_loading", tone: "muted" });
    expect(statusLine(cal({ status: "idle" }), t, time)).toEqual({ text: "calendar.s_never", tone: "muted" });
    expect(statusLine(cal({ lastOk: 5 }), t, time)).toEqual({ text: "calendar.s_updated T5 · 3 calendar.s_events", tone: "ok" });
    expect(statusLine(cal({ lastOk: 5, stale: true }), t, time).tone).toBe("warn");
    expect(statusLine(cal({ status: "error", error: "http", httpStatus: 404 }), t, time)).toEqual({ text: "calendar.err_http (404)", tone: "err" });
    expect(statusLine(cal({ status: "error", error: "timeout", lastOk: 7 }), t, time)).toEqual({ text: "calendar.err_timeout · calendar.staleAt T7", tone: "warn" });
  });
});

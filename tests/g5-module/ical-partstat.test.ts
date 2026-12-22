import { describe, expect, it } from "vitest";
import { dedupeCrossCalendar, toItems, type CalItem } from "../../src/core/calendar-model";
import { expand, parseIcs } from "../../src/core/ical";
import { findConflicts } from "../../src/core/calendar-conflicts";
import { DEFAULT_REMINDER_SETTINGS } from "../../src/core/calendar-types";
import { planReminders } from "../../src/core/calendar-remind";

// E-C3: iCal có PARTSTAT của từng người; cần suy ra "tôi" để biết đã từ chối / tentative.
// E-C4: cùng một cuộc họp có thể nằm trong nhiều lịch (iCal + tài khoản) → dedupe theo (uid, start).
const ME = "toi@congty.vn";
const NOW = Date.parse("2026-12-16T02:00:00Z");
const ev = (uid: string, startH: number, who: Array<[string, string]>, extra: string[] = []) => [
  "BEGIN:VEVENT", `UID:${uid}`, `DTSTART:20261216T${String(startH).padStart(2, "0")}0000Z`, `DTEND:20261216T${String(startH + 1).padStart(2, "0")}0000Z`, `SUMMARY:${uid}`,
  ...who.map(([a, p]) => `ATTENDEE;PARTSTAT=${p};CN=x:mailto:${a}`), ...extra, "END:VEVENT",
];
const ics = (name: string, ...evs: string[][]) => ["BEGIN:VCALENDAR", "VERSION:2.0", `X-WR-CALNAME:${name}`, ...evs.flat(), "END:VCALENDAR"].join("\r\n");
const items = (text: string) => toItems(expand(parseIcs(text), NOW - 86_400_000, NOW + 7 * 86_400_000), "c1", "#fff");
const byTitle = (xs: CalItem[], t: string) => xs.find((x) => x.title === t)!;

describe("E-C3: PARTSTAT của chính mình", () => {
  const text = ics(ME,
    ev("da-tu-choi", 3, [[ME, "DECLINED"], ["a@x.vn", "ACCEPTED"]]),
    ev("tam-chap-nhan", 5, [[ME, "TENTATIVE"], ["a@x.vn", "ACCEPTED"]]),
    ev("da-nhan", 7, [[ME, "ACCEPTED"], ["a@x.vn", "DECLINED"]]),
    ev("chua-tra-loi", 9, [[ME, "NEEDS-ACTION"], ["a@x.vn", "ACCEPTED"]]),
  );
  it("nhận ra mình qua X-WR-CALNAME là địa chỉ email và đọc đúng PARTSTAT", () => {
    const xs = items(text);
    expect(byTitle(xs, "da-tu-choi").response).toBe("declined");
    expect(byTitle(xs, "tam-chap-nhan").response).toBe("tentative");
    expect(byTitle(xs, "da-nhan").response).toBe("accepted"); // người khác từ chối không liên quan tới mình
    expect(byTitle(xs, "chua-tra-loi").response).toBe("needsAction");
  });
  it("không có tên lịch: suy ra mình là địa chỉ có mặt ở hầu hết sự kiện có người tham dự", () => {
    const varied = ics("Công việc",
      ev("da-tu-choi", 3, [[ME, "DECLINED"], ["a@x.vn", "ACCEPTED"]]), ev("e2", 5, [[ME, "ACCEPTED"], ["b@x.vn", "ACCEPTED"]]),
      ev("e3", 7, [[ME, "ACCEPTED"], ["c@x.vn", "ACCEPTED"]]), ev("e4", 9, [[ME, "ACCEPTED"], ["a@x.vn", "ACCEPTED"]]));
    const xs = items(varied);
    expect(byTitle(xs, "da-tu-choi").response).toBe("declined");
  });
  it("không chắc là ai (mơ hồ) thì KHÔNG đoán: response=none, vẫn nhắc như cũ", () => {
    const amb = ics("Công việc", ev("e1", 3, [["a@x.vn", "DECLINED"], ["b@x.vn", "ACCEPTED"]]));
    expect(items(amb)[0]!.response).toBe("none");
  });
  it("sự kiện đã từ chối không nhắc và không tính xung đột; tentative vẫn nhắc nhưng không leo thang", () => {
    const xs = items(text);
    const rs = { ...DEFAULT_REMINDER_SETTINGS };
    const at = (h: number) => Date.parse(`2026-12-16T${String(h).padStart(2, "0")}:00:00Z`);
    const plan = (h: number, mins: number) => planReminders({ items: xs, now: at(h) - mins * 60_000, settings: rs, overrides: new Map(), dismissed: new Set(), snoozedUntil: new Map(), freeSnoozed: new Set(), quietNow: false }).active;
    expect(plan(3, 1).map((a) => a.key)).toEqual([]);
    expect(plan(5, 1).length).toBe(1);
    const clash = toItems(expand(parseIcs(ics(ME, ev("A", 3, [[ME, "DECLINED"], ["a@x.vn", "ACCEPTED"]]), ev("B", 3, [[ME, "ACCEPTED"], ["a@x.vn", "ACCEPTED"]]))), NOW - 1e8, NOW + 1e9), "c1", "#fff");
    expect(findConflicts(clash)).toEqual([]);
  });
});

describe("E-C4: dedupe chéo lịch theo (uid, start)", () => {
  const mk = (calId: string, over: Partial<CalItem> = {}): CalItem => ({ key: `${calId}|U1|1000`, calId, uid: "U1", start: 1000, end: 2000, allDay: false, title: "Họp", location: "", color: "#000", busy: true, provider: "ical", response: "none", ...over });
  it("giữ bản nhiều thông tin hơn (có response, link họp, người dự)", () => {
    const a = mk("ical"), b = mk("acct:1", { provider: "google", response: "accepted", attendees: 3, join: { service: "meet", url: "https://meet.google.com/abc-defg-hij" } as never });
    const out = dedupeCrossCalendar([a, b]);
    expect(out).toHaveLength(1);
    expect(out[0]!.calId).toBe("acct:1");
    expect(dedupeCrossCalendar([b, a])[0]!.calId).toBe("acct:1");
  });
  it("khác start (lần lặp khác) hoặc khác uid thì giữ nguyên; uid rỗng không gộp", () => {
    const xs = [mk("a"), mk("b", { start: 5000, key: "b|U1|5000" }), mk("c", { uid: "U2", key: "c|U2|1000" }), mk("d", { uid: "", key: "d||1000" }), mk("e", { uid: "", key: "e||1000" })];
    expect(dedupeCrossCalendar(xs)).toHaveLength(5);
  });
  it("giữ thứ tự và không đổi khi không trùng", () => {
    const xs = [mk("a"), mk("b", { uid: "U9", key: "b|U9|1000" })];
    expect(dedupeCrossCalendar(xs)).toEqual(xs);
  });
});

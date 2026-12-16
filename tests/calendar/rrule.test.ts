import { describe, expect, it } from "vitest";
import { expand, parseIcs } from "../../src/core/ical";

const Z = (s: string) => Date.parse(s);
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

/** Một sự kiện UTC với RRULE cho trước, mở rộng trong [from, to). */
function run(dtstart: string, rule: string, from: string, to: string, extra: string[] = []) {
  const cal = parseIcs(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:r", `DTSTART:${dtstart}`, "DURATION:PT1H", `RRULE:${rule}`, ...extra, "END:VEVENT", "END:VCALENDAR"].join("\r\n"));
  return expand(cal, Z(from), Z(to)).map((o) => iso(o.start));
}

describe("RRULE", () => {
  it("DAILY + INTERVAL + COUNT (DTSTART là lần đầu)", () => {
    expect(run("20261201T090000Z", "FREQ=DAILY;INTERVAL=2;COUNT=3", "2026-11-01T00:00:00Z", "2027-01-01T00:00:00Z"))
      .toEqual(["2026-12-01T09:00:00Z", "2026-12-03T09:00:00Z", "2026-12-05T09:00:00Z"]);
  });

  it("DAILY + UNTIL tính cả đúng mốc UNTIL", () => {
    expect(run("20261201T090000Z", "FREQ=DAILY;UNTIL=20261203T090000Z", "2026-11-01T00:00:00Z", "2027-01-01T00:00:00Z"))
      .toEqual(["2026-12-01T09:00:00Z", "2026-12-02T09:00:00Z", "2026-12-03T09:00:00Z"]);
  });

  it("WEEKLY INTERVAL=2 BYDAY=TU,TH, tuần tính theo WKST=MO", () => {
    expect(run("20261201T090000Z", "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;COUNT=5", "2026-11-01T00:00:00Z", "2027-02-01T00:00:00Z"))
      .toEqual(["2026-12-01T09:00:00Z", "2026-12-03T09:00:00Z", "2026-12-15T09:00:00Z", "2026-12-17T09:00:00Z", "2026-12-29T09:00:00Z"]);
  });

  it("WEEKLY không BYDAY → cùng thứ với DTSTART", () => {
    expect(run("20261202T090000Z", "FREQ=WEEKLY;COUNT=2", "2026-11-01T00:00:00Z", "2027-02-01T00:00:00Z"))
      .toEqual(["2026-12-02T09:00:00Z", "2026-12-09T09:00:00Z"]);
  });

  it("MONTHLY BYMONTHDAY=-1 (ngày cuối tháng)", () => {
    expect(run("20270131T090000Z", "FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3", "2027-01-01T00:00:00Z", "2027-06-01T00:00:00Z"))
      .toEqual(["2027-01-31T09:00:00Z", "2027-02-28T09:00:00Z", "2027-03-31T09:00:00Z"]);
  });

  it("MONTHLY ngày 31 bỏ qua tháng không có ngày 31", () => {
    expect(run("20270131T090000Z", "FREQ=MONTHLY;COUNT=3", "2027-01-01T00:00:00Z", "2027-12-01T00:00:00Z"))
      .toEqual(["2027-01-31T09:00:00Z", "2027-03-31T09:00:00Z", "2027-05-31T09:00:00Z"]);
  });

  it("MONTHLY BYDAY=-1FR (thứ Sáu cuối tháng)", () => {
    expect(run("20261225T090000Z", "FREQ=MONTHLY;BYDAY=-1FR;COUNT=3", "2026-12-01T00:00:00Z", "2027-06-01T00:00:00Z"))
      .toEqual(["2026-12-25T09:00:00Z", "2027-01-29T09:00:00Z", "2027-02-26T09:00:00Z"]);
  });

  it("YEARLY 29/2 chỉ rơi vào năm nhuận", () => {
    expect(run("20240229T090000Z", "FREQ=YEARLY;COUNT=2", "2024-01-01T00:00:00Z", "2033-01-01T00:00:00Z"))
      .toEqual(["2024-02-29T09:00:00Z", "2028-02-29T09:00:00Z"]);
  });

  it("YEARLY BYMONTH=11 BYDAY=4TH (Lễ Tạ ơn)", () => {
    expect(run("20261126T090000Z", "FREQ=YEARLY;BYMONTH=11;BYDAY=4TH;COUNT=2", "2026-01-01T00:00:00Z", "2028-12-31T00:00:00Z"))
      .toEqual(["2026-11-26T09:00:00Z", "2027-11-25T09:00:00Z"]);
  });

  it("EXDATE nhiều giá trị trên một dòng và RDATE thêm buổi", () => {
    expect(run("20261201T090000Z", "FREQ=DAILY;COUNT=4", "2026-11-01T00:00:00Z", "2027-01-01T00:00:00Z",
      ["EXDATE:20261202T090000Z,20261203T090000Z", "RDATE:20261210T150000Z"]))
      .toEqual(["2026-12-01T09:00:00Z", "2026-12-04T09:00:00Z", "2026-12-10T15:00:00Z"]);
  });

  it("chỉ trả lần lặp chạm cửa sổ (kể cả buổi đang diễn ra)", () => {
    expect(run("20261201T090000Z", "FREQ=DAILY", "2026-12-10T09:30:00Z", "2026-12-11T09:00:00Z"))
      .toEqual(["2026-12-10T09:00:00Z"]);
  });

  it("FREQ không hỗ trợ (HOURLY) → chỉ lần đầu", () => {
    expect(run("20261201T090000Z", "FREQ=HOURLY;COUNT=5", "2026-11-01T00:00:00Z", "2027-01-01T00:00:00Z"))
      .toEqual(["2026-12-01T09:00:00Z"]);
  });
});

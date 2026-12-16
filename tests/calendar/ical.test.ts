import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expand, parseIcs, unfoldLines } from "../../src/core/ical";

const fx = (n: string) => readFileSync(join(__dirname, "fixtures", n), "utf8");
const Z = (s: string) => Date.parse(s);

describe("unfoldLines / content lines", () => {
  it("nối dòng gập bắt đầu bằng space hoặc tab, chấp nhận CRLF và LF", () => {
    expect(unfoldLines("A:12\r\n 34\n\t56\r\nB:x")).toEqual(["A:123456", "B:x"]);
  });

  it("giải escape TEXT và giữ tham số có dấu ngoặc kép chứa ':' ';'", () => {
    const cal = parseIcs([
      "BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:a", "DTSTART:20261216T080000Z",
      'LOCATION;ALTREP="http://x/a;b:c":Phòng 1\\, tầng 2\\; cửa \\\\B\\nlối vào',
      "SUMMARY:Họp", "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n"));
    expect(cal.events[0].location).toBe("Phòng 1, tầng 2; cửa \\B\nlối vào");
  });
});

describe("parseIcs — fixture Google", () => {
  const cal = parseIcs(fx("google.ics"));

  it("đọc tên lịch, bỏ sự kiện thiếu DTSTART, không lấy DESCRIPTION của VALARM", () => {
    expect(cal.name).toBe("Công việc");
    expect(cal.events.map((e) => e.uid)).not.toContain("broken-1@google.com");
    const master = cal.events.find((e) => e.uid === "standup-1@google.com" && !e.recurrenceId)!;
    expect(master.description).toContain("https://meet.google.com/abc-defg-hij");
    expect(master.description).toContain("Họp nhanh, mỗi sáng.");
    expect(master.conference).toBe("https://meet.google.com/abc-defg-hij");
  });

  it("mở rộng RRULE tuần có EXDATE, RECURRENCE-ID dời giờ và buổi bị hủy", () => {
    const occ = expand(cal, Z("2026-12-14T00:00:00Z"), Z("2026-12-24T00:00:00Z"), { localZone: "Asia/Ho_Chi_Minh" })
      .filter((o) => o.uid === "standup-1@google.com");
    expect(occ.map((o) => new Date(o.start).toISOString())).toEqual([
      "2026-12-14T02:30:00.000Z", // T2
      "2026-12-16T07:00:00.000Z", // T4 dời sang 14:00 (+07)
      // T6 18 bị EXDATE, T2 21 bị hủy
      "2026-12-23T02:30:00.000Z",
    ]);
    expect(occ[1].title).toBe("Standup nhóm (dời chiều)");
    expect(occ[0].end - occ[0].start).toBe(30 * 60_000);
  });

  it("sự kiện cả ngày theo múi giờ máy, UTC giữ nguyên", () => {
    const occ = expand(cal, Z("2026-12-16T00:00:00Z"), Z("2026-12-19T00:00:00Z"), { localZone: "Asia/Ho_Chi_Minh" });
    const hol = occ.find((o) => o.uid === "holiday-1@google.com")!;
    expect(hol.allDay).toBe(true);
    expect(new Date(hol.start).toISOString()).toBe("2026-12-16T17:00:00.000Z");
    expect(hol.end - hol.start).toBe(86_400_000);
    const rev = occ.find((o) => o.uid === "review-1@google.com")!;
    expect(rev.start).toBe(Z("2026-12-16T08:00:00Z"));
    expect(rev.location).toBe("Phòng 3; tầng 2");
  });

  it("kết quả sắp theo giờ bắt đầu", () => {
    const occ = expand(cal, Z("2026-12-14T00:00:00Z"), Z("2026-12-24T00:00:00Z"), { localZone: "Asia/Ho_Chi_Minh" });
    const starts = occ.map((o) => o.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });
});

describe("parseIcs — fixture Outlook", () => {
  const cal = parseIcs(fx("outlook.ics"));

  it("bỏ sự kiện không có END:VEVENT, giữ phần còn lại", () => {
    expect(cal.events.map((e) => e.uid).sort()).toEqual(["040000008200E00074C5B7101A82E00800000000", "paris-weekly"]);
  });

  it("TZID kiểu Windows + MONTHLY BYDAY=2TU + UNTIL", () => {
    const occ = expand(cal, Z("2026-12-01T00:00:00Z"), Z("2027-06-01T00:00:00Z")).filter((o) => o.uid.startsWith("0400"));
    expect(occ.map((o) => new Date(o.start).toISOString())).toEqual([
      "2026-12-08T02:00:00.000Z", "2027-01-12T02:00:00.000Z", "2027-02-09T02:00:00.000Z", "2027-03-09T02:00:00.000Z",
    ]);
    expect(occ[0].end - occ[0].start).toBe(90 * 60_000);
    expect(occ[0].conference).toMatch(/^https:\/\/teams\.microsoft\.com\/l\/meetup-join\//);
  });

  it("VTIMEZONE tùy biến (quy tắc DST châu Âu) + DURATION + COUNT, qua ngày đổi giờ", () => {
    const occ = expand(cal, Z("2027-03-01T00:00:00Z"), Z("2027-05-01T00:00:00Z")).filter((o) => o.uid === "paris-weekly");
    expect(occ.map((o) => new Date(o.start).toISOString())).toEqual([
      "2027-03-22T09:00:00.000Z", "2027-03-29T08:00:00.000Z", "2027-04-05T08:00:00.000Z",
    ]);
    expect(occ[0].end - occ[0].start).toBe(45 * 60_000);
  });
});

describe("độ bền", () => {
  it("văn bản rác không ném lỗi", () => {
    expect(parseIcs("xin chào\r\n:::\r\nBEGIN:VEVENT\r\nDTSTART:abc\r\nEND:VEVENT").events).toEqual([]);
    expect(parseIcs("").events).toEqual([]);
  });

  it("giới hạn số lần lặp cho RRULE không có điểm dừng", () => {
    const cal = parseIcs("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x\r\nDTSTART:20000101T000000Z\r\nRRULE:FREQ=DAILY\r\nEND:VEVENT\r\nEND:VCALENDAR");
    const occ = expand(cal, Z("2026-12-16T00:00:00Z"), Z("2026-12-18T00:00:00Z"));
    expect(occ.length).toBe(2);
  });
});

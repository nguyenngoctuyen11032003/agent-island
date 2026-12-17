import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expand, parseDateVal, parseIcs } from "../../src/core/ical";
import { dayBuckets, toItems } from "../../src/core/calendar-model";
import { ics, iso, occ, starts, Z } from "./fixtures/m3/util";

const fx = (n: string) => readFileSync(join(__dirname, "fixtures", "m3", n), "utf8");
const at = (tz: string, wall: string) => starts(["UID:t", `DTSTART;TZID=${tz}:${wall}`], "2025-01-01T00:00:00Z", "2030-01-01T00:00:00Z")[0];

describe("M3 — TZID tên Windows và IANA", () => {
  it("SE Asia Standard Time (+7, không DST)", () => {
    expect(at("SE Asia Standard Time", "20261216T090000")).toBe("2026-12-16T02:00:00Z");
    expect(at("SE Asia Standard Time", "20270716T090000")).toBe("2027-07-16T02:00:00Z");
  });
  it("Pacific Standard Time có DST thật (PST −8 mùa đông, PDT −7 mùa hè)", () => {
    expect(at("Pacific Standard Time", "20261216T090000")).toBe("2026-12-16T17:00:00Z");
    expect(at("Pacific Standard Time", "20270701T090000")).toBe("2027-07-01T16:00:00Z");
  });
  it("múi giờ lệch nửa giờ và bán cầu nam", () => {
    expect(at("India Standard Time", "20261216T090000")).toBe("2026-12-16T03:30:00Z");
    expect(at("AUS Eastern Standard Time", "20270115T090000")).toBe("2027-01-14T22:00:00Z"); // AEDT +11
    expect(at("AUS Eastern Standard Time", "20270715T090000")).toBe("2027-07-14T23:00:00Z"); // AEST +10
  });
  it("tên Windows có ngoặc kép và khác hoa/thường vẫn nhận", () => {
    expect(starts(["UID:q", 'DTSTART;TZID="se asia standard time":20261216T090000'], "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z")).toEqual(["2026-12-16T02:00:00Z"]);
  });
  it("TZID IANA, kể cả tên cũ (Asia/Saigon, Asia/Calcutta, US/Pacific) và tiền tố /mozilla.org/", () => {
    expect(at("Asia/Ho_Chi_Minh", "20261216T090000")).toBe("2026-12-16T02:00:00Z");
    expect(at("Asia/Saigon", "20261216T090000")).toBe("2026-12-16T02:00:00Z");
    expect(at("Asia/Calcutta", "20261216T090000")).toBe("2026-12-16T03:30:00Z");
    expect(at("US/Pacific", "20261216T090000")).toBe("2026-12-16T17:00:00Z");
    expect(at("/mozilla.org/20070129_1/Asia/Tokyo", "20261216T090000")).toBe("2026-12-16T00:00:00Z");
  });
  it("DTEND dùng múi giờ khác DTSTART: thời lượng tính theo thời gian thật", () => {
    const o = occ(ics([["UID:d", "DTSTART;TZID=Asia/Tokyo:20261216T090000", "DTEND;TZID=Asia/Bangkok:20261216T080000"]]), "2026-12-16T00:00:00Z", "2026-12-17T00:00:00Z")[0]!;
    expect(iso(o.start)).toBe("2026-12-16T00:00:00Z");
    expect(iso(o.end)).toBe("2026-12-16T01:00:00Z");
  });
  it("fixture Outlook: TZID Windows trong ngoặc kép + VALARM + ATTENDEE + BUSYSTATUS + ưu tiên", () => {
    const list = expand(parseIcs(fx("outlook-windows-tz.ics")), Z("2026-12-01T00:00:00Z"), Z("2027-01-01T00:00:00Z"), { localZone: "UTC" });
    const sprint = list.find((o) => o.uid === "outlook-m3-1")!;
    expect(iso(sprint.start)).toBe("2026-12-08T02:00:00Z");
    expect(sprint.alarms).toEqual([15]);
    expect(sprint.attendees).toBe(3);
    expect(sprint.starred).toBe(true);
    expect(sprint.tentative).toBe(true);
    expect(sprint.physicalLocation).toBe(false); // "Microsoft Teams Meeting"
    const lunch = list.find((o) => o.uid === "outlook-m3-2")!;
    expect(lunch.busy).toBe(false);
    expect(lunch.physicalLocation).toBe(true);
    expect(iso(lunch.start)).toBe("2026-12-09T17:00:00Z"); // Pacific Standard Time
  });
});

describe("M3 — VTIMEZONE tự định nghĩa", () => {
  it("quy tắc DST bằng RDATE (không RRULE) cho DAYLIGHT và RRULE cho STANDARD", () => {
    const text = fx("custom-vtimezone-rdate.ics");
    const list = expand(parseIcs(text), Z("2027-01-01T00:00:00Z"), Z("2028-12-31T00:00:00Z"), { localZone: "UTC" });
    const by = (uid: string) => iso(list.find((o) => o.uid === uid)!.start);
    expect(by("rd-jan27")).toBe("2027-01-15T08:00:00Z"); // +01
    expect(by("rd-jul27")).toBe("2027-07-15T07:00:00Z"); // +02
    expect(by("rd-nov27")).toBe("2027-11-15T08:00:00Z");
    expect(by("rd-jul28")).toBe("2028-07-15T07:00:00Z");
  });

  it("LỖI THẬT: RRULE có UNTIL trong VTIMEZONE (quy tắc Mỹ trước 2007) phải dừng đúng chỗ", () => {
    const list = expand(parseIcs(fx("old-us-vtimezone.ics")), Z("2027-01-01T00:00:00Z"), Z("2028-01-01T00:00:00Z"), { localZone: "UTC" });
    const by = (uid: string) => iso(list.find((o) => o.uid === uid)!.start);
    // Quy tắc hiện hành: DST từ 14/3/2027 đến 7/11/2027. Quy tắc cũ (CN đầu tháng 4 → CN cuối tháng 10) đã hết hiệu lực.
    expect(by("us-mar20")).toBe("2027-03-20T13:00:00Z"); // EDT
    expect(by("us-apr01")).toBe("2027-04-01T13:00:00Z"); // EDT (quy tắc cũ sẽ chưa tới)
    expect(by("us-nov03")).toBe("2027-11-03T13:00:00Z"); // vẫn EDT: DST kết thúc 7/11, không phải 31/10
    expect(by("us-nov10")).toBe("2027-11-10T14:00:00Z"); // EST
  });

  it("VTIMEZONE có DTSTART năm 0001 (Exchange tùy biến) vẫn dùng được", () => {
    const text = ics([["UID:y1", "DTSTART;TZID=Năm Một:20261216T090000"]], [
      "BEGIN:VTIMEZONE", "TZID:Năm Một", "BEGIN:STANDARD", "DTSTART:00010101T000000", "TZOFFSETFROM:+0900", "TZOFFSETTO:+0900", "END:STANDARD", "END:VTIMEZONE",
    ]);
    expect(occ(text, "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z").map((o) => iso(o.start))).toEqual(["2026-12-16T00:00:00Z"]);
    expect(parseDateVal("00010101T000000")).toEqual({ kind: "local", wall: new Date("0001-01-01T00:00:00Z").getTime(), tzid: undefined });
  });

  it("TZID không có VTIMEZONE và không phải IANA/Windows → dùng giờ máy", () => {
    expect(starts(["UID:u", "DTSTART;TZID=Múi giờ không tồn tại:20261216T090000"], "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z", "Asia/Tokyo")).toEqual(["2026-12-16T00:00:00Z"]);
  });
});

describe("M3 — giờ trôi nổi (floating) theo localZone", () => {
  const f = (lz: string) => starts(["UID:f", "DTSTART:20261216T090000"], "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z", lz)[0];
  it("cùng văn bản, mỗi localZone cho một kết quả", () => {
    expect(f("Asia/Tokyo")).toBe("2026-12-16T00:00:00Z");
    expect(f("America/New_York")).toBe("2026-12-16T14:00:00Z");
    expect(f("UTC")).toBe("2026-12-16T09:00:00Z");
    expect(f("Asia/Kolkata")).toBe("2026-12-16T03:30:00Z");
  });
  it("lặp tuần floating giữ 9:00 giờ máy qua ngày đổi giờ Mỹ", () => {
    expect(starts(["UID:f", "DTSTART:20270308T090000", "RRULE:FREQ=WEEKLY;COUNT=3"], "2027-03-01T00:00:00Z", "2027-04-01T00:00:00Z", "America/New_York"))
      .toEqual(["2027-03-08T14:00:00Z", "2027-03-15T13:00:00Z", "2027-03-22T13:00:00Z"]);
  });
  it("DTSTART UTC có RRULE giữ nguyên giờ UTC (không trượt theo DST)", () => {
    expect(starts(["UID:f", "DTSTART:20270308T140000Z", "RRULE:FREQ=WEEKLY;COUNT=3"], "2027-03-01T00:00:00Z", "2027-04-01T00:00:00Z", "America/New_York"))
      .toEqual(["2027-03-08T14:00:00Z", "2027-03-15T14:00:00Z", "2027-03-22T14:00:00Z"]);
  });
});

describe("M3 — sự kiện cả ngày", () => {
  it("VALUE=DATE: DTEND loại trừ → 1 ngày; nhiều ngày; không DTEND = 1 ngày; DURATION:P3D", () => {
    const text = ics([
      ["UID:a1", "DTSTART;VALUE=DATE:20261216", "DTEND;VALUE=DATE:20261217", "SUMMARY:Một ngày"],
      ["UID:a2", "DTSTART;VALUE=DATE:20261216", "DTEND;VALUE=DATE:20261219", "SUMMARY:Ba ngày"],
      ["UID:a3", "DTSTART;VALUE=DATE:20261216", "SUMMARY:Không DTEND"],
      ["UID:a4", "DTSTART;VALUE=DATE:20261216", "DURATION:P3D", "SUMMARY:Duration"],
    ]);
    const m = new Map(occ(text, "2026-12-15T00:00:00Z", "2026-12-25T00:00:00Z", "Asia/Ho_Chi_Minh").map((o) => [o.uid, o]));
    expect(iso(m.get("a1")!.start)).toBe("2026-12-15T17:00:00Z");
    expect((m.get("a1")!.end - m.get("a1")!.start) / 3_600_000).toBe(24);
    expect((m.get("a2")!.end - m.get("a2")!.start) / 3_600_000).toBe(72);
    expect((m.get("a3")!.end - m.get("a3")!.start) / 3_600_000).toBe(24);
    expect((m.get("a4")!.end - m.get("a4")!.start) / 3_600_000).toBe(72);
    expect([...m.values()].every((o) => o.allDay)).toBe(true);
  });

  it("ngày cuối của sự kiện nhiều ngày: DTEND loại trừ nên ngày DTEND KHÔNG thuộc sự kiện", () => {
    const text = ics([["UID:a2", "DTSTART;VALUE=DATE:20261216", "DTEND;VALUE=DATE:20261218"]]);
    expect(occ(text, "2026-12-18T00:00:00Z", "2026-12-19T00:00:00Z")).toEqual([]);
    expect(occ(text, "2026-12-17T00:00:00Z", "2026-12-18T00:00:00Z")).toHaveLength(1);
  });

  it("cả ngày qua ngày đổi giờ: ngày 23 giờ và 25 giờ (New York), sự kiện đơn", () => {
    const text = ics([
      ["UID:s", "DTSTART;VALUE=DATE:20270314", "DTEND;VALUE=DATE:20270315"],
      ["UID:w", "DTSTART;VALUE=DATE:20271107", "DTEND;VALUE=DATE:20271108"],
    ]);
    const m = new Map(occ(text, "2027-03-01T00:00:00Z", "2027-12-01T00:00:00Z", "America/New_York").map((o) => [o.uid, o]));
    expect((m.get("s")!.end - m.get("s")!.start) / 3_600_000).toBe(23);
    expect((m.get("w")!.end - m.get("w")!.start) / 3_600_000).toBe(25);
  });

  it("LỖI THẬT: cả ngày LẶP qua ngày đổi giờ phải kết thúc đúng nửa đêm kế tiếp", () => {
    const text = ics([["UID:d", "DTSTART;VALUE=DATE:20270313", "RRULE:FREQ=DAILY;COUNT=3"]]);
    const list = occ(text, "2027-03-01T00:00:00Z", "2027-04-01T00:00:00Z", "America/New_York");
    expect(list.map((o) => [iso(o.start), iso(o.end)])).toEqual([
      ["2027-03-13T05:00:00Z", "2027-03-14T05:00:00Z"],
      ["2027-03-14T05:00:00Z", "2027-03-15T04:00:00Z"], // ngày 23 giờ
      ["2027-03-15T04:00:00Z", "2027-03-16T04:00:00Z"],
    ]);
  });

  it("LỖI THẬT: dayBuckets không đưa sự kiện cả ngày lặp vào cả hôm nay lẫn ngày mai vào ngày đổi giờ", () => {
    const text = ics([["UID:d", "DTSTART;VALUE=DATE:20270313", "RRULE:FREQ=DAILY;COUNT=3"]]);
    const items = toItems(occ(text, "2027-03-01T00:00:00Z", "2027-04-01T00:00:00Z", "America/New_York"), "c", "#fff");
    const now = Z("2027-03-14T15:00:00Z"); // 11:00 EDT ngày 14/3
    const bounds = [Z("2027-03-13T05:00:00Z"), Z("2027-03-14T05:00:00Z"), Z("2027-03-15T04:00:00Z"), Z("2027-03-16T04:00:00Z")];
    const dayStart = (t: number) => bounds.filter((b) => b <= t).pop() ?? bounds[0]!;
    const { today, tomorrow } = dayBuckets(items, now, dayStart);
    expect(today.map((x) => iso(x.start))).toEqual(["2027-03-14T05:00:00Z"]);
    expect(tomorrow.map((x) => iso(x.start))).toEqual(["2027-03-15T04:00:00Z"]);
  });

  it("cả ngày lặp tuần có EXDATE;VALUE=DATE", () => {
    const text = ics([["UID:e", "DTSTART;VALUE=DATE:20261201", "RRULE:FREQ=WEEKLY;COUNT=4", "EXDATE;VALUE=DATE:20261215"]]);
    expect(occ(text, "2026-11-30T00:00:00Z", "2027-02-01T00:00:00Z").map((o) => iso(o.start))).toEqual(["2026-12-01T00:00:00Z", "2026-12-08T00:00:00Z", "2026-12-22T00:00:00Z"]);
  });
});

describe("M3 — chuyển giờ mùa hè", () => {
  it("sự kiện đơn: giờ không tồn tại → dùng offset trước khi nhảy; giờ lặp đôi → lần đầu", () => {
    expect(at("Europe/Paris", "20270328T023000")).toBe("2027-03-28T01:30:00Z");
    expect(at("Europe/Paris", "20271031T023000")).toBe("2027-10-31T00:30:00Z");
    expect(at("America/New_York", "20270314T023000")).toBe("2027-03-14T07:30:00Z"); // 02:30 không tồn tại → 03:30 EDT
    expect(at("America/New_York", "20271107T013000")).toBe("2027-11-07T05:30:00Z"); // lần đầu (EDT)
  });

  it("lặp hằng ngày 02:30 qua ngày nhảy giờ xuân (Paris): lặp theo giờ tường", () => {
    expect(starts(["UID:d", "DTSTART;TZID=Europe/Paris:20270327T023000", "RRULE:FREQ=DAILY;COUNT=3"], "2027-03-01T00:00:00Z", "2027-05-01T00:00:00Z"))
      .toEqual(["2027-03-27T01:30:00Z", "2027-03-28T01:30:00Z", "2027-03-29T00:30:00Z"]);
  });

  it("lặp hằng ngày 02:30 qua ngày lùi giờ thu (giờ lặp đôi, lấy lần đầu)", () => {
    expect(starts(["UID:d", "DTSTART;TZID=Europe/Paris:20271030T023000", "RRULE:FREQ=DAILY;COUNT=3"], "2027-10-01T00:00:00Z", "2027-12-01T00:00:00Z"))
      .toEqual(["2027-10-30T00:30:00Z", "2027-10-31T00:30:00Z", "2027-11-01T01:30:00Z"]);
  });

  it("bán cầu nam (Sydney): lặp 9:00 giữ giờ tường khi DST bắt đầu 3/10/2027", () => {
    expect(starts(["UID:s", "DTSTART;TZID=Australia/Sydney:20271002T090000", "RRULE:FREQ=DAILY;COUNT=3"], "2027-09-01T00:00:00Z", "2027-11-01T00:00:00Z"))
      .toEqual(["2027-10-01T23:00:00Z", "2027-10-02T22:00:00Z", "2027-10-03T22:00:00Z"]);
  });

  it("tên Windows qua DST: lặp tuần 9:00 Pacific Standard Time qua 14/3/2027", () => {
    expect(starts(["UID:p", "DTSTART;TZID=Pacific Standard Time:20270308T090000", "RRULE:FREQ=WEEKLY;COUNT=3"], "2027-03-01T00:00:00Z", "2027-04-01T00:00:00Z"))
      .toEqual(["2027-03-08T17:00:00Z", "2027-03-15T16:00:00Z", "2027-03-22T16:00:00Z"]);
  });

  it("thời lượng của sự kiện lặp giữ nguyên qua ngày đổi giờ (giờ có DTEND)", () => {
    const list = occ(ics([["UID:d", "DTSTART;TZID=Europe/Paris:20270327T100000", "DTEND;TZID=Europe/Paris:20270327T110000", "RRULE:FREQ=DAILY;COUNT=3"]]), "2027-03-01T00:00:00Z", "2027-05-01T00:00:00Z");
    expect(list.map((o) => (o.end - o.start) / 60_000)).toEqual([60, 60, 60]);
  });
});

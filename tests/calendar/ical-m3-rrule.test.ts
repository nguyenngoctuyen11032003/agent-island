import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expand, parseIcs } from "../../src/core/ical";
import { ics, iso, naiveDailyWeekly, occ, starts, Z } from "./fixtures/m3/util";

const fx = (n: string) => readFileSync(join(__dirname, "fixtures", "m3", n), "utf8");
const R = (dtstart: string, rule: string, from = "1990-01-01T00:00:00Z", to = "2040-01-01T00:00:00Z", extra: string[] = []) =>
  starts(["UID:r", `DTSTART:${dtstart}`, "DURATION:PT1H", `RRULE:${rule}`, ...extra], from, to);
const days = (xs: string[]) => xs.map((x) => x.slice(0, 10));

describe("M3 — RRULE phức tạp", () => {
  it("BYSETPOS=-1 với BYDAY=MO..FR: ngày làm việc cuối cùng của tháng", () => {
    expect(days(R("20261231T090000Z", "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=4")))
      .toEqual(["2026-12-31", "2027-01-29", "2027-02-26", "2027-03-31"]);
  });

  it("BYSETPOS=1,-1: thứ Ba/Năm đầu và cuối tháng", () => {
    expect(days(R("20261201T090000Z", "FREQ=MONTHLY;BYDAY=TU,TH;BYSETPOS=1,-1;COUNT=4")))
      .toEqual(["2026-12-01", "2026-12-31", "2027-01-05", "2027-01-28"]);
  });

  it("WKST=MO và WKST=SU cho kết quả khác nhau (ví dụ RFC 5545)", () => {
    expect(days(R("19970805T090000Z", "FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO")))
      .toEqual(["1997-08-05", "1997-08-10", "1997-08-19", "1997-08-24"]);
    expect(days(R("19970805T090000Z", "FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU")))
      .toEqual(["1997-08-05", "1997-08-17", "1997-08-19", "1997-08-31"]);
  });

  it("BYDAY có số thứ tự: 1MO,-1FR hằng tháng", () => {
    expect(days(R("20261201T090000Z", "FREQ=MONTHLY;BYDAY=1MO,-1FR;COUNT=4"))).toEqual(["2026-12-01", "2026-12-07", "2026-12-25", "2027-01-04"]);
  });

  it("YEARLY BYDAY=20MO: thứ Hai thứ 20 của năm (ví dụ RFC 5545)", () => {
    expect(days(R("19970519T090000Z", "FREQ=YEARLY;BYDAY=20MO;COUNT=3"))).toEqual(["1997-05-19", "1998-05-18", "1999-05-17"]);
  });

  it("BYMONTHDAY âm: -2 (ngày kế cuối) và 15,-1 (giữa và cuối tháng)", () => {
    expect(days(R("20270130T090000Z", "FREQ=MONTHLY;BYMONTHDAY=-2;COUNT=3"))).toEqual(["2027-01-30", "2027-02-27", "2027-03-30"]);
    expect(days(R("20270115T090000Z", "FREQ=MONTHLY;BYMONTHDAY=15,-1;COUNT=5"))).toEqual(["2027-01-15", "2027-01-31", "2027-02-15", "2027-02-28", "2027-03-15"]);
  });

  it("LỖI THẬT: BYYEARDAY (ví dụ RFC 5545: INTERVAL=3 BYYEARDAY=1,100,200)", () => {
    expect(days(R("19970101T090000Z", "FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,200")))
      .toEqual(["1997-01-01", "1997-04-10", "1997-07-19", "2000-01-01", "2000-04-09", "2000-07-18", "2003-01-01", "2003-04-10", "2003-07-19", "2006-01-01"]);
  });

  it("BYYEARDAY=-1 là ngày cuối năm (kể cả năm nhuận)", () => {
    expect(days(R("20261231T090000Z", "FREQ=YEARLY;BYYEARDAY=-1;COUNT=3"))).toEqual(["2026-12-31", "2027-12-31", "2028-12-31"]);
    expect(days(R("20271231T090000Z", "FREQ=YEARLY;BYYEARDAY=366;COUNT=2"))).toEqual(["2027-12-31", "2028-12-31"]);
  });

  it("LỖI THẬT: BYWEEKNO (ví dụ RFC 5545: thứ Hai của tuần 20)", () => {
    expect(days(R("19970512T090000Z", "FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO;COUNT=3"))).toEqual(["1997-05-12", "1998-05-11", "1999-05-17"]);
  });

  it("BYWEEKNO không BYDAY dùng thứ của DTSTART; BYWEEKNO=53 chỉ ở năm có 53 tuần", () => {
    expect(days(R("20260105T090000Z", "FREQ=YEARLY;BYWEEKNO=2;COUNT=3"))).toEqual(["2026-01-05", "2027-01-11", "2028-01-10"]);
    expect(days(R("20201228T090000Z", "FREQ=YEARLY;BYWEEKNO=53;BYDAY=MO;COUNT=3"))).toEqual(["2020-12-28", "2026-12-28", "2032-12-27"]);
  });

  it("COUNT cùng UNTIL: dừng ở điều kiện đến trước", () => {
    expect(days(R("20261201T090000Z", "FREQ=DAILY;COUNT=10;UNTIL=20261204T090000Z"))).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(days(R("20261201T090000Z", "FREQ=DAILY;COUNT=2;UNTIL=20271204T090000Z"))).toEqual(["2026-12-01", "2026-12-02"]);
  });

  it("UNTIL kiểu DATE với sự kiện có giờ: gồm cả ngày UNTIL", () => {
    expect(days(R("20261201T090000Z", "FREQ=DAILY;UNTIL=20261203"))).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });

  it("INTERVAL: YEARLY 2 năm một lần, MONTHLY 3 tháng một lần có bỏ tháng thiếu ngày 30", () => {
    expect(days(R("20260615T090000Z", "FREQ=YEARLY;INTERVAL=2;COUNT=3"))).toEqual(["2026-06-15", "2028-06-15", "2030-06-15"]);
    expect(days(R("20261130T090000Z", "FREQ=MONTHLY;INTERVAL=3;COUNT=3"))).toEqual(["2026-11-30", "2027-05-30", "2027-08-30"]);
  });

  it("DTSTART rất cũ + INTERVAL không COUNT: bước nhảy vẫn đúng pha (so với tham chiếu ngây thơ)", () => {
    const win: [string, string] = ["2026-12-14T00:00:00Z", "2027-01-20T00:00:00Z"];
    expect(R("19900101T090000Z", "FREQ=DAILY;INTERVAL=3", ...win)).toEqual(naiveDailyWeekly("1990-01-01T09:00:00Z", 3, undefined, ...win));
    expect(R("19900102T090000Z", "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE", ...win)).toEqual(naiveDailyWeekly("1990-01-02T09:00:00Z", 0, { interval: 2, days: [1, 3] }, ...win));
    const naiveMonthly: string[] = [];
    for (let k = 0; k < 400; k++) {
      const y = 2000 + Math.floor((0 + 5 * k) / 12), m = (5 * k) % 12;
      if (new Date(Date.UTC(y, m, 31)).getUTCMonth() === m && y >= 2026 && y < 2028) naiveMonthly.push(new Date(Date.UTC(y, m, 31, 9)).toISOString().replace(".000Z", "Z"));
    }
    expect(R("20000131T090000Z", "FREQ=MONTHLY;INTERVAL=5", "2026-01-01T00:00:00Z", "2028-01-01T00:00:00Z")).toEqual(naiveMonthly);
    expect(naiveMonthly.length).toBeGreaterThan(0);
  });

  it("tháng 31 và 29/2: BYMONTHDAY=31, năm nhuận, ngày cuối tháng 2", () => {
    expect(days(R("20270131T090000Z", "FREQ=MONTHLY;BYMONTHDAY=31;COUNT=5"))).toEqual(["2027-01-31", "2027-03-31", "2027-05-31", "2027-07-31", "2027-08-31"]);
    expect(days(R("20240229T090000Z", "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;COUNT=3"))).toEqual(["2024-02-29", "2028-02-29", "2032-02-29"]);
    expect(days(R("20270228T090000Z", "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1;COUNT=3"))).toEqual(["2027-02-28", "2028-02-29", "2029-02-28"]);
  });

  it("FREQ/BY* không hỗ trợ (BYHOUR) hoặc rác → chỉ lần đầu, không ném lỗi", () => {
    expect(days(R("20261201T090000Z", "FREQ=DAILY;BYHOUR=9,17;COUNT=5"))).toEqual(["2026-12-01"]);
    expect(days(R("20261201T090000Z", "FREQ=SOMETIMES;COUNT=5"))).toEqual(["2026-12-01"]);
    expect(days(R("20261201T090000Z", "NONSENSE"))).toEqual(["2026-12-01"]);
  });

  it("INTERVAL=0, COUNT âm, tham số thiếu giá trị: bỏ tham số hỏng, vẫn mở rộng", () => {
    expect(days(R("20261201T090000Z", "FREQ=DAILY;INTERVAL=0;COUNT=3"))).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(days(R("20261201T090000Z", "FREQ=DAILY;COUNT=-4;BYDAY=;UNTIL=;WKST=", "2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"))).toEqual(["2026-12-01", "2026-12-02"]);
  });
});

describe("M3 — RRULE không được làm treo", () => {
  it("quy tắc không bao giờ khớp (30/2) + COUNT dừng nhanh, chỉ còn DTSTART", () => {
    const t0 = Date.now();
    expect(days(R("20260201T090000Z", "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30;COUNT=3"))).toEqual(["2026-02-01"]);
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it("RRULE vô hạn trên cửa sổ 300 năm: có trần số lần, không treo", () => {
    const t0 = Date.now();
    const list = occ(ics([["UID:x", "DTSTART:20000101T000000Z", "RRULE:FREQ=DAILY"]]), "1900-01-01T00:00:00Z", "2200-01-01T00:00:00Z");
    expect(list.length).toBeGreaterThan(1000);
    expect(list.length).toBeLessThanOrEqual(50_000);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("nhiều sự kiện vô hạn không vượt trần tổng số lần xuất hiện", () => {
    const evs = Array.from({ length: 200 }, (_, i) => [`UID:m${i}`, "DTSTART:20000101T000000Z", "RRULE:FREQ=DAILY"]);
    const t0 = Date.now();
    const list = occ(ics(evs), "1900-01-01T00:00:00Z", "2200-01-01T00:00:00Z");
    expect(list.length).toBeLessThanOrEqual(100_000);
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it("cửa sổ ngược/NaN không ném lỗi", () => {
    const cal = parseIcs(ics([["UID:x", "DTSTART:20261201T090000Z", "RRULE:FREQ=DAILY"]]));
    expect(expand(cal, Z("2027-01-01T00:00:00Z"), Z("2026-01-01T00:00:00Z"))).toEqual([]);
    expect(expand(cal, NaN, NaN)).toEqual([]);
  });
});

describe("M3 — EXDATE và RDATE", () => {
  const T = (extra: string[], rule = "FREQ=DAILY;COUNT=5") => starts(["UID:e", "DTSTART:20261201T090000Z", "DTEND:20261201T100000Z", `RRULE:${rule}`, ...extra], "2026-11-01T00:00:00Z", "2027-02-01T00:00:00Z");

  it("nhiều EXDATE: nhiều dòng và nhiều giá trị mỗi dòng", () => {
    expect(days(T(["EXDATE:20261202T090000Z,20261203T090000Z", "EXDATE:20261205T090000Z"]))).toEqual(["2026-12-01", "2026-12-04"]);
  });

  it("LỖI THẬT: EXDATE;VALUE=DATE trên sự kiện có giờ loại cả buổi trong ngày đó", () => {
    expect(days(T(["EXDATE;VALUE=DATE:20261203"]))).toEqual(["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-05"]);
  });

  it("EXDATE khác TZID với DTSTART (so theo thời điểm thật)", () => {
    const ev = ["UID:e", "DTSTART;TZID=Asia/Bangkok:20261201T160000", "DTEND;TZID=Asia/Bangkok:20261201T170000", "RRULE:FREQ=DAILY;COUNT=3",
      "EXDATE;TZID=America/New_York:20261202T040000"]; // 04:00 EST = 09:00Z = 16:00 Bangkok
    expect(starts(ev, "2026-11-01T00:00:00Z", "2027-02-01T00:00:00Z")).toEqual(["2026-12-01T09:00:00Z", "2026-12-03T09:00:00Z"]);
  });

  it("EXDATE UTC cho sự kiện TZID, và EXDATE floating theo giờ máy", () => {
    const ev = ["UID:e", "DTSTART;TZID=Asia/Bangkok:20261201T160000", "RRULE:FREQ=DAILY;COUNT=3", "EXDATE:20261202T090000Z"];
    expect(starts(ev, "2026-11-01T00:00:00Z", "2027-02-01T00:00:00Z")).toEqual(["2026-12-01T09:00:00Z", "2026-12-03T09:00:00Z"]);
    const ev2 = ["UID:e", "DTSTART:20261201T090000", "RRULE:FREQ=DAILY;COUNT=3", "EXDATE:20261202T090000"];
    expect(starts(ev2, "2026-11-01T00:00:00Z", "2027-02-01T00:00:00Z", "Asia/Tokyo")).toEqual(["2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"]);
  });

  it("EXDATE không khớp giờ thì không loại gì", () => {
    expect(days(T(["EXDATE:20261203T100000Z"]))).toHaveLength(5);
  });

  it("RDATE: nhiều giá trị, có TZID, trùng với lần của quy tắc thì không nhân đôi", () => {
    const list = T(["RDATE:20261210T150000Z,20261211T150000Z", "RDATE;TZID=Asia/Tokyo:20261212T180000", "RDATE:20261202T090000Z"]);
    expect(list).toEqual(["2026-12-01T09:00:00Z", "2026-12-02T09:00:00Z", "2026-12-03T09:00:00Z", "2026-12-04T09:00:00Z", "2026-12-05T09:00:00Z",
      "2026-12-10T15:00:00Z", "2026-12-11T15:00:00Z", "2026-12-12T09:00:00Z"]);
  });

  it("RDATE bị EXDATE loại; RDATE cho sự kiện không có RRULE", () => {
    expect(T(["RDATE:20261210T150000Z", "EXDATE:20261210T150000Z"]).some((s) => s.startsWith("2026-12-10"))).toBe(false);
    expect(starts(["UID:o", "DTSTART:20261201T090000Z", "RDATE:20261208T090000Z"], "2026-11-01T00:00:00Z", "2027-02-01T00:00:00Z")).toEqual(["2026-12-01T09:00:00Z", "2026-12-08T09:00:00Z"]);
  });

  it("RDATE ở TZID có DST dùng giờ tường (Paris, mùa hè)", () => {
    expect(starts(["UID:o", "DTSTART;TZID=Europe/Paris:20270601T090000", "RDATE;TZID=Europe/Paris:20271201T090000"], "2027-01-01T00:00:00Z", "2028-01-01T00:00:00Z"))
      .toEqual(["2027-06-01T07:00:00Z", "2027-12-01T08:00:00Z"]);
  });
});

describe("M3 — DURATION và không DTEND", () => {
  const dur = (lines: string[]) => occ(ics([["UID:d", ...lines]]), "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z").map((o) => (o.end - o.start) / 60_000);
  it("DURATION thay DTEND (giờ, ngày, tuần, tổ hợp)", () => {
    expect(dur(["DTSTART:20261216T090000Z", "DURATION:PT45M"])).toEqual([45]);
    expect(dur(["DTSTART:20261216T090000Z", "DURATION:P1DT2H"])).toEqual([26 * 60]);
    expect(dur(["DTSTART:20261216T090000Z", "DURATION:P1W"])).toEqual([7 * 24 * 60]);
  });
  it("DTEND ưu tiên hơn DURATION; DURATION hỏng → 0", () => {
    expect(dur(["DTSTART:20261216T090000Z", "DTEND:20261216T100000Z", "DURATION:PT5M"])).toEqual([60]);
    expect(dur(["DTSTART:20261216T090000Z", "DURATION:abc"])).toEqual([0]);
  });
  it("không DTEND và không DURATION: sự kiện có giờ dài 0 phút nhưng vẫn hiện; sự kiện lặp giữ DURATION", () => {
    expect(dur(["DTSTART:20261216T090000Z"])).toEqual([0]);
    expect(dur(["DTSTART:20261216T090000Z", "DURATION:PT30M", "RRULE:FREQ=DAILY;COUNT=3"])).toEqual([30, 30, 30]);
  });
});

describe("M3 — RECURRENCE-ID", () => {
  const master = ["UID:m", "DTSTART:20261207T090000Z", "DTEND:20261207T100000Z", "RRULE:FREQ=WEEKLY;COUNT=5", "SUMMARY:Gốc", "LOCATION:Phòng A"];
  const run = (ovs: string[][], from = "2026-12-01T00:00:00Z", to = "2027-02-01T00:00:00Z") =>
    occ(ics([master, ...ovs]), from, to).map((o) => `${iso(o.start)}|${(o.end - o.start) / 60_000}|${o.title}|${o.location}`);

  it("sửa riêng một lần (đổi tiêu đề, địa điểm, giữ giờ)", () => {
    expect(run([["UID:m", "RECURRENCE-ID:20261214T090000Z", "DTSTART:20261214T090000Z", "DTEND:20261214T100000Z", "SUMMARY:Đặc biệt", "LOCATION:Phòng B"]])).toEqual([
      "2026-12-07T09:00:00Z|60|Gốc|Phòng A", "2026-12-14T09:00:00Z|60|Đặc biệt|Phòng B", "2026-12-21T09:00:00Z|60|Gốc|Phòng A",
      "2026-12-28T09:00:00Z|60|Gốc|Phòng A", "2027-01-04T09:00:00Z|60|Gốc|Phòng A",
    ]);
  });

  it("dời giờ và đổi thời lượng một lần; lần gốc không còn", () => {
    expect(run([["UID:m", "RECURRENCE-ID:20261214T090000Z", "DTSTART:20261215T140000Z", "DTEND:20261215T153000Z", "SUMMARY:Dời"]]).slice(0, 3)).toEqual([
      "2026-12-07T09:00:00Z|60|Gốc|Phòng A", "2026-12-15T14:00:00Z|90|Dời|", "2026-12-21T09:00:00Z|60|Gốc|Phòng A",
    ]);
  });

  it("buổi bị dời ra ngoài cửa sổ biến mất; buổi dời từ ngoài vào trong xuất hiện", () => {
    const out = [["UID:m", "RECURRENCE-ID:20261214T090000Z", "DTSTART:20270301T090000Z", "DTEND:20270301T100000Z", "SUMMARY:Xa"]];
    expect(run(out, "2026-12-10T00:00:00Z", "2026-12-20T00:00:00Z")).toEqual([]);
    expect(run(out, "2027-02-25T00:00:00Z", "2027-03-05T00:00:00Z")).toEqual(["2027-03-01T09:00:00Z|60|Xa|"]);
  });

  it("RECURRENCE-ID có TZID, khớp thời điểm của lần UTC", () => {
    expect(run([["UID:m", "RECURRENCE-ID;TZID=Asia/Bangkok:20261214T160000", "DTSTART:20261214T090000Z", "DTEND:20261214T100000Z", "SUMMARY:Khớp TZ"]])[1]).toBe("2026-12-14T09:00:00Z|60|Khớp TZ|");
  });

  it("buổi sửa riêng bị CANCELLED thì lần đó biến mất, các lần khác còn", () => {
    const r = run([["UID:m", "RECURRENCE-ID:20261214T090000Z", "DTSTART:20261214T090000Z", "STATUS:CANCELLED"]]);
    expect(r).toHaveLength(4);
    expect(r.some((x) => x.startsWith("2026-12-14"))).toBe(false);
  });

  it("LỖI THẬT: RANGE=THISANDFUTURE áp dụng giờ mới và tiêu đề cho mọi lần từ đó trở đi", () => {
    const r = run([["UID:m", "RECURRENCE-ID;RANGE=THISANDFUTURE:20261221T090000Z", "DTSTART:20261221T100000Z", "DTEND:20261221T113000Z", "SUMMARY:Từ nay", "LOCATION:Phòng C"]]);
    expect(r).toEqual([
      "2026-12-07T09:00:00Z|60|Gốc|Phòng A", "2026-12-14T09:00:00Z|60|Gốc|Phòng A",
      "2026-12-21T10:00:00Z|90|Từ nay|Phòng C", "2026-12-28T10:00:00Z|90|Từ nay|Phòng C", "2027-01-04T10:00:00Z|90|Từ nay|Phòng C",
    ]);
  });

  it("THISANDFUTURE kết hợp sửa riêng một lần sau đó: lần riêng thắng", () => {
    const r = run([
      ["UID:m", "RECURRENCE-ID;RANGE=THISANDFUTURE:20261221T090000Z", "DTSTART:20261221T100000Z", "DTEND:20261221T110000Z", "SUMMARY:Từ nay"],
      ["UID:m", "RECURRENCE-ID:20261228T090000Z", "DTSTART:20261228T120000Z", "DTEND:20261228T130000Z", "SUMMARY:Riêng"],
    ]);
    expect(r.map((x) => x.split("|").slice(0, 3).join("|"))).toEqual([
      "2026-12-07T09:00:00Z|60|Gốc", "2026-12-14T09:00:00Z|60|Gốc", "2026-12-21T10:00:00Z|60|Từ nay", "2026-12-28T12:00:00Z|60|Riêng", "2027-01-04T10:00:00Z|60|Từ nay",
    ]);
  });

  it("THISANDFUTURE giữ giờ tường qua DST (Paris) khi dời 1 giờ", () => {
    const text = ics([
      ["UID:p", "DTSTART;TZID=Europe/Paris:20270315T090000", "DTEND;TZID=Europe/Paris:20270315T100000", "RRULE:FREQ=WEEKLY;COUNT=4", "SUMMARY:Gốc"],
      ["UID:p", "RECURRENCE-ID;TZID=Europe/Paris;RANGE=THISANDFUTURE:20270322T090000", "DTSTART;TZID=Europe/Paris:20270322T100000", "DTEND;TZID=Europe/Paris:20270322T110000", "SUMMARY:Muộn"],
    ]);
    // 28/3/2027 là ngày đổi giờ mùa hè Paris; các lần 22/3 (CET) và 29/3, 5/4 (CEST)
    expect(occ(text, "2027-03-01T00:00:00Z", "2027-05-01T00:00:00Z").map((o) => `${iso(o.start)}|${o.title}`)).toEqual([
      "2027-03-15T08:00:00Z|Gốc", "2027-03-22T09:00:00Z|Muộn", "2027-03-29T08:00:00Z|Muộn", "2027-04-05T08:00:00Z|Muộn",
    ]);
  });

  it("cả ngày: RECURRENCE-ID;VALUE=DATE sửa một lần", () => {
    const text = ics([
      ["UID:ad", "DTSTART;VALUE=DATE:20261201", "RRULE:FREQ=DAILY;COUNT=3", "SUMMARY:Gốc"],
      ["UID:ad", "RECURRENCE-ID;VALUE=DATE:20261202", "DTSTART;VALUE=DATE:20261202", "SUMMARY:Sửa"],
    ]);
    expect(occ(text, "2026-11-30T00:00:00Z", "2026-12-10T00:00:00Z").map((o) => o.title)).toEqual(["Gốc", "Sửa", "Gốc"]);
  });

  it("buổi sửa riêng không có sự kiện gốc vẫn hiện (như một sự kiện đơn)", () => {
    expect(occ(ics([["UID:lone", "RECURRENCE-ID:20261214T090000Z", "DTSTART:20261214T100000Z", "SUMMARY:Mồ côi"]]), "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z").map((o) => o.title)).toEqual(["Mồ côi"]);
  });

  it("fixture kiểu Apple: THISANDFUTURE + EXDATE + sửa riêng trong một tệp", () => {
    const list = expand(parseIcs(fx("apple-thisandfuture.ics")), Z("2026-12-01T00:00:00Z"), Z("2027-02-01T00:00:00Z"), { localZone: "UTC" });
    expect(list.map((o) => `${iso(o.start)}|${o.title}`)).toEqual([
      "2026-12-02T01:00:00Z|Họp tuần", "2026-12-16T02:00:00Z|Họp tuần (giờ mới)", "2027-01-13T02:00:00Z|Họp tuần (giờ mới)", "2027-01-27T02:00:00Z|Họp tuần (giờ mới)",
    ]);
  });
});

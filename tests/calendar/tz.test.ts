import { describe, expect, it } from "vitest";
import { WINDOWS_ZONES, expand, parseIcs, resolveZone, wallToUtc, windowsZoneToIana } from "../../src/core/ical";

const Z = (s: string) => Date.parse(s);
const W = (y: number, mo: number, d: number, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi);

describe("múi giờ", () => {
  it("tên Windows → IANA, mọi giá trị trong bảng là IANA hợp lệ", () => {
    expect(windowsZoneToIana("SE Asia Standard Time")).toBe("Asia/Bangkok");
    expect(windowsZoneToIana("W. Europe Standard Time")).toBe("Europe/Berlin");
    expect(windowsZoneToIana("Pacific Standard Time")).toBe("America/Los_Angeles");
    expect(windowsZoneToIana("Không có")).toBeUndefined();
    const known = new Set([...Intl.supportedValuesOf("timeZone"), "UTC", "Etc/UTC"]);
    for (const iana of Object.values(WINDOWS_ZONES)) expect(() => new Intl.DateTimeFormat("en", { timeZone: iana }), iana).not.toThrow();
    expect(Object.keys(WINDOWS_ZONES).length).toBeGreaterThan(100);
    expect(known.size).toBeGreaterThan(300);
  });

  it("resolveZone: IANA, Windows, tiền tố /mozilla.org/, giờ máy khi không biết", () => {
    expect(resolveZone("Europe/Paris", {}, "UTC").offset(Z("2027-07-01T00:00:00Z"))).toBe(2 * 3600_000);
    expect(resolveZone("Tokyo Standard Time", {}, "UTC").offset(0)).toBe(9 * 3600_000);
    expect(resolveZone("/mozilla.org/20070129_1/Europe/Paris", {}, "UTC").offset(Z("2027-01-01T00:00:00Z"))).toBe(3600_000);
    expect(resolveZone("Hoàn toàn lạ", {}, "Asia/Ho_Chi_Minh").offset(0)).toBe(8 * 3600_000); // lịch sử: 1970 là +08
    expect(resolveZone(undefined, {}, "Asia/Ho_Chi_Minh").offset(Z("2026-12-16T00:00:00Z"))).toBe(7 * 3600_000);
  });

  it("wallToUtc: giờ không tồn tại (nhảy xuôi) dùng offset trước khi nhảy", () => {
    const paris = resolveZone("Europe/Paris", {}, "UTC");
    // 28/3/2027 02:30 Paris không tồn tại → 03:30 CEST = 01:30Z
    expect(new Date(wallToUtc(W(2027, 3, 28, 2, 30), paris)).toISOString()).toBe("2027-03-28T01:30:00.000Z");
  });

  it("wallToUtc: giờ lặp (lùi) lấy lần đầu", () => {
    const paris = resolveZone("Europe/Paris", {}, "UTC");
    // 31/10/2027 02:30 xảy ra 2 lần → lần đầu là CEST (+2) = 00:30Z
    expect(new Date(wallToUtc(W(2027, 10, 31, 2, 30), paris)).toISOString()).toBe("2027-10-31T00:30:00.000Z");
  });

  it("sự kiện lặp tuần theo TZID giữ giờ tường qua DST (New York)", () => {
    const cal = parseIcs(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:ny", "DTSTART;TZID=America/New_York:20270301T090000",
      "DTEND;TZID=America/New_York:20270301T093000", "RRULE:FREQ=WEEKLY;COUNT=3", "END:VEVENT", "END:VCALENDAR"].join("\r\n"));
    const occ = expand(cal, Z("2027-02-01T00:00:00Z"), Z("2027-04-01T00:00:00Z"));
    // DST Mỹ bắt đầu 14/3/2027
    expect(occ.map((o) => new Date(o.start).toISOString())).toEqual([
      "2027-03-01T14:00:00.000Z", "2027-03-08T14:00:00.000Z", "2027-03-15T13:00:00.000Z",
    ]);
  });

  it("VTIMEZONE tùy biến có quy tắc nhỏ nhất: chỉ STANDARD không RRULE", () => {
    const cal = parseIcs(["BEGIN:VCALENDAR", "BEGIN:VTIMEZONE", "TZID:Giờ riêng", "BEGIN:STANDARD", "DTSTART:16010101T000000",
      "TZOFFSETFROM:+0530", "TZOFFSETTO:+0530", "END:STANDARD", "END:VTIMEZONE", "BEGIN:VEVENT", "UID:a",
      "DTSTART;TZID=Giờ riêng:20261216T120000", "END:VEVENT", "END:VCALENDAR"].join("\r\n"));
    const occ = expand(cal, Z("2026-12-16T00:00:00Z"), Z("2026-12-17T00:00:00Z"));
    expect(new Date(occ[0].start).toISOString()).toBe("2026-12-16T06:30:00.000Z");
  });

  it("DTSTART kiểu floating (không Z, không TZID) theo giờ máy", () => {
    const cal = parseIcs("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:f\r\nDTSTART:20261216T090000\r\nEND:VEVENT\r\nEND:VCALENDAR");
    const occ = expand(cal, Z("2026-12-15T00:00:00Z"), Z("2026-12-17T00:00:00Z"), { localZone: "Asia/Tokyo" });
    expect(new Date(occ[0].start).toISOString()).toBe("2026-12-16T00:00:00.000Z");
  });
});

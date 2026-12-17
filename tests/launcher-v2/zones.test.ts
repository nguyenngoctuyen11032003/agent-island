import { describe, expect, it } from "vitest";
import { findZone, formatOffset, offsetMinutes, parseZoneQuery, resolveZones, zonedToUtc } from "../../src/core/lnc-zones";

// 2026-05-12 03:00 UTC (mùa hè Bắc bán cầu)
const NOW = Date.UTC(2026, 4, 12, 3, 0);
const O = { now: NOW, vi: true, localZone: "Asia/Ho_Chi_Minh" };

describe("zones: bảng thành phố", () => {
  it("tên có/không dấu, từ khóa, IANA", () => {
    expect(findZone("Hà Nội")?.iana).toBe("Asia/Ho_Chi_Minh");
    expect(findZone("saigon")?.iana).toBe("Asia/Ho_Chi_Minh");
    expect(findZone("NYC")?.iana).toBe("America/New_York");
    expect(findZone("Luân Đôn")?.iana).toBe("Europe/London");
    expect(findZone("Asia/Tokyo")?.iana).toBe("Asia/Tokyo");
    expect(findZone("Mars/Olympus")).toBeNull();
    expect(findZone("zzz")).toBeNull();
  });
  it("resolveZones bỏ trùng và khóa lạ", () => expect(resolveZones(["tokyo", "osaka", "???", "london"]).map((z) => z.iana)).toEqual(["Asia/Tokyo", "Europe/London"]));
});

describe("zones: tính giờ (Intl)", () => {
  it("độ lệch và định dạng", () => {
    expect(offsetMinutes(NOW, "Asia/Tokyo")).toBe(540);
    expect(offsetMinutes(NOW, "Asia/Kolkata")).toBe(330);
    expect(offsetMinutes(NOW, "America/New_York")).toBe(-240); // EDT
    expect(offsetMinutes(Date.UTC(2026, 0, 12), "America/New_York")).toBe(-300); // EST
    expect(formatOffset(330)).toBe("UTC+5:30");
    expect(formatOffset(-240)).toBe("UTC-4");
  });
  it("zonedToUtc đúng qua ranh giới giờ mùa hè", () => {
    expect(new Date(zonedToUtc(2026, 5, 12, 9, 0, "Asia/Ho_Chi_Minh")).toISOString()).toBe("2026-05-12T02:00:00.000Z");
    expect(new Date(zonedToUtc(2026, 7, 1, 9, 0, "America/New_York")).toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(new Date(zonedToUtc(2026, 12, 1, 9, 0, "America/New_York")).toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });
});

describe("parseZoneQuery", () => {
  it("time <thành phố>", () => {
    const r = parseZoneQuery("time tokyo", O)!;
    expect(r.kind).toBe("now");
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ time: "12:00", offset: "UTC+9", dayDiff: 0 });
    expect(r.lines[0]!.zone.iana).toBe("Asia/Tokyo");
  });
  it("giờ London / mấy giờ ở New York / what time in sydney", () => {
    expect(parseZoneQuery("giờ london", O)!.lines[0]!.time).toBe("04:00");
    expect(parseZoneQuery("mấy giờ ở new york", O)!.lines[0]!.time).toBe("23:00");
    expect(parseZoneQuery("what time in sydney", O)!.lines[0]!.time).toBe("13:00");
    expect(parseZoneQuery("time in tokyo, london", O)!.lines.map((l) => l.time)).toEqual(["12:00", "04:00"]);
  });
  it("time trần: bộ mặc định hoặc theo cài đặt", () => {
    expect(parseZoneQuery("time", O)!.lines.length).toBe(4);
    expect(parseZoneQuery("time", { ...O, zones: ["tokyo", "paris"] })!.lines.map((l) => l.zone.label)).toEqual(["Tokyo", "Paris"]);
  });
  it("đổi giờ giữa hai nơi", () => {
    const r = parseZoneQuery("9am hanoi in tokyo", O)!;
    expect(r.kind).toBe("convert");
    expect(r.lines[0]).toMatchObject({ time: "11:00", dayDiff: 0 });
    expect(r.source).toContain("09:00");
    const r2 = parseZoneQuery("15h hà nội sang london", O)!;
    expect(r2.lines[0]!.time).toBe("09:00"); // London BST = UTC+1, Hà Nội UTC+7
    const r3 = parseZoneQuery("11pm london to tokyo", O)!;
    expect(r3.lines[0]).toMatchObject({ time: "07:00", dayDiff: 1 });
    expect(parseZoneQuery("9:30 new york to hanoi", O)!.lines[0]!.time).toBe("20:30");
  });
  it("tên thành phố trần chỉ khớp khi có trong cài đặt zones", () => {
    expect(parseZoneQuery("tokyo", O)).toBeNull();
    expect(parseZoneQuery("tokyo", { ...O, zones: ["tokyo"], allowBareCity: true })!.lines[0]!.time).toBe("12:00");
    expect(parseZoneQuery("paris", { ...O, zones: ["tokyo"], allowBareCity: true })).toBeNull();
  });
  it("không bắt nhầm", () => {
    for (const q of ["", "timer 5", "time zzz", "9am nowhere in tokyo", "timeline", "giờ vàng", "chrome", "25h hanoi to tokyo"]) expect(parseZoneQuery(q, O), q).toBeNull();
  });
});

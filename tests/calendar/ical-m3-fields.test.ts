import { describe, expect, it } from "vitest";
import { expand, parseIcs } from "../../src/core/ical";
import { ics, iso, occ, Z } from "./fixtures/m3/util";

const base = ["UID:f1", "DTSTART:20261216T090000Z", "DTEND:20261216T100000Z", "SUMMARY:Họp"];
const one = (extra: string[], baseLines = base) => occ(ics([[...baseLines, ...extra]]), "2026-12-16T00:00:00Z", "2026-12-17T00:00:00Z")[0]!;
const alarm = (trigger: string, extra: string[] = []) => ["BEGIN:VALARM", ...extra, trigger, "END:VALARM"];

describe("M3 — VALARM → alarms", () => {
  it("TRIGGER tương đối âm quy ra phút, loại trùng, tăng dần", () => {
    const o = one([...alarm("TRIGGER:-PT1H", ["ACTION:DISPLAY"]), ...alarm("TRIGGER:-PT10M", ["ACTION:DISPLAY"]), ...alarm("TRIGGER:-P1D", ["ACTION:DISPLAY"]), ...alarm("TRIGGER:-PT10M", ["ACTION:AUDIO"])]);
    expect(o.alarms).toEqual([10, 60, 1440]);
  });

  it("không có VALARM → mảng rỗng (luôn là mảng)", () => {
    expect(one([]).alarms).toEqual([]);
  });

  it("bỏ ACTION:NONE, bỏ nhắc SAU giờ bắt đầu, giữ nhắc đúng giờ (PT0S → 0)", () => {
    const o = one([...alarm("TRIGGER:-PT5M", ["ACTION:NONE"]), ...alarm("TRIGGER:PT15M", ["ACTION:DISPLAY"]), ...alarm("TRIGGER:PT0S", ["ACTION:DISPLAY"])]);
    expect(o.alarms).toEqual([0]);
    expect(Object.is(o.alarms[0], 0)).toBe(true);
  });

  it("TRIGGER tuyệt đối (VALUE=DATE-TIME) = giờ bắt đầu − mốc", () => {
    const o = one([...alarm("TRIGGER;VALUE=DATE-TIME:20261216T083000Z", ["ACTION:DISPLAY"]), ...alarm("TRIGGER;VALUE=DATE-TIME:20261216T091500Z")]);
    expect(o.alarms).toEqual([30]); // mốc sau giờ bắt đầu bị bỏ
  });

  it("RELATED=END: tính từ giờ kết thúc (chỉ giữ khi vẫn trước giờ bắt đầu)", () => {
    // sự kiện 60 phút: -PT5M so với END = 55 phút SAU giờ bắt đầu → bỏ; -PT90M so với END = 30 phút trước
    const o = one([...alarm("TRIGGER;RELATED=END:-PT5M"), ...alarm("TRIGGER;RELATED=END:-PT90M")]);
    expect(o.alarms).toEqual([30]);
  });

  it("tuần/ngày/giờ/giây cộng dồn, làm tròn giây về phút nguyên", () => {
    const o = one([...alarm("TRIGGER:-P1W"), ...alarm("TRIGGER:-P1DT2H"), ...alarm("TRIGGER:-PT90S")]);
    expect(o.alarms).toEqual([2, 1560, 10080]);
  });

  it("TRIGGER hỏng bị bỏ, VALARM khác vẫn dùng", () => {
    const o = one([...alarm("TRIGGER:-XYZ"), ...alarm("TRIGGER:-PT20M")]);
    expect(o.alarms).toEqual([20]);
  });

  it("VALARM không làm hỏng trường của sự kiện (DESCRIPTION/SUMMARY/DTSTART trong VALARM bị bỏ qua)", () => {
    const o = one([...alarm("TRIGGER:-PT5M", ["ACTION:DISPLAY", "DESCRIPTION:Nhắc: đừng quên", "SUMMARY:Nhắc", "DTSTART:20200101T000000Z"])], [...base, "DESCRIPTION:Mô tả thật"]);
    expect(o.title).toBe("Họp");
    expect(o.description).toBe("Mô tả thật");
    expect(o.start).toBe(Z("2026-12-16T09:00:00Z"));
    expect(o.alarms).toEqual([5]);
  });

  it("sự kiện lặp: nhắc tương đối áp cho từng lần, nhắc tuyệt đối chỉ ở lần nằm gần mốc", () => {
    const text = ics([["UID:r1", "DTSTART:20261201T090000Z", "DTEND:20261201T100000Z", "RRULE:FREQ=DAILY;COUNT=3",
      ...alarm("TRIGGER:-PT10M"), ...alarm("TRIGGER;VALUE=DATE-TIME:20261201T084500Z")]]);
    const list = occ(text, "2026-11-30T00:00:00Z", "2026-12-10T00:00:00Z");
    expect(list.map((o) => o.alarms)).toEqual([[10, 15], [10], [10]]);
  });

  it("buổi bị sửa riêng (RECURRENCE-ID) dùng VALARM của chính nó", () => {
    const text = ics([
      ["UID:r2", "DTSTART:20261201T090000Z", "DTEND:20261201T100000Z", "RRULE:FREQ=DAILY;COUNT=2", ...alarm("TRIGGER:-PT10M")],
      ["UID:r2", "RECURRENCE-ID:20261202T090000Z", "DTSTART:20261202T090000Z", "DTEND:20261202T100000Z", ...alarm("TRIGGER:-PT45M")],
    ]);
    expect(occ(text, "2026-11-30T00:00:00Z", "2026-12-10T00:00:00Z").map((o) => o.alarms)).toEqual([[10], [45]]);
  });

  it("tối đa vài chục mốc nhắc, không treo với tệp có hàng nghìn VALARM", () => {
    const many: string[] = [];
    for (let i = 1; i <= 3000; i++) many.push(...alarm(`TRIGGER:-PT${i}M`));
    const o = one(many);
    expect(o.alarms.length).toBeLessThanOrEqual(50);
    expect(o.alarms).toEqual([...o.alarms].sort((a, b) => a - b));
  });
});

describe("M3 — attendees, tentative, starred", () => {
  it("attendees đếm ATTENDEE (không đếm ORGANIZER), bỏ trùng", () => {
    const o = one(["ORGANIZER;CN=An:mailto:an@example.test", "ATTENDEE;CN=Bình;PARTSTAT=ACCEPTED:mailto:binh@example.test",
      "ATTENDEE;CN=Chi:mailto:chi@example.test", "ATTENDEE:mailto:CHI@example.test", 'ATTENDEE;CN="Dũng, Văn":mailto:dung@example.test']);
    expect(o.attendees).toBe(3);
    expect(one([]).attendees).toBe(0);
  });

  it("tentative chỉ khi STATUS:TENTATIVE", () => {
    expect(one(["STATUS:TENTATIVE"]).tentative).toBe(true);
    expect(one(["STATUS:CONFIRMED"]).tentative).toBe(false);
    expect(one([]).tentative).toBe(false);
  });

  it("starred khi PRIORITY 1–4 (1 cao nhất); 0, 5–9, rác thì không", () => {
    const pr = (v: string) => one([`PRIORITY:${v}`]).starred;
    expect([pr("1"), pr("2"), pr("3"), pr("4")]).toEqual([true, true, true, true]);
    expect([pr("0"), pr("5"), pr("9"), pr("cao"), pr("")]).toEqual([false, false, false, false, false]);
    expect(one([]).starred).toBe(false);
  });

  it("STATUS:CANCELLED vẫn bị bỏ (sự kiện đơn và cả chuỗi)", () => {
    expect(occ(ics([[...base, "STATUS:CANCELLED"]]), "2026-12-16T00:00:00Z", "2026-12-17T00:00:00Z")).toEqual([]);
    expect(occ(ics([[...base, "RRULE:FREQ=DAILY;COUNT=3", "STATUS:CANCELLED"]]), "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z")).toEqual([]);
  });
});

describe("M3 — busy tôn trọng TRANSP và BUSYSTATUS", () => {
  const busy = (extra: string[]) => one(extra).busy;
  it("mặc định bận; TRANSP:TRANSPARENT → rảnh", () => {
    expect(busy([])).toBe(true);
    expect(busy(["TRANSP:OPAQUE"])).toBe(true);
    expect(busy(["TRANSP:TRANSPARENT"])).toBe(false);
  });
  it("X-MICROSOFT-CDO-BUSYSTATUS:FREE → rảnh; BUSY/TENTATIVE/OOF → bận", () => {
    expect(busy(["X-MICROSOFT-CDO-BUSYSTATUS:FREE"])).toBe(false);
    expect(busy(["X-MICROSOFT-CDO-BUSYSTATUS:free"])).toBe(false);
    expect(busy(["X-MICROSOFT-CDO-BUSYSTATUS:BUSY"])).toBe(true);
    expect(busy(["X-MICROSOFT-CDO-BUSYSTATUS:TENTATIVE"])).toBe(true);
    expect(busy(["X-MICROSOFT-CDO-BUSYSTATUS:OOF"])).toBe(true);
  });
  it("TRANSP:OPAQUE nhưng BUSYSTATUS:FREE vẫn rảnh (một trong hai là đủ)", () => {
    expect(busy(["TRANSP:OPAQUE", "X-MICROSOFT-CDO-BUSYSTATUS:FREE"])).toBe(false);
  });
});

describe("M3 — physicalLocation", () => {
  const phys = (loc: string | undefined) => one(loc === undefined ? [] : [`LOCATION:${loc}`]).physicalLocation;
  it("địa điểm thật → true", () => {
    expect(phys("Phòng 3, tầng 2, 12 Lê Lợi")).toBe(true);
    expect(phys("Highlands Coffee")).toBe(true);
    expect(phys("Phòng họp A (https://maps.example.test/x)")).toBe(true);
  });
  it("rỗng, khoảng trắng, không có LOCATION → false", () => {
    expect(phys(undefined)).toBe(false);
    expect(phys("")).toBe(false);
    expect(phys("   ")).toBe(false);
  });
  it("URL thuần → false", () => {
    expect(phys("https://example.test/room/1")).toBe(false);
    expect(phys("http://example.test")).toBe(false);
    expect(phys("tel:+84900000000")).toBe(false);
  });
  it("link họp (Teams/Meet/Zoom/Webex), kể cả lẫn chữ, và nhãn họp trực tuyến → false", () => {
    expect(phys("https://meet.google.com/abc-defg-hij")).toBe(false);
    expect(phys("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0")).toBe(false);
    expect(phys("Phòng 5; https://zoom.us/j/123456789")).toBe(false);
    expect(phys("Microsoft Teams Meeting")).toBe(false);
    expect(phys("Zoom Meeting")).toBe(false);
    expect(phys("Google Meet")).toBe(false);
    expect(phys("Online")).toBe(false);
  });
});

describe("M3 — hợp đồng Occurrence", () => {
  it("mọi Occurrence đều có đủ trường mới đúng kiểu, kể cả sự kiện cả ngày và buổi lặp", () => {
    const text = ics([
      ["UID:a", "DTSTART;VALUE=DATE:20261216", "SUMMARY:Cả ngày"],
      ["UID:b", "DTSTART:20261216T090000Z", "RRULE:FREQ=DAILY;COUNT=2", "SUMMARY:Lặp"],
    ]);
    for (const o of expand(parseIcs(text), Z("2026-12-15T00:00:00Z"), Z("2026-12-20T00:00:00Z"), { localZone: "UTC" })) {
      expect(Array.isArray(o.alarms)).toBe(true);
      expect(typeof o.attendees).toBe("number");
      expect(typeof o.tentative).toBe("boolean");
      expect(typeof o.starred).toBe("boolean");
      expect(typeof o.physicalLocation).toBe("boolean");
      expect(iso(o.start)).toMatch(/Z$/);
    }
  });
});

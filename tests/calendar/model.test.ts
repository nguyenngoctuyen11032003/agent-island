import { describe, expect, it } from "vitest";
import type { Occurrence } from "../../src/core/ical";
import {
  activeReminders, applyPrivacy, currentMeeting, dayBuckets, maskUrl, nextBackoffMs, nextWakeAt, normalizeIcalUrl,
  pruneDismissed, toItems, upcoming, type CalItem,
} from "../../src/core/calendar-model";

const MIN = 60_000;
const T0 = Date.parse("2026-12-16T02:00:00Z"); // 09:00 giờ VN

const occ = (o: Partial<Occurrence> & { start: number }): Occurrence => ({
  uid: "u1", end: o.start + 30 * MIN, allDay: false, title: "Họp", location: "", url: "", conference: "", description: "", busy: true, ...o,
});
const items = (...os: Occurrence[]) => toItems(os, "c1", "#4f8cff");

describe("normalizeIcalUrl", () => {
  it("webcal:// và webcals:// → https://", () => {
    expect(normalizeIcalUrl("  webcal://p12-caldav.icloud.com/published/2/ABCDEF ")).toEqual({ ok: true, url: "https://p12-caldav.icloud.com/published/2/ABCDEF" });
    expect(normalizeIcalUrl("webcals://x.example/a.ics")).toEqual({ ok: true, url: "https://x.example/a.ics" });
  });
  it.each([
    ["", "empty"], ["http://calendar.google.com/a.ics", "scheme"], ["file:///C:/a.ics", "scheme"], ["javascript:alert(1)", "scheme"],
    ["https://u:p@calendar.google.com/a.ics", "credentials"], ["https://", "invalid"], ["https://a b.com/x", "invalid"],
    ["https://x.com/" + "a".repeat(3000), "too_long"],
  ])("từ chối %s", (input, error) => {
    expect(normalizeIcalUrl(input)).toEqual({ ok: false, error });
  });
});

describe("maskUrl", () => {
  it("không để lộ phần bí mật của link Google/Outlook/iCloud", () => {
    const g = "https://calendar.google.com/calendar/ical/me%40gmail.com/private-0123456789abcdef/basic.ics";
    const o = "https://outlook.office365.com/owa/calendar/1b2c@contoso.com/SECRETTOKEN123/calendar.ics";
    const i = "https://p12-caldav.icloud.com/published/2/MTIzNDU2Nzg5SECRET";
    expect(maskUrl(g)).toBe("https://calendar.google.com/••••/basic.ics");
    expect(maskUrl(o)).toBe("https://outlook.office365.com/••••/calendar.ics");
    expect(maskUrl(i)).toBe("https://p12-caldav.icloud.com/••••");
    for (const [u, m] of [[g, maskUrl(g)], [o, maskUrl(o)], [i, maskUrl(i)]]) {
      expect(m).not.toContain("private-"); expect(m).not.toContain("SECRET"); expect(m).not.toContain("gmail"); expect(u).not.toBe(m);
    }
    expect(maskUrl("https://x.com/a.ics?token=abc")).toBe("https://x.com/••••/a.ics");
    expect(maskUrl("không phải url")).toBe("••••");
  });
});

describe("toItems", () => {
  it("trích link họp theo thứ tự ưu tiên, không giữ mô tả, khóa gồm lịch + uid + giờ", () => {
    const [it0] = items(occ({ start: T0, conference: "https://meet.google.com/abc-defg-hij", description: "https://us02web.zoom.us/j/1 bí mật nội bộ", location: "P.3" }));
    expect(it0.key).toBe(`c1|u1|${T0}`);
    expect(it0.join).toEqual({ url: "https://meet.google.com/abc-defg-hij", service: "meet" });
    expect(JSON.stringify(it0)).not.toContain("bí mật nội bộ");
    expect(it0.color).toBe("#4f8cff");
  });
  it("dùng link trong DESCRIPTION khi không có trường khác; link giả bị bỏ", () => {
    expect(items(occ({ start: T0, description: "Zoom: https://us02web.zoom.us/j/9." }))[0].join?.service).toBe("zoom");
    expect(items(occ({ start: T0, location: "https://meet.google.com.evil.io/x" }))[0].join).toBeUndefined();
  });
});

describe("nhắc họp", () => {
  const a = items(occ({ uid: "a", start: T0 + 10 * MIN }), occ({ uid: "b", start: T0 + 3 * MIN }), occ({ uid: "allday", start: T0, allDay: true, end: T0 + 1440 * MIN }));

  it("chỉ nhắc sự kiện có giờ trong [start − N phút, start + 10 phút)", () => {
    expect(activeReminders(a, T0, 5, new Set()).map((x) => x.uid)).toEqual(["b"]);
    expect(activeReminders(a, T0 + 6 * MIN, 5, new Set()).map((x) => x.uid)).toEqual(["b", "a"]);
    expect(activeReminders(a, T0 + 14 * MIN, 5, new Set()).map((x) => x.uid)).toEqual(["a"]);
    expect(activeReminders(a, T0 + 25 * MIN, 5, new Set())).toEqual([]);
  });
  it("N = 0 tắt nhắc", () => {
    expect(activeReminders(a, T0 + 3 * MIN, 0, new Set())).toEqual([]);
  });
  it("đã bỏ qua thì không nhắc lại; dời giờ → khóa mới → nhắc lại; hủy → biến mất", () => {
    const dismissed = new Set([`c1|u1|${T0 + 3 * MIN}`]);
    expect(activeReminders(items(occ({ start: T0 + 3 * MIN })), T0, 5, dismissed)).toEqual([]);
    expect(activeReminders(items(occ({ start: T0 + 4 * MIN })), T0, 5, dismissed).length).toBe(1); // dời 1 phút
    expect(activeReminders(items(), T0, 5, new Set())).toEqual([]); // đã hủy (không còn trong lịch)
  });
  it("nextWakeAt: mốc thay đổi kế tiếp", () => {
    expect(nextWakeAt(a, T0, 5)).toBe(T0 + 1 * MIN); // b tới T-2: nhắc lên mức khẩn
    expect(nextWakeAt(a, T0 + 1 * MIN, 5)).toBe(T0 + 3 * MIN); // b bắt đầu
    expect(nextWakeAt(a, T0 + 3 * MIN, 5)).toBe(T0 + 5 * MIN); // a vào cửa sổ nhắc
    expect(nextWakeAt([], T0, 5)).toBeUndefined();
  });
  it("pruneDismissed bỏ khóa đã cũ hơn 1 ngày", () => {
    const s = pruneDismissed(new Set([`c1|x|${T0 - 2 * 1440 * MIN}`, `c1|y|${T0}`, "rác"]), T0);
    expect([...s]).toEqual([`c1|y|${T0}`]);
  });
});

describe("đang họp", () => {
  it("chỉ sự kiện có giờ, bận, đang diễn ra; ưu tiên cái có link họp", () => {
    const list = items(
      occ({ uid: "free", start: T0 - 10 * MIN, busy: false }),
      occ({ uid: "allday", start: T0 - 60 * MIN, allDay: true, end: T0 + 1000 * MIN }),
      occ({ uid: "plain", start: T0 - 5 * MIN }),
      occ({ uid: "meet", start: T0 - 1 * MIN, conference: "https://meet.google.com/abc-defg-hij" }),
    );
    expect(currentMeeting(list, T0)?.uid).toBe("meet");
    expect(currentMeeting(list, T0 + 40 * MIN)).toBeUndefined();
  });
});

describe("dayBuckets / upcoming / privacy", () => {
  const dayStart = (t: number) => t - ((t + 7 * 3600_000) % 86_400_000); // ngày theo giờ VN
  const list = items(
    occ({ uid: "past", start: T0 - 120 * MIN }),
    occ({ uid: "now", start: T0 - 10 * MIN, title: "Họp lương" }),
    occ({ uid: "later", start: T0 + 300 * MIN }),
    occ({ uid: "tmr", start: T0 + 24 * 60 * MIN }),
    occ({ uid: "next-week", start: T0 + 7 * 24 * 60 * MIN }),
  );

  it("chia hôm nay / ngày mai theo ngày địa phương, bỏ buổi đã xong", () => {
    const b = dayBuckets(list, T0, dayStart);
    expect(b.today.map((x) => x.uid)).toEqual(["now", "later"]);
    expect(b.tomorrow.map((x) => x.uid)).toEqual(["tmr"]);
  });
  it("upcoming(giờ) cho Trợ lý: dữ liệu tối thiểu, gồm buổi đang diễn ra", () => {
    const u = upcoming(list, T0, 6);
    expect(u.map((x) => x.title)).toEqual(["Họp lương", "Họp"]);
    expect(Object.keys(u[0]).sort()).toEqual(["allDay", "end", "joinService", "location", "start", "title"]);
  });
  it("chế độ riêng tư thay tiêu đề + địa điểm, giữ giờ và link họp", () => {
    const p = applyPrivacy(items(occ({ start: T0, title: "Họp lương", location: "P. Giám đốc", conference: "https://meet.google.com/abc-defg-hij" })), true, "Bận");
    expect(p[0].title).toBe("Bận"); expect(p[0].location).toBe(""); expect(p[0].join?.service).toBe("meet");
    expect(applyPrivacy(list, false, "Bận")).toBe(list);
  });
});

describe("nextBackoffMs", () => {
  it("bình thường 15 phút; lỗi liên tiếp 1, 2, 4… tối đa 60 phút", () => {
    expect(nextBackoffMs(0, 15)).toBe(15 * MIN);
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((n) => nextBackoffMs(n, 15) / MIN)).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
  });
});

export type { CalItem };

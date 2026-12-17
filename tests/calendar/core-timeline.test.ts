import { describe, expect, it } from "vitest";
import type { CalItem } from "../../src/core/calendar-model";
import type { ActiveReminder, Conflict, TaskItem } from "../../src/core/calendar-types";
import { afterMeetingHint, afterMeetingWakeAt, buildPrepareCard, buildTimeline, prepareCardDue } from "../../src/core/calendar-timeline";

const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
const T0 = Date.parse("2026-12-16T02:00:00Z"); // 09:00 VN
const dayStartOf = (t: number) => t - ((t + 7 * HOUR) % DAY); // ngày theo giờ VN
const D0 = dayStartOf(T0); // 00:00 VN thứ Tư
function mk(uid: string, startMin: number, durMin: number, o: Partial<CalItem> = {}): CalItem {
  const start = T0 + startMin * MIN;
  return { key: `c1|${uid}|${start}`, calId: "c1", uid, start, end: start + durMin * MIN, allDay: false, title: `T-${uid}`, location: "", color: "#4f8cff", busy: true, ...o };
}
const task = (id: string, due: number | null, o: Partial<TaskItem> = {}): TaskItem => ({ id, accountId: "acc", list: "Việc", title: `V-${id}`, due, done: false, updatedAt: 0, ...o });
const build = (items: CalItem[], o: Partial<Parameters<typeof buildTimeline>[0]> = {}) =>
  buildTimeline({ items, tasks: [], reminders: [], conflicts: [], now: T0, dayStartOf, ...o });
const ids = (e: ReturnType<typeof build>) => e.map((x) => (x.type === "task" ? x.id : x.type === "reminder" ? `r:${x.key.split("|")[1]}` : x.key.split("|")[1]));

describe("buildTimeline", () => {
  it("chỉ hôm nay, sắp theo giờ; cả ngày ở đầu; kèm đủ trường của sự kiện", () => {
    const a = mk("a", 60, 30), b = mk("b", -30, 30), day = mk("day", -540, 1440, { allDay: true, start: D0, end: D0 + DAY });
    const tomorrow = mk("tmr", 24 * 60, 30), yesterday = mk("yes", -24 * 60, 30);
    const r = build([a, tomorrow, b, yesterday, day]);
    expect(ids(r)).toEqual(["day", "b", "a"]);
    expect(r[0]).toMatchObject({ type: "event", allDay: true, at: D0 });
    expect(r[2]).toEqual({ type: "event", key: a.key, at: a.start, end: a.end, title: "T-a", allDay: false, color: "#4f8cff", join: false, conflict: false, tentative: false, response: "none" });
  });
  it("giữ cả sự kiện đã xong trong ngày (UI tự làm mờ); bỏ sự kiện đã kết thúc hôm qua", () => {
    expect(ids(build([mk("done", -120, 30), mk("old", -24 * 60, 30)]))).toEqual(["done"]);
  });
  it("sự kiện qua nửa đêm: thuộc hôm nay nếu còn kéo vào hôm nay; sự kiện bắt đầu sát nửa đêm sau không thuộc", () => {
    const overnight = mk("on", -(9 * 60 + 30), 120); // 23:30 hôm qua → 01:30 hôm nay
    const nextNight = mk("nn", 15 * 60, 60); // 00:00 ngày mai
    expect(ids(build([overnight, nextNight]))).toEqual(["on"]);
  });
  it("sự kiện cả ngày: chỉ ngày của nó (end là nửa đêm kế, loại trừ)", () => {
    const y = mk("y", 0, 0, { allDay: true, start: D0 - DAY, end: D0 });
    const t = mk("t", 0, 0, { allDay: true, start: D0, end: D0 + DAY });
    const n = mk("n", 0, 0, { allDay: true, start: D0 + DAY, end: D0 + 2 * DAY });
    expect(ids(build([y, t, n]))).toEqual(["t"]);
  });
  it("đánh dấu xung đột, link họp, tentative, response", () => {
    const a = mk("a", 0, 60, { join: { url: "https://zoom.us/j/1", service: "zoom" } }), b = mk("b", 30, 60, { response: "tentative" }), c = mk("c", 200, 30, { tentative: true, response: "accepted" });
    const conflicts: Conflict[] = [{ a: a.key, b: b.key, overlapStart: b.start, overlapEnd: a.end }];
    const r = build([a, b, c], { conflicts }) as Array<Extract<ReturnType<typeof build>[number], { type: "event" }>>;
    expect(r.map((x) => x.conflict)).toEqual([true, true, false]);
    expect(r[0].join).toBe(true);
    expect(r.map((x) => x.tentative)).toEqual([false, true, true]);
    expect(r[2].response).toBe("accepted");
  });
  it("việc: có hạn hôm nay chen theo giờ; không hạn ở cuối; hạn ngày khác không hiện; quá hạn chưa xong hiện đầu phần có giờ", () => {
    const e = mk("e", 60, 30);
    const tasks = [
      task("nodue", null), task("nodue-done", null, { done: true }),
      task("t10", T0 + 90 * MIN), task("tmr", D0 + DAY + HOUR), task("late", D0 - 2 * HOUR), task("late-done", D0 - 2 * HOUR, { done: true }),
    ];
    const r = build([e], { tasks });
    expect(ids(r)).toEqual(["late", "e", "t10", "nodue", "nodue-done"]);
    expect(r.find((x) => x.type === "task" && x.id === "nodue")).toEqual({ type: "task", id: "nodue", accountId: "acc", at: null, title: "V-nodue", done: false, list: "Việc" });
  });
  it("nhắc đã đặt: một dòng tại giờ nhắc áp dụng; bỏ nhắc của sự kiện không còn trong danh sách", () => {
    const a = mk("a", 30, 30);
    const rem = (key: string, offsetMin: number, stage: ActiveReminder["stage"]): ActiveReminder => ({ key, stage, offsetMin, priority: 2, presence: "brief", sound: false, breaksQuiet: false, travelMin: 0 });
    const r = build([a], { reminders: [rem(a.key, 10, "early"), rem("c1|ghost|1", 2, "imminent")] });
    expect(r.filter((x) => x.type === "reminder")).toEqual([{ type: "reminder", key: a.key, at: a.start - 10 * MIN, title: "T-a", stage: "early" }]);
    expect(ids(r)).toEqual(["r:a", "a"]);
    const started = build([a], { reminders: [{ ...rem(a.key, -1, "started"), travelMin: 0 }] }).find((x) => x.type === "reminder");
    expect(started).toMatchObject({ at: a.start, stage: "started" });
  });
  it("nhắc tính cả thời gian di chuyển", () => {
    const a = mk("a", 60, 30);
    const rr = build([a], { reminders: [{ key: a.key, stage: "early", offsetMin: 10, priority: 2, presence: "brief", sound: false, breaksQuiet: false, travelMin: 15 }] });
    expect(rr.find((x) => x.type === "reminder")).toMatchObject({ at: a.start - 25 * MIN });
  });
  it("cùng giờ: sự kiện trước, rồi nhắc, rồi việc; ổn định theo khóa", () => {
    const a = mk("a", 60, 30), b = mk("b", 60, 30);
    const r = build([b, a], { tasks: [task("t", a.start)], reminders: [{ key: a.key, stage: "now", offsetMin: 0, priority: 4, presence: "hold", sound: true, breaksQuiet: true, travelMin: 0 }] });
    expect(ids(r)).toEqual(["a", "b", "r:a", "t"]);
  });
  it("mặc định dayStartOf là ngày địa phương của máy; thuần và không đổi đầu vào", () => {
    const x = mk("x", 0, 30);
    const items = [x]; const s = JSON.stringify(items);
    const d = new Date(T0); d.setHours(0, 0, 0, 0);
    const r = buildTimeline({ items: [{ ...x, start: d.getTime() + HOUR, end: d.getTime() + 2 * HOUR, key: "k" }, { ...x, start: d.getTime() - HOUR, end: d.getTime() - HOUR / 2, key: "k2" }], tasks: [], reminders: [], conflicts: [], now: T0 });
    expect(r.map((e) => (e.type === "event" ? e.key : ""))).toEqual(["k"]);
    expect(buildTimeline({ items, tasks: [], reminders: [], conflicts: [], now: T0, dayStartOf })).toEqual(buildTimeline({ items, tasks: [], reminders: [], conflicts: [], now: T0, dayStartOf }));
    expect(JSON.stringify(items)).toBe(s);
  });
});

describe("buildPrepareCard", () => {
  const it0 = mk("a", 5, 30, { attendees: 4 });
  const L = (url: string, label = "Tài liệu") => ({ label, url });
  it("dữ liệu cơ bản của thẻ", () => {
    const c = buildPrepareCard(it0, { inboxHints: [{ senderName: "An", unread: 2 }], links: [L("https://docs.example.com/d/1", "Kế hoạch")] });
    expect(c).toEqual({ key: it0.key, title: "T-a", start: it0.start, attendees: 4, links: [{ label: "Kế hoạch", url: "https://docs.example.com/d/1" }], inboxHints: [{ senderName: "An", unread: 2 }] });
  });
  it("chỉ https; bỏ http, javascript, file, data, rác", () => {
    const c = buildPrepareCard(it0, { inboxHints: [], links: [L("http://a.com/x"), L("javascript:alert(1)"), L("file:///C:/a"), L("data:text/html,x"), L("không phải url"), L("https://ok.com/x")] });
    expect(c.links.map((x) => x.url)).toEqual(["https://ok.com/x"]);
  });
  it("bỏ link có userinfo, bỏ link có khóa bí mật trong tham số, bỏ chuỗi quá 300 ký tự", () => {
    const c = buildPrepareCard(it0, {
      inboxHints: [], links: [
        L("https://user:pass@a.com/x"), L("https://user@a.com/x"), L("https://a.com/x?token=abc"), L("https://a.com/x?ok=1&access_token=z"), L("https://a.com/x?Password=1"),
        L("https://a.com/" + "a".repeat(300)), L("https://a.com/ok", "x".repeat(301)), L("https://a.com/fine?usp=sharing"),
      ],
    });
    expect(c.links.map((x) => x.url)).toEqual(["https://a.com/fine?usp=sharing"]);
  });
  it("URL đúng 300 ký tự còn giữ; tối đa 5 link, bỏ trùng, giữ thứ tự", () => {
    const exact = "https://a.com/" + "a".repeat(300 - "https://a.com/".length);
    expect(exact.length).toBe(300);
    const c = buildPrepareCard(it0, { inboxHints: [], links: [L(exact), ...Array.from({ length: 8 }, (_, i) => L(`https://a.com/${i}`)), L(exact)] });
    expect(c.links.length).toBe(5);
    expect(c.links[0].url).toBe(exact);
    expect(c.links.slice(1).map((x) => x.url)).toEqual(["https://a.com/0", "https://a.com/1", "https://a.com/2", "https://a.com/3"]);
  });
  it("nhãn rỗng lấy tên miền; nhãn dài bị rút gọn; ký tự điều khiển bị bỏ", () => {
    const c = buildPrepareCard(it0, { inboxHints: [], links: [L("https://docs.example.com/x", ""), L("https://a.com/2", "N".repeat(200)), L("https://a.com/3", "A\u0000B\nC")] });
    expect(c.links[0].label).toBe("docs.example.com");
    expect(c.links[1].label.length).toBeLessThanOrEqual(80);
    expect(c.links[2].label).toBe("A B C");
  });
  it("gợi ý Hộp thư: bỏ mục rỗng/âm, tối đa 5, tên rút gọn; attendees thiếu = 0", () => {
    const hints = [{ senderName: "A", unread: 1 }, { senderName: "", unread: 3 }, { senderName: "B", unread: 0 }, { senderName: "C", unread: -2 }, ...Array.from({ length: 8 }, (_, i) => ({ senderName: `N${i}`, unread: i + 1 })), { senderName: "L".repeat(300), unread: 1 }];
    const c = buildPrepareCard(mk("z", 0, 30), { inboxHints: hints, links: [] });
    expect(c.attendees).toBe(0);
    expect(c.inboxHints.length).toBe(5);
    expect(c.inboxHints.every((h) => h.unread > 0 && h.senderName.length > 0 && h.senderName.length <= 80)).toBe(true);
    expect(c.inboxHints[0]).toEqual({ senderName: "A", unread: 1 });
  });
  it("prepareCardDue: trong 5 phút trước giờ bắt đầu, sự kiện có giờ, không từ chối", () => {
    const a = mk("p", 60, 30);
    expect(prepareCardDue(a, a.start - 5 * MIN)).toBe(true);
    expect(prepareCardDue(a, a.start - 5 * MIN - 1)).toBe(false);
    expect(prepareCardDue(a, a.start)).toBe(false);
    expect(prepareCardDue({ ...a, response: "declined" }, a.start - MIN)).toBe(false);
    expect(prepareCardDue({ ...a, allDay: true }, a.start - MIN)).toBe(false);
  });
});

describe("afterMeetingHint", () => {
  const a = mk("m", 0, 30, { title: "Họp nhóm" });
  it("trong 10 phút sau khi kết thúc", () => {
    expect(afterMeetingHint(a, a.end - 1)).toBeNull();
    expect(afterMeetingHint(a, a.end)).toEqual({ key: a.key, title: "Họp nhóm", endedAt: a.end, until: a.end + 10 * MIN });
    expect(afterMeetingHint(a, a.end + 10 * MIN - 1)).not.toBeNull();
    expect(afterMeetingHint(a, a.end + 10 * MIN)).toBeNull();
  });
  it("chỉ cho họp (bận hoặc có link), không cho từ chối, cả ngày", () => {
    expect(afterMeetingHint({ ...a, busy: false }, a.end)).toBeNull();
    expect(afterMeetingHint({ ...a, busy: false, join: { url: "https://zoom.us/j/1", service: "zoom" } }, a.end)).not.toBeNull();
    expect(afterMeetingHint({ ...a, response: "declined" }, a.end)).toBeNull();
    expect(afterMeetingHint({ ...a, allDay: true }, a.end)).toBeNull();
  });
  it("afterMeetingWakeAt: mốc kế tiếp kết thúc hoặc hết 10 phút", () => {
    const b = mk("b", 100, 30);
    expect(afterMeetingWakeAt([a, b], a.start)).toBe(a.end);
    expect(afterMeetingWakeAt([a, b], a.end)).toBe(a.end + 10 * MIN);
    expect(afterMeetingWakeAt([a, b], a.end + 10 * MIN)).toBe(b.end);
    expect(afterMeetingWakeAt([a], a.end + 10 * MIN)).toBeUndefined();
  });
});

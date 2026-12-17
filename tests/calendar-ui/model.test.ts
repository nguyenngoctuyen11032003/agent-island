import { describe, expect, it } from "vitest";
import type { CalendarState, CalItem } from "../../src/core/calendar-model";
import type { Conflict, TimelineEntry } from "../../src/core/calendar-types";
import {
  afterMeeting, agoParts, conflictLines, conflictsSoon, entryKey, groupTimeline, mergeM3State, notMeetingTarget, offlineInfo,
  pickHero, reminderFor, safeLinks, shouldPrepare, SNOOZE_CHOICES, snoozeKey, todayStatus,
} from "../../src/renderer/calendar/m3-model";

const MIN = 60_000;
const NOW = new Date(2026, 0, 5, 10, 0, 0).getTime();
type Ev = Extract<TimelineEntry, { type: "event" }>;
const ev = (p: Partial<Ev> & { key: string }): Ev => ({ type: "event", at: NOW, end: NOW + 30 * MIN, title: p.key, allDay: false, color: "#4f8cff", join: false, conflict: false, tentative: false, response: "accepted", ...p });
const task = (p: Partial<Extract<TimelineEntry, { type: "task" }>> & { id: string }): TimelineEntry => ({ type: "task", accountId: "a", at: null, title: p.id, done: false, list: "L", ...p });
const state = (p: Partial<CalendarState> = {}): CalendarState => ({ calendars: [], items: [], reminders: [], inMeeting: false, loading: false, encryption: true, running: true, now: NOW, ...p });

describe("groupTimeline", () => {
  it("chia cả ngày / đã qua / đang diễn ra / sắp tới / việc không giờ và sắp theo giờ", () => {
    const g = groupTimeline([
      ev({ key: "late", at: NOW + 120 * MIN, end: NOW + 150 * MIN }),
      ev({ key: "past", at: NOW - 90 * MIN, end: NOW - 60 * MIN }),
      ev({ key: "now", at: NOW - 10 * MIN, end: NOW + 20 * MIN }),
      ev({ key: "all", allDay: true, at: NOW - 5 * 3600_000, end: NOW + 5 * 3600_000 }),
      ev({ key: "soon", at: NOW + 30 * MIN, end: NOW + 60 * MIN }),
      task({ id: "free" }),
      task({ id: "due", at: NOW + 45 * MIN }),
    ], NOW);
    expect(g.allDay.map(entryKey)).toEqual(["event:all"]);
    expect(g.past.map(entryKey)).toEqual(["event:past"]);
    expect(g.live.map(entryKey)).toEqual(["event:now"]);
    expect(g.upcoming.map(entryKey)).toEqual(["event:soon", "task:a:due", "event:late"]);
    expect(g.anytime.map(entryKey)).toEqual(["task:a:free"]);
  });
  it("việc đã xong có hạn trong quá khứ nằm ở 'đã qua'; việc quá hạn chưa xong vẫn ở 'sắp tới'", () => {
    const g = groupTimeline([task({ id: "d", at: NOW - 3600_000, done: true }), task({ id: "o", at: NOW - 3600_000 })], NOW);
    expect(g.past.map(entryKey)).toEqual(["task:a:d"]);
    expect(g.upcoming.map(entryKey)).toEqual(["task:a:o"]);
  });
  it("nhắc vừa tới giờ còn hiện, nhắc đã cũ quá 10 phút thì vào 'đã qua'", () => {
    const g = groupTimeline([
      { type: "reminder", key: "r1", at: NOW - 2 * MIN, title: "r1", stage: "now" },
      { type: "reminder", key: "r2", at: NOW - 30 * MIN, title: "r2", stage: "started" },
    ], NOW);
    expect(g.upcoming.map(entryKey)).toEqual(["reminder:r1"]);
    expect(g.past.map(entryKey)).toEqual(["reminder:r2"]);
  });
  it("danh sách rỗng cho nhóm rỗng, không ném lỗi", () => {
    const g = groupTimeline([], NOW);
    expect(g.allDay.length + g.past.length + g.live.length + g.upcoming.length + g.anytime.length).toBe(0);
  });
});

describe("pickHero", () => {
  it("ưu tiên buổi state.meetingKey, rồi buổi đang diễn ra, rồi buổi sắp bắt đầu trong 30 phút", () => {
    const entries = [ev({ key: "a", at: NOW - 5 * MIN, end: NOW + 25 * MIN }), ev({ key: "b", at: NOW - 20 * MIN, end: NOW + 10 * MIN }), ev({ key: "c", at: NOW + 10 * MIN })];
    expect(pickHero(entries, state({ meetingKey: "b" }), NOW)).toMatchObject({ phase: "live", entry: { key: "b" } });
    expect(pickHero(entries, state(), NOW)).toMatchObject({ phase: "live", entry: { key: "a" } });
    expect(pickHero([ev({ key: "c", at: NOW + 10 * MIN })], state(), NOW)).toMatchObject({ phase: "soon", entry: { key: "c" } });
  });
  it("sự kiện xa hơn 30 phút (không được nhắc) không thành thẻ nổi bật; được nhắc thì có", () => {
    const far = [ev({ key: "far", at: NOW + 45 * MIN })];
    expect(pickHero(far, state(), NOW)).toBeNull();
    expect(pickHero(far, state({ reminders: ["far"] }), NOW)?.phase).toBe("soon");
  });
  it("bỏ qua sự kiện cả ngày", () => {
    expect(pickHero([ev({ key: "x", allDay: true, at: NOW - 3600_000, end: NOW + 3600_000 })], state(), NOW)).toBeNull();
  });
});

describe("xung đột", () => {
  const items = [{ key: "a", title: "Họp A" }, { key: "b", title: "Họp B" }] as CalItem[];
  const c: Conflict = { a: "a", b: "b", overlapStart: NOW + 5 * MIN, overlapEnd: NOW + 20 * MIN };
  it("conflictLines ghép tiêu đề từ items, thiếu thì để trống", () => {
    expect(conflictLines([c, { ...c, b: "zzz" }], items)).toEqual([
      { id: "a|b", aTitle: "Họp A", bTitle: "Họp B", start: c.overlapStart, end: c.overlapEnd },
      { id: "a|zzz", aTitle: "Họp A", bTitle: "", start: c.overlapStart, end: c.overlapEnd },
    ]);
  });
  it("conflictsSoon: chỉ xung đột bắt đầu trong 10 phút tới hoặc đang diễn ra, bỏ cái đã hết", () => {
    const later: Conflict = { a: "a", b: "c", overlapStart: NOW + 60 * MIN, overlapEnd: NOW + 90 * MIN };
    const over: Conflict = { a: "x", b: "y", overlapStart: NOW - 40 * MIN, overlapEnd: NOW - 10 * MIN };
    const now: Conflict = { a: "m", b: "n", overlapStart: NOW - 5 * MIN, overlapEnd: NOW + 5 * MIN };
    expect(conflictsSoon([c, later, over, now], NOW).map((x) => x.a)).toEqual(["a", "m"]);
  });
});

describe("nhắc và 'Tôi không họp'", () => {
  it("reminderFor tìm theo khóa trong activeReminders", () => {
    const r = { key: "k", stage: "soon", offsetMin: 2, priority: 4, presence: "hold", sound: true, breaksQuiet: true, travelMin: 0 } as const;
    expect(reminderFor(state({ activeReminders: [r] }), "k")).toEqual(r);
    expect(reminderFor(state({ activeReminders: [r] }), "z")).toBeUndefined();
    expect(reminderFor(state(), "k")).toBeUndefined();
    expect(reminderFor(null, "k")).toBeUndefined();
  });
  it("notMeetingTarget chỉ có khi đang đoán họp (possible/certain), bản cũ dùng inMeeting", () => {
    expect(notMeetingTarget(state({ meetingKey: "m", meetingCertainty: "possible" }))).toBe("m");
    expect(notMeetingTarget(state({ meetingKey: "m", meetingCertainty: "certain" }))).toBe("m");
    expect(notMeetingTarget(state({ meetingKey: "m", meetingCertainty: "none" }))).toBeNull();
    expect(notMeetingTarget(state({ meetingKey: "m", inMeeting: true }))).toBe("m");
    expect(notMeetingTarget(state({ inMeeting: true }))).toBeNull();
    expect(notMeetingTarget(null)).toBeNull();
  });
  it("lựa chọn hoãn: 1, 5, 10 phút và 'khi tôi rảnh'", () => {
    expect([...SNOOZE_CHOICES]).toEqual([1, 5, 10, "free"]);
    expect(SNOOZE_CHOICES.map(snoozeKey)).toEqual(["snooze_1", "snooze_5", "snooze_10", "snooze_free"]);
  });
});

describe("thời gian và gợi ý", () => {
  it("agoParts: vừa xong / phút / giờ + phút", () => {
    expect(agoParts(0)).toEqual({ unit: "now", h: 0, m: 0 });
    expect(agoParts(12)).toEqual({ unit: "min", h: 0, m: 12 });
    expect(agoParts(60)).toEqual({ unit: "hm", h: 1, m: 0 });
    expect(agoParts(125)).toEqual({ unit: "hm", h: 2, m: 5 });
    expect(agoParts(-3)).toEqual({ unit: "now", h: 0, m: 0 });
  });
  it("shouldPrepare: từ 5 phút trước giờ họp tới 2 phút sau", () => {
    const s = NOW + 5 * MIN;
    expect(shouldPrepare(s, NOW - 1)).toBe(false);
    expect(shouldPrepare(s, NOW)).toBe(true);
    expect(shouldPrepare(s, s + MIN)).toBe(true);
    expect(shouldPrepare(s, s + 3 * MIN)).toBe(false);
  });
  it("afterMeeting: họp vừa kết thúc trong 15 phút, chưa bỏ qua; bỏ qua sự kiện cả ngày", () => {
    const e = [ev({ key: "old", at: NOW - 80 * MIN, end: NOW - 40 * MIN }), ev({ key: "just", at: NOW - 40 * MIN, end: NOW - 5 * MIN }), ev({ key: "all", allDay: true, at: NOW - 3600_000, end: NOW - MIN })];
    expect(afterMeeting(e, NOW, new Set())?.key).toBe("just");
    expect(afterMeeting(e, NOW, new Set(["just"]))).toBeUndefined();
  });
  it("safeLinks: chỉ https, tối đa 5, bỏ trùng, có host; không nhận javascript:/http:", () => {
    const links = safeLinks([
      { label: "Kế hoạch", url: "https://docs.example.com/d/abc?token=SECRET" },
      { label: "x", url: "javascript:alert(1)" }, { label: "y", url: "http://insecure.example.com" },
      { label: "", url: "https://sheet.example.com/s" }, { label: "dup", url: "https://docs.example.com/d/abc?token=SECRET" },
      ...[1, 2, 3, 4, 5].map((i) => ({ label: `l${i}`, url: `https://e${i}.example.com/` })),
    ]);
    expect(links.length).toBe(5);
    expect(links[0]).toMatchObject({ label: "Kế hoạch", host: "docs.example.com" });
    expect(links[1]).toMatchObject({ label: "sheet.example.com", host: "sheet.example.com" });
    expect(links.some((l) => !l.url.startsWith("https://"))).toBe(false);
  });
});

describe("trạng thái chung", () => {
  it("todayStatus: loading → ready → error; lỗi nhưng đã có dữ liệu cũ thì vẫn ready", () => {
    expect(todayStatus({ loaded: false, failed: false })).toBe("loading");
    expect(todayStatus({ loaded: true, failed: false })).toBe("ready");
    expect(todayStatus({ loaded: false, failed: true })).toBe("error");
    expect(todayStatus({ loaded: true, failed: true })).toBe("ready");
  });
  it("offlineInfo: tài khoản offline-cache hoặc lịch lỗi mạng còn dữ liệu cũ; needs-auth liệt kê riêng", () => {
    expect(offlineInfo(state()).offline).toBe(false);
    const acc = (status: "ok" | "offline-cache" | "needs-auth") => ({ id: status, provider: "google" as const, label: status, status, scopes: ["read" as const], calendars: [] });
    const s = state({ accounts: [acc("ok"), acc("offline-cache"), acc("needs-auth")] });
    const o = offlineInfo(s);
    expect(o.offline).toBe(true);
    expect(o.needsAuth.map((a) => a.id)).toEqual(["needs-auth"]);
    const ical = state({ calendars: [{ id: "c", name: "c", color: "#fff", enabled: true, masked: "", status: "error", error: "network", stale: true, lastOk: NOW - 1000, count: 1 }] });
    expect(offlineInfo(ical)).toMatchObject({ offline: true, since: NOW - 1000 });
  });
  it("mergeM3State dùng trường của state nếu có, không thì dữ liệu tải riêng, không thì rỗng", () => {
    const m = { key: "m", title: "M", start: 1, end: 2, minutesAgo: 1, ongoing: false, joinable: false };
    expect(mergeM3State(state({ missed: [m] }), { missed: [] }).missed).toEqual([m]);
    expect(mergeM3State(state(), { missed: [m] }).missed).toEqual([m]);
    expect(mergeM3State(null, {})).toEqual({ missed: [], conflicts: [], tz: null });
    const tz = { from: "Asia/Ho_Chi_Minh", to: "Europe/Paris", at: NOW };
    expect(mergeM3State(state({ tzChange: null }), { tz }).tz).toBeNull();
    expect(mergeM3State(state(), { tz }).tz).toEqual(tz);
  });
});

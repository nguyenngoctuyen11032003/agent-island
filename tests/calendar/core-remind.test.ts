import { describe, expect, it } from "vitest";
import { REMIND_GRACE_MS, type CalItem } from "../../src/core/calendar-model";
import { DEFAULT_REMINDER_SETTINGS, type ReminderSettings } from "../../src/core/calendar-types";
import {
  deliverable, fireTimes, missedOnWake, planReminders, reminderPoints, releaseFreeSnoozes, snoozeUntil,
} from "../../src/core/calendar-remind";

const MIN = 60_000;
const S = Date.parse("2026-12-16T02:00:00Z"); // 09:00 giờ VN

function mk(o: Partial<CalItem> & { start: number }): CalItem {
  const base = { calId: "c1", uid: "u1", end: o.start + 30 * MIN, allDay: false, title: "Họp", location: "", color: "#4f8cff", busy: true, ...o };
  return { ...base, key: o.key ?? `${base.calId}|${base.uid}|${base.start}` };
}
const set = (o: Partial<ReminderSettings> = {}): ReminderSettings => ({ ...DEFAULT_REMINDER_SETTINGS, ...o });
const plan = (items: CalItem[], now: number, o: Partial<Parameters<typeof planReminders>[0]> = {}) =>
  planReminders({ items, now, settings: set(), overrides: {}, dismissed: new Set(), snoozedUntil: new Map(), freeSnoozed: new Set(), quietNow: false, ...o });

describe("fireTimes", () => {
  const it0 = mk({ start: S });
  it("mặc định [10, 2, 0] phút, tăng dần theo thời gian", () => {
    expect(fireTimes(it0, set())).toEqual([S - 10 * MIN, S - 2 * MIN, S]);
  });
  it("VALARM của sự kiện thay mốc mặc định khi respectAlarms; tắt thì bỏ qua", () => {
    const a = mk({ start: S, alarms: [5, 30] });
    expect(fireTimes(a, set())).toEqual([S - 30 * MIN, S - 5 * MIN]);
    expect(fireTimes(a, set({ respectAlarms: false }))).toEqual([S - 10 * MIN, S - 2 * MIN, S]);
  });
  it("thứ tự ưu tiên: VALARM > perCalendar > offsets", () => {
    const s = set({ perCalendar: { c1: [3] } });
    expect(fireTimes(mk({ start: S, alarms: [7] }), s)).toEqual([S - 7 * MIN]);
    expect(fireTimes(it0, s)).toEqual([S - 3 * MIN]);
    expect(fireTimes(mk({ start: S, calId: "c2" }), s)).toEqual([S - 10 * MIN, S - 2 * MIN, S]);
  });
  it("ghi đè theo sự kiện thắng tất cả, kể cả danh sách rỗng (tắt)", () => {
    const s = set({ perCalendar: { c1: [3] } });
    expect(fireTimes(mk({ start: S, alarms: [7] }), s, { offsets: [20, 1] })).toEqual([S - 20 * MIN, S - 1 * MIN]);
    expect(fireTimes(it0, s, { offsets: [] })).toEqual([]);
  });
  it("trừ thời gian di chuyển chỉ khi có địa điểm vật lý; ghi đè > mặc định", () => {
    const phys = mk({ start: S, physicalLocation: true });
    expect(fireTimes(phys, set({ travelMin: 15 }))).toEqual([S - 25 * MIN, S - 17 * MIN, S - 15 * MIN]);
    expect(fireTimes(phys, set({ travelMin: 15 }), { travelMin: 30 })).toEqual([S - 40 * MIN, S - 32 * MIN, S - 30 * MIN]);
    expect(fireTimes(it0, set({ travelMin: 15 }), { travelMin: 30 })).toEqual([S - 10 * MIN, S - 2 * MIN, S]);
  });
  it("mốc rác bị loại: âm, NaN, trùng; sự kiện cả ngày không có mốc", () => {
    expect(fireTimes(it0, set({ offsets: [5, -3, Number.NaN, 5, 0] }))).toEqual([S - 5 * MIN, S]);
    expect(fireTimes(mk({ start: S, allDay: true }), set())).toEqual([]);
  });
  it("reminderPoints thêm mốc leo thang 15/5/1 cho sự kiện quan trọng, đánh dấu escalation", () => {
    const imp = mk({ start: S, attendees: 3 });
    const pts = reminderPoints(imp, set());
    expect(pts.map((p) => p.offset)).toEqual([15, 10, 5, 2, 1, 0]);
    expect(pts.filter((p) => p.escalation).map((p) => p.offset)).toEqual([15, 5, 1]);
    expect(reminderPoints(imp, set({ escalate: false })).map((p) => p.offset)).toEqual([10, 2, 0]);
    expect(reminderPoints(imp, set(), { offsets: [10] }).map((p) => p.offset)).toEqual([10]); // ghi đè rõ ràng: không leo thang
  });
});

describe("planReminders: giai đoạn mặc định", () => {
  const it0 = mk({ start: S });
  it("trước mốc đầu: rỗng, wakeAt = đúng mốc đầu tới mili-giây", () => {
    const r = plan([it0], S - 11 * MIN);
    expect(r.active).toEqual([]);
    expect(r.wakeAt).toBe(S - 10 * MIN);
    expect(plan([it0], S - 10 * MIN - 1).wakeAt).toBe(S - 10 * MIN);
  });
  it("T-10: early, mức 2, bung ngắn, không âm", () => {
    const r = plan([it0], S - 10 * MIN);
    expect(r.active).toEqual([{ key: it0.key, stage: "early", offsetMin: 10, priority: 2, presence: "brief", sound: false, breaksQuiet: false, travelMin: 0 }]);
    expect(r.wakeAt).toBe(S - 2 * MIN);
  });
  it("T-2: imminent, mức 4, giữ, vượt yên lặng; không âm (âm là của mốc đúng giờ)", () => {
    const r = plan([it0], S - 2 * MIN);
    expect(r.active[0]).toMatchObject({ stage: "imminent", offsetMin: 2, priority: 4, presence: "hold", sound: false, breaksQuiet: true });
    expect(r.wakeAt).toBe(S);
  });
  it("đúng giờ: now, có âm; sau 1 phút: started, hết âm; hết ở REMIND_GRACE_MS", () => {
    expect(plan([it0], S).active[0]).toMatchObject({ stage: "now", offsetMin: 0, priority: 4, presence: "hold", sound: true, breaksQuiet: true });
    expect(plan([it0], S).wakeAt).toBe(S + MIN);
    const st = plan([it0], S + MIN).active[0];
    expect(st).toMatchObject({ stage: "started", offsetMin: -1, priority: 4, presence: "hold", sound: false });
    expect(plan([it0], S + MIN).wakeAt).toBe(S + REMIND_GRACE_MS);
    expect(plan([it0], S + REMIND_GRACE_MS - 1).active.length).toBe(1);
    const end = plan([it0], S + REMIND_GRACE_MS);
    expect(end.active).toEqual([]);
    expect(end.wakeAt).toBeUndefined();
  });
  it("không có mốc 0: qua giờ bắt đầu thì thành started ngay", () => {
    const r = plan([it0], S + 1, { settings: set({ offsets: [10, 2] }) });
    expect(r.active[0]).toMatchObject({ stage: "started" });
  });
  it("chỉ có mốc 10: từ T-2 vẫn lên mức 4 và giữ như cơ chế cũ (reminderPriority)", () => {
    const s = set({ offsets: [10] });
    expect(plan([it0], S - 3 * MIN, { settings: s }).active[0]).toMatchObject({ stage: "early", priority: 2, presence: "brief" });
    expect(plan([it0], S - 3 * MIN, { settings: s }).wakeAt).toBe(S - 2 * MIN);
    expect(plan([it0], S - 2 * MIN, { settings: s }).active[0]).toMatchObject({ stage: "imminent", offsetMin: 10, priority: 4, presence: "hold", breaksQuiet: true });
  });
  it("sự kiện rảnh, không link: không bao giờ mức 4, nổi chứ không giữ, không vượt yên lặng", () => {
    const f = mk({ start: S, busy: false });
    expect(plan([f], S - 2 * MIN).active[0]).toMatchObject({ priority: 3, presence: "floating", sound: false, breaksQuiet: false });
    expect(plan([f], S).active[0]).toMatchObject({ priority: 3, presence: "floating", sound: false });
    expect(plan([f], S - 10 * MIN).active[0]).toMatchObject({ priority: 2, presence: "brief" });
  });
  it("sự kiện rảnh nhưng có link họp vẫn là họp", () => {
    const f = mk({ start: S, busy: false, join: { url: "https://meet.google.com/abc-defg-hij", service: "meet" } });
    expect(plan([f], S - 2 * MIN).active[0]).toMatchObject({ priority: 4, breaksQuiet: true });
  });
  it("meetingBreaksProfiles=false: không vượt yên lặng", () => {
    expect(plan([it0], S - 2 * MIN, { settings: set({ meetingBreaksProfiles: false }) }).active[0]).toMatchObject({ breaksQuiet: false, priority: 4 });
  });
  it("breaksQuiet chỉ bật từ T-2 phút (mốc 10 phút chưa vượt)", () => {
    expect(plan([it0], S - 10 * MIN).active[0].breaksQuiet).toBe(false);
    expect(plan([it0], S - 2 * MIN - 1).active[0].breaksQuiet).toBe(false);
    expect(plan([it0], S - 2 * MIN).active[0].breaksQuiet).toBe(true);
  });
});

describe("planReminders: leo thang sự kiện quan trọng", () => {
  const imp = mk({ start: S, attendees: 3 });
  it("15 phút bung ngắn, 5 phút nổi, 1 phút bung và giữ kèm âm", () => {
    expect(plan([imp], S - 15 * MIN).active[0]).toMatchObject({ stage: "early", offsetMin: 15, priority: 2, presence: "brief", sound: false });
    expect(plan([imp], S - 5 * MIN).active[0]).toMatchObject({ stage: "soon", offsetMin: 5, priority: 3, presence: "floating", sound: false });
    expect(plan([imp], S - 1 * MIN).active[0]).toMatchObject({ stage: "imminent", offsetMin: 1, priority: 4, presence: "hold", sound: true });
    expect(plan([imp], S - 2 * MIN).active[0]).toMatchObject({ stage: "imminent", offsetMin: 2, presence: "hold", sound: false });
  });
  it("quan trọng nếu có link họp hoặc gắn sao (cả qua ghi đè); ít hơn 3 người thì không", () => {
    const join = mk({ start: S, join: { url: "https://zoom.us/j/123", service: "zoom" } });
    expect(plan([join], S - 5 * MIN).active[0]).toMatchObject({ stage: "soon", presence: "floating" });
    const star = mk({ start: S, starred: true });
    expect(plan([star], S - 5 * MIN).active[0]).toMatchObject({ stage: "soon" });
    const plain = mk({ start: S, attendees: 2 });
    expect(plan([plain], S - 5 * MIN).active[0]).toMatchObject({ stage: "early", offsetMin: 10 });
    expect(plan([plain], S - 5 * MIN, { overrides: { "c1|u1": { starred: true } } }).active[0]).toMatchObject({ stage: "soon" });
  });
  it("escalate=false tắt leo thang", () => {
    expect(plan([imp], S - 5 * MIN, { settings: set({ escalate: false }) }).active[0]).toMatchObject({ stage: "early", offsetMin: 10 });
  });
  it("sự kiện quan trọng nhưng rảnh: giữ và có âm ở 1 phút nhưng vẫn không mức 4", () => {
    const f = mk({ start: S, busy: false, attendees: 5 });
    expect(plan([f], S - 1 * MIN).active[0]).toMatchObject({ priority: 3, presence: "hold", sound: true, breaksQuiet: false });
  });
  it("tentative: nhắc nhẹ, không leo thang, không âm, không mức 4, không vượt yên lặng", () => {
    for (const t of [mk({ start: S, attendees: 5, tentative: true }), mk({ start: S, attendees: 5, response: "tentative" })]) {
      expect(plan([t], S - 5 * MIN).active[0]).toMatchObject({ stage: "early", offsetMin: 10 });
      expect(plan([t], S - 1 * MIN).active[0]).toMatchObject({ priority: 3, presence: "floating", sound: false, breaksQuiet: false });
      expect(plan([t], S).active[0]).toMatchObject({ priority: 3, sound: false });
    }
  });
});

describe("planReminders: loại trừ, hoãn, bỏ qua", () => {
  it("đã từ chối, cả ngày, offsets rỗng: không nhắc", () => {
    expect(plan([mk({ start: S, response: "declined" })], S - 2 * MIN)).toEqual({ active: [] });
    expect(plan([mk({ start: S - 60 * MIN, end: S + 600 * MIN, allDay: true })], S - 2 * MIN)).toEqual({ active: [] });
    expect(plan([mk({ start: S })], S - 2 * MIN, { settings: set({ offsets: [], escalate: true }) })).toEqual({ active: [] });
    expect(plan([mk({ start: S })], S - 2 * MIN, { settings: set({ perCalendar: { c1: [] } }) })).toEqual({ active: [] });
  });
  it("needsAction và accepted vẫn được nhắc bình thường", () => {
    expect(plan([mk({ start: S, response: "needsAction" })], S - 2 * MIN).active.length).toBe(1);
    expect(plan([mk({ start: S, response: "accepted" })], S - 2 * MIN).active.length).toBe(1);
  });
  it("đã bỏ qua (dismissed) thì không nhắc và không còn đánh thức; dời giờ → khóa mới → nhắc lại", () => {
    const a = mk({ start: S });
    expect(plan([a], S - 2 * MIN, { dismissed: new Set([a.key]) })).toEqual({ active: [] });
    const moved = mk({ start: S + MIN });
    expect(plan([moved], S - 2 * MIN, { dismissed: new Set([a.key]) }).active.length).toBe(1);
  });
  it("hoãn: ẩn tới snoozedUntil (wakeAt chính xác), rồi hiện lại và nổi ít nhất ở mức floating", () => {
    const a = mk({ start: S });
    const sn = new Map([[a.key, S - 5 * MIN]]);
    const r = plan([a], S - 9 * MIN, { snoozedUntil: sn });
    expect(r.active).toEqual([]);
    expect(r.wakeAt).toBe(S - 5 * MIN);
    const back = plan([a], S - 5 * MIN, { snoozedUntil: sn });
    expect(back.active[0]).toMatchObject({ stage: "early", offsetMin: 10, priority: 3, presence: "floating" });
    expect(back.wakeAt).toBe(S - 2 * MIN);
  });
  it("hoãn dài qua giờ bắt đầu: hiện lại là started; hết hạn thì thôi", () => {
    const a = mk({ start: S });
    expect(plan([a], S + 2 * MIN, { snoozedUntil: new Map([[a.key, S + 3 * MIN]]) }).active).toEqual([]);
    expect(plan([a], S + 3 * MIN, { snoozedUntil: new Map([[a.key, S + 3 * MIN]]) }).active[0]).toMatchObject({ stage: "started" });
    expect(plan([a], S + 3 * MIN, { snoozedUntil: new Map([[a.key, S + 5 * MIN]]) }).wakeAt).toBe(S + 5 * MIN);
    // hoãn tới sau khi cửa sổ nhắc đã đóng: không còn gì thay đổi để đánh thức
    expect(plan([a], S + 3 * MIN, { snoozedUntil: new Map([[a.key, S + 11 * MIN]]) }).wakeAt).toBeUndefined();
    expect(plan([a], S + 11 * MIN, { snoozedUntil: new Map([[a.key, S + 11 * MIN]]) }).active).toEqual([]);
  });
  it("hoãn 'free': ẩn trong khi yên lặng, hiện (nổi) khi hết yên lặng", () => {
    const a = mk({ start: S });
    const free = new Set([a.key]);
    expect(plan([a], S - 3 * MIN, { freeSnoozed: free, quietNow: true })).toEqual({ active: [] });
    expect(plan([a], S - 3 * MIN, { freeSnoozed: free, quietNow: false }).active[0]).toMatchObject({ presence: "floating", priority: 3 });
  });
  it("hoãn chỉ ảnh hưởng đúng khóa của nó", () => {
    const a = mk({ start: S }), b = mk({ start: S, uid: "u2" });
    const r = plan([a, b], S - 2 * MIN, { snoozedUntil: new Map([[a.key, S]]) });
    expect(r.active.map((x) => x.key)).toEqual([b.key]);
  });
});

describe("planReminders: nhiều sự kiện, di chuyển, ghi đè", () => {
  it("sắp theo mức giảm dần, rồi giờ bắt đầu, rồi khóa", () => {
    const a = mk({ start: S + 10 * MIN, uid: "a" }); // T-10 → mức 2
    const b = mk({ start: S + 2 * MIN, uid: "b" }); // T-2 → mức 4
    const c = mk({ start: S + 5 * MIN, uid: "c", busy: false }); // rảnh, T-5, còn early → mức 2, bắt đầu sớm hơn a
    const r = plan([a, c, b], S);
    expect(r.active.map((x) => x.key)).toEqual([b.key, c.key, a.key]);
  });
  it("thời gian di chuyển dịch mọi mốc; mốc 0 thành 'now' lúc phải đi", () => {
    const p = mk({ start: S, physicalLocation: true });
    const s = set({ travelMin: 15 });
    expect(plan([p], S - 26 * MIN, { settings: s }).wakeAt).toBe(S - 25 * MIN);
    expect(plan([p], S - 25 * MIN, { settings: s }).active[0]).toMatchObject({ stage: "early", offsetMin: 10, travelMin: 15 });
    expect(plan([p], S - 15 * MIN, { settings: s }).active[0]).toMatchObject({ stage: "now", offsetMin: 0, travelMin: 15, sound: true });
    expect(plan([p], S, { settings: s }).active[0]).toMatchObject({ stage: "now" });
    expect(plan([p], S + MIN, { settings: s }).active[0]).toMatchObject({ stage: "started" });
  });
  it("ghi đè theo sự kiện (offsets/travelMin) áp dụng đúng khóa calId|uid", () => {
    const a = mk({ start: S, physicalLocation: true });
    const ov = { "c1|u1": { offsets: [30], travelMin: 5 } };
    const r = plan([a], S - 20 * MIN, { overrides: ov });
    expect(r.active[0]).toMatchObject({ stage: "early", offsetMin: 30, travelMin: 5 });
    expect(plan([a], S - 36 * MIN, { overrides: ov }).wakeAt).toBe(S - 35 * MIN);
    // Map cũng được
    expect(plan([a], S - 36 * MIN, { overrides: new Map(Object.entries(ov)) }).wakeAt).toBe(S - 35 * MIN);
  });
  it("hàm thuần: không đổi đầu vào, cùng đầu vào cùng đầu ra", () => {
    const items = [mk({ start: S, attendees: 4 }), mk({ start: S + 5 * MIN, uid: "b" })];
    const snapshot = JSON.stringify(items);
    const dismissed = new Set(["x"]); const sn = new Map([["y", 1]]); const free = new Set(["z"]);
    const args = { items, now: S - 3 * MIN, settings: set(), overrides: {}, dismissed, snoozedUntil: sn, freeSnoozed: free, quietNow: false };
    const r1 = planReminders(args), r2 = planReminders(args);
    expect(r2).toEqual(r1);
    expect(JSON.stringify(items)).toBe(snapshot);
    expect([...dismissed]).toEqual(["x"]); expect([...sn]).toEqual([["y", 1]]); expect([...free]).toEqual(["z"]);
  });
  it("deliverable: khi yên lặng chỉ nhắc breaksQuiet được hiện, còn lại hoãn", () => {
    const m = mk({ start: S, uid: "m" });
    const f = mk({ start: S, uid: "f", busy: false });
    const r = plan([m, f], S - 2 * MIN);
    const q = deliverable(r.active, true);
    expect(q.show.map((x) => x.key)).toEqual([m.key]);
    expect(q.deferred.map((x) => x.key)).toEqual([f.key]);
    expect(deliverable(r.active, false).deferred).toEqual([]);
  });
});

describe("wakeAt chính xác tới mili-giây", () => {
  const items = [
    mk({ start: S, attendees: 4, uid: "a" }),
    mk({ start: S + 7 * MIN + 123, uid: "b", physicalLocation: true }),
    mk({ start: S + 3 * MIN, uid: "c", busy: false }),
    mk({ start: S + 12 * MIN, uid: "d", alarms: [20, 4], response: "tentative" }),
  ];
  const sn = new Map([[items[2].key, S - 30 * 1000]]);
  it("quét từng 997 ms: kết quả không đổi trước wakeAt và đổi đúng tại wakeAt", () => {
    const common = { settings: set({ travelMin: 6 }), snoozedUntil: sn };
    let checks = 0;
    for (let t = S - 40 * MIN; t < S + 25 * MIN; t += 997) {
      const r = plan(items, t, common);
      if (r.wakeAt === undefined) continue;
      expect(r.wakeAt).toBeGreaterThan(t);
      expect(plan(items, r.wakeAt - 1, common).active).toEqual(r.active);
      expect(plan(items, r.wakeAt, common).active).not.toEqual(r.active);
      checks++;
    }
    expect(checks).toBeGreaterThan(3000);
  });
});

describe("snoozeUntil / releaseFreeSnoozes", () => {
  it("1, 5, 10 phút; 'free' không có hạn", () => {
    expect(snoozeUntil(1, S)).toBe(S + MIN);
    expect(snoozeUntil(5, S)).toBe(S + 5 * MIN);
    expect(snoozeUntil(10, S)).toBe(S + 10 * MIN);
    expect(snoozeUntil("free", S)).toBeUndefined();
    expect(snoozeUntil(7 as never, S)).toBeUndefined();
  });
  it("hết yên lặng: giải phóng mọi khóa và trả về snoozedUntil đã hết hạn để lời nhắc nổi lên", () => {
    const free = new Set([`c1|a|${S}`, `c1|b|${S}`]);
    const r = releaseFreeSnoozes(free, false, S - MIN);
    expect([...r.free]).toEqual([]);
    expect([...r.released.entries()]).toEqual([[`c1|a|${S}`, S - MIN], [`c1|b|${S}`, S - MIN]]);
    expect([...free].length).toBe(2); // không đổi đầu vào
  });
  it("còn yên lặng: giữ nguyên, chỉ bỏ khóa đã quá hạn nhắc", () => {
    const old = `c1|old|${S - 3 * 3600_000}`, cur = `c1|cur|${S}`;
    const r = releaseFreeSnoozes(new Set([old, cur]), true, S);
    expect([...r.free]).toEqual([cur]);
    expect(r.released.size).toBe(0);
  });
});

describe("missedOnWake", () => {
  const call = { url: "https://meet.google.com/abc-defg-hij", service: "meet" as const };
  const base = { handled: new Set<string>() };
  it("ngủ qua giờ họp: có thẻ lỡ, đang diễn ra và có link thì joinable", () => {
    const a = mk({ start: S, end: S + 60 * MIN, join: call, title: "Standup" });
    const r = missedOnWake({ ...base, items: [a], lastCheckAt: S - 30 * MIN, now: S + 12 * MIN + 5000 });
    expect(r).toEqual([{ key: a.key, title: "Standup", start: S, end: S + 60 * MIN, minutesAgo: 12, ongoing: true, joinable: true }]);
  });
  it("họp đã kết thúc: ongoing=false; không link: joinable=false", () => {
    const a = mk({ start: S, end: S + 20 * MIN });
    const r = missedOnWake({ ...base, items: [a], lastCheckAt: S - 30 * MIN, now: S + 40 * MIN });
    expect(r[0]).toMatchObject({ ongoing: false, joinable: false, minutesAgo: 40 });
  });
  it("còn trong thời gian giữ lời nhắc 'started' thì chưa phải lỡ (lời nhắc vẫn hiện)", () => {
    const a = mk({ start: S });
    expect(missedOnWake({ ...base, items: [a], lastCheckAt: S - 30 * MIN, now: S + REMIND_GRACE_MS - 1 })).toEqual([]);
    expect(missedOnWake({ ...base, items: [a], lastCheckAt: S - 30 * MIN, now: S + REMIND_GRACE_MS }).length).toBe(1);
  });
  it("loại: đã xử lý, từ chối, cả ngày, kết thúc quá 2 giờ, giờ bắt đầu ngoài (lastCheckAt, now]", () => {
    const now = S + 30 * MIN;
    const ok = mk({ start: S, uid: "ok" });
    const handled = mk({ start: S, uid: "h" });
    const declined = mk({ start: S, uid: "d", response: "declined" });
    const allDay = mk({ start: S - 60 * MIN, end: S + 600 * MIN, allDay: true, uid: "ad" });
    const old = mk({ start: S - 4 * 3600_000, end: S - 3 * 3600_000, uid: "old" });
    const before = mk({ start: S - 10 * MIN, uid: "before" }); // đã bắt đầu trước lần kiểm tra gần nhất
    const future = mk({ start: now + 5 * MIN, uid: "fut" });
    const r = missedOnWake({ items: [ok, handled, declined, allDay, old, before, future], lastCheckAt: S - 5 * MIN, now, handled: new Set([handled.key]) });
    expect(r.map((x) => x.key)).toEqual([ok.key]);
  });
  it("kết thúc đúng 2 giờ trước vẫn giữ, quá 1 ms thì bỏ", () => {
    const a = mk({ start: S, end: S + 30 * MIN });
    expect(missedOnWake({ ...base, items: [a], lastCheckAt: S - MIN, now: S + 30 * MIN + 2 * 3600_000 }).length).toBe(1);
    expect(missedOnWake({ ...base, items: [a], lastCheckAt: S - MIN, now: S + 30 * MIN + 2 * 3600_000 + 1 }).length).toBe(0);
  });
  it("ngủ rất dài (>24 giờ): chỉ giữ buổi còn đang diễn ra", () => {
    const now = S + 30 * 3600_000;
    const live = mk({ start: now - 40 * MIN, end: now + 20 * MIN, uid: "live" });
    const done = mk({ start: now - 90 * MIN, end: now - 60 * MIN, uid: "done" });
    const r = missedOnWake({ ...base, items: [live, done], lastCheckAt: S - 2 * 3600_000, now });
    expect(r.map((x) => x.key)).toEqual([live.key]);
    // cùng đầu vào nhưng ngủ ngắn thì buổi đã xong vẫn báo
    const r2 = missedOnWake({ ...base, items: [live, done], lastCheckAt: now - 3 * 3600_000, now });
    expect(r2.map((x) => x.key)).toEqual([done.key, live.key]);
  });
  it("sắp theo giờ bắt đầu; thuần", () => {
    const a = mk({ start: S + 5 * MIN, uid: "a" }), b = mk({ start: S, uid: "b" });
    const args = { ...base, items: [a, b], lastCheckAt: S - MIN, now: S + 60 * MIN };
    const r = missedOnWake(args);
    expect(r.map((x) => x.key)).toEqual([b.key, a.key]);
    expect(missedOnWake(args)).toEqual(r);
  });
});

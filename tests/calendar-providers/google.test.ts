import { describe, expect, it } from "vitest";
import { completeGoogleTask, listGoogleCalendars, listGoogleTasks, mapGoogleEvent, syncGoogleCalendar } from "../../src/main/calendar/google";
import { localMidnight } from "../../src/main/calendar/types";
import { DAY, sendJson, startServer, T0, testAuthed } from "./helpers";

const ev = (o: Record<string, unknown> = {}) => ({
  id: "e1", iCalUID: "e1@google.com", status: "confirmed", summary: "Họp nhóm",
  start: { dateTime: "2026-12-18T09:00:00+07:00" }, end: { dateTime: "2026-12-18T10:00:00+07:00" }, ...o,
});
const ctx = { calId: "acc1:cal1", color: "#112233" };
const envOf = (origin: string) => ({ calendarBase: origin + "/calendar/v3", tasksBase: origin + "/tasks/v1" });

describe("Google: ánh xạ sự kiện → CalItem", () => {
  it("trường cơ bản, khóa, provider, không lưu mô tả", () => {
    const it = mapGoogleEvent(ev({ description: "SECRET-DESC", location: "Phòng 3, Tòa A" }), ctx)!;
    const start = Date.parse("2026-12-18T09:00:00+07:00");
    expect(it).toMatchObject({ key: `acc1:cal1|e1@google.com|${start}`, calId: "acc1:cal1", uid: "e1@google.com", start, end: start + 3600_000, allDay: false, title: "Họp nhóm", color: "#112233", busy: true, provider: "google", physicalLocation: true, location: "Phòng 3, Tòa A" });
    expect(JSON.stringify(it)).not.toContain("SECRET-DESC");
    expect(it.join).toBeUndefined();
  });
  it("link họp: hangoutLink → Meet", () => {
    expect(mapGoogleEvent(ev({ hangoutLink: "https://meet.google.com/abc-defg-hij" }), ctx)!.join).toEqual({ url: "https://meet.google.com/abc-defg-hij", service: "meet" });
  });
  it("link họp: conferenceData.entryPoints chọn video, bỏ qua tel:", () => {
    const j = mapGoogleEvent(ev({ conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:+84123" }, { entryPointType: "video", uri: "https://teams.microsoft.com/l/meetup-join/xyz" }] } }), ctx)!.join;
    expect(j?.service).toBe("teams");
  });
  it("link họp trong location → Zoom và không tính là địa điểm vật lý", () => {
    const it = mapGoogleEvent(ev({ location: "https://zoom.us/j/123456789" }), ctx)!;
    expect(it.join?.service).toBe("zoom");
    expect(it.physicalLocation).toBeFalsy();
  });
  it("link họp trong description; tên miền giả bị loại", () => {
    expect(mapGoogleEvent(ev({ description: "Vào: https://meet.google.com/aaa-bbbb-ccc ." }), ctx)!.join?.service).toBe("meet");
    expect(mapGoogleEvent(ev({ description: "https://meet.google.com.evil.io/aaa" , location: "http://zoom.us/j/1" }), ctx)!.join).toBeUndefined();
  });
  it("người tham dự: đếm không tính mình/phòng; response từ attendee self; tentative", () => {
    const it = mapGoogleEvent(ev({ attendees: [{ email: "me@x", self: true, responseStatus: "tentative" }, { email: "b@x" }, { email: "r@x", resource: true }, { email: "c@x" }] }), ctx)!;
    expect(it).toMatchObject({ attendees: 2, response: "tentative", tentative: true });
  });
  it("response: accepted/declined/needsAction; không có self → none", () => {
    const r = (a: unknown) => mapGoogleEvent(ev({ attendees: a }), ctx)!.response;
    expect(r([{ self: true, responseStatus: "accepted" }])).toBe("accepted");
    expect(r([{ self: true, responseStatus: "declined" }])).toBe("declined");
    expect(r([{ self: true, responseStatus: "needsAction" }])).toBe("needsAction");
    expect(r([{ email: "x" }])).toBe("none");
    expect(r(undefined)).toBe("none");
  });
  it("transparency transparent → không bận", () => {
    expect(mapGoogleEvent(ev({ transparency: "transparent" }), ctx)!.busy).toBe(false);
    expect(mapGoogleEvent(ev(), ctx)!.busy).toBe(true);
  });
  it("alarms từ reminders.overrides: loại trùng, tăng dần; useDefault dùng mặc định của lịch", () => {
    expect(mapGoogleEvent(ev({ reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 30 }, { method: "email", minutes: 10 }, { method: "popup", minutes: 10 }] } }), ctx)!.alarms).toEqual([10, 30]);
    expect(mapGoogleEvent(ev({ reminders: { useDefault: true } }), { ...ctx, defaultAlarms: [15] })!.alarms).toEqual([15]);
  });
  it("sự kiện cả ngày → nửa đêm giờ địa phương", () => {
    const it = mapGoogleEvent(ev({ start: { date: "2026-12-25" }, end: { date: "2026-12-26" } }), ctx)!;
    expect(it).toMatchObject({ allDay: true, start: localMidnight("2026-12-25"), end: localMidnight("2026-12-26") });
  });
  it("bị hủy, workingLocation, thiếu giờ → loại", () => {
    expect(mapGoogleEvent(ev({ status: "cancelled" }), ctx)).toBeUndefined();
    expect(mapGoogleEvent(ev({ eventType: "workingLocation" }), ctx)).toBeUndefined();
    expect(mapGoogleEvent(ev({ start: undefined }), ctx)).toBeUndefined();
  });
  it("cắt tiêu đề 200 ký tự; sự kiện riêng tư không có summary → rỗng", () => {
    expect(mapGoogleEvent(ev({ summary: "x".repeat(500) }), ctx)!.title).toHaveLength(200);
    expect(mapGoogleEvent(ev({ summary: undefined }), ctx)!.title).toBe("");
  });
});

describe("Google: danh sách lịch", () => {
  it("ánh xạ + phân trang", async () => {
    const s = await startServer((r, res) => {
      if (!r.query.get("pageToken")) return sendJson(res, 200, { nextPageToken: "N2", items: [{ id: "me@example.test", summary: "Của tôi", backgroundColor: "#9fe1e7", primary: true, accessRole: "owner", defaultReminders: [{ method: "popup", minutes: 10 }] }] });
      sendJson(res, 200, { items: [{ id: "hol", summary: "Ngày lễ", summaryOverride: "Lễ VN", backgroundColor: "bad", accessRole: "reader" }] });
    });
    const cals = await listGoogleCalendars(testAuthed(), envOf(s.origin));
    expect(cals).toHaveLength(2);
    expect(cals[0]).toMatchObject({ id: "me@example.test", name: "Của tôi", color: "#9fe1e7", primary: true, selected: true, canWrite: true, defaultAlarms: [10] });
    expect(cals[1]).toMatchObject({ id: "hol", name: "Lễ VN", color: "#4f8cff", primary: false, selected: false, canWrite: false });
    expect(s.seen[0]!.headers["authorization"]).toBe("Bearer test-token");
  });
});

describe("Google: events.list tăng dần", () => {
  it("lần đầu: singleEvents, timeMin/timeMax đúng cửa sổ, phân trang, lấy nextSyncToken ở trang cuối", async () => {
    const s = await startServer((r, res) => {
      if (!r.query.get("pageToken")) return sendJson(res, 200, { nextPageToken: "P2", items: [ev({ id: "a" })] });
      sendJson(res, 200, { nextSyncToken: "SYNC1", items: [ev({ id: "b" }), ev({ id: "c", status: "cancelled" })] });
    });
    const r = await syncGoogleCalendar(testAuthed(), { calendarId: "primary", ...ctx, now: T0 }, envOf(s.origin));
    const q = s.seen[0]!.query;
    expect(s.seen[0]!.path).toBe("/calendar/v3/calendars/primary/events");
    expect(q.get("singleEvents")).toBe("true");
    expect(q.get("timeMin")).toBe(new Date(T0 - 7 * DAY).toISOString());
    expect(q.get("timeMax")).toBe(new Date(T0 + 14 * DAY).toISOString());
    expect(s.seen[1]!.query.get("pageToken")).toBe("P2");
    expect(r.full).toBe(true);
    expect(r.cursor).toBe("SYNC1");
    expect(r.upserts.map((u) => u.id)).toEqual(["a", "b"]);
    expect(r.removed).toEqual(["c"]);
  });
  it("tăng dần: dùng syncToken, không timeMin/timeMax; cancelled → removed", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { nextSyncToken: "SYNC2", items: [ev({ id: "a", summary: "Đã đổi" }), ev({ id: "b", status: "cancelled" })] }));
    const r = await syncGoogleCalendar(testAuthed(), { calendarId: "primary", ...ctx, now: T0, cursor: "SYNC1" }, envOf(s.origin));
    const q = s.seen[0]!.query;
    expect(q.get("syncToken")).toBe("SYNC1");
    expect(q.has("timeMin")).toBe(false);
    expect(q.has("timeMax")).toBe(false);
    expect(r).toMatchObject({ full: false, cursor: "SYNC2", removed: ["b"] });
    expect(r.upserts[0]!.item.title).toBe("Đã đổi");
  });
  it("410 → bỏ cursor, đồng bộ lại toàn bộ (full: true)", async () => {
    const s = await startServer((r, res) => (r.query.has("syncToken") ? sendJson(res, 410, { error: { code: 410 } }) : sendJson(res, 200, { nextSyncToken: "FRESH", items: [ev({ id: "z" })] })));
    const r = await syncGoogleCalendar(testAuthed(), { calendarId: "primary", ...ctx, now: T0, cursor: "STALE" }, envOf(s.origin));
    expect(s.seen).toHaveLength(2);
    expect(s.seen[1]!.query.has("syncToken")).toBe(false);
    expect(s.seen[1]!.query.has("timeMin")).toBe(true);
    expect(r).toMatchObject({ full: true, cursor: "FRESH" });
    expect(r.upserts).toHaveLength(1);
  });
  it("calendarId được mã hóa URL", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { nextSyncToken: "x", items: [] }));
    await syncGoogleCalendar(testAuthed(), { calendarId: "a b@example.test", ...ctx, now: T0 }, envOf(s.origin));
    expect(s.seen[0]!.path).toBe("/calendar/v3/calendars/a%20b%40example.test/events");
  });
  it("phản hồi không phải JSON → invalid-response; 404 → http", async () => {
    let n = 0;
    const s = await startServer((_r, res) => { if (n++ === 0) { res.writeHead(200); res.end("<html>"); } else sendJson(res, 404, {}); });
    await expect(syncGoogleCalendar(testAuthed(), { calendarId: "p", ...ctx, now: T0 }, envOf(s.origin))).rejects.toMatchObject({ code: "invalid-response" });
    await expect(syncGoogleCalendar(testAuthed(), { calendarId: "p", ...ctx, now: T0 }, envOf(s.origin))).rejects.toMatchObject({ code: "http", status: 404 });
  });
  it("trang vô hạn bị chặn", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { nextPageToken: "again", items: [] }));
    await expect(syncGoogleCalendar(testAuthed(), { calendarId: "p", ...ctx, now: T0 }, envOf(s.origin))).rejects.toMatchObject({ code: "invalid-response", detail: "too-many-pages" });
  });
});

describe("Google Tasks", () => {
  it("danh sách + việc chưa xong → TaskItem; id mã hóa list/task", async () => {
    const s = await startServer((r, res) => {
      if (r.path === "/tasks/v1/users/@me/lists") return sendJson(res, 200, { items: [{ id: "L1", title: "Việc nhà" }] });
      sendJson(res, 200, { items: [{ id: "t1", title: "Mua sữa", status: "needsAction", due: "2026-12-18T00:00:00.000Z", updated: "2026-12-16T10:00:00.000Z" }, { id: "t2", title: "Không hạn", status: "needsAction", updated: "2026-12-16T10:00:00.000Z" }] });
    });
    const t = await listGoogleTasks(testAuthed(), { accountId: "acc1" }, envOf(s.origin));
    expect(t).toEqual([
      { id: "L1/t1", accountId: "acc1", list: "Việc nhà", title: "Mua sữa", due: localMidnight("2026-12-18"), done: false, updatedAt: Date.parse("2026-12-16T10:00:00.000Z") },
      { id: "L1/t2", accountId: "acc1", list: "Việc nhà", title: "Không hạn", due: null, done: false, updatedAt: Date.parse("2026-12-16T10:00:00.000Z") },
    ]);
    expect(s.seen[1]!.query.get("showCompleted")).toBe("false");
  });
  it("hoàn thành: PATCH status=completed", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, {}));
    await completeGoogleTask(testAuthed(), "L1/t1", envOf(s.origin));
    expect(s.seen[0]).toMatchObject({ method: "PATCH", path: "/tasks/v1/lists/L1/tasks/t1" });
    expect(JSON.parse(s.seen[0]!.body)).toEqual({ status: "completed" });
  });
  it("id sai định dạng bị từ chối, 403 thiếu scope → auth", async () => {
    const s = await startServer((_r, res) => sendJson(res, 403, { error: { errors: [{ reason: "insufficientPermissions" }] } }));
    await expect(completeGoogleTask(testAuthed(), "noslash", envOf(s.origin))).rejects.toMatchObject({ code: "invalid-response" });
    await expect(completeGoogleTask(testAuthed(), "L/t", envOf(s.origin))).rejects.toMatchObject({ code: "auth" });
  });
});

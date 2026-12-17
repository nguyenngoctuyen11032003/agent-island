import { describe, expect, it } from "vitest";
import { completeGraphTask, fetchGraphProfile, listGraphCalendars, listGraphTasks, mapGraphEvent, syncGraphCalendar } from "../../src/main/calendar/graph";
import { COLOR_RE, localMidnight } from "../../src/main/calendar/types";
import { createAuthedFetch } from "../../src/main/calendar/authed";
import { DAY, loopbackHttp, sendJson, sendText, startServer, T0, testAuthed } from "./helpers";

const gev = (o: Record<string, unknown> = {}) => ({
  id: "G1", iCalUId: "UID-G1", subject: "Họp Teams", isAllDay: false, isCancelled: false, showAs: "busy",
  start: { dateTime: "2026-12-18T02:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-12-18T03:00:00.0000000", timeZone: "UTC" }, ...o,
});
const ctx = { calId: "acc2:calA", color: "#0078d4" };
const envOf = (origin: string) => ({ base: origin + "/v1.0" });

describe("Graph: ánh xạ sự kiện", () => {
  it("giờ UTC không có Z, uid = iCalUId, joinUrl → Teams, nhắc, người tham dự", () => {
    const it = mapGraphEvent(gev({
      onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/abc" }, location: { displayName: "Phòng A" }, reminderMinutesBeforeStart: 15, isReminderOn: true,
      responseStatus: { response: "accepted" }, bodyPreview: "SECRET-BODY",
      attendees: [{ emailAddress: { address: "Me@Example.test" } }, { emailAddress: { address: "x@y.test" } }],
    }), { ...ctx, selfAddress: "me@example.test" })!;
    const start = Date.UTC(2026, 11, 18, 2);
    expect(it).toMatchObject({ key: `acc2:calA|UID-G1|${start}`, uid: "UID-G1", start, end: start + 3600_000, title: "Họp Teams", busy: true, alarms: [15], attendees: 1, response: "accepted", provider: "graph", physicalLocation: true });
    expect(it.join).toEqual({ url: "https://teams.microsoft.com/l/meetup-join/abc", service: "teams" });
    expect(JSON.stringify(it)).not.toContain("SECRET-BODY");
  });
  it("showAs free → không bận; tentative; trả lời các loại", () => {
    expect(mapGraphEvent(gev({ showAs: "free" }), ctx)!.busy).toBe(false);
    expect(mapGraphEvent(gev({ showAs: "tentative" }), ctx)!.tentative).toBe(true);
    const r = (response: string) => mapGraphEvent(gev({ responseStatus: { response } }), ctx)!.response;
    expect(r("tentativelyAccepted")).toBe("tentative");
    expect(r("declined")).toBe("declined");
    expect(r("notResponded")).toBe("needsAction");
    expect(r("organizer")).toBe("accepted");
    expect(r("none")).toBe("none");
    expect(mapGraphEvent(gev({ responseStatus: { response: "tentativelyAccepted" } }), ctx)!.tentative).toBe(true);
  });
  it("nhắc tắt → alarms rỗng", () => {
    expect(mapGraphEvent(gev({ isReminderOn: false, reminderMinutesBeforeStart: 15 }), ctx)!.alarms).toEqual([]);
  });
  it("cả ngày → nửa đêm giờ địa phương", () => {
    const it = mapGraphEvent(gev({ isAllDay: true, start: { dateTime: "2026-12-25T00:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-12-26T00:00:00.0000000", timeZone: "UTC" } }), ctx)!;
    expect(it).toMatchObject({ allDay: true, start: localMidnight("2026-12-25"), end: localMidnight("2026-12-26") });
  });
  it("link họp trong location/bodyPreview; tên miền giả bị loại", () => {
    expect(mapGraphEvent(gev({ location: { displayName: "https://zoom.us/j/987654321" } }), ctx)!.join?.service).toBe("zoom");
    expect(mapGraphEvent(gev({ bodyPreview: "Join https://teams.microsoft.com.evil.io/x" }), ctx)!.join).toBeUndefined();
  });
  it("isCancelled hoặc thiếu giờ → loại", () => {
    expect(mapGraphEvent(gev({ isCancelled: true }), ctx)).toBeUndefined();
    expect(mapGraphEvent(gev({ start: undefined }), ctx)).toBeUndefined();
  });
});

describe("Graph: calendarView/delta", () => {
  it("lần đầu: startDateTime/endDateTime đúng, Prefer UTC, theo nextLink, lấy deltaLink làm cursor", async () => {
    const s = await startServer((r, res) => {
      if (r.path === "/v1.0/me/calendars/CAL1/calendarView/delta") return sendJson(res, 200, { value: [gev({ id: "a" })], "@odata.nextLink": `http://127.0.0.1:${s.port}/v1.0/page2?skip=1` });
      sendJson(res, 200, { value: [gev({ id: "b", iCalUId: "UID-B" })], "@odata.deltaLink": `http://127.0.0.1:${s.port}/v1.0/delta?token=D1` });
    });
    const r = await syncGraphCalendar(testAuthed(), { calendarId: "CAL1", ...ctx, now: T0 }, envOf(s.origin));
    const q = s.seen[0]!.query;
    expect(q.get("startDateTime")).toBe(new Date(T0 - 7 * DAY).toISOString());
    expect(q.get("endDateTime")).toBe(new Date(T0 + 14 * DAY).toISOString());
    expect(s.seen[0]!.headers["prefer"]).toContain('outlook.timezone="UTC"');
    expect(s.seen[1]!.path).toBe("/v1.0/page2");
    expect(s.seen[1]!.headers["prefer"]).toContain('outlook.timezone="UTC"');
    expect(r.full).toBe(true);
    expect(r.cursor).toBe(`http://127.0.0.1:${s.port}/v1.0/delta?token=D1`);
    expect(r.upserts.map((u) => u.id)).toEqual(["a", "b"]);
  });
  it("tăng dần: gọi đúng deltaLink; @removed và isCancelled → removed", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, {
      value: [{ id: "g1", "@removed": { reason: "deleted" } }, gev({ id: "g2", isCancelled: true }), gev({ id: "g3", subject: "Mới" })],
      "@odata.deltaLink": `http://127.0.0.1:${s.port}/v1.0/delta?token=D2`,
    }));
    const r = await syncGraphCalendar(testAuthed(), { calendarId: "CAL1", ...ctx, now: T0, cursor: `${s.origin}/v1.0/delta?token=D1` }, envOf(s.origin));
    expect(s.seen[0]!.path + "?" + s.seen[0]!.query.toString()).toBe("/v1.0/delta?token=D1");
    expect(r).toMatchObject({ full: false, removed: ["g1", "g2"] });
    expect(r.upserts.map((u) => u.id)).toEqual(["g3"]);
    expect(r.cursor).toMatch(/token=D2$/);
  });
  it("410 syncStateNotFound → đồng bộ lại toàn bộ", async () => {
    const s = await startServer((r, res) => (r.path === "/v1.0/delta" ? sendJson(res, 410, { error: { code: "syncStateNotFound" } }) : sendJson(res, 200, { value: [gev({ id: "n" })], "@odata.deltaLink": `${s.origin}/v1.0/delta?token=NEW` })));
    const r = await syncGraphCalendar(testAuthed(), { calendarId: "CAL1", ...ctx, now: T0, cursor: `${s.origin}/v1.0/delta?token=OLD` }, envOf(s.origin));
    expect(r.full).toBe(true);
    expect(s.seen[1]!.query.has("startDateTime")).toBe(true);
    expect(r.cursor).toContain("token=NEW");
  });
  it("nextLink/deltaLink sang origin lạ → từ chối, không gửi token đi", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { value: [], "@odata.nextLink": "https://evil.example/steal" }));
    await expect(syncGraphCalendar(testAuthed(), { calendarId: "CAL1", ...ctx, now: T0 }, envOf(s.origin))).rejects.toMatchObject({ code: "invalid-response", detail: "foreign-link" });
    expect(s.seen).toHaveLength(1);
  });
  it("cursor trỏ sang origin lạ bị bỏ qua (đồng bộ lại toàn bộ) thay vì gửi token", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { value: [], "@odata.deltaLink": `${s.origin}/v1.0/d` }));
    const r = await syncGraphCalendar(testAuthed(), { calendarId: "CAL1", ...ctx, now: T0, cursor: "https://evil.example/delta" }, envOf(s.origin));
    expect(r.full).toBe(true);
    expect(s.seen[0]!.query.has("startDateTime")).toBe(true);
  });
  it("429 Retry-After: chờ đúng số giây rồi thử lại", async () => {
    let n = 0;
    const s = await startServer((_r, res) => (n++ === 0 ? sendText(res, 429, "", { "Retry-After": "3" }) : sendJson(res, 200, { value: [], "@odata.deltaLink": `${s.origin}/v1.0/d` })));
    const waits: number[] = [];
    const f = createAuthedFetch({ http: loopbackHttp(), auth: { header: async () => "Bearer t", refresh: async () => "Bearer t" }, sleep: async (ms) => { waits.push(ms); } });
    const r = await syncGraphCalendar(f, { calendarId: "CAL1", ...ctx, now: T0 }, envOf(s.origin));
    expect(waits).toEqual([3000]);
    expect(r.cursor).toBeDefined();
  });
  it("kết thúc không có deltaLink → invalid-response", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { value: [] }));
    await expect(syncGraphCalendar(testAuthed(), { calendarId: "CAL1", ...ctx, now: T0 }, envOf(s.origin))).rejects.toMatchObject({ code: "invalid-response" });
  });
});

describe("Graph: lịch, hồ sơ, To Do", () => {
  it("me/calendars", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { value: [{ id: "C1", name: "Lịch", hexColor: "#0078d4", isDefaultCalendar: true, canEdit: true }, { id: "C2", name: "Sinh nhật", color: "lightGreen", hexColor: "", canEdit: false }] }));
    const cals = await listGraphCalendars(testAuthed(), envOf(s.origin));
    expect(cals[0]).toMatchObject({ id: "C1", name: "Lịch", color: "#0078d4", primary: true, selected: true, canWrite: true });
    expect(cals[1]!.color).toMatch(COLOR_RE);
    expect(cals[1]).toMatchObject({ primary: false, selected: true, canWrite: false });
  });
  it("me → nhãn tài khoản (mail hoặc userPrincipalName)", async () => {
    let n = 0;
    const s = await startServer((_r, res) => sendJson(res, 200, n++ === 0 ? { mail: "a@example.test", userPrincipalName: "upn@example.test" } : { userPrincipalName: "upn@example.test" }));
    expect(await fetchGraphProfile(testAuthed(), envOf(s.origin))).toBe("a@example.test");
    expect(await fetchGraphProfile(testAuthed(), envOf(s.origin))).toBe("upn@example.test");
  });
  it("To Do: danh sách + việc chưa xong; PATCH hoàn thành", async () => {
    const s = await startServer((r, res) => {
      if (r.path === "/v1.0/me/todo/lists") return sendJson(res, 200, { value: [{ id: "TL1", displayName: "Công việc" }] });
      if (r.method === "PATCH") return sendJson(res, 200, {});
      sendJson(res, 200, { value: [{ id: "T1", title: "Làm báo cáo", status: "notStarted", dueDateTime: { dateTime: "2026-12-18T00:00:00.0000000", timeZone: "UTC" }, lastModifiedDateTime: "2026-12-16T10:00:00Z" }] });
    });
    const t = await listGraphTasks(testAuthed(), { accountId: "acc2" }, envOf(s.origin));
    expect(t).toEqual([{ id: "TL1/T1", accountId: "acc2", list: "Công việc", title: "Làm báo cáo", due: localMidnight("2026-12-18"), done: false, updatedAt: Date.parse("2026-12-16T10:00:00Z") }]);
    expect(s.seen[1]!.query.get("$filter")).toBe("status ne 'completed'");
    await completeGraphTask(testAuthed(), "TL1/T1", envOf(s.origin));
    const last = s.seen[s.seen.length - 1]!;
    expect(last).toMatchObject({ method: "PATCH", path: "/v1.0/me/todo/lists/TL1/tasks/T1" });
    expect(JSON.parse(last.body)).toEqual({ status: "completed" });
  });
});

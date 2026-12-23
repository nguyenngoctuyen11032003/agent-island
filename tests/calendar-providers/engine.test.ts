import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { backoffMs, createAccountEngine, type EngineDeps } from "../../src/main/calendar/engine";
import type { SecretBox } from "../../src/main/calendar/types";
import { caldavHandler, gEvent, googleHandler, ics, newGWorld, READ_SCOPE, WRITE_SCOPE, type GWorld } from "./fixtures";
import { fakeBox, nosleep, rawRequest, readAllFiles, sendJson, startServer, T0, tmpDir, type FakeServer } from "./helpers";

const SECRETS = ["RT-SECRET-REFRESH", "SECRETACCESS", "gsecret-test", "ms-refresh-secret", "mat-khau-ung-dung"];

interface Rig { eng: ReturnType<typeof createAccountEngine>; dir: string; logs: string[]; clock: { t: number }; box: SecretBox; opened: string[] }

function rig(s: FakeServer, o: { dir?: string; box?: SecretBox; deps?: Partial<EngineDeps>; clients?: ReturnType<EngineDeps["clients"]> } = {}): Rig {
  const dir = o.dir ?? tmpDir(), box = o.box ?? fakeBox(), logs: string[] = [], opened: string[] = [], clock = { t: T0 };
  const eng = createAccountEngine({
    dataDir: dir, box, now: () => clock.t, sleep: nosleep, random: () => 0.5, log: (m) => logs.push(m),
    clients: () => o.clients ?? { googleClientId: "gid.test", googleClientSecret: "gsecret-test", msClientId: "msid.test" },
    openExternal: (url) => { opened.push(url); const q = new URL(url).searchParams; setTimeout(() => void rawRequest(`${q.get("redirect_uri")}?code=CODE&state=${q.get("state")}`).catch(() => {}), 5); },
    endpoints: {
      googleAuthOrigin: s.origin, googleTokenOrigin: s.origin, google: { calendarBase: s.origin + "/calendar/v3", tasksBase: s.origin + "/tasks/v1" },
      msOrigin: s.origin, graph: { base: s.origin + "/v1.0" },
    },
    allowLoopbackForTests: true, ...o.deps,
  });
  return { eng, dir, logs, clock, box, opened };
}
const gworld = async (w = newGWorld()) => ({ w, s: await startServer(googleHandler(w)) });
const connectG = async (r: Rig, scopes?: "read" | "write") => {
  const c = await r.eng.connect("google", scopes ? { scopes } : {});
  if (!c.ok) throw new Error("connect failed: " + c.error);
  return c.accountId;
};

describe("backoff có jitter", () => {
  it("tăng theo lũy thừa, chặn trên 1 giờ, jitter trong [base/2, base]", () => {
    expect(backoffMs(1, 0)).toBe(15_000);
    expect(backoffMs(1, 1)).toBe(30_000);
    expect(backoffMs(2, 1)).toBe(60_000);
    expect(backoffMs(30, 1)).toBe(3_600_000);
    expect(backoffMs(30, 0)).toBe(1_800_000);
    for (let n = 1; n < 12; n++) expect(backoffMs(n + 1, 0.3)).toBeGreaterThanOrEqual(backoffMs(n, 0.3));
  });
});

describe("kết nối tài khoản Google", () => {
  it("OAuth → tài khoản có nhãn, lịch, scope chỉ đọc; token lưu mã hóa", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    expect(id).toMatch(/^[a-f0-9]{16}$/);
    const [a] = r.eng.accounts();
    expect(a).toMatchObject({ id, provider: "google", label: "me@example.test", status: "ok", scopes: ["read", "tasks"] });
    expect(a!.calendars).toEqual([{ id: expect.stringMatching(/^[a-f0-9]{16}:[a-f0-9]{12}$/), name: "Của tôi", color: "#112233", enabled: true }]);
    const authUrl = new URL(r.opened[0]!);
    expect(authUrl.searchParams.get("scope")).not.toMatch(/calendar\.events|auth\/tasks(\s|$)/);
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(w.n).toBe(1);
    const files = readAllFiles(r.dir);
    for (const bad of SECRETS) expect(files).not.toContain(bad);
  });
  it("thiếu client ID → not-configured, không mở trình duyệt", async () => {
    const { s } = await gworld();
    const r = rig(s, { clients: { googleClientId: "", googleClientSecret: "", msClientId: "" } });
    expect(await r.eng.connect("google")).toEqual({ ok: false, error: "not-configured" });
    expect(r.opened).toHaveLength(0);
  });
  it("kho khóa không dùng được → từ chối TRƯỚC khi mở trình duyệt, không ghi gì", async () => {
    const { s } = await gworld();
    const r = rig(s, { box: fakeBox(false) });
    expect(await r.eng.connect("google")).toEqual({ ok: false, error: "encryption" });
    expect(r.opened).toHaveLength(0);
    expect(readdirSync(r.dir)).toEqual([]);
  });
  it("người dùng không làm gì: hết giờ → cancelled, không có tài khoản", async () => {
    const { s } = await gworld();
    const r = rig(s, { deps: { openExternal: () => {} } });
    expect(await r.eng.connect("google", { timeoutMs: 50 })).toEqual({ ok: false, error: "cancelled" });
    expect(r.eng.accounts()).toEqual([]);
  });
  it("hủy bằng AbortSignal", async () => {
    const { s } = await gworld();
    const r = rig(s, { deps: { openExternal: () => {} } });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);
    expect(await r.eng.connect("google", { signal: ac.signal })).toEqual({ ok: false, error: "cancelled" });
  });
  it("đổi code thất bại → lỗi, không để lại tài khoản", async () => {
    const { w, s } = await gworld();
    w.tokenStatus = 400;
    const r = rig(s);
    expect(await r.eng.connect("google")).toEqual({ ok: false, error: "auth" });
    expect(r.eng.accounts()).toEqual([]);
    expect(existsSync(join(r.dir, "calendar-accounts.json"))).toBe(false);
  });
  it("kết nối lại cùng tài khoản dùng lại accountId (không nhân đôi)", async () => {
    const { s } = await gworld();
    const r = rig(s);
    const a = await connectG(r), b = await connectG(r);
    expect(b).toBe(a);
    expect(r.eng.accounts()).toHaveLength(1);
  });
  it("scopes:'write' xin bộ scope ghi và hiện trong summary", async () => {
    const { w, s } = await gworld();
    w.scope = WRITE_SCOPE;
    const r = rig(s);
    await connectG(r, "write");
    expect(new URL(r.opened[0]!).searchParams.get("scope")).toContain("calendar.events");
    expect(r.eng.accounts()[0]!.scopes).toEqual(["read", "write", "tasks"]);
  });
});

describe("đồng bộ Google", () => {
  it("lần đầu: trả TOÀN BỘ items đã ghép (full), cursor, việc, summary", async () => {
    const { s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    r.clock.t = T0 + 1000;
    const out = await r.eng.syncAccount(id);
    const [calId] = Object.keys(out.calendars);
    expect(out.calendars[calId!]).toMatchObject({ full: true, cursor: "S1" });
    expect(out.calendars[calId!]!.items.map((i) => i.title)).toEqual(["Họp nhóm", "Họp khách hàng"]);
    expect(out.calendars[calId!]!.items[0]).toMatchObject({ calId, provider: "google", alarms: [] });
    expect(out.tasks).toEqual([{ id: "L1/t1", accountId: id, list: "Việc nhà", title: "Mua sữa", due: null, done: false, updatedAt: Date.parse("2026-12-16T10:00:00.000Z") }]);
    expect(out.summary).toMatchObject({ status: "ok", lastSyncAt: T0 + 1000 });
  });
  it("lần hai dùng syncToken và ghép delta (sửa, hủy, thêm)", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    await r.eng.syncAccount(id);
    w.delta = [gEvent("a", "Họp nhóm (đổi)"), gEvent("b", "x", { status: "cancelled" }), gEvent("c", "Mới")];
    const out = await r.eng.syncAccount(id, { force: true });
    expect(s.seen.filter((x) => x.path.endsWith("/events")).pop()!.query.get("syncToken")).toBe("S1");
    const items = Object.values(out.calendars)[0]!.items.map((i) => i.title).sort();
    expect(items).toEqual(["Họp nhóm (đổi)", "Mới"]);
    expect(Object.values(out.calendars)[0]!.cursor).toBe("S2");
  });
  it("410 → đồng bộ lại toàn bộ, thay thế cache", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    await r.eng.syncAccount(id);
    w.gone = true;
    w.events["me@example.test"] = [gEvent("z", "Chỉ còn một")];
    const out = await r.eng.syncAccount(id, { force: true });
    expect(Object.values(out.calendars)[0]!.items.map((i) => i.title)).toEqual(["Chỉ còn một"]);
    expect(Object.values(out.calendars)[0]!.cursor).toBe("S1");
  });
  it("lịch tắt không được tải; bật lại thì có", async () => {
    const w = newGWorld();
    w.calendars.push({ id: "hol", summary: "Ngày lễ", backgroundColor: "#00ff00", accessRole: "reader" });
    w.events["hol"] = [gEvent("h1", "Quốc khánh")];
    const { s } = await gworld(w);
    const r = rig(s);
    const id = await connectG(r);
    const cals = r.eng.accounts()[0]!.calendars;
    expect(cals.map((c) => [c.name, c.enabled])).toEqual([["Của tôi", true], ["Ngày lễ", false]]);
    await r.eng.syncAccount(id);
    expect(w.eventCalls).toEqual(["me@example.test"]);
    expect(r.eng.toggleCalendar(id, cals[1]!.id, true)).toBe(true);
    const out = await r.eng.syncAccount(id, { force: true });
    expect(Object.keys(out.calendars)).toHaveLength(2);
    expect(r.eng.toggleCalendar(id, "khong-co", true)).toBe(false);
    expect(r.eng.toggleCalendar("khong-co", cals[0]!.id, true)).toBe(false);
  });
  it("một lịch chung bị 403 không đẩy cả tài khoản vào needs-auth", async () => {
    const w = newGWorld();
    w.calendars.push({ id: "shared", summary: "Chung", selected: true, accessRole: "reader" });
    w.events["shared"] = [];
    w.forbidden.add("shared");
    const { s } = await gworld(w);
    const r = rig(s);
    const id = await connectG(r);
    const out = await r.eng.syncAccount(id);
    expect(out.summary.status).toBe("ok");
    expect(Object.values(out.calendars).flatMap((c) => c.items)).toHaveLength(2);
  });
  it("mọi lịch đều 403 (thiếu quyền) → needs-auth", async () => {
    const { w, s } = await gworld();
    w.forbidden.add("me@example.test");
    const r = rig(s);
    const id = await connectG(r);
    expect((await r.eng.syncAccount(id)).summary.status).toBe("needs-auth");
  });
  it("hai lời gọi đồng thời chỉ chạy MỘT lần đồng bộ", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    await Promise.all([r.eng.syncAccount(id), r.eng.syncAccount(id)]);
    expect(w.eventCalls).toHaveLength(1);
  });
  it("token hết hạn tự làm mới (một lần) rồi đồng bộ bình thường", async () => {
    const { w, s } = await gworld();
    w.expiresIn = 100;
    const r = rig(s);
    const id = await connectG(r);
    r.clock.t = T0 + 3_600_000;
    const out = await r.eng.syncAccount(id);
    expect(out.summary.status).toBe("ok");
    expect(w.tokenCalls).toBe(1);
  });
  it("401 giữa chừng (token bị thu hồi phía máy chủ) → làm mới một lần rồi thử lại", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    w.access.clear();
    const out = await r.eng.syncAccount(id);
    expect(out.summary.status).toBe("ok");
    expect(w.tokenCalls).toBe(1);
  });
});

describe("lỗi, thu hồi, ngoại tuyến", () => {
  it("refresh bị thu hồi (invalid_grant) → needs-auth và KHÔNG thử lại", async () => {
    const { w, s } = await gworld();
    w.expiresIn = 100;
    const r = rig(s);
    const id = await connectG(r);
    w.refreshInvalid = true;
    r.clock.t = T0 + 3_600_000;
    const out = await r.eng.syncAccount(id);
    expect(out.summary.status).toBe("needs-auth");
    const before = s.seen.length;
    r.clock.t += 7 * 86_400_000;
    for (let i = 0; i < 3; i++) expect((await r.eng.syncAccount(id, { force: true })).summary.status).toBe("needs-auth");
    expect(s.seen.length).toBe(before);
    // bền qua khởi động lại: vẫn needs-auth, không gọi mạng
    await r.eng.flushed();
    const r2 = rig(s, { dir: r.dir, box: r.box });
    await r2.eng.ready();
    expect(r2.eng.accounts()[0]!.status).toBe("needs-auth");
    await r2.eng.syncAccount(id);
    expect(s.seen.length).toBe(before);
  });
  it("mất mạng: đọc cache (offline-cache), kể cả sau khi khởi động lại", async () => {
    const { s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    await r.eng.syncAccount(id);
    await s.close();
    r.clock.t += 60_000;
    const out = await r.eng.syncAccount(id, { force: true });
    expect(out.summary.status).toBe("offline-cache");
    expect(Object.values(out.calendars)[0]!.items.map((i) => i.title)).toEqual(["Họp nhóm", "Họp khách hàng"]);
    expect(out.tasks).toHaveLength(1);
    await r.eng.flushed();
    const r2 = rig(s, { dir: r.dir, box: r.box });
    const out2 = await r2.eng.syncAccount(id, { force: true });
    expect(out2.summary.status).toBe("offline-cache");
    expect(Object.values(out2.calendars)[0]!.items).toHaveLength(2);
  });
  it("lỗi máy chủ: backoff mũ, không gọi lại trước hạn, có jitter cố định bởi random()", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    w.eventsStatus = 500;
    const first = await r.eng.syncAccount(id);
    expect(first.summary.status).toBe("error");
    expect(w.eventCalls).toHaveLength(1);
    r.clock.t += 10_000;
    await r.eng.syncAccount(id);
    expect(w.eventCalls).toHaveLength(1);
    r.clock.t += 20_000; // > 22,5 s (random=0.5, lần lỗi đầu)
    await r.eng.syncAccount(id);
    expect(w.eventCalls).toHaveLength(2);
    r.clock.t += 40_000; // lần lỗi thứ hai cần 45 s
    await r.eng.syncAccount(id);
    expect(w.eventCalls).toHaveLength(2);
    w.eventsStatus = 200;
    r.clock.t += 60_000;
    expect((await r.eng.syncAccount(id)).summary.status).toBe("ok");
  });
  it("giới hạn kích thước phản hồi", async () => {
    const w = newGWorld();
    w.events["me@example.test"] = [gEvent("a", "x", { description: "d".repeat(20_000) })];
    const { s } = await gworld(w);
    const r = rig(s, { deps: { maxResponseBytes: 5000 } });
    const id = await connectG(r);
    const out = await r.eng.syncAccount(id);
    expect(out.summary.status).toBe("error");
    expect(out.error).toBe("invalid-response");
  });
  it("chuyển hướng sang host lạ bị từ chối (lỗi, không theo)", async () => {
    const w = newGWorld();
    const h = googleHandler(w);
    let evil = false;
    const s = await startServer((q, res) => { if (evil && q.path.endsWith("/events")) { res.writeHead(302, { Location: "http://evil.example/steal" }); res.end(); return; } return h(q, res); });
    const r = rig(s);
    const id = await connectG(r);
    evil = true;
    const out = await r.eng.syncAccount(id);
    expect(out.summary.status).toBe("error");
    expect(out.error).toBe("invalid-response");
  });
  it("429 Retry-After lớn → rate-limit, hoãn đúng thời gian", async () => {
    const w = newGWorld();
    const h = googleHandler(w);
    let limited = false;
    const s = await startServer((q, res) => { if (limited && q.path.endsWith("/events")) { res.writeHead(429, { "Retry-After": "900" }); res.end(); return; } return h(q, res); });
    const r = rig(s);
    const id = await connectG(r);
    limited = true;
    const out = await r.eng.syncAccount(id);
    expect(out.error).toBe("rate-limit");
    const calls = s.seen.length;
    r.clock.t += 600_000;
    await r.eng.syncAccount(id);
    expect(s.seen.length).toBe(calls);
    r.clock.t += 400_000;
    limited = false;
    expect((await r.eng.syncAccount(id)).summary.status).toBe("ok");
  });
});

describe("thu hồi và riêng tư", () => {
  it("disconnect: thu hồi token ở Google, xóa token + cache, gỡ khỏi danh sách", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    await r.eng.syncAccount(id);
    expect(await r.eng.disconnect(id)).toBe(true);
    expect(w.revoked).toEqual(["RT-SECRET-REFRESH"]);
    expect(r.eng.accounts()).toEqual([]);
    const files = readAllFiles(r.dir);
    expect(files).not.toContain("RT-SECRET-REFRESH");
    const r2 = rig(s, { dir: r.dir, box: r.box });
    expect(r2.eng.accounts()).toEqual([]);
    expect(await r.eng.disconnect(id)).toBe(false);
  });
  it("disconnect vẫn xóa cục bộ khi không thu hồi được (mất mạng)", async () => {
    const { s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    await s.close();
    expect(await r.eng.disconnect(id)).toBe(true);
    expect(r.eng.accounts()).toEqual([]);
  });
  it("token/secret/tiêu đề sự kiện/nhãn không bao giờ nằm trong tệp rõ hay log", async () => {
    const { w, s } = await gworld();
    w.eventsStatus = 200;
    const r = rig(s);
    const id = await connectG(r);
    await r.eng.syncAccount(id);
    w.eventsStatus = 500;
    r.clock.t += 600_000;
    await r.eng.syncAccount(id);
    w.refreshInvalid = true; w.expiresIn = 1;
    await r.eng.completeTask(id, "L1/t1");
    const files = readAllFiles(r.dir), logs = r.logs.join("\n");
    for (const bad of [...SECRETS, "Họp nhóm", "Họp khách hàng", "me@example.test", "Mua sữa"]) {
      expect(files, `tệp chứa ${bad}`).not.toContain(bad);
      expect(logs, `log chứa ${bad}`).not.toContain(bad);
    }
    expect(r.logs.length).toBeGreaterThan(0);
    // M11: safe-fs thêm calendar-accounts.json.bak (cũng mã hóa; kiểm "không có bản rõ" ở trên đã quét cả .bak)
    expect(readdirSync(r.dir).filter((n) => !n.endsWith(".bak")).sort()).toEqual(["calendar-accounts-cache.json", "calendar-accounts.json"]);
    expect(JSON.parse(readFileSync(join(r.dir, "calendar-accounts.json"), "utf8")).accounts[id]).toBeDefined();
  });
});

describe("việc cần làm", () => {
  it("taskToken: đưa token của tài khoản có quyền Tasks cho mục Việc cần làm; chưa đăng nhập hoặc nhà khác → null; hết hạn thì tự làm mới", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    expect(await r.eng.taskToken("google")).toBeNull();
    await connectG(r);
    const t1 = await r.eng.taskToken("google");
    expect(t1).toEqual(expect.any(String));
    expect(await r.eng.taskToken("graph")).toBeNull();
    const n = w.n;
    r.clock.t += 2 * 3600_000;
    const t2 = await r.eng.taskToken("google");
    expect(w.n).toBe(n + 1);
    expect(t2).toEqual(expect.any(String));
    for (const bad of SECRETS) expect(r.logs.join("\n")).not.toContain(bad);
  });
  it("scope chỉ đọc: completeTask trả false, không gửi PATCH", async () => {
    const { w, s } = await gworld();
    const r = rig(s);
    const id = await connectG(r);
    await r.eng.syncAccount(id);
    expect(await r.eng.completeTask(id, "L1/t1")).toBe(false);
    expect(w.patches).toEqual([]);
  });
  it("scope ghi: PATCH hoàn thành và cập nhật cache cục bộ", async () => {
    const { w, s } = await gworld();
    w.scope = WRITE_SCOPE;
    const r = rig(s);
    const id = await connectG(r, "write");
    await r.eng.syncAccount(id);
    expect(await r.eng.completeTask(id, "L1/t1")).toBe(true);
    expect(w.patches).toEqual(["/tasks/v1/lists/L1/tasks/t1"]);
    expect(r.eng.tasks().find((t) => t.id === "L1/t1")?.done).toBe(true);
    expect(await r.eng.completeTask(id, "khong/co")).toBe(true); // PATCH giả luôn 200; id lạ chỉ không có trong cache
  });
  it("lỗi Tasks (thiếu scope) không làm hỏng đồng bộ lịch", async () => {
    const w = newGWorld();
    const h = googleHandler(w);
    const s = await startServer((q, res) => (q.path.startsWith("/tasks/") ? sendJson(res, 403, { error: { errors: [{ reason: "insufficientPermissions" }] } }) : h(q, res)));
    const r = rig(s);
    const id = await connectG(r);
    const out = await r.eng.syncAccount(id);
    expect(out.summary.status).toBe("ok");
    expect(out.tasks).toEqual([]);
    expect(Object.values(out.calendars)[0]!.items).toHaveLength(2);
  });
});

describe("Microsoft Graph qua engine", () => {
  it("connect + sync: me, calendars, delta, To Do", async () => {
    const seenAuth: string[] = [];
    const s = await startServer((q, res) => {
      if (q.path === "/common/oauth2/v2.0/token") return sendJson(res, 200, { access_token: "MSAT-SECRETACCESS", refresh_token: "ms-refresh-secret", expires_in: 3600, scope: "Calendars.Read Tasks.Read User.Read offline_access" });
      seenAuth.push(q.headers["authorization"] ?? "");
      if (q.path === "/v1.0/me") return sendJson(res, 200, { mail: "ms@example.test" });
      if (q.path === "/v1.0/me/calendars") return sendJson(res, 200, { value: [{ id: "MC1", name: "Lịch MS", hexColor: "#0078d4", isDefaultCalendar: true, canEdit: true }] });
      if (q.path === "/v1.0/me/calendars/MC1/calendarView/delta") return sendJson(res, 200, { value: [{ id: "g1", iCalUId: "U1", subject: "Họp MS", isAllDay: false, showAs: "busy", start: { dateTime: "2026-12-18T02:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-12-18T03:00:00.0000000", timeZone: "UTC" }, onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/q" } }], "@odata.deltaLink": `${s.origin}/v1.0/delta?t=1` });
      if (q.path === "/v1.0/me/todo/lists") return sendJson(res, 200, { value: [{ id: "TL", displayName: "Tasks" }] });
      if (q.path === "/v1.0/me/todo/lists/TL/tasks") return sendJson(res, 200, { value: [{ id: "T1", title: "Việc MS", status: "notStarted" }] });
      sendJson(res, 404, {});
    });
    const r = rig(s);
    const c = await r.eng.connect("graph");
    if (!c.ok) throw new Error(c.error);
    expect(r.eng.accounts()[0]).toMatchObject({ provider: "graph", label: "ms@example.test", scopes: ["read", "tasks"] });
    expect(new URL(r.opened[0]!).searchParams.get("scope")).toBe("Calendars.Read Tasks.Read offline_access User.Read");
    const out = await r.eng.syncAccount(c.accountId);
    const items = Object.values(out.calendars)[0]!.items;
    expect(items[0]).toMatchObject({ title: "Họp MS", provider: "graph", join: { service: "teams" } });
    expect(Object.values(out.calendars)[0]!.cursor).toContain("delta?t=1");
    expect(out.tasks[0]).toMatchObject({ title: "Việc MS", id: "TL/T1" });
    for (const f of SECRETS) expect(readAllFiles(r.dir)).not.toContain(f);
    expect(new Set(seenAuth)).toEqual(new Set(["Bearer MSAT-SECRETACCESS"]));
  });
});

describe("CalDAV qua engine", () => {
  it("connect bằng mật khẩu ứng dụng + sync; mật khẩu không nằm trong tệp rõ", async () => {
    const s = await startServer(caldavHandler(() => [ics("cd1", "20261218T090000Z", "LOCATION:https://meet.google.com/abc-defg-hij\r\n")]));
    const r = rig(s);
    const c = await r.eng.connect("caldav", { caldav: { server: s.origin + "/", username: "nguoi", password: "mat-khau-ung-dung" } });
    if (!c.ok) throw new Error(c.error);
    expect(r.eng.accounts()[0]).toMatchObject({ provider: "caldav", scopes: ["read"], status: "ok" });
    expect(r.eng.accounts()[0]!.calendars.map((x) => x.name)).toEqual(["Công việc"]);
    const out = await r.eng.syncAccount(c.accountId);
    const it = Object.values(out.calendars)[0]!.items[0]!;
    expect(it).toMatchObject({ uid: "cd1", provider: "caldav", join: { service: "meet" } });
    expect(out.tasks).toEqual([]);
    expect(readAllFiles(r.dir)).not.toContain("mat-khau-ung-dung");
    expect(s.seen.some((x) => x.headers["authorization"]?.startsWith("Basic "))).toBe(true);
  });
  it("sai mật khẩu → connect báo auth, không lưu", async () => {
    const s = await startServer((_q, res) => { res.writeHead(401); res.end(); });
    const r = rig(s);
    expect(await r.eng.connect("caldav", { caldav: { server: s.origin + "/", username: "a", password: "b" } })).toEqual({ ok: false, error: "auth" });
    expect(r.eng.accounts()).toEqual([]);
  });
  it("máy chủ http (không phải https, không loopback) bị từ chối", async () => {
    const s = await startServer((_q, res) => { res.end(); });
    const r = rig(s, { deps: { allowLoopbackForTests: false } });
    expect(await r.eng.connect("caldav", { caldav: { server: "http://caldav.example.test/", username: "a", password: "b" } })).toEqual({ ok: false, error: "bad-input" });
    expect(await r.eng.connect("caldav", { caldav: { server: s.origin + "/", username: "a", password: "b" } })).toEqual({ ok: false, error: "bad-input" });
    expect(await r.eng.connect("caldav", {})).toEqual({ ok: false, error: "bad-input" });
  });
});

describe("tài khoản bị cuộc gọi sai", () => {
  it("syncAccount với id lạ ném auth/unknown-account", async () => {
    const { s } = await gworld();
    const r = rig(s);
    await expect(r.eng.syncAccount("0000000000000000")).rejects.toMatchObject({ code: "auth", detail: "unknown-account" });
  });
});

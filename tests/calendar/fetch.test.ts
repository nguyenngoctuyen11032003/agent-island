import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { Agent, createServer, type Server } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCalendarService, FetchError, fetchIcs, type CalSettings, type FetchOpts } from "../../src/main/modules/calendar";

/** Server HTTPS tạm trên 127.0.0.1 với cert tự ký chỉ dùng cho test (tests/calendar/fixtures/test-127.*). */
const fx = (n: string) => readFileSync(join(__dirname, "fixtures", n));
const cert = fx("test-127.crt"), key = fx("test-127.key");
const agent = new Agent({ ca: cert, keepAlive: false });
const ICS = fx("google.ics").toString("utf8");
const seen: Array<{ url: string; headers: IncomingMessage["headers"] }> = [];
let server: Server;
let base = "";
let online = true;

function route(req: IncomingMessage, res: ServerResponse) {
  seen.push({ url: req.url ?? "", headers: req.headers });
  if (!online) { req.socket.destroy(); return; }
  switch (req.url) {
    case "/cal/SECRET-TOKEN-123/basic.ics":
      if (req.headers["if-none-match"] === '"v1"') { res.writeHead(304); res.end(); return; }
      res.writeHead(200, { "Content-Type": "text/calendar; charset=utf-8", ETag: '"v1"', "Last-Modified": "Wed, 16 Dec 2026 00:00:00 GMT" });
      res.end(ICS); return;
    case "/hop1": res.writeHead(302, { Location: "/cal/SECRET-TOKEN-123/basic.ics" }); res.end(); return;
    case "/to-http": res.writeHead(301, { Location: `http://127.0.0.1:${(server.address() as AddressInfo).port}/x.ics` }); res.end(); return;
    case "/loop": res.writeHead(302, { Location: "/loop" }); res.end(); return;
    case "/big-declared": res.writeHead(200, { "Content-Length": String(10 * 1024 * 1024) }); res.end(); return;
    case "/big-chunked": {
      res.writeHead(200, { "Content-Type": "text/calendar" });
      const chunk = "BEGIN:VCALENDAR\r\n" + "X".repeat(64 * 1024);
      let n = 0;
      const pump = () => { while (n < 200 && res.write(chunk)) n++; if (n < 200) res.once("drain", pump); else res.end(); };
      res.on("error", () => {}); pump(); return;
    }
    case "/slow": return; // không bao giờ trả lời
    case "/html": res.writeHead(200, { "Content-Type": "text/html" }); res.end("<html>Đăng nhập</html>"); return;
    default: res.writeHead(404); res.end();
  }
}

beforeAll(async () => {
  server = createServer({ cert, key }, route);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });

const err = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as FetchError; } throw new Error("không lỗi"); };

describe("fetchIcs (server HTTPS 127.0.0.1)", () => {
  it("200 kèm ETag/Last-Modified, lần sau gửi If-None-Match và nhận 304", async () => {
    const r1 = await fetchIcs(`${base}/cal/SECRET-TOKEN-123/basic.ics`, { agent });
    expect(r1.status).toBe(200);
    if (r1.status !== 200) return;
    expect(r1.body).toContain("BEGIN:VCALENDAR");
    expect(r1.etag).toBe('"v1"');
    const r2 = await fetchIcs(`${base}/cal/SECRET-TOKEN-123/basic.ics`, { agent, etag: r1.etag, lastModified: r1.lastModified });
    expect(r2.status).toBe(304);
    expect(seen.at(-1)?.headers["if-modified-since"]).toBe("Wed, 16 Dec 2026 00:00:00 GMT");
  });
  it("theo redirect https→https", async () => {
    expect((await fetchIcs(`${base}/hop1`, { agent })).status).toBe(200);
  });
  it("chặn redirect sang http và vòng lặp redirect", async () => {
    expect((await err(fetchIcs(`${base}/to-http`, { agent }))).code).toBe("redirect");
    expect((await err(fetchIcs(`${base}/loop`, { agent }))).code).toBe("redirect");
  });
  it("chặn link không phải https ngay từ đầu", async () => {
    expect((await err(fetchIcs("http://127.0.0.1:9/x.ics"))).code).toBe("redirect");
  });
  it("giới hạn kích thước (Content-Length và luồng chunked)", async () => {
    expect((await err(fetchIcs(`${base}/big-declared`, { agent }))).code).toBe("too_large");
    expect((await err(fetchIcs(`${base}/big-chunked`, { agent, maxBytes: 1024 * 1024 }))).code).toBe("too_large");
  });
  it("timeout", async () => {
    const t0 = Date.now();
    expect((await err(fetchIcs(`${base}/slow`, { agent, timeoutMs: 300 }))).code).toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it("trang HTML (đăng nhập) → not_calendar; 404 → http", async () => {
    expect((await err(fetchIcs(`${base}/html`, { agent }))).code).toBe("not_calendar");
    const e = await err(fetchIcs(`${base}/nope`, { agent }));
    expect([e.code, e.httpStatus]).toEqual(["http", 404]);
  });
  it("cert không tin cậy (không truyền CA) → lỗi mạng, không bỏ qua TLS", async () => {
    expect((await err(fetchIcs(`${base}/cal/SECRET-TOKEN-123/basic.ics`))).code).toBe("network");
  });
});

describe("dịch vụ lịch (end-to-end với server cục bộ)", () => {
  const dir = mkdtempSync(join(tmpdir(), "ai-cal-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  let now = Date.parse("2026-12-16T06:57:00Z"); // 13:57 VN, 3 phút trước buổi standup dời sang 14:00
  const settings: CalSettings = { remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: true, privacy: false, language: "vi" };
  const logs: string[] = [];
  const opened: string[] = [];
  // safeStorage giả: đảo chuỗi + base64 (đủ để kiểm "không lưu bản rõ").
  const crypto = { available: () => true, encrypt: (s: string) => Buffer.from([...s].reverse().join("")).toString("base64"), decrypt: (s: string) => [...Buffer.from(s, "base64").toString()].reverse().join("") };
  const mk = () => createCalendarService({
    dataDir: dir, crypto, fetch: (u: string, o: FetchOpts) => fetchIcs(u, { ...o, agent, timeoutMs: 2000 }), now: () => now,
    openExternal: (u) => opened.push(u), settings: () => settings, onChange: () => {}, log: (m) => logs.push(m),
  });
  const svc = mk();
  let id = "";

  it("thêm link webcal:// → lưu mã hóa, che khi hiển thị, tải và hiện sự kiện", async () => {
    const r = await svc.add({ url: `webcal://${base.slice(8)}/cal/SECRET-TOKEN-123/basic.ics`, color: "#ff8800" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    id = r.id;
    await svc.refresh(id);
    const st = svc.state();
    expect(st.calendars[0]).toMatchObject({ name: "Công việc", status: "ok", stale: false, color: "#ff8800" });
    expect(st.calendars[0].masked).toBe(`${base}/••••/basic.ics`);
    expect(st.items.some((x) => x.title === "Standup nhóm (dời chiều)")).toBe(true);
    const files = ["calendars.json", "calendar-cache.json"].map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(files).not.toContain("SECRET-TOKEN-123");
    expect(JSON.stringify(st)).not.toContain("SECRET-TOKEN-123");
    expect(files).not.toContain("Hoặc gọi"); // không lưu DESCRIPTION
  });

  it("nhắc trước 5 phút; Tham gia mở đúng link Meet rồi không nhắc lại", () => {
    const st = svc.state();
    expect(st.reminders).toHaveLength(1);
    const key = st.reminders[0];
    expect(svc.join("không-có")).toBe(false);
    expect(svc.join(key)).toBe(true);
    expect(opened).toEqual(["https://meet.google.com/abc-defg-hij"]);
    expect(svc.state().reminders).toEqual([]);
  });

  it("đang họp khi buổi họp diễn ra; riêng tư che tiêu đề cho cả Trợ lý", () => {
    now = Date.parse("2026-12-16T07:10:00Z");
    expect(svc.state().inMeeting).toBe(true);
    settings.privacy = true;
    expect(svc.state().items.every((x) => x.title === "Bận")).toBe(true);
    expect(svc.upcoming(2).map((x) => x.title)).toEqual(["Bận", "Bận"]);
    settings.privacy = false;
  });

  it("offline: giữ cache, báo lỗi + dữ liệu cũ; log không chứa link", async () => {
    online = false;
    await svc.refresh(id);
    online = true;
    const c = svc.state().calendars[0];
    expect(c).toMatchObject({ status: "error", error: "network", stale: true });
    expect(svc.state().items.length).toBeGreaterThan(0);
    expect(logs.join("\n")).not.toContain("SECRET");
  });

  it("nạp lại từ đĩa (mở lại app): giữ lịch, cache và danh sách đã bỏ qua", () => {
    const again = mk();
    expect(again.state().calendars.map((c) => c.id)).toEqual([id]);
    expect(again.state().items.length).toBeGreaterThan(0);
    now = Date.parse("2026-12-16T06:57:00Z");
    expect(again.state().reminders).toEqual([]); // đã Tham gia trước đó
  });

  it("dùng 304 khi không đổi", async () => {
    const before = seen.length;
    await svc.refresh(id);
    expect(seen.slice(before).some((s) => s.headers["if-none-match"] === '"v1"')).toBe(true);
    expect(svc.state().calendars[0].status).toBe("ok");
  });

  it("từ chối link xấu; không có kho khóa → không lưu", async () => {
    expect(await svc.add({ url: "http://x.com/a.ics" })).toEqual({ ok: false, error: "scheme" });
    const noKeychain = createCalendarService({
      dataDir: mkdtempSync(join(tmpdir(), "ai-cal2-")), crypto: { ...crypto, available: () => false }, fetch: fetchIcs, now: () => now,
      openExternal: () => {}, settings: () => settings, onChange: () => {}, log: () => {},
    });
    expect(await noKeychain.add({ url: "https://x.com/a.ics" })).toEqual({ ok: false, error: "encryption" });
  });

  it("xóa lịch → xóa link mã hóa và cache", () => {
    expect(svc.remove(id)).toBe(true);
    expect(svc.state().calendars).toEqual([]);
    expect(svc.state().items).toEqual([]);
    expect(readFileSync(join(dir, "calendars.json"), "utf8")).not.toContain(id);
    expect(readFileSync(join(dir, "calendar-cache.json"), "utf8")).toBe("{}");
  });
});

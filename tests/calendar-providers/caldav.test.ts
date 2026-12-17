import { describe, expect, it } from "vitest";
import { createAuthedFetch } from "../../src/main/calendar/authed";
import { basicAuthSource, discoverCalDav, syncCalDavCalendar } from "../../src/main/calendar/caldav";
import { childText, findAll, findOne, parseXml } from "../../src/main/calendar/xml";
import { caldavHandler, ics, ms, resp } from "./fixtures";
import { DAY, loopbackHttp, nosleep, sendText, startServer, T0, type FakeServer } from "./helpers";

const authed = (u = "nguoi", p = "mat-khau-ung-dung") => createAuthedFetch({ http: loopbackHttp(), auth: basicAuthSource(u, p), sleep: nosleep });

describe("bộ đọc XML tối thiểu", () => {
  it("không gian tên, thuộc tính, thực thể chuẩn, CDATA, bỏ qua chú thích và khai báo", () => {
    const x = parseXml(`<?xml version="1.0"?><!-- c --><d:r xmlns:d="DAV:" xmlns="urn:x"><d:n a="1 &amp; 2">a &lt; b &#65;&#x42;</d:n><v><![CDATA[<raw>&amp;]]></v></d:r>`);
    expect(x).toMatchObject({ ns: "DAV:", name: "r" });
    const n = findOne(x, "DAV:", "n")!;
    expect(n.attrs["a"]).toBe("1 & 2");
    expect(n.text).toBe("a < b AB");
    expect(childText(x, "urn:x", "v")).toBe("<raw>&amp;");
    expect(findAll(x, "DAV:", "n")).toHaveLength(1);
  });
  it("DOCTYPE bị từ chối (chống XXE / billion laughs)", () => {
    expect(() => parseXml(`<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><a>&xxe;</a>`)).toThrowError(expect.objectContaining({ code: "invalid-response", detail: "xml-doctype" }));
  });
  it("ENTITY/khai báo `<!` lạ bị từ chối ngay cả không có DOCTYPE", () => {
    expect(() => parseXml(`<a><!ENTITY x "y"></a>`)).toThrowError(expect.objectContaining({ detail: "xml-doctype" }));
  });
  it("thực thể tự định nghĩa (&xxe;) không được giải", () => {
    expect(() => parseXml(`<a>&xxe;</a>`)).toThrowError(expect.objectContaining({ detail: "xml-entity" }));
  });
  it("thẻ lệch, lồng quá sâu, quá nhiều nút", () => {
    expect(() => parseXml(`<a><b></a>`)).toThrowError(expect.objectContaining({ code: "invalid-response" }));
    expect(() => parseXml("<a>".repeat(200) + "</a>".repeat(200))).toThrowError(expect.objectContaining({ detail: "xml-depth" }));
    expect(() => parseXml("<a>" + "<b/>".repeat(50), { maxNodes: 10 })).toThrowError(expect.objectContaining({ detail: "xml-size" }));
  });
});

describe("CalDAV: khám phá", () => {
  it("principal → calendar-home-set → danh sách lịch (lọc bộ sưu tập không phải lịch sự kiện), Basic auth", async () => {
    const s = await startServer(caldavHandler(() => []));
    const d = await discoverCalDav(authed(), s.origin + "/");
    expect(s.seen.map((x) => `${x.method} ${x.path}`)).toEqual(["PROPFIND /", "PROPFIND /principals/u1/", "PROPFIND /cal/u1/"]);
    expect(s.seen[0]!.headers["authorization"]).toBe("Basic " + Buffer.from("nguoi:mat-khau-ung-dung").toString("base64"));
    expect(s.seen[0]!.headers["depth"]).toBe("0");
    expect(s.seen[2]!.headers["depth"]).toBe("1");
    expect(d.calendars).toEqual([{ id: s.origin + "/cal/u1/work/", name: "Công việc", color: "#FF8800", primary: false, selected: true, canWrite: false, href: s.origin + "/cal/u1/work/" }]);
  });
  it("sai mật khẩu (401) → auth, không thử lại vô hạn", async () => {
    const s = await startServer((_r, res) => sendText(res, 401, "", { "WWW-Authenticate": 'Basic realm="x"' }));
    await expect(discoverCalDav(authed(), s.origin + "/")).rejects.toMatchObject({ code: "auth" });
    expect(s.seen.length).toBeLessThanOrEqual(2);
  });
  it("home-set trỏ sang host lạ bị chính sách chặn", async () => {
    const s = await startServer((r, res) => {
      if (r.path === "/") return sendText(res, 207, ms(resp("/", "<d:current-user-principal><d:href>/p/</d:href></d:current-user-principal>")));
      sendText(res, 207, ms(resp("/p/", "<c:calendar-home-set><d:href>https://evil.example/cal/</d:href></c:calendar-home-set>")));
    });
    await expect(discoverCalDav(authed(), s.origin + "/")).rejects.toMatchObject({ code: "http", detail: "host-blocked" });
  });
  it("phản hồi có XXE → invalid-response, thông báo lỗi không lộ nội dung", async () => {
    const s = await startServer((_r, res) => sendText(res, 207, `<!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>${ms("&xxe;")}`));
    const e = await discoverCalDav(authed(), s.origin + "/").catch((x) => x as Error);
    expect(e).toMatchObject({ code: "invalid-response", detail: "xml-doctype" });
    expect(String((e as Error).message)).not.toMatch(/passwd|root:/);
  });
  it("thiếu principal → invalid-response", async () => {
    const s = await startServer((_r, res) => sendText(res, 207, ms(resp("/", "<d:displayname>x</d:displayname>"))));
    await expect(discoverCalDav(authed(), s.origin + "/")).rejects.toMatchObject({ code: "invalid-response" });
  });
});

describe("CalDAV: calendar-query", () => {
  const base = (s: FakeServer) => ({ href: s.origin + "/cal/u1/work/", calId: "acc3:wk", color: "#ff8800", now: T0, localZone: "UTC" });
  it("REPORT có time-range đúng, Depth 1; chuyển calendar-data qua parseIcs/expand/toItems; provider caldav", async () => {
    const data = [
      ics("u-teams", "20261218T090000Z", "DESCRIPTION:SECRET-DESC https://teams.microsoft.com/l/meetup-join/abc\r\nLOCATION:Phòng 5\r\n"),
      ics("u-zoom", "20261219T090000Z", "LOCATION:https://zoom.us/j/12345678\r\n"),
    ];
    const s = await startServer(caldavHandler(() => data));
    const r = await syncCalDavCalendar(authed(), base(s));
    const rep = s.seen[0]!;
    expect(rep).toMatchObject({ method: "REPORT" });
    expect(rep.headers["depth"]).toBe("1");
    expect(rep.body).toContain("calendar-query");
    const fmt = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    expect(rep.body).toContain(`start="${fmt(T0 - 7 * DAY)}"`);
    expect(rep.body).toContain(`end="${fmt(T0 + 14 * DAY)}"`);
    expect(r.full).toBe(true);
    expect(r.removed).toEqual([]);
    const items = r.upserts.map((u) => u.item).sort((a, b) => a.start - b.start);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ uid: "u-teams", provider: "caldav", calId: "acc3:wk", color: "#ff8800", start: Date.UTC(2026, 11, 18, 9), title: "Họp u-teams", physicalLocation: true });
    expect(items[0]!.join?.service).toBe("teams");
    expect(items[1]!.join?.service).toBe("zoom");
    expect(items[1]!.physicalLocation).toBeFalsy();
    expect(JSON.stringify(items)).not.toContain("SECRET-DESC");
  });
  it("sự kiện lặp được mở rộng trong cửa sổ", async () => {
    const s = await startServer(caldavHandler(() => [ics("weekly", "20261210T090000Z", "RRULE:FREQ=WEEKLY;COUNT=10\r\n")]));
    const r = await syncCalDavCalendar(authed(), base(s));
    expect(r.upserts.length).toBeGreaterThanOrEqual(3);
    expect(new Set(r.upserts.map((u) => u.id)).size).toBe(r.upserts.length);
  });
  it("tài nguyên .ics hỏng bị bỏ, phần còn lại vẫn được", async () => {
    const s = await startServer(caldavHandler(() => ["không phải ics", ics("ok", "20261218T090000Z")]));
    const r = await syncCalDavCalendar(authed(), base(s));
    expect(r.upserts.map((u) => u.item.uid)).toEqual(["ok"]);
  });
  it("lỗi 5xx → http, 401 → auth", async () => {
    let n = 0;
    const s = await startServer((_r, res) => sendText(res, n++ === 0 ? 500 : 401, ""));
    await expect(syncCalDavCalendar(authed(), base(s))).rejects.toMatchObject({ code: "http" });
    await expect(syncCalDavCalendar(authed(), base(s))).rejects.toMatchObject({ code: "auth" });
  });
});

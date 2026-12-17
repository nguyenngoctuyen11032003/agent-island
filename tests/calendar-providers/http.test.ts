import { describe, expect, it } from "vitest";
import { createHostPolicy, createNodeHttp, formBody, parseRetryAfter, withPolicy } from "../../src/main/calendar/http";
import { ProviderError } from "../../src/main/calendar/types";
import { loopbackHttp, sendJson, sendText, startServer } from "./helpers";

describe("chính sách host", () => {
  const p = createHostPolicy({ hosts: ["www.googleapis.com"] });
  it("chỉ https tới host đã cho", () => {
    expect(p.allows(new URL("https://www.googleapis.com/x"))).toBe(true);
    expect(p.allows(new URL("http://www.googleapis.com/x"))).toBe(false);
    expect(p.allows(new URL("https://evil.example/x"))).toBe(false);
    expect(p.allows(new URL("https://www.googleapis.com.evil.io/x"))).toBe(false);
  });
  it("loopback http chỉ khi bật cờ test", () => {
    expect(p.allows(new URL("http://127.0.0.1:9/x"))).toBe(false);
    expect(createHostPolicy({ hosts: [], allowLoopbackHttp: true }).allows(new URL("http://127.0.0.1:9/x"))).toBe(true);
  });
  it("addHost với site cho phép máy chủ con cùng miền (iCloud) nhưng không miền khác", () => {
    const q = createHostPolicy({ hosts: [] });
    q.addHost("caldav.icloud.com", { site: true });
    expect(q.allows(new URL("https://p12-caldav.icloud.com/x"))).toBe(true);
    expect(q.allows(new URL("https://icloud.com.evil.io/x"))).toBe(false);
  });
  it("withPolicy chặn URL lạ trước khi gọi", async () => {
    let called = 0;
    const c = withPolicy(async () => { called++; return { status: 200, headers: {}, body: "" }; }, p);
    await expect(c({ url: "https://evil.example/" })).rejects.toMatchObject({ code: "http", detail: "host-blocked" });
    expect(called).toBe(0);
  });
});

describe("máy khách node http", () => {
  it("GET trả status, header chữ thường và thân", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { a: 1 }, { "X-Foo": "bar" }));
    const r = await loopbackHttp()({ url: s.origin + "/x" });
    expect(r.status).toBe(200);
    expect(r.headers["x-foo"]).toBe("bar");
    expect(JSON.parse(r.body)).toEqual({ a: 1 });
  });
  it("chuyển hướng sang host lạ bị từ chối", async () => {
    const s = await startServer((_r, res) => sendText(res, 302, "", { Location: "http://evil.example/steal" }));
    await expect(loopbackHttp()({ url: s.origin + "/x" })).rejects.toMatchObject({ code: "invalid-response", detail: "redirect-blocked" });
  });
  it("chuyển hướng tới origin khác cùng được phép: bỏ Authorization", async () => {
    const b = await startServer((_r, res) => sendJson(res, 200, {}));
    const a = await startServer((_r, res) => sendText(res, 307, "", { Location: b.origin + "/y" }));
    const r = await loopbackHttp()({ url: a.origin + "/x", headers: { Authorization: "Bearer SECRET" } });
    expect(r.status).toBe(200);
    expect(a.seen[0]!.headers["authorization"]).toBe("Bearer SECRET");
    expect(b.seen[0]!.headers["authorization"]).toBeUndefined();
  });
  it("chuyển hướng cùng origin giữ phương thức và thân (PROPFIND)", async () => {
    const s = await startServer((r, res) => { if (r.path === "/a") sendText(res, 308, "", { Location: "/b" }); else sendText(res, 207, "ok"); });
    const r = await loopbackHttp()({ url: s.origin + "/a", method: "PROPFIND", body: "<x/>", headers: { Authorization: "Basic abc" } });
    expect(r.status).toBe(207);
    expect(s.seen[1]).toMatchObject({ method: "PROPFIND", body: "<x/>" });
    expect(s.seen[1]!.headers["authorization"]).toBe("Basic abc");
  });
  it("vượt maxBytes bị từ chối", async () => {
    const s = await startServer((_r, res) => sendText(res, 200, "x".repeat(5000)));
    await expect(loopbackHttp()({ url: s.origin + "/", maxBytes: 1000 })).rejects.toMatchObject({ code: "invalid-response", detail: "too-large" });
  });
  it("timeout → network", async () => {
    const s = await startServer(() => { /* không bao giờ trả lời */ });
    await expect(loopbackHttp()({ url: s.origin + "/", timeoutMs: 80 })).rejects.toMatchObject({ code: "network", detail: "timeout" });
  });
  it("kết nối bị từ chối → network", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, {}));
    const url = s.origin + "/";
    await s.close();
    await expect(loopbackHttp()({ url })).rejects.toBeInstanceOf(ProviderError);
    await expect(loopbackHttp()({ url })).rejects.toMatchObject({ code: "network" });
  });
  it("URL ngoài chính sách bị chặn ở chính máy khách", async () => {
    const c = createNodeHttp({ policy: createHostPolicy({ hosts: [] }) });
    await expect(c({ url: "http://127.0.0.1:1/" })).rejects.toMatchObject({ detail: "host-blocked" });
  });
});

describe("tiện ích", () => {
  it("parseRetryAfter: giây và ngày HTTP", () => {
    expect(parseRetryAfter("7", 0)).toBe(7000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4000)).toBe(6000);
    expect(parseRetryAfter(undefined, 0)).toBeUndefined();
    expect(parseRetryAfter("abc", 0)).toBeUndefined();
    expect(parseRetryAfter("-5", 0)).toBeUndefined();
  });
  it("formBody mã hóa và bỏ giá trị undefined", () => {
    expect(formBody({ a: "x y&z", b: undefined, c: "1" })).toBe("a=x%20y%26z&c=1");
  });
});

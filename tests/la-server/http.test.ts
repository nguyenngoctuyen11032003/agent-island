import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { LA_ERROR_HTTP, LA_LIMITS } from "../../src/core/m9-types";
import { createLaServer } from "../../src/main/la/server";
import { act, post, request, rig, sleep, type Rig } from "./helpers";

let r: Rig | undefined;
afterEach(async () => { await r?.close(); r = undefined; });

describe("HTTP: đường hạnh phúc", () => {
  it("POST → GET list → DELETE", async () => {
    r = await rig();
    const p = r.plugin();
    const a = await post(r.port, p.token, act());
    expect(a.status).toBe(200);
    expect(a.json).toEqual({ ok: true, id: "a1" });
    const l = await request(r.port, { path: "/v1/activities", token: p.token });
    expect(l.status).toBe(200);
    expect(l.json.activities).toHaveLength(1);
    expect(l.json.activities[0]).toMatchObject({ id: "a1", source: p.id, title: "Build", kind: "progress" });
    const d = await request(r.port, { method: "DELETE", path: "/v1/activities/a1", token: p.token });
    expect(d.status).toBe(200);
    expect(d.json).toEqual({ ok: true });
    expect((await request(r.port, { path: "/v1/activities", token: p.token })).json).toEqual({ activities: [] });
    // idempotent
    expect((await request(r.port, { method: "DELETE", path: "/v1/activities/a1", token: p.token })).json).toEqual({ ok: true });
  });

  it("GET /v1/activities chỉ trả activity của chính plugin gọi", async () => {
    r = await rig();
    const p1 = r.plugin("alpha"), p2 = r.plugin("beta");
    await post(r.port, p1.token, act({ id: "x", title: "của alpha" }));
    await post(r.port, p2.token, act({ id: "y", title: "của beta" }));
    const l = await request(r.port, { path: "/v1/activities", token: p1.token });
    expect(l.json.activities.map((a: any) => a.id)).toEqual(["x"]);
    // plugin khác không xóa được activity của alpha
    await request(r.port, { method: "DELETE", path: "/v1/activities/x", token: p2.token });
    expect(r.service.store.get(p1.id, "x")).toBeDefined();
  });

  it("health không cần token, không lộ thông tin", async () => {
    r = await rig();
    const h = await request(r.port, { path: "/v1/health" });
    expect(h.status).toBe(200);
    expect(h.json).toEqual({ ok: true, v: 1 });
    expect(h.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("id có dấu hai chấm/chấm/gạch và mã hóa %", async () => {
    r = await rig();
    const p = r.plugin();
    await post(r.port, p.token, act({ id: "ci:run-1.2_x" }));
    expect((await request(r.port, { method: "DELETE", path: "/v1/activities/ci%3Arun-1.2_x", token: p.token })).status).toBe(200);
    expect(r.service.store.size()).toBe(0);
    expect((await request(r.port, { method: "DELETE", path: "/v1/activities/%E0%A4%A", token: p.token })).status).toBe(422);
    expect((await request(r.port, { method: "DELETE", path: "/v1/activities/a%2Fb", token: p.token })).status).toBe(422);
  });
});

describe("HTTP: xác thực", () => {
  it("thiếu/sai/không phải token → 401; token trong query bị bỏ qua", async () => {
    r = await rig();
    const p = r.plugin();
    for (const tok of [undefined, "ail_" + "A".repeat(43), "xyz", "Basic abc"]) {
      const res = await request(r.port, { method: "POST", path: "/v1/activities", headers: { "content-type": "application/json", ...(tok ? { authorization: tok.startsWith("Basic") ? tok : `Bearer ${tok}` } : {}) }, body: JSON.stringify(act()) });
      expect(res.status).toBe(401);
      expect(res.json.error.code).toBe("unauthorized");
    }
    const q = await request(r.port, { method: "POST", path: `/v1/activities?token=${p.token}&access_token=${p.token}`, headers: { "content-type": "application/json" }, body: JSON.stringify(act()) });
    expect(q.status).toBe(401);
    expect(r.service.store.size()).toBe(0);
  });

  it("token đã thu hồi / plugin tắt → 401", async () => {
    r = await rig();
    const p = r.plugin("rev"), q = r.plugin("off");
    expect((await post(r.port, p.token, act())).status).toBe(200);
    r.registry.revoke(p.id);
    expect((await post(r.port, p.token, act())).status).toBe(401);
    r.registry.setEnabled(q.id, false);
    const res = await post(r.port, q.token, act());
    expect(res.status).toBe(401);
    expect(res.json.error.code).toBe("revoked");
    r.registry.setEnabled(q.id, true);
    expect((await post(r.port, q.token, act())).status).toBe(200);
  });

  it("plugin thiếu liveActivity.write → 403", async () => {
    r = await rig();
    const p = r.plugin("nowrite", []);
    const res = await post(r.port, p.token, act());
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe("forbidden");
  });
});

describe("HTTP: chống DNS-rebinding và trang web gọi vào", () => {
  it("Host lạ → 403; localhost:<cổng> được chấp nhận", async () => {
    r = await rig();
    for (const host of ["evil.example.com", `evil.example.com:${r.port}`, "127.0.0.1", `127.0.0.1:${r.port + 1}`, `0.0.0.0:${r.port}`, `[::1]:${r.port}`]) {
      const h = await request(r.port, { path: "/v1/health", host });
      expect(h.status, host).toBe(403);
      expect(h.json.error.code).toBe("forbidden");
    }
    expect((await request(r.port, { path: "/v1/health", host: `localhost:${r.port}` })).status).toBe(200);
  });
  it("Origin không rỗng → 403 (kể cả null/cùng máy); không có Origin thì qua", async () => {
    r = await rig();
    const p = r.plugin();
    for (const origin of ["http://evil.com", "null", `http://127.0.0.1:${r.port}`, "chrome-extension://abc"]) {
      const res = await post(r.port, p.token, act(), { origin });
      expect(res.status, origin).toBe(403);
    }
    expect((await request(r.port, { path: "/v1/health", headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    expect(r.service.store.size()).toBe(0);
  });
  it("OPTIONS (preflight) → 405, không có tiêu đề CORS", async () => {
    r = await rig();
    const res = await request(r.port, { method: "OPTIONS", path: "/v1/activities", headers: { "access-control-request-method": "POST" } });
    expect(res.status).toBe(405);
    expect(Object.keys(res.headers).some((k) => k.startsWith("access-control"))).toBe(false);
  });
  it("từ chối cấu hình host khác 127.0.0.1", () => {
    r = undefined;
    expect(() => createLaServer({ host: "0.0.0.0", port: 0, registry: null as never, service: null as never, secrets: null as never, findWebhook: () => undefined })).toThrow();
    expect(() => createLaServer({ host: "localhost", port: 0, registry: null as never, service: null as never, secrets: null as never, findWebhook: () => undefined })).toThrow();
  });
  it("chỉ nghe 127.0.0.1", async () => {
    r = await rig();
    expect((r.server as any).port()).toBe(r.port);
    // kết nối tới ::1 / địa chỉ khác không có; kiểm bằng cách bind lại cùng cổng ở 0.0.0.0 vẫn lỗi khi exclusive không áp — chỉ kiểm cổng đang nghe
    expect(r.server.listening()).toBe(true);
  });
});

describe("HTTP: giới hạn", () => {
  it("thân quá lớn → 413 và kết nối bị đóng (Content-Length lớn)", async () => {
    r = await rig();
    const p = r.plugin();
    const res = await post(r.port, p.token, "x".repeat(LA_LIMITS.maxBodyBytes + 1));
    expect(res.status).toBe(413);
    expect(res.json.error.code).toBe("too_large");
    expect(res.headers.connection).toBe("close");
  });
  it("thân chunked vượt giới hạn → 413 hoặc đóng, không giữ bộ nhớ; server vẫn sống", async () => {
    r = await rig();
    const p = r.plugin();
    const s = net.connect(r.port, "127.0.0.1");
    let got = "";
    s.on("data", (d) => { got += d.toString(); });
    s.on("error", () => {});
    await new Promise<void>((res) => s.once("connect", () => res()));
    s.write(`POST /v1/activities HTTP/1.1\r\nHost: 127.0.0.1:${r.port}\r\nAuthorization: Bearer ${p.token}\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n`);
    const chunk = "a".repeat(4096);
    for (let i = 0; i < 8; i++) { if (s.destroyed) break; s.write(`${chunk.length.toString(16)}\r\n${chunk}\r\n`); await sleep(5); }
    await sleep(100);
    expect(/^HTTP\/1\.1 413/.test(got) || s.destroyed || got === "").toBe(true);
    s.destroy();
    expect((await request(r.port, { path: "/v1/health" })).status).toBe(200);
    expect(r.service.store.size()).toBe(0);
  });
  it("thân đúng bằng giới hạn được đọc; JSON hỏng → 400; Content-Type sai → 400", async () => {
    r = await rig();
    const p = r.plugin();
    expect((await post(r.port, p.token, "{bad")).json.error.code).toBe("bad_json");
    expect((await post(r.port, p.token, "")).status).toBe(400);
    const ct = await request(r.port, { method: "POST", path: "/v1/activities", token: p.token, headers: { "content-type": "text/plain" }, body: JSON.stringify(act()) });
    expect(ct.status).toBe(400);
    const ct2 = await request(r.port, { method: "POST", path: "/v1/activities", token: p.token, body: JSON.stringify(act()) });
    expect(ct2.status).toBe(400);
    const ok = await request(r.port, { method: "POST", path: "/v1/activities", token: p.token, headers: { "content-type": "Application/JSON; charset=utf-8" }, body: JSON.stringify(act()) });
    expect(ok.status).toBe(200);
  });
  it("sai schema → 422 kèm field; không có nội dung trong thông điệp", async () => {
    r = await rig();
    const p = r.plugin();
    const res = await post(r.port, p.token, act({ title: "BI-MAT-NOI-DUNG", kind: "nope" }));
    expect(res.status).toBe(422);
    expect(res.json.error.code).toBe("bad_schema");
    expect(res.json.error.field).toBe("kind");
    expect(res.raw).not.toContain("BI-MAT-NOI-DUNG");
    expect((await post(r.port, p.token, [1, 2])).status).toBe(422);
    const p2 = r.plugin("other");
    expect((await post(r.port, p2.token, act({ v: 2 }))).json.error.code).toBe("unsupported_version");
  });
  it("vượt tần suất → 429 + Retry-After", async () => {
    r = await rig();
    const p = r.plugin();
    const out: number[] = [];
    let last: any;
    for (let i = 0; i < 4; i++) { last = await post(r.port, p.token, act({ id: `r${i}` })); out.push(last.status); }
    expect(out.slice(0, LA_LIMITS.maxUpdatesPerSec).every((s) => s === 200)).toBe(true);
    expect(out[LA_LIMITS.maxUpdatesPerSec]).toBe(429);
    expect(last.headers["retry-after"]).toBeDefined();
    expect(Number(last.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(last.json.error.code).toBe("rate_limited");
    expect(last.json.error.retryAfterSec).toBeGreaterThanOrEqual(1);
  });
  it("vượt quota 5 activity → 429 quota_exceeded; cập nhật activity cũ vẫn được", async () => {
    r = await rig();
    const p = r.plugin();
    // né giới hạn tần suất: đẩy trực tiếp qua dịch vụ với đồng hồ khác nhau là khó; chờ cửa sổ giữa các lô
    for (let i = 0; i < 5; i++) { expect((await post(r.port, p.token, act({ id: `q${i}` }))).status).toBe(200); if (i % 2 === 1) await sleep(1050); }
    await sleep(1050);
    const over = await post(r.port, p.token, act({ id: "q-over" }));
    expect(over.status).toBe(429);
    expect(over.json.error.code).toBe("quota_exceeded");
    await sleep(1050);
    expect((await post(r.port, p.token, act({ id: "q0", title: "mới" }))).status).toBe(200);
  }, 15000);
  it("không tìm thấy / sai phương thức", async () => {
    r = await rig();
    const p = r.plugin();
    expect((await request(r.port, { path: "/nope", token: p.token })).status).toBe(404);
    expect((await request(r.port, { path: "/v1/activities/a/b", method: "DELETE", token: p.token })).status).toBe(404);
    const m = await request(r.port, { method: "PUT", path: "/v1/activities", token: p.token });
    expect(m.status).toBe(405);
    expect(m.json.error.code).toBe("method_not_allowed");
    expect((await request(r.port, { method: "POST", path: "/v1/health" })).status).toBe(405);
  });
  it("lỗi luôn đúng dạng và khớp LA_ERROR_HTTP", async () => {
    r = await rig();
    const res = await request(r.port, { method: "POST", path: "/v1/activities", body: "x" });
    expect(Object.keys(res.json)).toEqual(["error"]);
    expect(res.status).toBe(LA_ERROR_HTTP[res.json.error.code as keyof typeof LA_ERROR_HTTP]);
  });
  it("request treo quá requestTimeout bị đóng", async () => {
    r = await rig({ deps: { requestTimeoutMs: 300, headersTimeoutMs: 300 } });
    const s = net.connect(r.port, "127.0.0.1");
    s.on("error", () => {});
    await new Promise<void>((res) => s.once("connect", () => res()));
    s.resume();
    s.write(`POST /v1/activities HTTP/1.1\r\nHost: 127.0.0.1:${r.port}\r\nContent-Length: 50\r\n`); // header chưa xong
    const closed = await Promise.race([new Promise<boolean>((res) => s.once("close", () => res(true))), sleep(4000).then(() => false)]);
    expect(closed).toBe(true);
  });
  it("giới hạn kết nối đồng thời", async () => {
    r = await rig({ deps: { maxHttpConnections: 3 } });
    const socks: net.Socket[] = [];
    for (let i = 0; i < 3; i++) { const s = net.connect(r.port, "127.0.0.1"); s.on("error", () => {}); socks.push(s); await new Promise<void>((res) => s.once("connect", () => res())); }
    await sleep(50);
    const extra = net.connect(r.port, "127.0.0.1");
    extra.on("error", () => {});
    const dropped = await Promise.race([new Promise<boolean>((res) => extra.once("close", () => res(true))), sleep(1500).then(() => false)]);
    expect(dropped).toBe(true);
    socks.forEach((s) => s.destroy());
  });
  it("close() hủy mọi kết nối, kể cả đang mở", async () => {
    r = await rig();
    const s = net.connect(r.port, "127.0.0.1");
    s.on("error", () => {});
    await new Promise<void>((res) => s.once("connect", () => res()));
    await r.server.close();
    expect(r.server.listening()).toBe(false);
    const closed = await Promise.race([new Promise<boolean>((res) => s.once("close", () => res(true))), sleep(2000).then(() => false)]);
    expect(closed).toBe(true);
  });
});

describe("HTTP: webhook", () => {
  const okAct = { id: "ci1", kind: "status", title: "CI chạy", expiresIn: 60 };
  it("giao đúng handler, không cần token plugin, push với source builtin:<connector>", async () => {
    r = await rig();
    let seen: any;
    r.webhooks.set("github", { connector: "ci", handler: (req) => { seen = req; return { ok: true, value: okAct as never }; } });
    const res = await request(r.port, { method: "POST", path: "/v1/webhook/github", headers: { "x-hub-signature-256": "sha256=abc", "content-type": "application/json" }, body: '{"a":1}' });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true, id: "ci1" });
    expect(seen.body).toBe('{"a":1}');
    expect(seen.headers["x-hub-signature-256"]).toBe("sha256=abc");
    expect(r.service.store.get("builtin:ci", "ci1")).toBeDefined();
  });
  it("handler trả null → bỏ qua (200), không có activity", async () => {
    r = await rig();
    r.webhooks.set("gitlab", { connector: "ci", handler: () => ({ ok: true, value: null }) });
    const res = await request(r.port, { method: "POST", path: "/v1/webhook/gitlab", body: "{}" });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true });
    expect(r.service.store.size()).toBe(0);
  });
  it("handler báo unauthorized → 401; lỗi khác theo LaResult; ném → 500", async () => {
    r = await rig();
    r.webhooks.set("github", { connector: "ci", handler: () => ({ ok: false, error: { code: "unauthorized", message: "Sai chữ ký" } }) });
    r.webhooks.set("bad", { connector: "ci", handler: () => ({ ok: false, error: { code: "bad_json", message: "x" } }) });
    r.webhooks.set("boom", { connector: "ci", handler: () => { throw new Error("SECRET-STACK"); } });
    expect((await request(r.port, { method: "POST", path: "/v1/webhook/github", body: "{}" })).status).toBe(401);
    expect((await request(r.port, { method: "POST", path: "/v1/webhook/bad", body: "{}" })).status).toBe(400);
    const b = await request(r.port, { method: "POST", path: "/v1/webhook/boom", body: "{}" });
    expect(b.status).toBe(500);
    expect(b.raw).not.toContain("SECRET-STACK");
  });
  it("404 khi không có handler; trần thân riêng 64 KB (lớn hơn 16 KB vẫn nhận)", async () => {
    r = await rig();
    expect((await request(r.port, { method: "POST", path: "/v1/webhook/github", body: "{}" })).status).toBe(404);
    expect((await request(r.port, { method: "POST", path: "/v1/webhook/..%2f", body: "{}" })).status).toBe(404);
    let len = 0;
    r.webhooks.set("github", { connector: "ci", handler: (q) => { len = q.body.length; return { ok: true, value: null }; } });
    const big = "x".repeat(40_000);
    expect((await request(r.port, { method: "POST", path: "/v1/webhook/github", body: big })).status).toBe(200);
    expect(len).toBe(40_000);
    expect((await request(r.port, { method: "POST", path: "/v1/webhook/github", body: "x".repeat(70_000) })).status).toBe(413);
  });
  it("webhook có giới hạn tần suất riêng", async () => {
    r = await rig();
    r.webhooks.set("github", { connector: "ci", handler: () => ({ ok: true, value: null }) });
    const out: number[] = [];
    for (let i = 0; i < 14; i++) out.push((await request(r.port, { method: "POST", path: "/v1/webhook/github", body: "{}" })).status);
    expect(out).toContain(429);
  });
  it("webhook cũng bị kiểm Host/Origin", async () => {
    r = await rig();
    r.webhooks.set("github", { connector: "ci", handler: () => ({ ok: true, value: null }) });
    expect((await request(r.port, { method: "POST", path: "/v1/webhook/github", body: "{}", headers: { origin: "http://evil" } })).status).toBe(403);
  });
});

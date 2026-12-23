import { afterEach, describe, expect, it } from "vitest";
import { connect as tlsConnect } from "node:tls";
import { Agent } from "node:https";
import { createPhoneServer, PhoneServerError, HOLD_MS } from "../../src/main/phone/server";
import { sameFingerprint } from "../../src/main/phone/tls";
import { FakeCore, FakePerms, LOOPBACK, perm, startHarness, type Harness } from "./fakes";

let h: Harness | null = null;
afterEach(async () => { await h?.stop(); h = null; });

const pair = async (x: Harness) => {
  x.core.startPairing(x.core.clock);
  const r = await x.call("POST", "/pair", { body: { code: "123456", name: "Pixel" } });
  expect(r.status).toBe(200);
  return { id: r.json.deviceId as string, secret: r.json.secret as string };
};
const nonce = async (x: Harness, dev: { id: string; secret: string }, permId: number) => {
  const r = await x.call("POST", "/nonce", { headers: x.auth(dev), body: { permId } });
  expect(r.status).toBe(200);
  return r.json.nonce as string;
};

describe("trang và tiêu đề bảo mật", () => {
  it("TLS thật: dấu vân tay chứng chỉ khớp, trang có CSP nonce, không CORS, không cache", async () => {
    h = await startHarness();
    const r = await h.call("GET", "/", { headers: { "accept-language": "vi-VN,vi;q=0.9" } });
    expect(r.status).toBe(200);
    expect(sameFingerprint(r.peerFingerprint, h.fingerprint)).toBe(true);
    expect(r.text).toContain(h.fingerprint);
    expect(r.text).toContain('lang="vi"');
    const csp = String(r.headers["content-security-policy"]);
    const n = /nonce-([A-Za-z0-9+/=]+)/.exec(csp)![1]!;
    expect(r.text).toContain(`<script nonce="${n}">`);
    expect(r.text).toContain(`<style nonce="${n}">`);
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain("unsafe-inline");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(Object.keys(r.headers).some((k) => k.startsWith("access-control-"))).toBe(false);
    const en = await h.call("GET", "/", { headers: { "accept-language": "en-US" } });
    expect(en.text).toContain('lang="en"');
  });
  it("mỗi lần tải có nonce khác nhau", async () => {
    h = await startHarness();
    const a = await h.call("GET", "/"), b = await h.call("GET", "/");
    expect(a.headers["content-security-policy"]).not.toBe(b.headers["content-security-policy"]);
  });
  it("tính năng tắt thì từ chối mọi thứ", async () => {
    h = await startHarness({ settings: { enabled: false } });
    expect((await h.call("GET", "/")).status).toBe(403);
  });
});

describe("ghép đôi", () => {
  it("mã đúng → deviceId + secret đúng một lần; mã dùng lại bị từ chối", async () => {
    h = await startHarness();
    const dev = await pair(h);
    expect(dev.id).toMatch(/^dev/);
    expect(dev.secret.length).toBeGreaterThan(20);
    const again = await h.call("POST", "/pair", { body: { code: "123456" } });
    expect(again.status).toBe(409);
    expect(again.json.error).toBe("no-pairing");
    expect(again.text).not.toContain(dev.secret);
  });
  it("mã sai / hết hạn / định dạng sai", async () => {
    h = await startHarness();
    h.core.startPairing(h.core.clock);
    expect((await h.call("POST", "/pair", { body: { code: "000000" } })).status).toBe(403);
    expect((await h.call("POST", "/pair", { body: { code: "12ab" } })).status).toBe(400);
    expect((await h.call("POST", "/pair", { body: { code: 123456 } })).status).toBe(400);
    h.core.clock += 3 * 60_000;
    const r = await h.call("POST", "/pair", { body: { code: "123456" } });
    expect(r.json.error).toBe("no-pairing"); // lõi đã đóng phiên khi hết hạn
  });
  it("khóa tạm sau nhiều lần sai: kể cả mã đúng cũng bị 429", async () => {
    h = await startHarness({ limits: { badPerMinute: 1000 } });
    h.core.startPairing(h.core.clock);
    for (let i = 0; i < 5; i++) expect((await h.call("POST", "/pair", { body: { code: "999999" } })).status).toBe(403);
    const r = await h.call("POST", "/pair", { body: { code: "123456" } });
    expect(r.status).toBe(429);
    expect(r.json.error).toBe("locked");
    expect(h.core.logs.some((l) => l.kind === "lockout")).toBe(true);
    expect(h.core.devices.size).toBe(0);
  });
  it("xác thực sai nhiều lần cũng bị khóa", async () => {
    h = await startHarness({ limits: { badPerMinute: 1000 } });
    const dev = await pair(h);
    for (let i = 0; i < 5; i++) expect((await h.call("GET", "/perms", { headers: { "x-device-id": dev.id, authorization: "Bearer sai" } })).status).toBe(401);
    expect((await h.call("GET", "/perms", { headers: h.auth(dev) })).status).toBe(429);
  });
  it("nhật ký không chứa bí mật", async () => {
    h = await startHarness();
    const dev = await pair(h);
    await h.call("GET", "/perms", { headers: h.auth(dev) });
    expect(JSON.stringify(h.core.logs)).not.toContain(dev.secret);
    // pair-ok/connect do lõi ghi; server chỉ ghi decide + reject/lockout của tầng truyền tải (không trùng).
    expect(h.core.logs.map((l) => l.kind)).not.toEqual(expect.arrayContaining(["pair-ok", "connect"]));
  });
});

describe("danh sách, nonce, quyết định", () => {
  it("luồng pair → perms → nonce → decide", async () => {
    h = await startHarness();
    const dev = await pair(h);
    const list = await h.call("GET", "/perms", { headers: h.auth(dev) });
    expect(list.status).toBe(200);
    expect(list.json.items).toEqual([{ id: 1, tool: "Bash", what: "npm test", mode: "tap" }]);
    const n = await nonce(h, dev, 1);
    const d = await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 1, decision: "allow", nonce: n } });
    expect(d.status).toBe(200);
    expect(h.perms.decided).toEqual([[1, "allow", { by: "phone" }]]);
    expect(h.core.logs.some((l) => l.kind === "decide" && l.deviceId === dev.id)).toBe(true);
    expect(JSON.stringify(h.core.logs)).not.toContain("npm test"); // nhật ký không ghi lệnh
  });
  it("lệnh trong danh sách được che bí mật lần nữa", async () => {
    h = await startHarness();
    h.perms.items = [perm({ detail: "curl -H 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789' https://x.test" })];
    const dev = await pair(h);
    const list = await h.call("GET", "/perms", { headers: h.auth(dev) });
    expect(list.text).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
  });
  it("phát lại nonce thất bại; thiếu nonce và nonce của yêu cầu khác thất bại", async () => {
    h = await startHarness();
    h.perms.items = [perm({ id: 1 }), perm({ id: 2 })];
    const dev = await pair(h);
    const n = await nonce(h, dev, 1);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 1, decision: "allow" } })).status).toBe(403);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 2, decision: "allow", nonce: n } })).status).toBe(403);
    // nonce đã bị đốt bởi lần thử gắn nhầm yêu cầu
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 1, decision: "allow", nonce: n } })).status).toBe(403);
    const n2 = await nonce(h, dev, 1);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 1, decision: "deny", nonce: n2 } })).status).toBe(200);
    // phát lại đúng nonce đó cho yêu cầu 2 hay 1 đều thất bại
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 1, decision: "deny", nonce: n2 } })).status).toBe(409);
    expect(h.perms.decided).toHaveLength(1);
  });
  it("nonce của thiết bị khác không dùng được", async () => {
    h = await startHarness();
    const a = await pair(h), b = await pair(h);
    const n = await nonce(h, a, 1);
    expect((await h.call("POST", "/decide", { headers: h.auth(b), body: { permId: 1, decision: "allow", nonce: n } })).status).toBe(403);
    expect(h.perms.decided).toEqual([]);
  });
  it("yêu cầu đã biến mất → 409; quyết định lạ/JSON hỏng/kiểu sai bị từ chối", async () => {
    h = await startHarness();
    const dev = await pair(h);
    expect((await h.call("POST", "/nonce", { headers: h.auth(dev), body: { permId: 99 } })).status).toBe(409);
    const n = await nonce(h, dev, 1);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 1, decision: "terminal", nonce: n } })).status).toBe(400);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), raw: "{bad", body: {} })).status).toBe(400);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), raw: "null" , body: {} })).status).toBe(400);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: "1", decision: "allow", nonce: n } })).status).toBe(400);
    expect(h.perms.decided).toEqual([]);
  });
  it("yêu cầu hết hạn hook không còn thấy được", async () => {
    h = await startHarness();
    h.perms.items = [perm({ expiresAt: h.core.clock + 5000 })];
    const dev = await pair(h);
    expect(((await h.call("GET", "/perms", { headers: h.auth(dev) })).json.items as Array<{ ttl: number }>)[0]!.ttl).toBe(5000);
    h.core.clock += 6000;
    expect((await h.call("GET", "/perms", { headers: h.auth(dev) })).json.items).toEqual([]);
  });
  it("câu hỏi, kế hoạch, lệnh bị cắt: luôn 'trả lời trên máy tính'", async () => {
    h = await startHarness({ settings: { allowDanger: true } });
    h.perms.items = [perm({ id: 1, tool: "ExitPlanMode" }), perm({ id: 2, tool: "AskUserQuestion", questions: [{ question: "q", multiSelect: false, options: [{ label: "a" }] }] }), perm({ id: 3, truncated: true }), perm({ id: 4, danger: true, truncated: true })];
    const dev = await pair(h);
    const list = (await h.call("GET", "/perms", { headers: h.auth(dev) })).json.items as Array<{ mode: string }>;
    expect(list.map((x) => x.mode)).toEqual(["pc", "pc", "pc", "pc"]);
    for (const id of [1, 2, 3, 4]) {
      expect((await h.call("POST", "/nonce", { headers: h.auth(dev), body: { permId: id } })).status).toBe(409);
      const n = h.core.issueNonce(dev.id, id, h.core.clock).nonce; // kể cả khi có nonce hợp lệ
      expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: id, decision: "allow", nonce: n } })).status).toBe(409);
    }
    expect(h.perms.decided).toEqual([]);
  });
});

describe.each([false, true])("lệnh nguy hiểm (nonce đơn=%s)", (single) => {
  const danger = () => perm({ id: 7, danger: true, detail: "rm -rf build", dangerInfo: { dangerous: true, categories: ["mass-delete"] } });

  it("allowDanger=false: cho phép bị từ chối ở mọi đường, từ chối (deny) vẫn được", async () => {
    h = await startHarness({ singleNonce: single });
    h.perms.items = [danger()];
    const dev = await pair(h);
    const item = ((await h.call("GET", "/perms", { headers: h.auth(dev) })).json.items as Array<Record<string, unknown>>)[0]!;
    expect(item.mode).toBe("deny");
    expect(item.reasons).toEqual(["mass-delete"]);
    const n = await nonce(h, dev, 7);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 7, decision: "allow", nonce: n } })).status).toBe(403);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 7, decision: "allow", nonce: n, hold: true } })).status).toBe(403);
    expect((await h.call("POST", "/hold", { headers: h.auth(dev), body: { permId: 7, nonce: n } })).status).toBe(403);
    expect(h.perms.decided).toEqual([]);
    const n2 = await nonce(h, dev, 7);
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 7, decision: "deny", nonce: n2 } })).status).toBe(200);
    expect(h.perms.decided).toEqual([[7, "deny", { by: "phone" }]]);
  });

  it("allowDanger=true: phải /hold rồi giữ ≥ 1,5 s theo đồng hồ máy chủ", async () => {
    h = await startHarness({ singleNonce: single, settings: { allowDanger: true } });
    h.perms.items = [danger()];
    const dev = await pair(h);
    const A = h.auth(dev);
    expect(((await h.call("GET", "/perms", { headers: A })).json.items as Array<{ mode: string }>)[0]!.mode).toBe("hold");

    // 1. Bỏ qua /hold: nonce thường + hold:true → bị từ chối
    let n = await nonce(h, dev, 7);
    expect((await h.call("POST", "/decide", { headers: A, body: { permId: 7, decision: "allow", nonce: n, hold: true } })).json.error).toBe("hold-required");

    // 2. Nhả quá sớm
    n = await nonce(h, dev, 7);
    const hold = await h.call("POST", "/hold", { headers: A, body: { permId: 7, nonce: n } });
    expect(hold.status).toBe(200);
    expect(hold.json.holdMs).toBe(HOLD_MS);
    h.core.clock += HOLD_MS - 1;
    expect((await h.call("POST", "/decide", { headers: A, body: { permId: 7, decision: "allow", nonce: hold.json.nonce, hold: true } })).json.error).toBe("hold-short");
    expect(h.perms.decided).toEqual([]);

    // 3. Giữ đủ lâu
    n = await nonce(h, dev, 7);
    const hold2 = await h.call("POST", "/hold", { headers: A, body: { permId: 7, nonce: n } });
    // nonce 1 đã bị đốt: dùng lại để /hold lần nữa thất bại
    expect((await h.call("POST", "/hold", { headers: A, body: { permId: 7, nonce: n } })).status).toBe(403);
    h.core.clock += HOLD_MS;
    const ok = await h.call("POST", "/decide", { headers: A, body: { permId: 7, decision: "allow", nonce: hold2.json.nonce, hold: true } });
    expect(ok.status).toBe(200);
    expect(h.perms.decided).toEqual([[7, "allow", { by: "phone" }]]);
  });

  it("giữ quá lâu (quá hạn) hoặc thiếu cờ hold bị từ chối; deny một chạm", async () => {
    h = await startHarness({ singleNonce: single, settings: { allowDanger: true }, limits: { holdMaxMs: 10_000 } });
    h.perms.items = [danger()];
    const dev = await pair(h);
    const A = h.auth(dev);
    let n = await nonce(h, dev, 7);
    const hold = await h.call("POST", "/hold", { headers: A, body: { permId: 7, nonce: n } });
    h.core.clock += 11_000;
    expect((await h.call("POST", "/decide", { headers: A, body: { permId: 7, decision: "allow", nonce: hold.json.nonce, hold: true } })).status).toBe(403);
    n = await nonce(h, dev, 7);
    const hold2 = await h.call("POST", "/hold", { headers: A, body: { permId: 7, nonce: n } });
    h.core.clock += HOLD_MS;
    expect((await h.call("POST", "/decide", { headers: A, body: { permId: 7, decision: "allow", nonce: hold2.json.nonce } })).status).toBe(403);
    expect(h.perms.decided).toEqual([]);
    n = await nonce(h, dev, 7);
    expect((await h.call("POST", "/decide", { headers: A, body: { permId: 7, decision: "deny", nonce: n } })).status).toBe(200);
  });

  it("/hold chỉ cho lệnh nguy hiểm", async () => {
    h = await startHarness({ singleNonce: single, settings: { allowDanger: true } });
    const dev = await pair(h);
    const n = await nonce(h, dev, 1);
    expect((await h.call("POST", "/hold", { headers: h.auth(dev), body: { permId: 1, nonce: n } })).status).toBe(403);
  });
});

describe("xác thực và thu hồi", () => {
  it("thiếu/sai thông tin xác thực → 401 và đóng kết nối; secret không đi qua URL", async () => {
    h = await startHarness();
    const dev = await pair(h);
    expect((await h.call("GET", "/perms")).status).toBe(401);
    expect((await h.call("GET", "/perms", { headers: { "x-device-id": dev.id } })).status).toBe(401);
    expect((await h.call("GET", `/perms?secret=${dev.secret}&id=${dev.id}`)).status).toBe(401);
    expect((await h.call("GET", "/perms", { headers: { "x-device-id": "nope", authorization: `Bearer ${dev.secret}` } })).status).toBe(401);
  });
  it("thu hồi: yêu cầu kế tiếp bị từ chối và socket đang mở bị đóng ngay (closeDevices)", async () => {
    h = await startHarness();
    const dev = await pair(h);
    const agent = new Agent({ keepAlive: true, rejectUnauthorized: false, maxSockets: 1 });
    const r = await h.call("GET", "/perms", { headers: h.auth(dev), agent });
    expect(r.status).toBe(200);
    const sock = Object.values((agent as unknown as { freeSockets: Record<string, import("node:net").Socket[]> }).freeSockets).flat()[0]!;
    expect(sock).toBeTruthy();
    const closed = new Promise<void>((res) => sock.once("close", () => res()));
    h.core.revoke(dev.id);
    expect(h.server.closeDevices([dev.id])).toBeGreaterThanOrEqual(1);
    await closed;
    expect((await h.call("GET", "/perms", { headers: h.auth(dev) })).status).toBe(401);
    agent.destroy();
  });
  it("thu hồi chỉ ở lõi (không gọi closeDevices): bộ quét vẫn đóng socket", async () => {
    h = await startHarness({ limits: { sweepMs: 30 } });
    const dev = await pair(h);
    const agent = new Agent({ keepAlive: true, rejectUnauthorized: false, maxSockets: 1 });
    await h.call("GET", "/perms", { headers: h.auth(dev), agent });
    const sock = Object.values((agent as unknown as { freeSockets: Record<string, import("node:net").Socket[]> }).freeSockets).flat()[0]!;
    const closed = new Promise<void>((res) => sock.once("close", () => res()));
    h.core.revokeAll();
    await closed;
    agent.destroy();
  });
  it("nonce chưa dùng của thiết bị bị thu hồi vô hiệu", async () => {
    h = await startHarness();
    const dev = await pair(h);
    const n = await nonce(h, dev, 1);
    h.core.revoke(dev.id);
    // Kết nối MỚI (agent: false): bộ quét (sweepMs 40 ms) có thể đóng socket keep-alive cũ của thiết bị vừa thu hồi đúng lúc gửi
    // yêu cầu → ECONNRESET chập chờn thay vì 401. Socket mới chưa gắn với thiết bị nào nên không bị quét.
    expect((await h.call("POST", "/decide", { headers: h.auth(dev), body: { permId: 1, decision: "allow", nonce: n }, agent: false })).status).toBe(401);
    expect(h.perms.decided).toEqual([]);
  });
});

describe("phạm vi nghe", () => {
  const mk = (address: string, tls: boolean | "none" = true, ifaces = LOOPBACK) => {
    const core = new FakeCore();
    const h0 = startHarness; void h0;
    return createPhoneServer({ core, perms: new FakePerms(), settings: { enabled: true, iface: address, allowDanger: false, logKeepDays: 30 }, tls: tls === "none" ? null : { key: "k", cert: "c", fingerprint: "f" }, address, port: 0, interfaces: () => ifaces });
  };
  it("không bao giờ nghe 0.0.0.0, ::, hay địa chỉ không có trên máy", async () => {
    for (const a of ["0.0.0.0", "::", "", "[::]", "0:0:0:0:0:0:0:0", "10.9.9.9", "8.8.8.8", "localhost"]) {
      const s = mk(a);
      await expect(s.start()).rejects.toMatchObject({ code: "wrong-address" });
      expect(s.listening).toBe(false);
    }
  });
  it("địa chỉ công cộng có trên máy cũng bị từ chối", async () => {
    const s = mk("8.8.8.8", true, [{ name: "x", address: "8.8.8.8", family: "IPv4", internal: false, likelyVirtual: false }]);
    await expect(s.start()).rejects.toMatchObject({ code: "wrong-address" });
  });
  it("không có TLS thì KHÔNG khởi động (không HTTP trần)", async () => {
    const s = mk("127.0.0.1", "none");
    await expect(s.start()).rejects.toBeInstanceOf(PhoneServerError);
    await expect(s.start()).rejects.toMatchObject({ code: "no-tls" });
    expect(s.listening).toBe(false);
  });
  it("cổng chỉ gắn vào đúng địa chỉ đã chọn", async () => {
    h = await startHarness();
    const addr = (h.server as unknown as { url: string }).url;
    expect(addr).toBe(`https://127.0.0.1:${h.port}/`);
  });
});

describe("chống lạm dụng", () => {
  it("Host header sai → 421; Origin lạ → 403; OPTIONS → 405; không CORS", async () => {
    h = await startHarness({ limits: { badPerMinute: 1000 } });
    for (const host of ["evil.test", "127.0.0.1", "127.0.0.1:1", "localhost:" + h.port, `evil.test:${h.port}`]) {
      expect((await h.call("GET", "/", { headers: { host } })).status).toBe(421);
    }
    expect((await h.call("GET", "/", { headers: { origin: "https://evil.test" } })).status).toBe(403);
    expect((await h.call("POST", "/pair", { headers: { origin: "https://evil.test" }, body: { code: "1" } })).status).toBe(403);
    expect((await h.call("OPTIONS", "/perms", { headers: { origin: `https://127.0.0.1:${h.port}`, "access-control-request-method": "POST" } })).status).toBe(405);
    const same = await h.call("GET", "/", { headers: { origin: `https://127.0.0.1:${h.port}` } });
    expect(same.status).toBe(200);
    expect(Object.keys(same.headers).some((k) => k.startsWith("access-control-"))).toBe(false);
    expect((await h.call("GET", "/", { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    expect(h.core.logs.some((l) => l.kind === "reject")).toBe(true);
  });
  it("body quá lớn (content-length) → 413; body chunked quá lớn bị cắt; content-type lạ → 415", async () => {
    h = await startHarness({ limits: { maxBodyBytes: 256 } });
    const dev = await pair(h);
    const big = await h.call("POST", "/pair", { raw: JSON.stringify({ code: "1", pad: "x".repeat(5000) }), body: {} });
    expect(big.status).toBe(413);
    // không khai content-length (chunked): máy chủ vẫn phải dừng đọc
    const r = await new Promise<number | "reset">((resolve) => {
      const s = tlsConnect({ host: "127.0.0.1", port: h!.port, rejectUnauthorized: false }, () => {
        s.write(`POST /pair HTTP/1.1\r\nHost: 127.0.0.1:${h!.port}\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n`);
        const chunk = "x".repeat(200);
        for (let i = 0; i < 10; i++) s.write(`${chunk.length.toString(16)}\r\n${chunk}\r\n`);
      });
      let data = "";
      s.on("data", (d) => { data += d; const m = /^HTTP\/1\.1 (\d+)/.exec(data); if (m) resolve(Number(m[1])); });
      s.on("error", () => resolve("reset"));
      s.on("close", () => resolve("reset"));
    });
    expect([413, "reset"]).toContain(r);
    expect((await h.call("POST", "/nonce", { headers: { ...h.auth(dev), "content-type": "text/plain" }, raw: "{}", body: undefined })).status).toBe(415);
    // máy chủ vẫn sống
    expect((await h.call("GET", "/", { agent: false })).status).toBe(200);
  });
  it("slowloris: header gửi nhỏ giọt bị đóng; body treo bị đóng", async () => {
    h = await startHarness({ limits: { headersTimeoutMs: 300, requestTimeoutMs: 1000, bodyTimeoutMs: 300, checkIntervalMs: 50 } });
    const closeAfter = (script: (s: import("node:tls").TLSSocket) => void) => new Promise<number>((resolve) => {
      const t0 = Date.now();
      const s = tlsConnect({ host: "127.0.0.1", port: h!.port, rejectUnauthorized: false }, () => script(s));
      s.on("error", () => {});
      s.resume(); // phải đọc để thấy được FIN của máy chủ
      s.on("close", () => resolve(Date.now() - t0));
    });
    const slowHeaders = await closeAfter((s) => {
      s.write(`GET / HTTP/1.1\r\nHost: 127.0.0.1:${h!.port}\r\n`);
      let i = 0;
      const t = setInterval(() => { if (s.destroyed || ++i > 50) return clearInterval(t); s.write("X-a: b\r\n"); }, 100);
      s.on("close", () => clearInterval(t));
    });
    expect(slowHeaders).toBeLessThan(3000);
    const stalledBody = await closeAfter((s) => {
      s.write(`POST /pair HTTP/1.1\r\nHost: 127.0.0.1:${h!.port}\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{"code"`);
    });
    expect(stalledBody).toBeLessThan(3000);
    expect((await h.call("GET", "/", { agent: false })).status).toBe(200);
  });
  it("giới hạn số kết nối đồng thời theo nguồn", async () => {
    h = await startHarness({ limits: { maxConnPerRemote: 3 } });
    const socks = await Promise.all([1, 2, 3, 4, 5].map(() => new Promise<import("node:tls").TLSSocket>((res) => { const s = tlsConnect({ host: "127.0.0.1", port: h!.port, rejectUnauthorized: false }); s.on("error", () => {}); s.once("secureConnect", () => res(s)); s.once("close", () => res(s)); })));
    await new Promise((r) => setTimeout(r, 100));
    expect(h.server.connectionCount()).toBeLessThanOrEqual(3);
    socks.forEach((s) => s.destroy());
  });
  it("giới hạn tốc độ theo nguồn → 429", async () => {
    h = await startHarness({ limits: { ratePerMinute: 5 } });
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await h.call("GET", "/", { agent: false })).status);
    expect(codes.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(codes.slice(5)).toEqual([429, 429, 429]);
  });
  it("quá nhiều yêu cầu lỗi → 429 kể cả cho yêu cầu hợp lệ kế tiếp", async () => {
    h = await startHarness({ limits: { badPerMinute: 4 } });
    for (let i = 0; i < 4; i++) await h.call("GET", "/khong-co");
    expect((await h.call("GET", "/")).status).toBe(429);
  });
  it("đường dẫn lạ → 404, sai phương thức → 405", async () => {
    h = await startHarness();
    const dev = await pair(h);
    expect((await h.call("GET", "/nope")).status).toBe(404);
    expect((await h.call("POST", "/perms", { headers: h.auth(dev), body: {} })).status).toBe(405);
    expect((await h.call("GET", "/decide", { headers: h.auth(dev) })).status).toBe(405);
    expect((await h.call("DELETE", "/")).status).toBe(405);
  });
  it("sau stop() không còn nghe", async () => {
    h = await startHarness();
    const port = h.port;
    await h.server.stop();
    await expect(h.call("GET", "/", { agent: false })).rejects.toThrow();
    expect(port).toBeGreaterThan(0);
    expect(h.server.listening).toBe(false);
  });
});

describe("lỗi của cổng sau khi đã mở", () => {
  it("hệ điều hành báo lỗi khi nhận kết nối: không thành lỗi chưa bắt, cổng đóng để tầng trên mở lại", async () => {
    h = await startHarness();
    const handles = (process as unknown as { _getActiveHandles(): unknown[] })._getActiveHandles();
    const srv = handles.find((x): x is import("node:net").Server => {
      const s = x as import("node:net").Server;
      return typeof s?.address === "function" && !!s.listening && (s.address() as { port?: number } | null)?.port === h!.port;
    })!;
    expect(srv).toBeTruthy();
    expect(() => srv.emit("error", Object.assign(new Error("accept EMFILE"), { code: "EMFILE" }))).not.toThrow();
    await new Promise((r) => setTimeout(r, 50));
    expect(h.server.listening).toBe(false);
  });
});

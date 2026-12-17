import { afterEach, describe, expect, it, vi } from "vitest";
import { LA_LIMITS } from "../../src/core/m9-types";
import { act, clientFrame, request, rig, sleep, wsConnect, wsOpen, type Rig } from "./helpers";

let r: Rig | undefined;
afterEach(async () => { vi.restoreAllMocks(); await r?.close(); r = undefined; });

describe("WebSocket: xác thực và giao thức", () => {
  it("auth bằng header → ready; push/remove/ping", async () => {
    r = await rig();
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token);
    ws.sendJson({ type: "push", activity: act(), ref: "r1" });
    expect(await ws.next((m) => m.type === "ack")).toEqual({ type: "ack", id: "a1", ref: "r1" });
    expect(r.service.store.get(p.id, "a1")).toBeDefined();
    ws.sendJson({ type: "ping" });
    expect((await ws.next()).type).toBe("pong");
    ws.sendJson({ type: "remove", id: "a1", ref: "r2" });
    expect(await ws.next((m) => m.type === "ack")).toEqual({ type: "ack", id: "a1", ref: "r2" });
    expect(r.service.store.size()).toBe(0);
    ws.destroy();
  });
  it("auth bằng thông điệp đầu tiên", async () => {
    r = await rig();
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token, "message");
    ws.sendJson({ type: "push", activity: act() });
    expect((await ws.next((m) => m.type === "ack")).id).toBe("a1");
    ws.destroy();
  });
  it("token sai (header) → 401 HTTP; token sai (thông điệp) → error + đóng 1008", async () => {
    r = await rig();
    const bad = await wsConnect(r.port, { token: "ail_" + "A".repeat(43) });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.status).toBe(401);
    const c = await wsConnect(r.port);
    if (!c.ok) throw new Error("phải nâng cấp được");
    c.ws.sendJson({ type: "auth", token: "ail_" + "A".repeat(43) });
    expect((await c.ws.next()).error.code).toBe("unauthorized");
    expect(await c.ws.waitClose()).toBe(1008);
  });
  it("không xác thực trong hạn → đóng 1008; thông điệp đầu không phải auth → đóng", async () => {
    r = await rig({ deps: { authTimeoutMs: 150 } });
    const c = await wsConnect(r.port);
    if (!c.ok) throw new Error("x");
    expect(await c.ws.waitClose(2000)).toBe(1008);
    const d = await wsConnect(r.port);
    if (!d.ok) throw new Error("x");
    d.ws.sendJson({ type: "push", activity: act() });
    expect(await d.ws.waitClose()).toBe(1008);
    expect(r.service.store.size()).toBe(0);
  });
  it("Origin/Host lạ, khóa/phiên bản sai, đường dẫn sai → từ chối trước khi nâng cấp", async () => {
    r = await rig();
    const p = r.plugin();
    const o = await wsConnect(r.port, { token: p.token, headers: { origin: "http://evil.com" } });
    expect(o.ok === false && o.status).toBe(403);
    const h = await wsConnect(r.port, { token: p.token, headers: { host: "evil.com" } });
    expect(h.ok === false && h.status).toBe(403);
    const k = await wsConnect(r.port, { token: p.token, key: "bad" }).catch(() => ({ ok: false as const, status: 0 }));
    expect(k.ok).toBe(false);
    const v = await wsConnect(r.port, { token: p.token, headers: { "sec-websocket-version": "8" } });
    expect(v.ok === false && v.status).toBe(422);
    const path = await wsConnect(r.port, { token: p.token, path: "/v1/other" });
    expect(path.ok === false && path.status).toBe(404);
    // GET /v1/ws thường (không Upgrade)
    expect((await request(r.port, { path: "/v1/ws", token: p.token })).status).toBe(422);
  });
  it("JSON hỏng/loại lạ → error nhưng giữ kết nối; quá nhiều lỗi → đóng 1008", async () => {
    r = await rig();
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token);
    ws.sendRaw(clientFrame(1, "{not json"));
    expect((await ws.next()).error.code).toBe("bad_json");
    ws.sendJson({ type: "zzz", ref: "q" });
    expect(await ws.next()).toMatchObject({ type: "error", ref: "q", error: { code: "bad_schema" } });
    ws.sendJson({ type: "push", activity: act({ kind: "nope" }), ref: "s" });
    expect(await ws.next((m) => m.ref === "s")).toMatchObject({ type: "error", error: { code: "bad_schema", field: "kind" } });
    for (let i = 0; i < 40; i++) ws.sendJson({ type: "zzz" });
    expect(await ws.waitClose()).toBe(1008);
  });
  it("vượt tần suất qua WS → error rate_limited kèm ref", async () => {
    r = await rig();
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token);
    for (let i = 0; i < 4; i++) ws.sendJson({ type: "push", activity: act({ id: `w${i}` }), ref: `k${i}` });
    const last = await ws.next((m) => m.ref === "k3");
    expect(last.type).toBe("error");
    expect(last.error.code).toBe("rate_limited");
    ws.destroy();
  });
});

describe("WebSocket: khung", () => {
  const open = async (): Promise<ReturnType<typeof wsOpen>> => { r = await rig(); const p = r.plugin(); return wsOpen(r.port, p.token); };
  it("khung không mask → 1002", async () => {
    const ws = await open();
    ws.sendRaw(clientFrame(1, JSON.stringify({ type: "ping" }), { mask: false }));
    expect(await ws.waitClose()).toBe(1002);
  });
  it("khung nhị phân → 1003", async () => {
    const ws = await open();
    ws.sendRaw(clientFrame(2, Buffer.from([1, 2, 3])));
    expect(await ws.waitClose()).toBe(1003);
  });
  it("khung quá lớn → 1009 (không đọc thân)", async () => {
    const ws = await open();
    ws.sendRaw(clientFrame(1, Buffer.alloc(LA_LIMITS.maxBodyBytes + 1, 0x61)));
    expect(await ws.waitClose()).toBe(1009);
    // độ dài khai 2^40: chỉ gửi phần đầu
    const ws2 = await (async () => { const p = r!.plugin(); return wsOpen(r!.port, p.token); })();
    const head = Buffer.alloc(10); head[0] = 0x81; head[1] = 0xff; head.writeUInt32BE(0x100, 2); head.writeUInt32BE(0, 6);
    ws2.sendRaw(head);
    expect(await ws2.waitClose()).toBe(1009);
  });
  it("RSV bật, opcode lạ, close mã sai, UTF-8 sai", async () => {
    const a = await open();
    a.sendRaw(clientFrame(1, "{}", { rsv: 4 }));
    expect(await a.waitClose()).toBe(1002);
    const b = await (async () => wsOpen(r!.port, r!.plugin().token))();
    b.sendRaw(clientFrame(3, "x"));
    expect(await b.waitClose()).toBe(1002);
    const c = await (async () => wsOpen(r!.port, r!.plugin().token))();
    const cp = Buffer.alloc(2); cp.writeUInt16BE(1005, 0);
    c.sendRaw(clientFrame(8, cp));
    expect(await c.waitClose()).toBe(1002);
    const d = await (async () => wsOpen(r!.port, r!.plugin().token))();
    d.sendRaw(clientFrame(1, Buffer.from([0xff, 0xfe, 0xfd])));
    expect(await d.waitClose()).toBe(1007);
  });
  it("khung phân mảnh hợp lệ được ghép; liên tục mồ côi/xen kẽ/điều khiển phân mảnh → 1002", async () => {
    const ws = await open();
    const json = JSON.stringify({ type: "push", activity: act(), ref: "frag" });
    const a = json.slice(0, 10), b = json.slice(10, 30), c = json.slice(30);
    ws.sendRaw(Buffer.concat([clientFrame(1, a, { fin: false }), clientFrame(0, b, { fin: false }), clientFrame(0, c)]));
    expect((await ws.next((m) => m.type === "ack")).ref).toBe("frag");
    const o = await (async () => wsOpen(r!.port, r!.plugin().token))();
    o.sendRaw(clientFrame(0, "x"));
    expect(await o.waitClose()).toBe(1002);
    const i = await (async () => wsOpen(r!.port, r!.plugin().token))();
    i.sendRaw(Buffer.concat([clientFrame(1, "{", { fin: false }), clientFrame(1, "}")]));
    expect(await i.waitClose()).toBe(1002);
    const k = await (async () => wsOpen(r!.port, r!.plugin().token))();
    k.sendRaw(clientFrame(9, "p", { fin: false }));
    expect(await k.waitClose()).toBe(1002);
  });
  it("quá nhiều mảnh hoặc tổng quá lớn → 1009", async () => {
    const ws = await open();
    const frames: Buffer[] = [clientFrame(1, "a", { fin: false })];
    for (let i = 0; i < 12; i++) frames.push(clientFrame(0, "a", { fin: false }));
    ws.sendRaw(Buffer.concat(frames));
    expect(await ws.waitClose()).toBe(1009);
    const w2 = await (async () => wsOpen(r!.port, r!.plugin().token))();
    const chunk = Buffer.alloc(9000, 0x61);
    w2.sendRaw(Buffer.concat([clientFrame(1, chunk, { fin: false }), clientFrame(0, chunk)]));
    expect(await w2.waitClose()).toBe(1009);
  });
  it("ping của client → pong cùng nội dung; close của client → close echo", async () => {
    const ws = await open();
    ws.sendRaw(clientFrame(9, "hello"));
    await sleep(100);
    const pong = ws.frames.find((f) => f.opcode === 10);
    expect(pong?.payload.toString()).toBe("hello");
    const cp = Buffer.alloc(2); cp.writeUInt16BE(1000, 0);
    ws.sendRaw(clientFrame(8, cp));
    expect(await ws.waitClose()).toBe(1000);
  });
  it("máy chủ ping định kỳ; client không trả lời bị ngắt; không ping khi rảnh (một timer, hủy khi hết kết nối)", async () => {
    const created: unknown[] = [], cleared: unknown[] = [];
    const si = globalThis.setInterval, ci = globalThis.clearInterval;
    vi.spyOn(globalThis, "setInterval").mockImplementation(((fn: () => void, ms: number) => { const t = si(fn, ms); created.push(t); return t; }) as never);
    vi.spyOn(globalThis, "clearInterval").mockImplementation(((t: never) => { cleared.push(t); ci(t); }) as never);
    r = await rig({ deps: { pingIntervalMs: 80 } });
    const baseline = created.length; // timer nội bộ của http (nếu có)
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token);
    await sleep(250);
    expect(ws.frames.filter((f) => f.opcode === 9).length).toBeGreaterThanOrEqual(1);
    const ws2 = await wsOpen(r.port, p.token);
    expect(created.length - baseline).toBe(1); // một timer cho mọi kết nối
    ws.destroy(); ws2.destroy();
    await sleep(100);
    expect(r.server.wsCount()).toBe(0);
    expect(cleared.length).toBeGreaterThanOrEqual(1);
    // client im lặng (không trả pong)
    const mute = await wsConnect(r.port, { token: p.token });
    if (!mute.ok) throw new Error("x");
    mute.ws.socket.removeAllListeners("data");
    mute.ws.socket.on("data", () => {});
    expect(await mute.ws.waitClose(2000)).toBeUndefined();
    await sleep(50);
    expect(r.server.wsCount()).toBe(0);
  });
  it("giới hạn kết nối WebSocket", async () => {
    r = await rig({ deps: { maxWsConnections: 2 } });
    const p = r.plugin();
    const a = await wsOpen(r.port, p.token), b = await wsOpen(r.port, p.token);
    const c = await wsConnect(r.port, { token: p.token });
    expect(c.ok).toBe(false);
    if (!c.ok) { expect(c.status).toBe(429); expect(c.json.error.code).toBe("quota_exceeded"); }
    a.destroy();
    await sleep(100);
    const d = await wsConnect(r.port, { token: p.token });
    expect(d.ok).toBe(true);
    if (d.ok) d.ws.destroy();
    b.destroy();
  });
  it("close() đóng mọi WebSocket", async () => {
    r = await rig();
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token);
    await r.server.close();
    expect(await ws.waitClose(2000)).toBe(1001);
  });
});

describe("WebSocket: thu hồi, quyền, hành động", () => {
  it("thu hồi token → activity biến mất NGAY và WS nhận revoked rồi đóng", async () => {
    r = await rig();
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token);
    ws.sendJson({ type: "push", activity: act() });
    await ws.next((m) => m.type === "ack");
    expect(r.service.store.size()).toBe(1);
    r.registry.revoke(p.id);
    expect(r.service.store.size()).toBe(0); // đồng bộ, không chờ
    expect((await ws.next((m) => m.type === "revoked")).type).toBe("revoked");
    expect(await ws.waitClose()).toBe(1008);
  });
  it("tắt plugin → purge + đóng; xoay token → đóng kết nối cũ, token cũ vô hiệu", async () => {
    r = await rig();
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token);
    ws.sendJson({ type: "push", activity: act() });
    await ws.next((m) => m.type === "ack");
    r.registry.setEnabled(p.id, false);
    expect(r.service.store.size()).toBe(0);
    expect(await ws.waitClose()).toBe(1008);
    r.registry.setEnabled(p.id, true);
    const w2 = await wsOpen(r.port, p.token);
    const rot = r.registry.rotate(p.id);
    if (!rot.ok) throw new Error("rotate");
    expect(await w2.waitClose()).toBe(1008);
    expect((await wsConnect(r.port, { token: p.token })).ok).toBe(false);
    const w3 = await wsOpen(r.port, rot.value.token);
    w3.destroy();
  });
  it("đổi quyền: mất liveActivity.write → purge ngay + 403 khi đẩy tiếp", async () => {
    r = await rig();
    const p = r.plugin();
    const ws = await wsOpen(r.port, p.token);
    ws.sendJson({ type: "push", activity: act() });
    await ws.next((m) => m.type === "ack");
    r.registry.setPermissions(p.id, []);
    expect(r.service.store.size()).toBe(0);
    ws.sendJson({ type: "push", activity: act(), ref: "x" });
    expect((await ws.next((m) => m.ref === "x")).error.code).toBe("forbidden");
    ws.destroy();
  });
  it("action chỉ tới plugin có actions.callback; mất quyền → không giao", async () => {
    r = await rig();
    const withCb = r.plugin("cb", ["liveActivity.write", "actions.callback"]);
    const noCb = r.plugin("nocb", ["liveActivity.write"]);
    const w1 = await wsOpen(r.port, withCb.token);
    const w2 = await wsOpen(r.port, noCb.token);
    const a = act({ actions: [{ id: "ok", label: "Đồng ý" }] });
    w1.sendJson({ type: "push", activity: a }); await w1.next((m) => m.type === "ack");
    w2.sendJson({ type: "push", activity: a }); await w2.next((m) => m.type === "ack");
    expect(r.service.store.get(noCb.id, "a1")?.actions).toEqual([]); // nút bị bỏ vì không có quyền
    expect(r.service.action(`${withCb.id}:a1`, "ok")).toEqual({ delivered: true });
    const got = await w1.next((m) => m.type === "action");
    expect(got).toMatchObject({ type: "action", activityId: "a1", actionId: "ok" });
    expect(typeof got.at).toBe("number");
    expect(r.service.action(`${noCb.id}:a1`, "ok")).toEqual({ delivered: false });
    expect(r.service.action(`${withCb.id}:a1`, "khong-co")).toEqual({ delivered: false });
    expect(r.service.action("la:khong:co", "ok")).toEqual({ delivered: false });
    await sleep(50);
    expect(w2.messages.some((m) => m.type === "action")).toBe(false);
    r.registry.setPermissions(withCb.id, ["liveActivity.write"]);
    expect(r.service.action(`${withCb.id}:a1`, "ok")).toEqual({ delivered: false });
    w1.destroy(); w2.destroy();
  });
  it("action không có WS đang kết nối → delivered:false", async () => {
    r = await rig();
    const p = r.plugin("cb2", ["liveActivity.write", "actions.callback"]);
    await request(r.port, { method: "POST", path: "/v1/activities", token: p.token, headers: { "content-type": "application/json" }, body: JSON.stringify(act({ actions: [{ id: "go", label: "Đi" }] })) });
    expect(r.service.action(`${p.id}:a1`, "go")).toEqual({ delivered: false });
    expect(r.service.dismiss(`${p.id}:a1`)).toBe(true);
    expect(r.service.store.size()).toBe(0);
  });
});

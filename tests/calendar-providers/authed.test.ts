import { describe, expect, it } from "vitest";
import { createAuthedFetch, throwForStatus } from "../../src/main/calendar/authed";
import { loopbackHttp, nosleep, sendJson, startServer } from "./helpers";

const mkAuth = (log: string[] = []) => {
  let current = "tok1";
  return {
    log,
    src: {
      header: async () => `Bearer ${current}`,
      refresh: async (stale: string) => { log.push("refresh:" + stale); current = "tok2"; return `Bearer ${current}`; },
    },
  };
};

describe("máy khách có xác thực", () => {
  it("gắn Authorization, trả 2xx", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { ok: 1 }));
    const a = mkAuth();
    const f = createAuthedFetch({ http: loopbackHttp(), auth: a.src, sleep: nosleep });
    const r = await f({ url: s.origin + "/x" });
    expect(r.status).toBe(200);
    expect(s.seen[0]!.headers["authorization"]).toBe("Bearer tok1");
  });
  it("401 → làm mới một lần → thử lại thành công", async () => {
    const s = await startServer((r, res) => (r.headers["authorization"] === "Bearer tok2" ? sendJson(res, 200, { ok: 1 }) : sendJson(res, 401, {})));
    const a = mkAuth();
    const f = createAuthedFetch({ http: loopbackHttp(), auth: a.src, sleep: nosleep });
    expect((await f({ url: s.origin + "/x" })).status).toBe(200);
    expect(a.log).toEqual(["refresh:Bearer tok1"]);
    expect(s.seen).toHaveLength(2);
  });
  it("401 lần hai → auth, không làm mới lần nữa", async () => {
    const s = await startServer((_r, res) => sendJson(res, 401, {}));
    const a = mkAuth();
    const f = createAuthedFetch({ http: loopbackHttp(), auth: a.src, sleep: nosleep });
    await expect(f({ url: s.origin + "/x" })).rejects.toMatchObject({ code: "auth", status: 401 });
    expect(a.log).toHaveLength(1);
    expect(s.seen).toHaveLength(2);
  });
  it("429 với Retry-After nhỏ: chờ rồi thử lại", async () => {
    let n = 0;
    const s = await startServer((_r, res) => (n++ === 0 ? sendJson(res, 429, {}, { "Retry-After": "2" }) : sendJson(res, 200, {})));
    const waits: number[] = [];
    const f = createAuthedFetch({ http: loopbackHttp(), auth: mkAuth().src, sleep: async (ms) => { waits.push(ms); } });
    expect((await f({ url: s.origin + "/x" })).status).toBe(200);
    expect(waits).toEqual([2000]);
  });
  it("429 với Retry-After lớn: ném rate-limit kèm retryAfterMs, không chờ", async () => {
    const s = await startServer((_r, res) => sendJson(res, 429, {}, { "Retry-After": "600" }));
    const waits: number[] = [];
    const f = createAuthedFetch({ http: loopbackHttp(), auth: mkAuth().src, sleep: async (ms) => { waits.push(ms); } });
    await expect(f({ url: s.origin + "/x" })).rejects.toMatchObject({ code: "rate-limit", retryAfterMs: 600_000 });
    expect(waits).toEqual([]);
  });
  it("429 liên tiếp quá số lần cho phép → rate-limit", async () => {
    const s = await startServer((_r, res) => sendJson(res, 429, {}, { "Retry-After": "1" }));
    const f = createAuthedFetch({ http: loopbackHttp(), auth: mkAuth().src, sleep: nosleep });
    await expect(f({ url: s.origin + "/x" })).rejects.toMatchObject({ code: "rate-limit" });
    expect(s.seen.length).toBe(3);
  });
  it("Google 403 rateLimitExceeded được coi như 429", async () => {
    const s = await startServer((_r, res) => sendJson(res, 403, { error: { errors: [{ reason: "rateLimitExceeded" }] } }));
    const f = createAuthedFetch({ http: loopbackHttp(), auth: mkAuth().src, sleep: nosleep });
    await expect(f({ url: s.origin + "/x" })).rejects.toMatchObject({ code: "rate-limit" });
  });
  it("5xx → http; 404/410 được trả về cho nhà cung cấp tự xử lý", async () => {
    let n = 0;
    const s = await startServer((_r, res) => sendJson(res, [500, 410, 404][n++]!, {}));
    const f = createAuthedFetch({ http: loopbackHttp(), auth: mkAuth().src, sleep: nosleep });
    await expect(f({ url: s.origin + "/x" })).rejects.toMatchObject({ code: "http", status: 500 });
    expect((await f({ url: s.origin + "/x" })).status).toBe(410);
    expect((await f({ url: s.origin + "/x" })).status).toBe(404);
  });
  it("throwForStatus ánh xạ mã", () => {
    const r = (status: number) => ({ status, headers: {}, body: "" });
    expect(() => throwForStatus(r(200))).not.toThrow();
    expect(() => throwForStatus(r(401))).toThrowError(expect.objectContaining({ code: "auth" }));
    expect(() => throwForStatus(r(403))).toThrowError(expect.objectContaining({ code: "auth" }));
    expect(() => throwForStatus(r(404))).toThrowError(expect.objectContaining({ code: "http", status: 404 }));
  });
});

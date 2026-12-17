// Fuzz máy chủ hook (10.8): đầu vào lỗi/quá lớn/sai kiểu/JSON lồng sâu/Unicode lạ/header giả/kết nối chậm/đóng ngang.
// Kiểm: không sập (không uncaughtException), không rò token hay nội dung bí mật vào log/console/stdout/stderr hay thân phản hồi,
// bộ đếm `pending` không rò, cổng vẫn phục vụ sau fuzz. PRNG có hạt giống cố định; đặt FUZZ_SEED=<số> để thử hạt khác. Hạt giống được in khi lỗi.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { connect, type AddressInfo, type Socket } from "node:net";
import { request, type Server } from "node:http";
import { ENV_TOKEN_HEADER, type RemoteEnv } from "../../src/core/agent-types";
import { createEnvStore } from "../../src/main/remote/env-store";
import { serverStats, startRemoteServer, startServer, type ServerHandlers } from "../../src/main/server";

const SEED = Number(process.env.FUZZ_SEED) || 20260101;
const MAIN = "MAINTOKEN" + "q".repeat(39);
const SECRET = "SECRET-CONTENT-7f3a9c";

/** mulberry32: PRNG xác định. */
function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T,>(x: readonly T[]): T => x[Math.floor(next() * x.length)]! };
}

// ---- bắt mọi thứ in ra
const out: string[] = [];
let restore: () => void = () => {};
function capture() {
  const o = { so: process.stdout.write, se: process.stderr.write, ...Object.fromEntries((["log", "info", "warn", "error", "debug"] as const).map((k) => [k, console[k]])) } as Record<string, never>;
  const take = (...a: unknown[]) => { out.push(a.map((x) => (typeof x === "string" ? x : Buffer.isBuffer(x) ? x.toString("utf8") : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(" ")); return true; };
  (process.stdout as unknown as { write: unknown }).write = take;
  (process.stderr as unknown as { write: unknown }).write = take;
  for (const k of ["log", "info", "warn", "error", "debug"] as const) (console as unknown as Record<string, unknown>)[k] = take;
  const uncaught: unknown[] = [];
  const onU = (e: unknown) => { uncaught.push(e); };
  process.on("uncaughtException", onU);
  process.on("unhandledRejection", onU);
  restore = () => {
    (process.stdout as unknown as { write: unknown }).write = o.so;
    (process.stderr as unknown as { write: unknown }).write = o.se;
    for (const k of ["log", "info", "warn", "error", "debug"] as const) (console as unknown as Record<string, unknown>)[k] = o[k];
    process.off("uncaughtException", onU);
    process.off("unhandledRejection", onU);
  };
  return uncaught;
}

interface RawRes { status: number | null; head: string; body: string; closed: boolean }
function raw(port: number, bytes: string | Buffer, readMs = 120, partial = false): Promise<RawRes> {
  return new Promise((resolve) => {
    const s: Socket = connect(port, "127.0.0.1");
    let buf = "";
    let closed = false;
    const done = () => { const i = buf.indexOf("\r\n\r\n"); const head = i >= 0 ? buf.slice(0, i) : buf; const m = /^HTTP\/1\.[01] (\d{3})/.exec(buf); s.destroy(); resolve({ status: m ? Number(m[1]) : null, head, body: i >= 0 ? buf.slice(i + 4) : "", closed }); };
    s.on("data", (c) => { buf += c.toString("latin1"); });
    s.on("error", () => {});
    s.on("close", () => { closed = true; done(); });
    s.on("connect", () => { s.write(bytes); if (!partial) setTimeout(done, readMs); else setTimeout(done, readMs); });
  });
}

const goodEvent = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "Stop", session_id: "s" } });
function httpPost(port: number, path: string, body: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve) => {
    const r = request({ host: "127.0.0.1", port, path, method: "POST", headers }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
    r.on("error", () => resolve(-1));
    r.end(body);
  });
}

// ---- bộ sinh đầu vào
const WEIRD_STR = ["", "\u0000", "\ud800", "\udfff", "\u202e", "\ufeff", "😀".repeat(50), "a".repeat(5000), "\\u0000", "\"", "'", "`$(id)`", "../../etc/passwd", "%00", "\r\nx-injected: 1", "<script>", "ệ".repeat(100), "\u{10ffff}", "constructor", "__proto__"];
function randJson(r: ReturnType<typeof prng>, depth = 0): unknown {
  const t = r.int(depth > 4 ? 6 : 9);
  switch (t) {
    case 0: return null;
    case 1: return r.int(2) === 0;
    case 2: return r.int(2) === 0 ? r.int(1e9) : -r.next() * 1e300;
    case 3: case 4: return r.pick(WEIRD_STR) + SECRET.slice(0, r.int(8));
    case 5: return r.pick([NaN, Infinity].map(() => 1e308));
    case 6: return Array.from({ length: r.int(5) }, () => randJson(r, depth + 1));
    default: { const o: Record<string, unknown> = {}; for (let i = r.int(5); i > 0; i--) o[r.pick(["payload", "v", "ts", "agent", "envId", "env", "claudePid", "ppid", "hook_event_name", "session_id", "__proto__", "constructor", r.pick(WEIRD_STR)])] = randJson(r, depth + 1); return o; }
  }
}
function randBody(r: ReturnType<typeof prng>): Buffer {
  const k = r.int(12);
  const secretPayload = { v: 1, ts: 1, payload: { hook_event_name: "PreToolUse", session_id: "s", tool_name: "Bash", tool_input: { command: `echo ${SECRET}` } } };
  switch (k) {
    case 0: return Buffer.from(JSON.stringify(randJson(r)));
    case 1: return Buffer.from(JSON.stringify({ v: 1, ts: 1, payload: randJson(r) }));
    case 2: return Buffer.from(JSON.stringify(secretPayload).slice(0, r.int(120)));                        // cắt ngang
    case 3: return Buffer.from(Array.from({ length: r.int(200) }, () => r.int(256)));                       // byte ngẫu nhiên
    case 4: return Buffer.from("[".repeat(1 + r.int(120_000)));                                              // lồng sâu, không đóng
    case 5: { const n = 1 + r.int(60_000); return Buffer.from('{"payload":'.repeat(n).slice(0, 400_000) + "1" + "}".repeat(n).slice(0, 400_000)); }
    case 6: { const n = 1 + r.int(60_000); return Buffer.from("[".repeat(n) + "]".repeat(n)); }             // lồng sâu hợp lệ nhưng payload là mảng
    case 7: return Buffer.from('{"v":1,"payload":{"a":"\\ud800"},"x":"\\u0000\\ud83d"}');                  // surrogate lẻ
    case 8: return Buffer.concat([Buffer.from('{"payload":{"s":"'), Buffer.from([0xc0, 0xaf, 0xff, 0xfe, 0x80]), Buffer.from('"}}')]); // UTF-8 hỏng
    case 9: return Buffer.from(JSON.stringify(secretPayload));                                               // hợp lệ có bí mật
    case 10: return Buffer.from(JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s", tool_input: { command: SECRET } } }));
    default: return Buffer.from('{"payload":{},"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}');
  }
}
const methods = ["POST", "POST", "POST", "GET", "PUT", "DELETE", "OPTIONS", "PATCH", "TRACE", "CONNECT", "PRI", "FOO", "post"];
const paths = ["/event", "/event", "/permission", "/status", "/", "/events", "/event/", "/EVENT", "/event?x=1", "//event", "/%65vent", "/../event", "http://evil.example/event", "*", ""];
function randHeaders(r: ReturnType<typeof prng>, port: number, tok: Record<string, string>): string[] {
  const h: string[] = [];
  const host = r.pick([`127.0.0.1:${port}`, `127.0.0.1:${port}`, `localhost:${port}`, "", "evil.example", `127.0.0.1:${port}.evil.example`, `@evil:${port}`, `127.0.0.1:${port}, evil.example`, "127.0.0.1", `[::1]:${port}`, `LOCALHOST:${port}`, "a".repeat(9000), `host.docker.internal:${port}`]);
  if (r.int(10) > 0) h.push(`Host: ${host}`);
  if (r.int(8) === 0) h.push(`Host: 127.0.0.1:${port}`); // Host trùng
  for (const [k, v] of Object.entries(tok)) if (r.int(5) > 0) h.push(`${k}: ${r.int(4) === 0 ? v.slice(0, r.int(v.length)) : v}`);
  if (r.int(6) === 0) h.push(`Origin: ${r.pick(["null", "https://evil.example", "", "http://127.0.0.1"])}`);
  if (r.int(5) === 0) h.push(`Content-Length: ${r.pick(["-1", "-9999999999", "abc", "1e3", "0x10", "5, 5", "", "99999999999999999999", " 7 ", "+5", "1_000"])}`);
  if (r.int(6) === 0) h.push(`Transfer-Encoding: ${r.pick(["chunked", "identity", "gzip, chunked", "chunked, gzip", "xchunked", "chunked\u0000", " chunked", "CHUNKED", "chunked;ext=1", ""])}`);
  if (r.int(8) === 0) h.push(`Expect: 100-continue`);
  if (r.int(8) === 0) h.push(`Connection: ${r.pick(["keep-alive", "Upgrade", "close", "TE"])}`);
  if (r.int(10) === 0) h.push(`Upgrade: websocket`);
  if (r.int(10) === 0) h.push(`${r.pick(WEIRD_STR).replace(/[\r\n:]/g, "").slice(0, 30) || "x"}: ${"v".repeat(r.int(20_000))}`);
  if (r.int(12) === 0) for (let i = 0; i < 150; i++) h.push(`X-Many-${i}: ${i}`);
  if (r.int(15) === 0) h.push("Bad header line without colon");
  if (r.int(15) === 0) h.push(" folded: continuation");
  return h;
}
function randRequest(r: ReturnType<typeof prng>, port: number, tok: Record<string, string>): Buffer {
  const body = randBody(r);
  const hs = randHeaders(r, port, tok);
  const hasCL = hs.some((x) => /^content-length/i.test(x));
  const hasTE = hs.some((x) => /^transfer-encoding/i.test(x));
  if (!hasCL && !hasTE && r.int(6) > 0) hs.push(`Content-Length: ${r.int(5) === 0 ? body.length + r.int(50) : body.length}`);
  const ver = r.pick(["HTTP/1.1", "HTTP/1.1", "HTTP/1.1", "HTTP/1.0", "HTTP/0.9", "HTTP/2.0", "HTTP/1.1x", ""]);
  const line = `${r.pick(methods)} ${r.pick(paths)} ${ver}`;
  let payload: Buffer = body;
  if (hasTE && r.int(2) === 0) payload = Buffer.concat([Buffer.from(`${r.pick(["zz", "-1", "ffffffffff", "5;x=y", "0", "10"])}\r\n`), body, Buffer.from("\r\n0\r\n\r\n")]);
  const head = Buffer.from(`${line}\r\n${hs.join("\r\n")}\r\n\r\n`, "latin1");
  const cut = r.int(7) === 0 ? r.int(head.length + payload.length) : -1; // đóng ngang
  const all = Buffer.concat([head, payload]);
  return cut >= 0 ? all.subarray(0, cut) : all;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function eachBatch<T>(items: T[], n: number, f: (x: T, i: number) => Promise<void>) {
  for (let i = 0; i < items.length; i += n) await Promise.all(items.slice(i, i + n).map((x, j) => f(x, i + j)));
}

interface Target { name: string; start(h: ServerHandlers, o?: object): Promise<Server>; tokens: Record<string, string>; good: Record<string, string> }
let servers: Server[] = [];
afterEach(async () => { restore(); restore = () => {}; for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); } out.length = 0; });
beforeEach(() => { out.length = 0; });

function targets(): Target[] {
  const store = createEnvStore({ file: "/x/e.json", fs: { existsSync: () => false, readFileSync: () => "", writeFileSync: () => {}, renameSync: () => {}, mkdirSync: () => {} } });
  const { env, token } = store.create("wsl", "WSL: Ubuntu");
  const verifyEnv = (id: string, t: string): RemoteEnv | null => store.verify(id, t);
  const envHeaders = { [ENV_TOKEN_HEADER]: token, "x-agent-island-env-id": env.id };
  return [
    { name: "listener cục bộ (token chính)", start: (h, o) => startServer(0, MAIN, h, { verifyEnv, ...o }), tokens: { "x-agent-island-token": MAIN }, good: { "x-agent-island-token": MAIN } },
    { name: "listener cục bộ (token môi trường)", start: (h, o) => startServer(0, MAIN, h, { verifyEnv, ...o }), tokens: envHeaders, good: envHeaders },
    { name: "listener thứ hai (token môi trường)", start: (h, o) => startRemoteServer({ host: "127.0.0.1", port: 0, verifyEnv, ...o }, h), tokens: envHeaders, good: envHeaders },
  ];
}
const SECRETS = (t: Target) => [MAIN, SECRET, ...Object.entries(t.tokens).filter(([k]) => k !== "x-agent-island-env-id").map(([, v]) => v)];

describe(`fuzz máy chủ hook (hạt giống ${SEED})`, () => {
  for (const mk of [0, 1, 2]) {
    const name = ["cục bộ/token chính", "cục bộ/token môi trường", "listener thứ hai"][mk]!;
    it(`${name}: 400 yêu cầu thô ngẫu nhiên không làm sập, không rò bí mật, pending về 0, cổng vẫn phục vụ`, async () => {
      const t = targets()[mk]!;
      const calls: unknown[] = [];
      const h: ServerHandlers = {
        onEvent: (e) => { calls.push(e); },
        onPermission: (_e, res) => { calls.push("perm"); res.writeHead(200); res.end("{}"); },
        onStatus: () => {},
      };
      const s = await t.start(h, { requestTimeoutMs: 1500, maxBody: 500_000, rateMax: 1e9, rateMaxPerEnv: 1e9, rateMaxPerIp: 1e9, maxPending: 64 });
      servers.push(s);
      const port = (s.address() as AddressInfo).port;
      const r = prng(SEED + mk);
      const reqs = Array.from({ length: 400 }, () => randRequest(r, port, t.tokens));
      const uncaught = capture();
      const results: RawRes[] = [];
      await eachBatch(reqs, 25, async (b, i) => { results[i] = await raw(port, b, 150); });
      await sleep(200);
      restore();
      const ctx = `[hạt giống ${SEED + mk}, FUZZ_SEED=${SEED}]`;
      expect(uncaught, `${ctx} lỗi không bắt được`).toEqual([]);
      const printed = out.join("\n");
      for (const sec of SECRETS(t)) expect(printed.includes(sec), `${ctx} rò bí mật ra log/console: ${sec.slice(0, 12)}…`).toBe(false);
      for (const x of results) for (const sec of SECRETS(t)) expect((x.head + x.body).includes(sec), `${ctx} phản hồi chứa bí mật`).toBe(false);
      for (const x of results) if (x.status !== null) expect([100, 200, 400, 401, 403, 404, 405, 408, 411, 413, 414, 429, 431, 500, 501, 503, 505], `${ctx} mã lạ ${x.status}`).toContain(x.status);
      expect(serverStats(s), `${ctx} pending rò`).toEqual({ pending: 0, pendingByEnv: {} });
      // Cổng vẫn phục vụ.
      expect(await httpPost(port, "/event", goodEvent, { host: `127.0.0.1:${port}`, ...t.good }), ctx).toBe(200);
      expect(calls.length).toBeGreaterThan(0); // ít nhất yêu cầu đúng cuối cùng được xử lý
      // Không có ô nhiễm prototype.
      expect(({} as Record<string, unknown>).polluted, `${ctx} ô nhiễm prototype`).toBeUndefined();
    }, 120_000);
  }

  it("thân quá lớn: 413 (theo byte và theo Content-Length khai), không gọi handler, bộ nhớ không bị giữ", async () => {
    const t = targets()[0]!;
    let n = 0;
    const s = await t.start({ onEvent: () => { n++; }, onPermission: () => { n++; }, onStatus: () => { n++; } }, { maxBody: 2000, rateMax: 1e9 });
    servers.push(s);
    const port = (s.address() as AddressInfo).port;
    const hd = { host: `127.0.0.1:${port}`, ...t.good };
    expect(await httpPost(port, "/event", "x".repeat(5000), hd)).toBe(413);
    expect(await httpPost(port, "/event", JSON.stringify({ payload: { a: "ệ".repeat(1000) } }), hd)).toBe(413);
    const lie = await raw(port, `POST /event HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nx-agent-island-token: ${MAIN}\r\nContent-Length: 99999999\r\n\r\n`, 200);
    expect(lie.status).toBe(413);
    const chunked = await raw(port, `POST /event HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nx-agent-island-token: ${MAIN}\r\nTransfer-Encoding: chunked\r\n\r\n${(5000).toString(16)}\r\n${"y".repeat(5000)}\r\n0\r\n\r\n`, 300);
    expect(chunked.status).toBe(413);
    expect(n).toBe(0);
  });

  it("JSON lồng rất sâu (hợp lệ và không đóng) → 400/413, không tràn ngăn xếp làm sập", async () => {
    const t = targets()[0]!;
    const s = await t.start({ onEvent: () => {}, onPermission: () => {}, onStatus: () => {} }, { maxBody: 2_000_000, rateMax: 1e9 });
    servers.push(s);
    const port = (s.address() as AddressInfo).port;
    const uncaught = capture();
    const hd = { host: `127.0.0.1:${port}`, ...t.good };
    for (const depth of [100, 5000, 100_000, 900_000]) {
      const a = await httpPost(port, "/event", "[".repeat(depth) + "]".repeat(depth), hd);
      const b = await httpPost(port, "/event", '{"payload":'.repeat(Math.min(depth, 80_000)) + "1" + "}".repeat(Math.min(depth, 80_000)), hd);
      const c = await httpPost(port, "/event", "[".repeat(depth), hd);
      for (const code of [a, b, c]) expect([200, 400, 413], `độ sâu ${depth}`).toContain(code);
    }
    restore();
    expect(uncaught).toEqual([]);
    expect(await httpPost(port, "/event", goodEvent, hd)).toBe(200);
  });

  it("handler ném lỗi chứa bí mật: 500, không sập, không in gì, phản hồi không lộ", async () => {
    const t = targets()[1]!;
    const s = await t.start({ onEvent: () => { throw new Error(`boom ${SECRET} ${MAIN}`); }, onPermission: () => { throw new Error(SECRET); }, onStatus: () => {} }, { rateMax: 1e9, rateMaxPerEnv: 1e9 });
    servers.push(s);
    const port = (s.address() as AddressInfo).port;
    const uncaught = capture();
    const body = JSON.stringify({ v: 1, ts: 1, payload: { x: SECRET } });
    const hd = { host: `127.0.0.1:${port}`, ...t.good };
    expect(await httpPost(port, "/event", body, hd)).toBe(500);
    expect(await httpPost(port, "/permission", body, hd)).toBe(500);
    await sleep(100);
    restore();
    expect(uncaught).toEqual([]);
    expect(out.join("\n")).not.toContain(SECRET);
    expect(serverStats(s)).toEqual({ pending: 0, pendingByEnv: {} });
  });

  it("nhiều kết nối chậm (slowloris): đều bị cắt theo hạn, không giữ máy chủ, cổng vẫn phục vụ", async () => {
    const t = targets()[0]!;
    const s = await t.start({ onEvent: () => {}, onPermission: () => {}, onStatus: () => {} }, { requestTimeoutMs: 700, rateMax: 1e9 });
    servers.push(s);
    const port = (s.address() as AddressInfo).port;
    const socks: Socket[] = [];
    let closed = 0;
    for (let i = 0; i < 150; i++) {
      const c = connect(port, "127.0.0.1");
      c.on("error", () => {});
      c.resume();
      c.on("close", () => { closed++; });
      c.on("connect", () => {
        // gửi từng mẩu nhỏ đầu header, không bao giờ kết thúc
        c.write(`POST /event HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n`);
        const iv = setInterval(() => { if (c.destroyed) clearInterval(iv); else c.write("x-a: b\r\n"); }, 100);
        iv.unref();
      });
      socks.push(c);
    }
    // Trong lúc đó vẫn phục vụ được.
    await sleep(150);
    expect(await httpPost(port, "/event", goodEvent, { host: `127.0.0.1:${port}`, ...t.good })).toBe(200);
    await sleep(1800);
    expect(closed, "mọi kết nối chậm phải bị server cắt").toBe(150);
    for (const c of socks) c.destroy();
    expect(await httpPost(port, "/event", goodEvent, { host: `127.0.0.1:${port}`, ...t.good })).toBe(200);
  }, 30_000);

  it("thân gửi chậm từng byte rồi đóng ngang: không gọi handler, không rò", async () => {
    const t = targets()[0]!;
    let n = 0;
    const s = await t.start({ onEvent: () => { n++; }, onPermission: () => { n++; }, onStatus: () => {} }, { requestTimeoutMs: 600, rateMax: 1e9 });
    servers.push(s);
    const port = (s.address() as AddressInfo).port;
    await Promise.all(Array.from({ length: 60 }, (_, i) => new Promise<void>((res) => {
      const c = connect(port, "127.0.0.1");
      c.on("error", () => {});
      c.resume(); // phải đọc (408) thì 'close' mới phát
      c.on("close", () => res());
      c.on("connect", () => {
        c.write(`POST /event HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nx-agent-island-token: ${MAIN}\r\nContent-Length: 500\r\n\r\n{"payload":`);
        if (i % 2 === 0) setTimeout(() => c.destroy(), 50 + i); // đóng ngang
      });
    })));
    expect(n).toBe(0);
    expect(serverStats(s).pending).toBe(0);
    expect(await httpPost(port, "/event", goodEvent, { host: `127.0.0.1:${port}`, ...t.good })).toBe(200);
  }, 30_000);

  it("yêu cầu quyền bị bỏ ngang hàng loạt (hook bị giết): pending về 0 và không bị kẹt 503", async () => {
    for (const mk of [0, 1, 2]) {
      const t = targets()[mk]!;
      const held: import("node:http").ServerResponse[] = [];
      const s = await t.start({ onEvent: () => {}, onPermission: (_e, res) => { held.push(res); }, onStatus: () => {} }, { maxPending: 20, maxPendingPerEnv: 20, rateMax: 1e9, rateMaxPerEnv: 1e9 });
      servers.push(s);
      const port = (s.address() as AddressInfo).port;
      const perm = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s" } });
      for (let wave = 0; wave < 3; wave++) {
        const cs: Socket[] = [];
        for (let i = 0; i < 30; i++) {
          const c = connect(port, "127.0.0.1");
          c.on("error", () => {});
          c.on("connect", () => c.write(`POST /permission HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${Object.entries(t.good).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\nContent-Length: ${perm.length}\r\n\r\n${perm}`));
          cs.push(c);
        }
        await sleep(250);
        expect(serverStats(s).pending, `${t.name} đợt ${wave}: tối đa 20 treo`).toBeLessThanOrEqual(20);
        for (const c of cs) c.destroy(); // hook bị giết
        await sleep(250);
        expect(serverStats(s), `${t.name} đợt ${wave}: pending phải về 0`).toEqual({ pending: 0, pendingByEnv: {} });
      }
      // Sau các đợt, yêu cầu quyền mới vẫn được nhận (bộ đếm không kẹt).
      held.length = 0;
      const live = connect(port, "127.0.0.1");
      live.on("error", () => {});
      live.on("connect", () => live.write(`POST /permission HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${Object.entries(t.good).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\nContent-Length: ${perm.length}\r\n\r\n${perm}`));
      await sleep(200);
      expect(held.length, t.name).toBe(1);
      live.destroy();
    }
  }, 60_000);

  it("header giả: Host/Origin/độ dài/Transfer-Encoding kỳ lạ không vượt được xác thực và không rò token", async () => {
    const t = targets()[0]!;
    let n = 0;
    const s = await t.start({ onEvent: () => { n++; }, onPermission: () => { n++; }, onStatus: () => { n++; } }, { rateMax: 1e9 });
    servers.push(s);
    const port = (s.address() as AddressInfo).port;
    const tok = `x-agent-island-token: ${MAIN}`;
    const body = goodEvent;
    const base = (extra: string, host = `127.0.0.1:${port}`) => `POST /event HTTP/1.1\r\nHost: ${host}\r\n${tok}\r\n${extra}\r\n\r\n${body}`;
    const bad: [string, string][] = [
      ["Host lạ", base("Content-Length: " + body.length, "evil.example")],
      ["Host kèm userinfo", base("Content-Length: " + body.length, `127.0.0.1:${port}@evil.example`)],
      ["Host thiếu cổng", base("Content-Length: " + body.length, "127.0.0.1")],
      ["Host đúng + Origin", base(`Origin: http://evil\r\nContent-Length: ${body.length}`)],
      ["Origin null", base(`Origin: null\r\nContent-Length: ${body.length}`)],
      ["hai Host (một lạ)", `POST /event HTTP/1.1\r\nHost: evil.example\r\nHost: 127.0.0.1:${port}\r\n${tok}\r\nContent-Length: ${body.length}\r\n\r\n${body}`],
      ["Content-Length âm", base("Content-Length: -5")],
      ["Content-Length không số", base("Content-Length: abc")],
      ["Content-Length đôi khác nhau", base(`Content-Length: ${body.length}\r\nContent-Length: 3`)],
      ["CL + TE (smuggling)", base(`Content-Length: 4\r\nTransfer-Encoding: chunked`)],
      ["TE lạ", base("Transfer-Encoding: xchunked")],
      ["sai method", `GET /event HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${tok}\r\n\r\n`],
      ["token sai", `POST /event HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nx-agent-island-token: ${MAIN.slice(0, -1)}\r\nContent-Length: ${body.length}\r\n\r\n${body}`],
      ["token rỗng", `POST /event HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nx-agent-island-token:\r\nContent-Length: ${body.length}\r\n\r\n${body}`],
    ];
    const uncaught = capture();
    const res: [string, RawRes][] = [];
    for (const [name, b] of bad) res.push([name, await raw(port, b, 200)]);
    restore();
    expect(uncaught).toEqual([]);
    for (const [name, r] of res) {
      expect(r.status === null || r.status >= 400, `${name}: ${r.status}`).toBe(true);
      expect((r.head + r.body).includes(MAIN), `${name}: phản hồi chứa token`).toBe(false);
    }
    expect(n).toBe(0);
    expect(out.join("\n")).not.toContain(MAIN);
    // đúng thì qua
    const ok = await raw(port, base(`Content-Length: ${body.length}`), 200);
    expect(ok.status).toBe(200);
    expect(n).toBe(1);
  });
});

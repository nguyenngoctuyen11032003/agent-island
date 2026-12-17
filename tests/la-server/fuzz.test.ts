/**
 * Fuzz máy chủ: ≥ 2000 request ngẫu nhiên/biến dị (bộ sinh số giả ngẫu nhiên CÓ HẠT GIỐNG, tái lập được) + 300 phiên socket thô
 * (chunk, đóng giữa chừng, header dang dở) + WebSocket khung ngẫu nhiên. Kiểm: máy chủ không sập, luôn trả lỗi ĐÚNG DẠNG,
 * không rò token/nội dung vào log hay phản hồi lỗi, kết thúc không rò socket/timer.
 */
import http from "node:http";
import net from "node:net";
import { describe, expect, it } from "vitest";
import { LA_ERROR_HTTP } from "../../src/core/m9-types";
import { act, clientFrame, rig, sleep, wsConnect, WRITE } from "./helpers";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const MARK = "FUZZ-SECRET-CONTENT";

describe("fuzz máy chủ", () => {
  it("≥ 2000 request HTTP biến dị + 300 phiên socket thô + WS ngẫu nhiên: không sập, lỗi đúng dạng, không rò, không rò socket/timer", async () => {
    const rnd = mulberry32(0xc0ffee);
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
    const int = (n: number): number => Math.floor(rnd() * n);
    const str = (n: number, alpha = "abcdefghijklmnopqrstuvwxyz0123456789-_.:/%\u0000\u00e9\u202e <>\"'\\{}[]"): string => { let s = ""; for (let i = 0; i < n; i++) s += alpha[int(alpha.length)]; return s; };

    const R = await rig({ deps: { requestTimeoutMs: 1500, headersTimeoutMs: 1500, keepAliveTimeoutMs: 500 } });
    const plugins = Array.from({ length: 8 }, (_, i) => R.plugin(`fz${i}`, i % 2 === 0 ? WRITE : [...WRITE, "actions.callback"]));
    const revoked = R.plugin("fzrev"); R.registry.revoke(revoked.id);
    const tokens = new Set<string>([...plugins.map((p) => p.token), revoked.token]);
    const port = R.port;
    const agent = new http.Agent({ keepAlive: true, maxSockets: 16 });

    const goodAct = (): string => JSON.stringify(act({ id: `f${int(8)}`, title: `${MARK}-${int(1e6)}`, subtitle: MARK, expiresIn: 1 + int(30), progress: rnd(), items: undefined }));
    const bodies: Array<() => string | Buffer> = [
      goodAct, goodAct, goodAct,
      () => goodAct().slice(0, int(40) + 1),
      () => JSON.stringify({ ...JSON.parse(goodAct()), kind: pick(["", "x", 5, null, [], {}]) }),
      () => JSON.stringify({ ...JSON.parse(goodAct()), expiresIn: pick([0, -1, 1e12, "5", NaN, null, 1.5]) }),
      () => JSON.stringify({ ...JSON.parse(goodAct()), actions: Array.from({ length: int(6) }, () => ({ id: str(int(70)), label: MARK })) }),
      () => JSON.stringify({ ...JSON.parse(goodAct()), icon: pick(["<svg onload=alert(1)>", "<svg><script>x</script></svg>", "x".repeat(3000), "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0'/></svg>", "bell"]) }),
      () => `{"__proto__":{"polluted":true},"constructor":{"prototype":{"p":1}},"id":"a","kind":"status","title":"${MARK}","expiresIn":5}`,
      () => "[".repeat(int(300)) + "]".repeat(int(300)),
      () => '{"a":'.repeat(50) + "1" + "}".repeat(50),
      () => str(int(400)),
      () => Buffer.from(Array.from({ length: int(300) }, () => int(256))),
      () => JSON.stringify(pick([null, true, 5, "x", [], [1, 2], {}])),
      () => "",
      () => JSON.stringify({ id: "a", kind: "status", title: MARK.repeat(int(300)), expiresIn: 5 }),
      () => "x".repeat(16384 + int(2000)),
    ];
    const paths = ["/v1/activities", "/v1/activities", "/v1/activities", "/v1/activities", "/v1/activities", "/v1/activities", "/v1/activities", "/v1/activities", "/v1/activities/a1", "/v1/health", "/v1/ws", "/v1/webhook/github", "/", "/v1", "/v1/activities/", "//v1/activities", "/V1/activities", "/v1/activities/%00", "/v1/activities/..%2f..", "/v1/activities?token=ail_x", "/v1/activities/" + "a".repeat(300), "/v2/activities", "/v1/webhook/__proto__", "/v1/webhook/a/b", "/%E0%A4%A", "/v1/activities/f1", "/v1/activities/f2"];
    const methods = ["GET", "POST", "POST", "POST", "POST", "POST", "POST", "DELETE", "GET", "PUT", "PATCH", "HEAD", "OPTIONS", "TRACE"];

    type Obs = { status: number; raw: string };
    const bad: string[] = [];
    const seen: Obs[] = [];
    const fire = (): Promise<void> => new Promise((resolve) => {
      const method = pick(methods);
      const useTok = pick([0, 1, 1, 1, 1, 1, 1, 1, 2, 3, 4]);
      const tok = useTok === 1 ? pick(plugins).token : useTok === 2 ? revoked.token : useTok === 3 ? "ail_" + str(43, "ABCDEFabcdef0123456789-_") : useTok === 4 ? str(int(300)) : undefined;
      const headers: Record<string, string> = {};
      headers["host"] = rnd() < 0.9 ? pick([`127.0.0.1:${port}`, `localhost:${port}`]) : pick(["evil.com", `127.0.0.1:${port}x`, ""]);
      if (tok !== undefined) headers["authorization"] = rnd() < 0.85 ? `Bearer ${tok}` : pick([`bearer ${tok}`, `Bearer  ${tok}`, `Basic ${tok}`, tok, `Bearer ${tok} extra`]);
      if (rnd() < 0.08) headers["origin"] = pick(["http://evil.com", "null", ""]);
      if (rnd() < 0.05) headers["sec-fetch-site"] = pick(["cross-site", "same-origin", "none"]);
      if (rnd() < 0.95) headers["content-type"] = pick(["application/json", "application/json", "application/json", "application/json", "application/json; charset=utf-8", "application/json", "text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "", str(int(40))]);
      if (rnd() < 0.1) headers["x-" + str(5, "abcdef")] = str(int(2000), "abc ");
      const body = pick(bodies)();
      const b = Buffer.from(body);
      const lie = rnd() < 0.05;
      if (rnd() < 0.1) headers["transfer-encoding"] = "chunked";
      else if (method !== "GET" && method !== "HEAD") headers["content-length"] = String(lie ? Math.max(0, b.length + pick([-5, 7, 100000])) : b.length);
      const path = pick(paths) + (rnd() < 0.1 ? str(int(20), "abc/%?&=") : "");
      let done = false;
      const finish = (o?: Obs): void => { if (done) return; done = true; if (o) seen.push(o); resolve(); };
      let req: http.ClientRequest;
      try {
        req = http.request({ host: "127.0.0.1", port, method, path, headers, agent: rnd() < 0.5 ? agent : false, timeout: 4000 }, (res) => {
          const ch: Buffer[] = []; res.on("data", (c) => ch.push(c)); res.on("end", () => finish({ status: res.statusCode ?? 0, raw: Buffer.concat(ch).toString("utf8") })); res.on("error", () => finish());
        });
      } catch { finish(); return; } // Node client từ chối header/đường dẫn không hợp lệ
      req.on("error", () => finish());
      req.on("timeout", () => { req.destroy(); finish(); });
      const mode = int(10);
      if (mode === 0) { req.write(b.subarray(0, int(b.length + 1))); setTimeout(() => req.destroy(), int(5)); } // đóng giữa chừng
      else if (headers["transfer-encoding"] === "chunked") { for (let i = 0; i < b.length; i += 50) req.write(b.subarray(i, i + 50)); req.end(); }
      else req.end(lie ? b.subarray(0, Math.min(b.length, 10)) : b);
      if (lie) setTimeout(() => { try { req.destroy(); } catch { /* đã đóng */ } }, 100);
    });

    const N = 2000;
    for (let i = 0; i < N; i += 25) await Promise.all(Array.from({ length: Math.min(25, N - i) }, fire));

    // chủ động đẩy dồn để chắc chắn chạm nhánh 429/200 (các request ngẫu nhiên hiếm khi hợp lệ hoàn toàn)
    await sleep(1100);
    for (let k = 0; k < 6; k++) await new Promise<void>((resolve) => {
      const b = Buffer.from(goodAct());
      const q = http.request({ host: "127.0.0.1", port, method: "POST", path: "/v1/activities", agent: false, headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${plugins[1]!.token}`, "content-type": "application/json", "content-length": String(b.length) } }, (res) => {
        const ch: Buffer[] = []; res.on("data", (c) => ch.push(c)); res.on("end", () => { seen.push({ status: res.statusCode ?? 0, raw: Buffer.concat(ch).toString() }); resolve(); });
      });
      q.on("error", () => resolve()); q.end(b);
    });

    // 300 phiên socket thô
    const rawSession = (): Promise<string> => new Promise((resolve) => {
      const s = net.connect(port, "127.0.0.1");
      let got = "";
      s.on("data", (d) => { got += d.toString("latin1"); }); s.on("error", () => {}); s.on("close", () => resolve(got));
      const t = setTimeout(() => s.destroy(), 1800);
      s.on("close", () => clearTimeout(t));
      const tok = pick(plugins).token;
      const pieces = [
        `POST /v1/activities HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAuthorization: Bearer ${tok}\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n`,
        `${(20).toString(16)}\r\n${goodAct().slice(0, 20).padEnd(20, " ")}\r\n`, "zz\r\nxx\r\n", "0\r\n\r\n", `GET /v1/health HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`,
        "\r\n\r\n", "GET / HTTP/1.0\r\n\r\n", "\x00\x01\x02garbage\r\n\r\n", `GET /v1/health HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Length: -1\r\n\r\n`,
        `POST /v1/activities HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Length: 5\r\nContent-Length: 6\r\n\r\nhello`,
        `GET /v1/health HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nX: ${"y".repeat(20000)}\r\n\r\n`,
      ];
      const n = 1 + int(4);
      let i = 0;
      const step = (): void => {
        if (s.destroyed) return;
        if (i++ < n) { s.write(pick(pieces), () => setTimeout(step, int(4))); }
        else if (rnd() < 0.5) s.destroy(); else s.end();
      };
      s.once("connect", step);
    });
    const rawOut: string[] = [];
    for (let i = 0; i < 300; i += 20) rawOut.push(...(await Promise.all(Array.from({ length: 20 }, rawSession))));

    // WebSocket: khung ngẫu nhiên
    let wsClosed = 0;
    for (let k = 0; k < 40; k++) {
      const c = await wsConnect(port, { token: pick(plugins).token });
      if (!c.ok) continue;
      for (let j = 0; j < 8; j++) {
        const kind = int(6);
        if (kind === 0) c.ws.sendRaw(Buffer.from(Array.from({ length: 1 + int(40) }, () => int(256))));
        else if (kind === 1) c.ws.sendRaw(clientFrame(pick([0, 1, 2, 8, 9, 10, 3, 15]), Buffer.from(Array.from({ length: int(200) }, () => int(256))), { fin: rnd() < 0.5, mask: rnd() < 0.8, rsv: rnd() < 0.1 ? 1 : 0 }));
        else if (kind === 2) c.ws.sendJson({ type: pick(["push", "remove", "ping", "auth", "zz"]), activity: JSON.parse(goodAct()), id: str(int(80)), ref: str(int(100)), token: str(int(60)) });
        else if (kind === 3) c.ws.sendRaw(clientFrame(1, str(int(300))));
        else if (kind === 4) c.ws.sendRaw(Buffer.from([0x81, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));
        else c.ws.sendRaw(clientFrame(1, goodAct()));
        if (c.ws.socket.destroyed) break;
      }
      await sleep(5);
      if (rnd() < 0.5) c.ws.destroy();
      c.ws.waitClose(300).then(() => { wsClosed++; }, () => {});
      c.ws.destroy();
    }

    // ── Kiểm ──
    expect(seen.length).toBeGreaterThan(N * 0.5);
    const hist: Record<number, number> = {};
    for (const o of seen) hist[o.status] = (hist[o.status] ?? 0) + 1;
    for (const st of [200, 400, 401, 403, 404, 405, 413, 422, 429]) expect(hist[st] ?? 0, `mã ${st}`).toBeGreaterThan(0); // fuzz thật sự chạm mọi nhánh // phần còn lại do cố ý đóng giữa chừng/ client từ chối
    const shapeErrors: string[] = [];
    for (const o of seen) {
      if (o.status === 500) shapeErrors.push("500 nội bộ: " + o.raw.slice(0, 80));
      if (o.status >= 400) {
        let j: any; try { j = JSON.parse(o.raw); } catch { if (o.raw === "") continue; shapeErrors.push(`lỗi không phải JSON (${o.status}): ${o.raw.slice(0, 60)}`); continue; }
        const code = j?.error?.code as keyof typeof LA_ERROR_HTTP;
        if (!j?.error || typeof j.error.message !== "string" || !(code in LA_ERROR_HTTP)) { shapeErrors.push("sai dạng: " + o.raw.slice(0, 80)); continue; }
        if (LA_ERROR_HTTP[code] !== o.status) shapeErrors.push(`mã HTTP ${o.status} ≠ ${LA_ERROR_HTTP[code]} cho ${code}`);
        if (o.raw.includes(MARK)) shapeErrors.push("lộ nội dung trong lỗi");
        for (const t of tokens) if (o.raw.includes(t)) shapeErrors.push("lộ token trong lỗi");
      }
    }
    expect(shapeErrors.slice(0, 5)).toEqual([]);
    for (const g of rawOut) if (g.length > 0) expect(g.startsWith("HTTP/1.1 ")).toBe(true);
    const joined = R.logs.join("\n");
    expect(joined).not.toContain(MARK);
    for (const t of tokens) { expect(joined).not.toContain(t); expect(joined).not.toContain(t.slice(4, 20)); }
    expect(joined).not.toMatch(/ail_[A-Za-z0-9_-]{8,}/);
    expect(joined).not.toContain("polluted");
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(({} as Record<string, unknown>)["p"]).toBeUndefined();

    // máy chủ vẫn sống
    const h = await new Promise<number>((res, rej) => { http.get({ host: "127.0.0.1", port, path: "/v1/health", agent: false }, (r) => { r.resume(); res(r.statusCode ?? 0); }).on("error", rej); });
    expect(h).toBe(200);

    // dọn: không rò socket/timer
    agent.destroy();
    for (const p of plugins) R.registry.revoke(p.id);
    expect(R.service.store.size()).toBe(0);
    expect(R.service.timerArmed()).toBe(false);
    for (let i = 0; i < 40 && (R.server.connectionCount() > 0 || R.server.wsCount() > 0); i++) await sleep(100);
    expect(R.server.connectionCount()).toBe(0);
    expect(R.server.wsCount()).toBe(0);
    await R.close();
    expect(R.server.connectionCount()).toBe(0);
    expect(wsClosed).toBeGreaterThanOrEqual(0);
    console.log(`[fuzz] phân bố mã: ${JSON.stringify(hist)};`, `${seen.length} phản hồi HTTP / ${N} request, ${rawOut.length} phiên socket thô, log ${R.logs.length} dòng`);
  }, 120_000);
});

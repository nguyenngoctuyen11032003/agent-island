// M11 / 15.1 Fuzz — API Live Activity qua HTTP/WebSocket THẬT (src/main/la/server.ts + ws.ts + service.ts + registry.ts), 127.0.0.1 cổng 0.
// Bổ sung cho tests/la-server/fuzz.test.ts (2000 request biến dị + 300 socket thô + WS ngẫu nhiên): đây là
//   • ma trận "trường schema × giá trị sai kiểu" đi qua HTTP thật (đồng hồ GIẢ nên không vướng giới hạn 2 lần/giây → mọi ca tới tận lõi schema);
//   • biên thân (16384/16385 byte, chunked), JSON lồng sâu ở đúng giới hạn, webhook 65536/65537;
//   • chunk chậm/ngừng/đóng ngang có hạn thời gian; bảng header lạ (Authorization/Content-Type/Content-Encoding/TE/Expect…);
//   • khung WebSocket phân mảnh/ngoài giới hạn/UTF-8 hỏng/ping dồn;
//   • bí mật giả sinh lúc chạy gieo vào thân/đường dẫn/query/header/Host/WS rồi quét log + mọi phản hồi.
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LA_ERROR_HTTP, LA_LIMITS, type LaConnectorId, type LaPermission, type LaWebhookHandler } from "../../../src/core/m9-types";
import { createLaRegistry } from "../../../src/main/la/registry";
import { createLaSecretStore } from "../../../src/main/la/secrets";
import { createLaServer, type LaServer, type LaServerDeps } from "../../../src/main/la/server";
import { createLaService, wireRegistry } from "../../../src/main/la/service";
import { clientFrame, wsConnect, wsOpen } from "../../la-server/helpers";
import { capture, fakeSecrets, leakedAny, makeRng, rawSession, SEED, sleep, TimeBudget, wrongTypes, type FakeSecrets } from "./_lib";

const ALL: LaPermission[] = ["liveActivity.write", "actions.callback", "priority.high"];
const LA_KEYS = ["v", "id", "kind", "title", "subtitle", "icon", "progress", "endsAt", "items", "actions", "priority", "tone", "expiresIn", "privacy", "source", "createdAt", "__proto__", "constructor"];

// ───────────────────────── rig với ĐỒNG HỒ GIẢ (rig của la-server không cho đổi) ─────────────────────────
interface Rig {
  port: number; server: LaServer; logs: string[]; webhooks: Map<string, { connector: LaConnectorId; handler: LaWebhookHandler }>;
  plugin(name?: string, perms?: LaPermission[]): { id: string; token: string };
  advance(ms: number): void; registry: ReturnType<typeof createLaRegistry>; service: ReturnType<typeof createLaService>; close(): Promise<void>;
}
const rigs: Rig[] = [];
afterEach(async () => { for (const r of rigs.splice(0)) await r.close(); });
async function lrig(deps: Partial<LaServerDeps> = {}): Promise<Rig> {
  const dir = mkdtempSync(join(tmpdir(), "qa-fuzz-la-"));
  let t = Date.now();
  const now = (): number => t;
  const logs: string[] = [];
  const registry = createLaRegistry({ now });
  const service = createLaService({ registry, now });
  wireRegistry(registry, service, () => {});
  const webhooks = new Map<string, { connector: LaConnectorId; handler: LaWebhookHandler }>();
  const secrets = createLaSecretStore({ available: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => Buffer.from(b as Buffer).toString() });
  const server = createLaServer({ port: 0, registry, service, secrets, now, log: (m) => logs.push(m), findWebhook: (p) => webhooks.get(p), ...deps });
  const { port } = await server.listen();
  const r: Rig = {
    port, server, logs, webhooks, registry, service,
    plugin(name = `p${Math.floor(Math.random() * 1e9)}`, perms: LaPermission[] = ALL) {
      const c = registry.create({ name, permissions: perms });
      if (!c.ok) throw new Error(c.error.message);
      return { id: c.value.record.id, token: c.value.token };
    },
    advance(ms) { t += ms; },
    async close() { await server.close(); service.dispose(); rmSync(dir, { recursive: true, force: true }); },
  };
  rigs.push(r);
  return r;
}

interface Res { status: number; raw: string; headers: Record<string, unknown>; json: any; ms: number; failed?: boolean }
async function send(port: number, method: string, path: string, headers: Record<string, string>, body?: string | Buffer, host?: string): Promise<Res> {
  const b = body === undefined ? undefined : Buffer.from(body);
  const h: Record<string, string> = { host: host ?? `127.0.0.1:${port}`, ...headers };
  if (b && h["content-length"] === undefined && h["transfer-encoding"] === undefined) h["content-length"] = String(b.length);
  const { request } = await import("node:http");
  return new Promise((resolve) => {
    const t0 = performance.now();
    const fin = (o: Partial<Res>): void => resolve({ status: -1, raw: "", headers: {}, json: undefined, ms: performance.now() - t0, ...o });
    let req: import("node:http").ClientRequest;
    try { req = request({ host: "127.0.0.1", port, method, path, headers: h, agent: false, timeout: 8000 }, (res) => {
      const ch: Buffer[] = [];
      res.on("data", (c) => ch.push(c));
      res.on("end", () => { const raw = Buffer.concat(ch).toString("utf8"); let json: unknown; try { json = JSON.parse(raw); } catch { json = undefined; } fin({ status: res.statusCode ?? 0, raw, headers: res.headers, json }); });
      res.on("error", () => fin({ failed: true }));
    }); } catch { fin({ failed: true }); return; } // Node client từ chối đường dẫn/header không hợp lệ
    req.on("error", () => fin({ failed: true }));
    req.on("timeout", () => { req.destroy(); fin({ failed: true, status: -3 }); });
    try { req.end(b); } catch { fin({ failed: true }); }
  });
}
const JSON_H = (tok?: string): Record<string, string> => ({ "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) });
const wireOk = (r: Res, secrets: readonly string[] = []): string | null => {
  if (r.failed) return null;
  if (r.status === 200) return null;
  if (r.raw === "" && [401, 403, 404, 405, 408, 413, 414, 431, 400, 503].includes(r.status)) return null; // lỗi của tầng http (Node) không có thân JSON
  const j = r.json;
  const code = j?.error?.code as keyof typeof LA_ERROR_HTTP | undefined;
  if (!j?.error || typeof j.error.message !== "string" || !code || !(code in LA_ERROR_HTTP)) return `sai dạng lỗi (${r.status}): ${r.raw.slice(0, 80)}`;
  if (LA_ERROR_HTTP[code] !== r.status) return `mã HTTP ${r.status} ≠ ${LA_ERROR_HTTP[code]} cho ${code}`;
  if (r.status === 500) return "500 nội bộ";
  const l = leakedAny(r.raw + JSON.stringify(r.headers), secrets);
  return l.length ? `lộ bí mật trong lỗi: ${l.join(",")}` : null;
};

const baseAct = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id: "m1", kind: "list", title: "T", items: [{ label: "x" }], expiresIn: 60, ...extra });

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe(`fuzz API Live Activity qua HTTP thật (QA_SEED=${SEED})`, () => {
  it("ma trận trường × giá trị sai kiểu: mọi ca tới lõi schema, không 500, lỗi đúng dạng + đúng mã HTTP, không lộ nội dung, activity đã lưu luôn hợp lệ", async () => {
    const R = await lrig();
    const p = R.plugin("matrix");
    const S = fakeSecrets(makeRng(SEED));
    const cap = capture();
    const budget = new TimeBudget(1500, "ma trận HTTP");
    const hist: Record<number, number> = {};
    const bad: string[] = [];
    let n = 0;
    for (const k of LA_KEYS) for (const [name, v] of [...wrongTypes(), ["bí mật", S.sk + S.private] as [string, unknown], ["svg độc", `<svg onload="${S.sk}">`] as [string, unknown], ["id bí mật", S.aws] as [string, unknown]]) {
      const a = baseAct({ title: "T " + S.private });
      Object.defineProperty(a, k, { value: v, enumerable: true, writable: true, configurable: true });
      R.advance(1100); // đồng hồ giả: không vướng 2 lần/giây
      const res = await budget.runAsync(`${k}=${name}`, () => send(R.port, "POST", "/v1/activities", JSON_H(p.token), JSON.stringify(a)));
      n++;
      hist[res.status] = (hist[res.status] ?? 0) + 1;
      const w = wireOk(res, [S.sk, S.aws, S.private, p.token]);
      if (w) bad.push(`${k}=${name}: ${w}`);
      if (res.status === 429) bad.push(`${k}=${name}: 429 dù đồng hồ giả đã lùi xa (giới hạn tần suất không theo đồng hồ truyền vào?)`);
    }
    cap.stop();
    expect(bad.slice(0, 6), `(hạt giống ${SEED})`).toEqual([]);
    expect(cap.uncaught).toEqual([]);
    expect(leakedAny(R.logs.join("\n") + cap.text(), [S.sk, S.aws, S.private, p.token, S.ant]), "log").toEqual([]);
    expect(hist[200], "phải có ca được nhận").toBeGreaterThan(5);
    expect(hist[422] ?? 0).toBeGreaterThan(50);
    // Mọi activity đang sống đều hợp lệ khi đọc lại.
    const l = await send(R.port, "GET", "/v1/activities", JSON_H(p.token));
    expect(l.status).toBe(200);
    for (const a of l.json.activities) { expect(a.source).toBe(p.id); expect(typeof a.title).toBe("string"); expect(a.expiresAt).toBeGreaterThan(a.updatedAt); }
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    console.log(`[fuzz-la-api] ma trận: ${n} ca, phân bố mã ${JSON.stringify(hist)}; ${budget.summary()}`);
  }, 120_000);

  it("bí mật giả gieo vào thân/đường dẫn/query/header/Host/Authorization sai: không có trong log, tiêu đề hay thân phản hồi (700 yêu cầu trộn)", async () => {
    const R = await lrig();
    const plugins = [R.plugin("sa"), R.plugin("sb")];
    const revoked = R.plugin("sr"); R.registry.revoke(revoked.id);
    const r = makeRng(SEED + 5);
    const S: FakeSecrets = fakeSecrets(r);
    const secrets = [...S.all, ...plugins.map((x) => x.token), revoked.token];
    const cap = capture();
    const bad: string[] = [];
    const all: Res[] = [];
    for (let i = 0; i < 700; i++) {
      R.advance(1100);
      const tokKind = r.int(0, 7);
      const tok = tokKind <= 2 ? r.pick(plugins).token : tokKind === 3 ? revoked.token : tokKind === 4 ? S.ail : tokKind === 5 ? S.sk : tokKind === 6 ? undefined : "ail_" + S.sk.slice(3, 46);
      const headers: Record<string, string> = { ...JSON_H(), "x-api-key": S.sk, cookie: `s=${S.gh}`, "user-agent": `x/${S.aws}`, "x-forwarded-for": S.ant, referer: `http://e/?k=${S.sk}` };
      if (tok !== undefined) headers.authorization = r.pick([`Bearer ${tok}`, `Bearer ${tok}`, `bearer ${tok}`, `Bearer  ${tok}`, `Basic ${tok}`, tok, `Bearer ${tok}x`, `Bearer ${tok.slice(0, -3)}`]);
      let method = r.pick(["POST", "POST", "POST", "GET", "DELETE", "PUT"]);
      let path = r.pick(["/v1/activities", "/v1/activities", "/v1/activities", `/v1/activities/${S.sk}`, `/v1/activities/${encodeURIComponent(S.private)}`, `/v1/activities?token=${S.sk}`, `/v1/${S.gh}`, `/v1/activities/a1`, "/v1/health", `/v1/webhook/${S.private.toLowerCase().replace(/[^a-z0-9]/g, "")}`]);
      if (path.startsWith("/v1/activities/") && method === "POST") method = "DELETE";
      const host = r.bool(0.1) ? `${S.sk}.example:${R.port}` : undefined;
      const act = baseAct({ id: "s" + r.int(0, 3), kind: "status", items: undefined, title: `${S.private} ${S.sk}`, subtitle: S.aws, icon: r.pick(["bell", `<svg viewBox="0 0 1 1" data-k="${S.gh}"/>`, `<svg onload="${S.sk}"/>`]), actions: [{ id: "a" + S.aws.slice(4, 8), label: S.gh }], privacy: r.pick(["public", "private", S.sk]), [S.aws]: S.private });
      const body = r.pick([JSON.stringify(act), JSON.stringify(act).slice(0, r.int(1, 60)), "{" + S.sk, S.sk, JSON.stringify({ ...act, title: S.sk.repeat(60) })]);
      const res = await send(R.port, method, path, headers, method === "POST" || method === "PUT" ? body : undefined, host);
      all.push(res);
      const w = wireOk(res, secrets);
      if (w) bad.push(`#${i} ${method} ${path.slice(0, 40)}: ${w}`);
    }
    // Các mẩu thô: bí mật nằm ngay trong dòng yêu cầu/tên header.
    for (let i = 0; i < 40; i++) {
      const raw = await rawSession(R.port, [`POST /v1/${S.sk}?${S.aws}=1 HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nAuthorization: Bearer ${S.ail}\r\nx-${S.gh}: ${S.sk}\r\nContent-Length: 2\r\n\r\n{}`], { maxMs: 500, settleMs: 40 });
      const l = leakedAny(raw.all, secrets);
      if (l.length) bad.push(`thô #${i}: ${l.join(",")}`);
    }
    await sleep(50);
    cap.stop();
    expect(bad.slice(0, 6)).toEqual([]);
    expect(cap.uncaught).toEqual([]);
    expect(leakedAny(R.logs.join("\n") + "\n" + cap.text(), secrets), "log/console chứa bí mật").toEqual([]);
    expect(R.logs.length, "máy chủ phải có ghi log (kiểm quét không trống)").toBeGreaterThan(100);
    expect(all.filter((x) => x.status === 200).length).toBeGreaterThan(20);
    // Log chỉ có dạng "<mã> <tuyến> <mã lỗi>" — không đường dẫn thô/nội dung.
    for (const l of R.logs) expect(l, l).toMatch(/^\d{3} [a-z-]+ [a-z_]+$|^lỗi máy chủ$/);
    console.log(`[fuzz-la-api] bí mật: ${all.length} yêu cầu + 40 thô, log ${R.logs.length} dòng`);
  }, 120_000);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz API Live Activity — biên thân + chunk + chậm + header lạ", () => {
  const good = (id = "b1"): string => JSON.stringify({ id, kind: "status", title: "T", expiresIn: 30 });

  it("đúng biên 16384/16385 byte (Content-Length và chunked): ≤ giới hạn xử lý, +1 → 413; JSON lồng sâu ở giới hạn → 4xx nhanh, không sập", async () => {
    const R = await lrig();
    const p = R.plugin("bound");
    const max = LA_LIMITS.maxBodyBytes;
    const bad: string[] = [];
    for (let d = -3; d <= 3; d++) {
      const total = max + d;
      const body = good("b" + (d + 3)) + " ".repeat(total - good("b" + (d + 3)).length);
      expect(Buffer.byteLength(body)).toBe(total);
      R.advance(1100);
      const a = await send(R.port, "POST", "/v1/activities", JSON_H(p.token), body);
      const want = total <= max ? 200 : 413;
      if (a.status !== want) bad.push(`CL ${total}: ${a.status} ≠ ${want}`);
      R.advance(1100);
      const bb = Buffer.from(body);
      const parts: Buffer[] = [];
      for (let i = 0; i < bb.length; i += 1000) { const c = bb.subarray(i, i + 1000); parts.push(Buffer.from(`${c.length.toString(16)}\r\n`), c, Buffer.from("\r\n")); }
      parts.push(Buffer.from("0\r\n\r\n"));
      const c = await rawSession(R.port, [`POST /v1/activities HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nAuthorization: Bearer ${p.token}\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n`, Buffer.concat(parts)], { maxMs: 3000, settleMs: 200 });
      if (c.status !== want) bad.push(`chunked ${total}: ${c.status} ≠ ${want}`);
    }
    expect(bad).toEqual([]);
    const t = new TimeBudget(500, "JSON sâu");
    for (const [name, body] of [["[ × 16000", "[".repeat(16000)], ["[]", "[".repeat(8000) + "]".repeat(8000)], ["{a: × 3000", '{"a":'.repeat(3000) + "1" + "}".repeat(3000)], ["{a: × 3000 không đóng", '{"a":'.repeat(3000)], ["id lồng 5000", `{"id":${"[".repeat(5000)}${"]".repeat(5000)},"kind":"status"}`], ["số khổng lồ", `{"id":"a","kind":"status","title":"T","expiresIn":${"9".repeat(15000)}}`], ["chuỗi \\u lặp", `{"title":"${"\\u0000".repeat(2500)}"}`]] as const) {
      R.advance(1100);
      const res = await t.runAsync(name, () => send(R.port, "POST", "/v1/activities", JSON_H(p.token), body));
      expect([400, 413, 422], `${name}: ${res.status}`).toContain(res.status);
      expect(wireOk(res)).toBeNull();
    }
    console.log(`[fuzz-la-api] ${t.summary()}`);
  }, 60_000);

  it("webhook: biên 65536/65537, nhà cung cấp lạ (__proto__, quá dài, mã hóa), handler ném/trả rác có bí mật → không lộ, không sập", async () => {
    const r = makeRng(SEED + 6);
    const S = fakeSecrets(r);
    const R = await lrig();
    const mode = { v: 0 };
    const handler: LaWebhookHandler = (req) => {
      if (mode.v === 0) return { ok: true, value: null };
      if (mode.v === 1) throw new Error(`boom ${S.sk} ${S.gh} ${req.body.slice(0, 10)}`);
      if (mode.v === 2) return { ok: true, value: { id: "w1", kind: "status", title: "Webhook " + req.body.length, expiresIn: 30 } };
      if (mode.v === 3) return { ok: true, value: r.pick([5, "x", [], { evil: 1 }, { id: 5 }, { id: "w", kind: "status", title: "T".repeat(500), expiresIn: 30 }]) as never };
      return { ok: false, error: { code: "bad_schema", message: "chữ ký sai", field: "x" } };
    };
    R.webhooks.set("ci", { connector: "ci", handler });
    const cap = capture();
    const bad: string[] = [];
    const secrets = [...S.all];
    for (const m of [0, 1, 2, 3, 4]) {
      mode.v = m;
      for (const size of [65535, 65536, 65537, 70000, 0, 1]) {
        R.advance(1100);
        const body = "x".repeat(size);
        const res = await send(R.port, "POST", "/v1/webhook/ci", { "content-type": "application/json", "x-hub-signature-256": `sha256=${S.sk}`, authorization: `Bearer ${S.ail}` }, body);
        const want = size > 65536 ? 413 : m === 1 ? 500 : null;
        if (want !== null && res.status !== want) bad.push(`mode ${m} size ${size}: ${res.status} ≠ ${want}`);
        const w = wireOk({ ...res, status: res.status === 500 ? 0 : res.status }, secrets);
        if (w && res.status !== 500) bad.push(`mode ${m} size ${size}: ${w}`);
        if (res.status === 500) { if (leakedAny(res.raw, secrets).length) bad.push(`mode ${m}: 500 lộ bí mật`); if (res.json?.error?.code !== "internal") bad.push(`mode ${m}: 500 không phải mã internal`); }
      }
    }
    for (const prov of ["__proto__", "constructor", "CI", "ci/x", "ci%2fx", "ci%00", "a".repeat(40), "", "x".repeat(5000), "ci.", "-ci", "c i", "ci\u0000", S.private.toLowerCase(), "toString", "hasOwnProperty"]) {
      R.advance(1100);
      const res = await send(R.port, "POST", `/v1/webhook/${prov}`, JSON_H(), "{}");
      if (![404, 422, 400].includes(res.status) && res.status !== -1) bad.push(`nhà cung cấp ${JSON.stringify(prov).slice(0, 30)}: ${res.status}`);
    }
    cap.stop();
    expect(bad.slice(0, 6)).toEqual([]);
    expect(cap.uncaught).toEqual([]);
    expect(leakedAny(R.logs.join("\n") + cap.text(), secrets)).toEqual([]);
    expect(R.server.listening()).toBe(true);
  }, 60_000);

  it("chậm/ngừng/đóng ngang có hạn thời gian: header nhỏ giọt, thân nhỏ giọt quá hạn, ngừng sau header, đóng giữa thân; thân nhỏ giọt trong hạn vẫn 200; kết nối về 0", async () => {
    const TMO = 1200;
    const R = await lrig({ requestTimeoutMs: TMO, headersTimeoutMs: TMO, keepAliveTimeoutMs: 400 });
    const p = R.plugin("slow");
    const cap = capture();
    const hd = (extra = ""): string => `POST /v1/activities HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nAuthorization: Bearer ${p.token}\r\nContent-Type: application/json\r\n${extra}`;
    const LIM = TMO * 2 + 2500;
    const t = new TimeBudget(LIM, "chậm");
    const run = (name: string, steps: Parameters<typeof rawSession>[1], settle: number) => t.runAsync(name, () => rawSession(R.port, steps, { maxMs: LIM, settleMs: settle }));
    const body = good("slow1");
    const a = await run("header nhỏ giọt", [`POST /v1/activities HTTP/1.1\r\n`, { chunks: "x-a: b\r\n".repeat(400), size: 4, every: 30 }], LIM);
    const b = await run("thân nhỏ giọt quá hạn", [hd("Content-Length: 400\r\n\r\n"), { chunks: Buffer.from("{".padEnd(400, " ")), size: 1, every: 40 }], LIM);
    const c = await run("ngừng sau header", [hd("Content-Length: 20\r\n\r\n")], LIM);
    R.advance(1100);
    const d = await run("đóng giữa thân", [hd(`Content-Length: ${body.length}\r\n\r\n`), body.slice(0, 10), { wait: 30 }, { destroy: true }], 50);
    R.advance(1100);
    const e = await run("nhỏ giọt trong hạn", [hd(`Content-Length: ${body.length}\r\n\r\n`), { chunks: Buffer.from(body), size: Math.ceil(body.length / 3), every: 80 }], 100);
    const f = await run("chunked rồi ngừng", [hd("Transfer-Encoding: chunked\r\n\r\n"), `${body.length.toString(16)}\r\n${body.slice(0, 5)}`], LIM);
    cap.stop();
    for (const [n, x] of [["header nhỏ giọt", a], ["thân quá hạn", b], ["ngừng sau header", c], ["chunked ngừng", f]] as const) {
      expect(x.closed, `${n}: máy chủ phải tự đóng`).toBe(true);
      expect(x.statuses.includes(200), n).toBe(false);
    }
    expect(d.statuses.includes(200)).toBe(false);
    expect(e.status).toBe(200);
    for (let i = 0; i < 40 && R.server.connectionCount() > 0; i++) await sleep(100);
    expect(R.server.connectionCount(), "mọi kết nối phải đóng").toBe(0);
    expect(cap.uncaught).toEqual([]);
    expect(R.service.store.listBySource(p.id).map((x) => x.id)).toEqual(["slow1"]);
    console.log(`[fuzz-la-api] ${t.summary()}; header nhỏ giọt đóng sau ${a.ms.toFixed(0)} ms, thân quá hạn ${b.ms.toFixed(0)} ms, ngừng sau header ${c.ms.toFixed(0)} ms (hạn ${TMO} ms)`);
  }, 60_000);

  it("TÁI HIỆN LỖI: thân có byte UTF-8 hỏng không còn lặng lẽ thành U+FFFD trong activity; tên khóa lạ chứa bí mật không được phản chiếu trong lỗi", async () => {
    const R = await lrig();
    const p = R.plugin("utf8");
    const S = fakeSecrets(makeRng(SEED + 9));
    const head = Buffer.from('{"id":"u1","kind":"status","expiresIn":30,"title":"A');
    const bad = await send(R.port, "POST", "/v1/activities", JSON_H(p.token), Buffer.concat([head, Buffer.from([0xff, 0xc0, 0x80]), Buffer.from('B"}')]));
    expect(bad.status).toBe(400);
    expect(bad.json.error.code).toBe("bad_json");
    expect(R.service.store.size()).toBe(0);
    R.advance(1100);
    const ok = await send(R.port, "POST", "/v1/activities", JSON_H(p.token), JSON.stringify({ id: "u1", kind: "status", expiresIn: 30, title: "Tiếng Việt 😀 ệ" }));
    expect(ok.status).toBe(200);
    R.advance(1100);
    const key = await send(R.port, "POST", "/v1/activities", JSON_H(p.token), JSON.stringify({ id: "u2", kind: "status", expiresIn: 30, title: "T", [S.aws]: 1, [S.sk]: 1 }));
    expect(key.status).toBe(422);
    expect(leakedAny(key.raw, S.all)).toEqual([]);
  });

  it("bảng header lạ: chỉ biến thể đúng mới 200; Content-Encoding không bị giải nén; không phản chiếu token", async () => {
    const R = await lrig();
    const p = R.plugin("hdr");
    const P = R.port;
    const body = good("h1");
    const mk = (o: { line?: string; host?: string | null; auth?: string | null; ct?: string | null; extra?: string[]; cl?: number | null; body?: string | Buffer }): Buffer => {
      const l = [o.line ?? "POST /v1/activities HTTP/1.1"];
      if (o.host !== null) l.push(`Host: ${o.host ?? `127.0.0.1:${P}`}`);
      if (o.auth !== null) l.push(o.auth ?? `Authorization: Bearer ${p.token}`);
      if (o.ct !== null) l.push(`Content-Type: ${o.ct ?? "application/json"}`);
      for (const x of o.extra ?? []) l.push(x);
      const b = Buffer.from(o.body ?? body);
      if (o.cl !== null) l.push(`Content-Length: ${o.cl ?? b.length}`);
      return Buffer.concat([Buffer.from(l.join("\r\n") + "\r\n\r\n", "latin1"), b]);
    };
    const T = p.token;
    const gz = Buffer.from([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 3, 0x2b, 0x49, 0x2d, 0x2e, 0x01, 0, 0, 0xff, 0xff]);
    const table: Array<[string, Buffer, "ok" | "no" | "any"]> = [
      ["đúng", mk({}), "ok"], ["bearer thường", mk({ auth: `Authorization: bearer ${T}` }), "ok"], ["BEARER", mk({ auth: `authorization: BEARER ${T}` }), "ok"], ["Bearer + tab", mk({ auth: `Authorization: Bearer\t${T}` }), "ok"],
      ["Content-Type IN HOA", mk({ ct: "APPLICATION/JSON" }), "ok"], ["Content-Type kèm charset", mk({ ct: "application/json; charset=utf-16" }), "ok"], ["Content-Type dấu ; cuối", mk({ ct: "application/json;" }), "ok"],
      ["Content-Encoding gzip (thân thường, bỏ qua)", mk({ extra: ["Content-Encoding: gzip"] }), "ok"], ["Accept-Encoding lạ", mk({ extra: ["Accept-Encoding: br;q=1, *;q=0"] }), "ok"], ["User-Agent 6 KB", mk({ extra: ["User-Agent: " + "u".repeat(6000)] }), "ok"],
      ["Expect 100-continue", mk({ extra: ["Expect: 100-continue"] }), "ok"],
      // Node giữ header Authorization ĐẦU TIÊN và bỏ các bản trùng: kết quả phụ thuộc bản đầu, tất định.
      ["hai Authorization (đúng trước, sai sau)", mk({ extra: ["Authorization: Bearer x"] }), "any"], ["hai Authorization (đúng, đúng)", mk({ extra: [`Authorization: Bearer ${T}`] }), "any"],
      ["hai Authorization (sai trước, đúng sau)", mk({ auth: "Authorization: Bearer x", extra: [`Authorization: Bearer ${T}`] }), "no"],
      ["Authorization không có Bearer", mk({ auth: `Authorization: ${T}` }), "no"], ["Basic", mk({ auth: `Authorization: Basic ${T}` }), "no"], ["Bearer + token cụt", mk({ auth: `Authorization: Bearer ${T.slice(0, -1)}` }), "no"],
      ["Bearer + token thừa", mk({ auth: `Authorization: Bearer ${T}x` }), "no"], ["Bearer hai token", mk({ auth: `Authorization: Bearer ${T} ${T}` }), "no"], ["Authorization 300 ký tự", mk({ auth: `Authorization: Bearer ${T}${"x".repeat(300)}` }), "no"],
      ["Authorization rỗng", mk({ auth: "Authorization: " }), "no"], ["thiếu Authorization", mk({ auth: null }), "no"], ["token trong query", mk({ line: `POST /v1/activities?token=${T} HTTP/1.1`, auth: null }), "no"], ["token trong cookie", mk({ auth: null, extra: [`Cookie: token=${T}`] }), "no"],
      ["Content-Type text/plain", mk({ ct: "text/plain" }), "no"], ["Content-Type multipart", mk({ ct: "multipart/form-data; boundary=x" }), "no"], ["Content-Type application/jsonx", mk({ ct: "application/jsonx" }), "no"], ["Content-Type thiếu", mk({ ct: null }), "no"], ["Content-Type application/json-seq", mk({ ct: "application/json-seq" }), "no"],
      ["Content-Type xml", mk({ ct: "application/xml" }), "no"],
      ["thân gzip thật (không giải nén)", mk({ extra: ["Content-Encoding: gzip"], body: gz }), "no"], ["thân deflate giả", mk({ extra: ["Content-Encoding: deflate"], body: Buffer.from("x\x9c\x03\x00\x00\x00\x00\x01") }), "no"],
      ["Origin có", mk({ extra: ["Origin: http://127.0.0.1"] }), "no"], ["Origin rỗng", mk({ extra: ["Origin: "] }), "no"], ["Sec-Fetch-Site: cross-site", mk({ extra: ["Sec-Fetch-Site: cross-site"] }), "no"], ["Sec-Fetch-Site: same-origin", mk({ extra: ["Sec-Fetch-Site: same-origin"] }), "no"],
      ["Host lạ", mk({ host: "evil.example" }), "no"], ["Host thiếu cổng", mk({ host: "127.0.0.1" }), "no"], ["Host cổng khác", mk({ host: `127.0.0.1:${P + 1}` }), "no"], ["Host IPv6", mk({ host: `[::1]:${P}` }), "no"], ["Host thiếu", mk({ host: null }), "no"], ["Host userinfo", mk({ host: `a@127.0.0.1:${P}` }), "no"],
      ["đường dẫn thêm /", mk({ line: "POST /v1/activities/ HTTP/1.1" }), "no"], ["đường dẫn IN HOA", mk({ line: "POST /V1/ACTIVITIES HTTP/1.1" }), "no"], ["%-mã hóa", mk({ line: "POST /v1/%61ctivities HTTP/1.1" }), "no"], ["//", mk({ line: "POST //v1/activities HTTP/1.1" }), "no"],
      ["method PUT", mk({ line: "PUT /v1/activities HTTP/1.1" }), "no"], ["method lạ", mk({ line: "FOO /v1/activities HTTP/1.1" }), "no"],
      ["CL + TE", mk({ extra: ["Transfer-Encoding: chunked"] }), "no"], ["TE gzip,chunked", mk({ cl: null, extra: ["Transfer-Encoding: gzip, chunked"] }), "no"], ["CL âm", mk({ cl: -1 }), "no"], ["CL khổng lồ", mk({ cl: 99999999999 }), "no"], ["CL không số", mk({ cl: null, extra: ["Content-Length: abc"] }), "no"],
      ["thân JSON mảng", mk({ body: "[]" }), "no"], ["thân rỗng", mk({ body: "" }), "no"], ["thân BOM", mk({ body: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(body)]) }), "no"], ["thân UTF-8 hỏng (trước đây thành U+FFFD và được nhận)", mk({ body: Buffer.concat([Buffer.from('{"id":"a","kind":"status","title":"'), Buffer.from([0xff, 0xfe, 0xc0]), Buffer.from('","expiresIn":5}')]) }), "no"],
      ["NUL trong header", mk({ extra: ["X-A: a\u0000b"] }), "no"], ["header không dấu hai chấm", mk({ extra: ["Bad header"] }), "no"],
    ];
    const secrets = [T];
    // mỗi biến thể một plugin-đồng hồ: tăng đồng hồ giữa các ca và chạy tuần tự để không vướng giới hạn tần suất
    const bad: string[] = [];
    for (const [name, bytes, want] of table) {
      R.advance(1100);
      const r = await rawSession(P, [bytes], { maxMs: 2500, settleMs: 120 });
      const got200 = r.statuses.includes(200);
      if (want === "ok" ? r.statuses[r.statuses.length - 1] !== 200 : want === "no" && got200) bad.push(`${name}: ${r.statuses.join(",") || "không phản hồi"}`);
      if (leakedAny(r.all, secrets).length) bad.push(`${name}: phản chiếu token`);
      if (r.statuses.some((s) => s >= 500)) bad.push(`${name}: lỗi 5xx ${r.statuses.join(",")}`);
    }
    expect(bad).toEqual([]);
    expect(R.logs.join("\n")).not.toContain(T);
    console.log(`[fuzz-la-api] bảng header: ${table.length} biến thể`);
  }, 120_000);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz API Live Activity — WebSocket", () => {
  it("khung phân mảnh/ngoài giới hạn/UTF-8 hỏng/opcode lạ/ping dồn/đóng mã lạ + xác thực bằng thông điệp rác chứa bí mật: máy chủ đóng đúng mã, không sập, không lộ, wsCount về 0", async () => {
    const R = await lrig({ authTimeoutMs: 800, pingIntervalMs: 60_000 });
    const p = R.plugin("wsf");
    const S = fakeSecrets(makeRng(SEED + 7));
    const secrets = [...S.all, p.token];
    const cap = capture();
    const bad: string[] = [];
    const ok = async (name: string, f: () => Promise<void>): Promise<void> => { try { await f(); } catch (e) { bad.push(`${name}: ${(e as Error).message}`); } };
    const closeCodeOf = async (frames: Buffer[], o: { auth?: boolean; wait?: number } = {}): Promise<number | undefined> => {
      const ws = o.auth === false ? await (async () => { const c = await wsConnect(R.port, {}); if (!c.ok) throw new Error("không kết nối"); return c.ws; })() : await wsOpen(R.port, p.token);
      for (const f of frames) ws.sendRaw(f);
      const code = await ws.waitClose(o.wait ?? 1500);
      ws.destroy();
      return code;
    };
    const big = (n: number): Buffer => Buffer.alloc(n, 0x61);
    await ok("frame > giới hạn", async () => { expect(await closeCodeOf([clientFrame(1, big(LA_LIMITS.maxBodyBytes + 1))])).toBe(1009); });
    await ok("frame 64-bit > 4 GB", async () => { expect(await closeCodeOf([Buffer.from([0x81, 0xff, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 1, 2, 3, 4])])).toBe(1009); });
    await ok("không mask", async () => { expect(await closeCodeOf([clientFrame(1, "{}", { mask: false })])).toBe(1002); });
    await ok("RSV bật", async () => { expect(await closeCodeOf([clientFrame(1, "{}", { rsv: 4 })])).toBe(1002); });
    await ok("opcode 3", async () => { expect(await closeCodeOf([clientFrame(3, "x")])).toBe(1002); });
    await ok("binary", async () => { expect(await closeCodeOf([clientFrame(2, "x")])).toBe(1003); });
    await ok("UTF-8 hỏng", async () => { expect(await closeCodeOf([clientFrame(1, Buffer.from([0xff, 0xfe, 0xc0, 0x80]))])).toBe(1007); });
    await ok("continuation mồ côi", async () => { expect(await closeCodeOf([clientFrame(0, "x")])).toBe(1002); });
    await ok("ping > 125 byte", async () => { expect(await closeCodeOf([clientFrame(9, big(200))])).toBe(1002); });
    await ok("ping phân mảnh", async () => { expect(await closeCodeOf([clientFrame(9, "x", { fin: false })])).toBe(1002); });
    await ok("close 1 byte", async () => { expect(await closeCodeOf([clientFrame(8, Buffer.from([3]))])).toBe(1002); });
    await ok("close mã 1005/0/999/5000", async () => { for (const c of [0, 999, 1005, 1006, 5000]) { const b = Buffer.alloc(2); b.writeUInt16BE(c); expect(await closeCodeOf([clientFrame(8, b)]), `mã ${c}`).toBe(1002); } });
    await ok("phân mảnh vô tận", async () => { expect(await closeCodeOf(Array.from({ length: 200 }, (_, i) => clientFrame(i === 0 ? 1 : 0, "x", { fin: false })))).toBe(1009); });
    await ok("hai thông điệp đan xen", async () => { expect(await closeCodeOf([clientFrame(1, "{", { fin: false }), clientFrame(1, "}")])).toBe(1002); });
    await ok("phân mảnh hợp lệ (7 mảnh, cắt giữa ký tự UTF-8) → ack", async () => {
      R.advance(1100);
      const ws = await wsOpen(R.port, p.token);
      const msg = Buffer.from(JSON.stringify({ type: "push", ref: "r1", activity: { id: "ws1", kind: "status", title: "Phân mảnh 😀", expiresIn: 30 } }));
      const step = Math.ceil(msg.length / 7); // tối đa 8 mảnh (WS_MAX_FRAGMENTS)
      for (let i = 0; i < msg.length; i += step) ws.sendRaw(clientFrame(i === 0 ? 1 : 0, msg.subarray(i, i + step), { fin: i + step >= msg.length }));
      const ack = await ws.next((m) => m.type === "ack" || m.type === "error", 3000);
      ws.destroy();
      expect(ack.type).toBe("ack");
    });
    await ok("ping dồn 600 khung", async () => {
      const ws = await wsOpen(R.port, p.token);
      for (let i = 0; i < 600; i++) ws.sendRaw(clientFrame(9, "p"));
      await sleep(300);
      expect(ws.socket.destroyed).toBe(false);
      ws.destroy();
    });
    await ok("lỗi thông điệp > 32 lần → đóng 1008", async () => {
      const ws = await wsOpen(R.port, p.token);
      for (let i = 0; i < 60; i++) ws.sendRaw(clientFrame(1, JSON.stringify({ type: "zz" + S.sk })));
      expect(await ws.waitClose(2000)).toBe(1008);
      const echoed = JSON.stringify(ws.messages);
      expect(leakedAny(echoed, secrets), "thông điệp lỗi phản chiếu bí mật").toEqual([]);
      ws.destroy();
    });
    await ok("xác thực bằng thông điệp rác chứa bí mật", async () => {
      for (const tok of [S.sk, S.ail, S.aws, "x".repeat(5000), "", p.token.slice(0, -1), p.token + "x"]) {
        const c = await wsConnect(R.port, {});
        if (!c.ok) throw new Error("không kết nối");
        c.ws.sendJson({ type: "auth", token: tok });
        const m = await c.ws.next((x) => x.type === "error" || x.type === "ready", 2000);
        expect(m.type).toBe("error");
        expect(leakedAny(JSON.stringify(c.ws.messages) + JSON.stringify(m), secrets)).toEqual([]);
        c.ws.destroy();
      }
    });
    await ok("kiểu auth sai kiểu / chưa auth gửi push", async () => {
      for (const m of [{ type: "auth", token: 5 }, { type: "auth" }, { type: "push", activity: {} }, [], null, "x", 5, { type: ["auth"], token: p.token }]) {
        const c = await wsConnect(R.port, {});
        if (!c.ok) throw new Error("không kết nối");
        c.ws.sendJson(m);
        const code = await c.ws.waitClose(1500);
        expect(code, JSON.stringify(m)).toBe(1008);
        c.ws.destroy();
      }
    });
    await ok("không auth → hết hạn 800 ms đóng 1008", async () => {
      const c = await wsConnect(R.port, {});
      if (!c.ok) throw new Error("không kết nối");
      expect(await c.ws.waitClose(2500)).toBe(1008);
    });
    await sleep(100);
    cap.stop();
    expect(bad).toEqual([]);
    expect(cap.uncaught).toEqual([]);
    for (let i = 0; i < 30 && R.server.wsCount() > 0; i++) await sleep(100);
    expect(R.server.wsCount()).toBe(0);
    expect(leakedAny(R.logs.join("\n") + cap.text(), secrets)).toEqual([]);
    const h = await send(R.port, "GET", "/v1/health", {});
    expect(h.status).toBe(200);
  }, 90_000);
});

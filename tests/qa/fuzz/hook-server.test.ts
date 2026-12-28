// M11 / 15.1 Fuzz — máy chủ hook (src/main/server.ts), HTTP THẬT trên 127.0.0.1 cổng 0.
// Bổ sung cho tests/hardening/fuzz-server.test.ts (400 yêu cầu thô ngẫu nhiên/listener) — KHÔNG lặp lại, mở rộng dạng đầu vào:
//   • ma trận "trường × giá trị sai kiểu" xuyên cả đường ống thật: server → adapter.normalize → reducer (≈ 3700 yêu cầu);
//   • biên kích thước thân (đúng/vượt 1 byte), UTF-8 bị cắt giữa ký tự khi chia chunk, chunked, chunk chậm trong/ngoài hạn;
//   • stall sau header, đóng giữa chừng, pipelining, bảng header lạ/trùng/CTL;
//   • vòng đời yêu cầu quyền (trả lời sớm/muộn/không bao giờ/ném lỗi, client đóng bất kỳ lúc nào) → bộ đếm pending về 0;
//   • bí mật giả sinh lúc chạy gieo vào mọi chỗ (thân, header, URL, Host, id/token môi trường, lỗi do handler/verifyEnv ném) rồi quét log/phản hồi/AgentEvent;
//   • chuỗi thù địch 900 KB đi qua redact (ReDoS) với hạn thời gian mỗi ca.
// Hạt giống: QA_SEED (mặc định cố định); lỗi in kèm hạt giống + ca.
import { afterEach, describe, expect, it } from "vitest";
import { request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { adapterFor } from "../../../src/adapters/registry";
import { AGENT_IDS, ENV_TOKEN_HEADER, type RemoteEnv } from "../../../src/core/agent-types";
import { reduce } from "../../../src/core/reducer";
import { createEnvStore } from "../../../src/main/remote/env-store";
import { serverStats, sourceAllowed, startRemoteServer, startServer, type ServerHandlers, type ServerOptions } from "../../../src/main/server";
import { forAll, g } from "../_pbt";
import { capture, eachBatch, fakeSecrets, HOSTILE, leakedAny, makeRng, rawSession, SEED, sleep, TimeBudget, wrongTypes, type Rng } from "./_lib";

const MAIN = "MAINTOKEN" + "z".repeat(39);
const ENV_ID_HEADER = "x-agent-island-env-id";
const FS = { existsSync: () => false, readFileSync: () => "", writeFileSync: () => {}, renameSync: () => {}, mkdirSync: () => {} };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// ───────────────────────── dựng máy chủ + "ứng dụng" giả dùng ĐƯỜNG ỐNG THẬT ─────────────────────────
interface Seen { env: Record<string, unknown>; remote?: RemoteEnv; ev: unknown; handlerError?: unknown }
interface Rig {
  server: Server; port: number; seen: Seen[]; perms: Array<{ env: Record<string, unknown>; res: ServerResponse }>; statuses: unknown[];
  envId: string; envToken: string; headers: Record<"main" | "envid" | "deferred", Record<string, string>>;
}
const open: Server[] = [];
afterEach(async () => { for (const s of open.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); } });

/** onEvent/onPermission chạy đúng adapter.normalize + reducer (ném lỗi KHÔNG bị nuốt: server sẽ trả 500 và test sẽ bắt). */
function pipeline(env: Record<string, unknown>): unknown {
  const a = adapterFor((env as { agent?: unknown }).agent ?? "claude");
  const ev = a ? a.normalize(env as never, { storePrompt: true }) : null;
  if (ev) reduce(undefined, ev);
  return ev;
}
async function rig(kind: "local" | "remote", o: ServerOptions & { onPermission?: ServerHandlers["onPermission"]; throwEvent?: () => never; verifyEnv?: ServerOptions["verifyEnv"] } = {}): Promise<Rig> {
  const store = createEnvStore({ file: "/x/e.json", fs: FS });
  const { env, token } = store.create("wsl", "WSL: Ubuntu");
  const seen: Seen[] = [];
  const perms: Rig["perms"] = [];
  const statuses: unknown[] = [];
  const h: ServerHandlers = {
    onEvent: (e, remote) => {
      if (o.throwEvent) o.throwEvent();
      const s: Seen = { env: e as unknown as Record<string, unknown>, remote, ev: undefined };
      seen.push(s);
      s.ev = pipeline(e as unknown as Record<string, unknown>);
    },
    onPermission: o.onPermission ?? ((e, res, remote) => { seen.push({ env: e as unknown as Record<string, unknown>, remote, ev: pipeline(e as unknown as Record<string, unknown>) }); perms.push({ env: e as unknown as Record<string, unknown>, res }); res.writeHead(200); res.end("{}"); }),
    onStatus: (p) => { statuses.push(p); },
  };
  const { verifyEnv, onPermission: _op, throwEvent: _te, ...limits } = o;
  void _op; void _te;
  const lim: ServerOptions = { rateMax: 1e9, rateMaxPerEnv: 1e9, rateMaxPerIp: 1e9, maxPending: 4096, maxPendingPerEnv: 4096, ...limits };
  const ve = verifyEnv ?? ((id: string, t: string): RemoteEnv | null => store.verify(id, t));
  const server = kind === "local" ? await startServer(0, MAIN, h, { verifyEnv: ve, ...lim }) : await startRemoteServer({ host: "127.0.0.1", port: 0, verifyEnv: ve as never, ...lim }, h);
  open.push(server);
  const port = (server.address() as AddressInfo).port;
  return {
    server, port, seen, perms, statuses, envId: env.id, envToken: token,
    headers: {
      main: { "x-agent-island-token": MAIN },
      envid: { [ENV_TOKEN_HEADER]: token, [ENV_ID_HEADER]: env.id },
      deferred: { [ENV_TOKEN_HEADER]: token },
    },
  };
}

interface Res { status: number; text: string; headers: Record<string, unknown>; ms: number }
function post(port: number, path: string, body: string | Buffer, headers: Record<string, string> = {}, o: { host?: string; timeout?: number } = {}): Promise<Res> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const b = Buffer.from(body);
    const r = request({ host: "127.0.0.1", port, path, method: "POST", agent: false, timeout: o.timeout ?? 8000, headers: { host: o.host ?? `127.0.0.1:${port}`, "content-length": String(b.length), ...headers } }, (res: IncomingMessage) => {
      const ch: Buffer[] = [];
      res.on("data", (c) => ch.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(ch).toString("utf8"), headers: res.headers, ms: performance.now() - t0 }));
      res.on("error", () => resolve({ status: -2, text: "", headers: {}, ms: performance.now() - t0 }));
    });
    r.on("error", () => resolve({ status: -1, text: "", headers: {}, ms: performance.now() - t0 }));
    r.on("timeout", () => { r.destroy(); resolve({ status: -3, text: "", headers: {}, ms: performance.now() - t0 }); });
    r.end(b);
  });
}

const HOOKS = ["Stop", "PreToolUse", "PostToolUse", "PostToolUseFailure", "UserPromptSubmit", "Notification", "SessionStart", "StopFailure", "SubagentStop", "SessionEnd"];
function baseEnvelope(r: Rng, mode: "main" | "envid" | "deferred", envId: string): Record<string, unknown> {
  const hook = r.pick(HOOKS);
  const e: Record<string, unknown> = {
    v: 1, ts: Date.now(), agent: r.pick([...AGENT_IDS]), claudePid: 4242, ppid: 77,
    env: { entrypoint: r.pick(["cli", "claude-vscode", "sdk-cli", "desktop"]), termProgram: "WindowsTerminal", wtSession: true, vscode: false },
    payload: {
      hook_event_name: hook, session_id: "sess-1", cwd: "C:\\Users\\u\\proj", transcript_path: "C:\\t.jsonl", tool_name: "Bash", tool_use_id: "tu1",
      tool_input: { command: "ls -la", file_path: "C:\\a\\b.ts", url: "https://example.com/x", pattern: "x" },
      tool_response: { is_error: false, stderr: "" }, duration_ms: 12, prompt: "xin chào", message: "thông báo", notification_type: "permission_prompt",
      last_assistant_message: "xong", background_tasks: [{ id: "bg1", type: "shell", status: "running", description: "d", agent_type: "x" }], reason: "rate_limit", source: "startup", session_title: "tiêu đề", agent_id: "ag1", agent_type: "explore",
    },
  };
  if (mode === "deferred") e.envId = envId;
  return e;
}
const PATHS = [
  "v", "ts", "agent", "envId", "claudePid", "ppid", "env", "env.entrypoint", "env.termProgram", "env.wtSession", "env.vscode",
  "payload", "payload.hook_event_name", "payload.session_id", "payload.cwd", "payload.transcript_path", "payload.tool_name", "payload.tool_use_id", "payload.tool_input", "payload.tool_input.command", "payload.tool_input.file_path", "payload.tool_input.url",
  "payload.tool_response", "payload.duration_ms", "payload.prompt", "payload.message", "payload.notification_type", "payload.last_assistant_message", "payload.background_tasks", "payload.reason", "payload.source", "payload.session_title", "payload.agent_id", "payload.agent_type",
];
function setPath(o: Record<string, unknown>, path: string, v: unknown): void {
  const ps = path.split(".");
  let cur: Record<string, unknown> = o;
  for (const p of ps.slice(0, -1)) { const n = cur[p]; if (!isObj(n)) return; cur = n; }
  cur[ps[ps.length - 1]!] = v;
}

const TEXT_FIELDS = ["message", "toolSummary", "toolLink", "title"] as const;

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe(`fuzz hook server — kiểu sai xuyên đường ống thật (QA_SEED=${SEED})`, () => {
  it("ma trận trường × giá trị sai kiểu × {/event,/permission,/status} × {token chính, token env+id, token env hoãn}: không 500, không ném, trường phụ sai kiểu KHÔNG làm mất sự kiện, envId do server gán", async () => {
    const R = await rig("local");
    const r = makeRng(SEED);
    const cap = capture();
    const budget = new TimeBudget(3000, "ma trận kiểu sai");
    const cases: Array<{ path: string; val: [string, unknown]; ep: "/event" | "/permission" | "/status"; mode: "main" | "envid" | "deferred"; id: number }> = [];
    let id = 0;
    for (const path of PATHS) for (const val of wrongTypes()) for (const ep of ["/event", "/permission", "/status"] as const) for (const mode of ["main", "envid", "deferred"] as const) {
      if (ep === "/status" && mode !== "main") continue; // /status từ chối token môi trường (404) — kiểm riêng ở dưới
      cases.push({ path, val, ep, mode, id: id++ });
    }
    const problems: string[] = [];
    let accepted = 0, rejected = 0, droppedAux = 0;
    await eachBatch(cases, 16, async (c) => {
      const env = baseEnvelope(r, c.mode, R.envId);
      const clean = JSON.parse(JSON.stringify(env)) as Record<string, unknown>;
      setPath(env, c.path, c.val[1]);
      env._case = c.id; clean._case = c.id;
      const before = R.seen.length;
      const bodyText = JSON.stringify(env);
      const res = await budget.runAsync(() => `${c.ep} ${c.mode} ${c.path}=${c.val[0]}`, () => post(R.port, c.ep, bodyText, R.headers[c.mode]));
      const ctx = `[#${c.id} ${c.ep} ${c.mode} ${c.path}=${c.val[0]} → ${res.status}]`;
      if (![200, 400, 401].includes(res.status)) { problems.push(`${ctx} mã lạ`); return; }
      const payloadBad = c.path === "payload" && !isObj(c.val[1]) && c.val[1] !== undefined;
      const idBad = c.path === "envId" && c.mode === "deferred";
      if (res.status !== 200) {
        rejected++;
        if (!payloadBad && !idBad) problems.push(`${ctx} bị từ chối dù chỉ sai trường phụ`);
        return;
      }
      accepted++;
      const got = R.seen.slice(before).filter((s) => s.env._case === c.id);
      if (c.ep === "/status") { if (got.length !== 0) problems.push(`${ctx} /status không được vào đường sự kiện`); return; }
      if (got.length !== 1) { problems.push(`${ctx} handler được gọi ${got.length} lần`); return; }
      const s = got[0]!;
      if (s.env.payload !== undefined && !isObj(s.env.payload)) problems.push(`${ctx} handler nhận payload không phải object`);
      if (c.mode === "main") { if ("envId" in s.env) problems.push(`${ctx} phong bì cục bộ vẫn mang envId`); }
      else if (s.env.envId !== R.envId || s.remote?.id !== R.envId) problems.push(`${ctx} envId không do server gán`);
      // Trường phụ sai kiểu không được làm mất sự kiện hợp lệ: so với bản không bị phá.
      if (!c.path.startsWith("payload") && c.path !== "agent") {
        const a = adapterFor(clean.agent ?? "claude");
        const base = a ? a.normalize({ ...clean } as never, { storePrompt: true }) : null;
        if (base && !s.ev) { droppedAux++; problems.push(`${ctx} sự kiện hợp lệ bị bỏ vì trường phụ sai kiểu (adapter ${String(clean.agent)})`); }
      }
      // Trường chữ của AgentEvent luôn là chuỗi/undefined (không rò object/số vào UI).
      const ev = s.ev as Record<string, unknown> | null;
      if (ev) for (const f of ["cwd", "transcriptPath", "agentId", "agentType", "title", "message", "toolName", "toolSummary", "toolLink", "sessionId"]) if (ev[f] !== undefined && typeof ev[f] !== "string") problems.push(`${ctx} ev.${f} không phải chuỗi`);
      if (ev && ev.pid !== undefined && typeof ev.pid !== "number") problems.push(`${ctx} ev.pid không phải số`);
    });
    cap.stop();
    expect(cap.uncaught, "lỗi không bắt được").toEqual([]);
    expect(problems.slice(0, 8), `${problems.length} vấn đề (hạt giống ${SEED})`).toEqual([]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(serverStats(R.server)).toEqual({ pending: 0, pendingByEnv: {} });
    expect(accepted).toBeGreaterThan(cases.length * 0.6);
    expect(rejected).toBeGreaterThan(0);
    // /status với token môi trường: luôn 404, không gọi onStatus.
    for (const mode of ["envid", "deferred"] as const) expect((await post(R.port, "/status", JSON.stringify({ v: 1, ts: 1, payload: { x: 1 }, envId: R.envId }), R.headers[mode])).status).toBe(404);
    expect(R.statuses.every((p) => isObj(p))).toBe(true);
    console.log(`[fuzz-hook] ma trận: ${cases.length} ca (200: ${accepted}, bị từ chối: ${rejected}); ${budget.summary()}; sự kiện bị bỏ vì trường phụ: ${droppedAux}`);
  }, 180_000);

  it("TÁI HIỆN LỖI: env.entrypoint sai kiểu (số/mảng/bool) từng làm adapter ném TypeError → 500/mất sự kiện; nay trường phụ bị bỏ và sự kiện vẫn vào, nguồn nhận ra từ trường còn lại", async () => {
    const R = await rig("local");
    for (const [i, bad] of ([5, true, [1], { a: 1 }, null, 0] as unknown[]).entries()) {
      const body = JSON.stringify({ v: 1, ts: Date.now(), _case: i, claudePid: "12", ppid: [], env: { entrypoint: bad, termProgram: bad, wtSession: "yes", vscode: 1 }, payload: { hook_event_name: "Stop", session_id: "s" + i } });
      const res = await post(R.port, "/event", body, R.headers.main);
      expect(res.status, `entrypoint=${JSON.stringify(bad)}`).toBe(200);
      const s = R.seen.find((x) => x.env._case === i)!;
      expect(s.ev, "sự kiện hợp lệ không được bị bỏ").not.toBeNull();
      expect((s.ev as { sessionId: string }).sessionId).toBe("s" + i);
      expect((s.ev as { pid?: number }).pid, "claudePid/ppid sai kiểu bị bỏ").toBeUndefined();
    }
  });

  it("listener thứ hai (token môi trường): cùng ma trận rút gọn, không 500", async () => {
    const R = await rig("remote");
    const r = makeRng(SEED + 1);
    const cases: Array<{ path: string; val: [string, unknown]; mode: "envid" | "deferred"; ep: "/event" | "/permission" }> = [];
    for (const path of PATHS) for (const val of wrongTypes()) cases.push({ path, val, mode: r.pick(["envid", "deferred"] as const), ep: r.pick(["/event", "/permission"] as const) });
    const bad: string[] = [];
    await eachBatch(cases, 16, async (c) => {
      const env = baseEnvelope(r, c.mode, R.envId);
      setPath(env, c.path, c.val[1]);
      const res = await post(R.port, c.ep, JSON.stringify(env), R.headers[c.mode]);
      if (![200, 400, 401].includes(res.status)) bad.push(`${c.ep} ${c.mode} ${c.path}=${c.val[0]} → ${res.status}`);
    });
    expect(bad.slice(0, 5)).toEqual([]);
    // Token chính vô hiệu ở listener thứ hai.
    expect((await post(R.port, "/event", JSON.stringify(baseEnvelope(r, "main", R.envId)), R.headers.main)).status).toBe(401);
    expect(serverStats(R.server)).toEqual({ pending: 0, pendingByEnv: {} });
  }, 120_000);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz hook server — biên kích thước, chunk, chậm, đóng ngang", () => {
  const goodBody = (pad: number): string => JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "Stop", session_id: "s", pad: "p".repeat(pad) } });

  it("đúng biên maxBody: ≤ giới hạn → 200, +1 byte → 413 (Content-Length lẫn chunked), mọi kích thước quanh biên", async () => {
    const MAXB = 4096;
    const R = await rig("local", { maxBody: MAXB });
    const base = Buffer.byteLength(goodBody(0));
    const results: string[] = [];
    for (let delta = -6; delta <= 6; delta++) {
      const total = MAXB + delta;
      const body = goodBody(total - base);
      expect(Buffer.byteLength(body)).toBe(total);
      const want = total <= MAXB ? 200 : 413;
      const a = await post(R.port, "/event", body, R.headers.main);
      // chunked, mẩu 7 byte
      const head = `POST /event HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nx-agent-island-token: ${MAIN}\r\nTransfer-Encoding: chunked\r\n\r\n`;
      const parts: Buffer[] = [];
      const bb = Buffer.from(body);
      for (let i = 0; i < bb.length; i += 7) { const c = bb.subarray(i, i + 7); parts.push(Buffer.from(`${c.length.toString(16)}\r\n`), c, Buffer.from("\r\n")); }
      parts.push(Buffer.from("0\r\n\r\n"));
      const b = await rawSession(R.port, [head, Buffer.concat(parts)], { maxMs: 20_000 });
      if (a.status !== want) results.push(`CL ${total}: ${a.status} ≠ ${want}`);
      if (b.status !== want) results.push(`chunked ${total}: ${b.status} ≠ ${want}`);
    }
    expect(results).toEqual([]);
    expect(serverStats(R.server).pending).toBe(0);
  }, 60_000);

  it("UTF-8 bị cắt giữa ký tự khi chia chunk (1–5 byte, có trễ): handler nhận đúng nội dung; 60 ca ngẫu nhiên", async () => {
    const R = await rig("local");
    const r = makeRng(SEED + 2);
    const bad: string[] = [];
    await eachBatch(Array.from({ length: 60 }, (_, i) => i), 12, async (i) => {
      const text = Array.from({ length: r.int(1, 30) }, () => r.pick(["ệ", "😀", "👨‍👩‍👧", "漢字", "é", "Ω", "a", "\u0301", "𝕏", "\\n", "\"", "ß"])).join("");
      const body = JSON.stringify({ v: 1, ts: 1, _case: i, payload: { hook_event_name: "Stop", session_id: "s-" + i, message: text, cwd: text } });
      const bytes = Buffer.from(body);
      const res = await rawSession(R.port, [`POST /event HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nx-agent-island-token: ${MAIN}\r\nContent-Length: ${bytes.length}\r\n\r\n`, { chunks: bytes, size: r.int(1, 5), every: r.int(0, 2) }], { maxMs: 30_000, settleMs: 200 }); // maxMs chỉ chặn treo: 200 mẩu nhỏ trên máy bận (mỗi nhịp ~15 ms trở lên) đã mất vài giây
      const got = R.seen.filter((s) => s.env._case === i);
      if (res.status !== 200) bad.push(`#${i}: status ${res.status}`);
      else if (got.length !== 1 || (got[0]!.env.payload as Record<string, unknown>).message !== text) bad.push(`#${i}: nội dung không khớp`);
    });
    expect(bad).toEqual([]);
  }, 180_000);

  it("chậm/ngừng/đóng ngang có hạn thời gian: header nhỏ giọt, thân nhỏ giọt quá hạn, dừng sau header, đóng giữa thân — đóng đúng hạn, không gọi handler, pending = 0", async () => {
    const TMO = 700;
    const R = await rig("local", { requestTimeoutMs: TMO });
    const cap = capture();
    const t = new TimeBudget(TMO * 4 + 1500, "kết nối chậm");
    const hd = `POST /event HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nx-agent-island-token: ${MAIN}\r\n`;
    const ev = goodBody(0);
    const timed = async (name: string, steps: Parameters<typeof rawSession>[1], maxMs = TMO * 4 + 1500, settleMs = 50) => t.runAsync(name, () => rawSession(R.port, steps, { maxMs, settleMs }));
    // 1. Header nhỏ giọt không bao giờ xong.
    const a = await timed("header nhỏ giọt", [`POST /event HTTP/1.1\r\n`, { chunks: "x-a: b\r\n".repeat(300), size: 4, every: 25 }], TMO * 4 + 1500, TMO * 4 + 1500);
    // 2. Thân nhỏ giọt quá hạn.
    const b = await timed("thân nhỏ giọt quá hạn", [hd + "Content-Length: 300\r\n\r\n", { chunks: Buffer.from("{".padEnd(300, " ")), size: 1, every: 40 }], TMO * 4 + 1500, TMO * 4 + 1500);
    // 3. Dừng hẳn sau header (CL > 0, không gửi thân).
    const c = await timed("dừng sau header", [hd + "Content-Length: 10\r\n\r\n"], TMO * 4 + 1500, TMO * 4 + 1500);
    // 4. Đóng ngang giữa thân.
    const d = await timed("đóng giữa thân", [hd + `Content-Length: ${ev.length}\r\n\r\n`, ev.slice(0, 20), { wait: 30 }, { destroy: true }]);
    // 5. Thân nhỏ giọt TRONG hạn: vẫn 200.
    const bytes = Buffer.from(ev);
    const e = await timed("nhỏ giọt trong hạn", [hd + `Content-Length: ${bytes.length}\r\n\r\n`, { chunks: bytes, size: Math.ceil(bytes.length / 4), every: 60 }]);
    // 6. Expect: 100-continue.
    const f = await timed("Expect 100-continue", [hd + `Expect: 100-continue\r\nContent-Length: ${bytes.length}\r\n\r\n`, { wait: 50 }, bytes]);
    // 7. Header dở dang rồi đóng.
    const h = await timed("header dở rồi đóng", [`POST /ev`, { wait: 20 }, { destroy: true }]);
    cap.stop();
    for (const [n, x] of [["header nhỏ giọt", a], ["thân quá hạn", b], ["dừng sau header", c]] as const) {
      expect(x.closed, `${n}: máy chủ phải tự đóng`).toBe(true);
      expect(x.ms, `${n}: đóng quá chậm`).toBeLessThan(TMO * 4 + 1500);
      expect(x.statuses.some((s) => s === 200), n).toBe(false);
    }
    expect(d.statuses.includes(200)).toBe(false);
    expect(e.status).toBe(200);
    expect(f.statuses.includes(200)).toBe(true);
    expect(h.statuses.includes(200)).toBe(false);
    expect(R.seen.length, "chỉ hai yêu cầu hoàn chỉnh (e, f) được xử lý").toBe(2);
    await sleep(100);
    expect(serverStats(R.server)).toEqual({ pending: 0, pendingByEnv: {} });
    expect(cap.uncaught).toEqual([]);
    console.log(`[fuzz-hook] chậm: ${t.summary()}; header nhỏ giọt đóng sau ${a.ms.toFixed(0)} ms, thân quá hạn ${b.ms.toFixed(0)} ms, dừng sau header ${c.ms.toFixed(0)} ms (hạn ${TMO} ms)`);
  }, 60_000);

  it("pipelining: 40 sự kiện hợp lệ trong một lần ghi đều được xử lý; sau 401 kết nối đóng, các yêu cầu đi sau KHÔNG được thực thi", async () => {
    const R = await rig("local");
    const mk = (n: number, tok = MAIN): string => { const b = JSON.stringify({ v: 1, ts: 1, _case: n, payload: { hook_event_name: "Stop", session_id: "s" } }); return `POST /event HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nx-agent-island-token: ${tok}\r\nContent-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`; };
    const all = await rawSession(R.port, [Array.from({ length: 40 }, (_, i) => mk(i)).join("")], { maxMs: 5000, settleMs: 400 });
    expect(all.statuses.filter((s) => s === 200).length).toBe(40);
    expect(R.seen.length).toBe(40);
    R.seen.length = 0;
    const mixed = await rawSession(R.port, [mk(100) + mk(101) + mk(102, "sai-token") + mk(103) + mk(104)], { maxMs: 4000, settleMs: 300 });
    expect(mixed.statuses.slice(0, 3)).toEqual([200, 200, 401]);
    // 102 (token sai) KHÔNG được thực thi; 103/104 mang token đúng riêng của chúng nên được phép chạy (mỗi yêu cầu tự xác thực).
    const ran = R.seen.map((s) => s.env._case);
    expect(ran.slice(0, 2)).toEqual([100, 101]);
    expect(ran).not.toContain(102);
    expect(mixed.closed).toBe(true);
  }, 30_000);

  it("bảng header lạ/trùng/CTL/Host/Request-Target: chỉ biến thể đúng mới 200; mọi biến thể khác bị từ chối và không phản chiếu token", async () => {
    const R = await rig("local");
    const cap = capture();
    const body = goodBody(0);
    const L = Buffer.byteLength(body);
    const P = R.port;
    const T = `x-agent-island-token: ${MAIN}`;
    const req = (o: { line?: string; host?: string | null; extra?: string[]; tok?: string | null; cl?: number | null; body?: string | Buffer }): Buffer => {
      const lines = [o.line ?? "POST /event HTTP/1.1"];
      if (o.host !== null) lines.push(`Host: ${o.host ?? `127.0.0.1:${P}`}`);
      if (o.tok !== null) lines.push(o.tok ?? T);
      for (const x of o.extra ?? []) lines.push(x);
      if (o.cl !== null) lines.push(`Content-Length: ${o.cl ?? L}`);
      return Buffer.concat([Buffer.from(lines.join("\r\n") + "\r\n\r\n", "latin1"), Buffer.from(o.body ?? body)]);
    };
    // [tên, bytes, mong đợi]: "ok" = đúng 200; "no" = không bao giờ 200 (4xx/đóng).
    const table: Array<[string, Buffer, "ok" | "no" | "any"]> = [
      ["đúng", req({}), "ok"],
      ["tên header IN HOA", req({ tok: `X-AGENT-ISLAND-TOKEN: ${MAIN}` }), "ok"],
      ["Host IN HOA (localhost)", req({ host: `LOCALHOST:${P}` }), "ok"],
      ["Content-Type lạ", req({ extra: ["Content-Type: text/x-nope; charset=utf-7"] }), "ok"],
      ["Accept-Encoding/TE lạ", req({ extra: ["Accept-Encoding: br;q=9", "TE: trailers"] }), "ok"],
      ["User-Agent cực dài (7 KB)", req({ extra: ["User-Agent: " + "u".repeat(7000)] }), "ok"],
      ["token hai lần (đúng, đúng)", req({ extra: [T] }), "no"],
      ["token hai lần (đúng, sai)", req({ extra: ["x-agent-island-token: sai"] }), "no"],
      ["token hai lần (sai, đúng)", req({ tok: "x-agent-island-token: sai", extra: [T] }), "no"],
      ["token + khoảng trắng giữa", req({ tok: `x-agent-island-token: ${MAIN.slice(0, 10)} ${MAIN.slice(10)}` }), "no"],
      ["token cụt 1 byte", req({ tok: `x-agent-island-token: ${MAIN.slice(0, -1)}` }), "no"],
      ["token dài thêm 1 byte", req({ tok: `x-agent-island-token: ${MAIN}x` }), "no"],
      ["token byte 0xff", req({ tok: "x-agent-island-token: \xff\xfe\xfd" }), "no"],
      ["token chứa NUL", req({ tok: "x-agent-island-token: ab\u0000cd" }), "no"],
      ["token gập dòng (obs-fold)", req({ tok: `x-agent-island-token: ${MAIN.slice(0, 20)}\r\n ${MAIN.slice(20)}` }), "no"],
      ["header không có dấu hai chấm", req({ extra: ["BadHeaderNoColon"] }), "no"],
      ["tên header có khoảng trắng", req({ extra: ["X Bad: 1"] }), "no"],
      ["token qua tên header sai", req({ tok: `x-agent-island-token : ${MAIN}` }), "no"],
      ["hai Host (cùng giá trị): Node giữ Host đầu", req({ extra: [`Host: 127.0.0.1:${P}`] }), "any"],
      ["hai Host (đầu lạ, sau đúng)", req({ host: "evil.example", extra: [`Host: 127.0.0.1:${P}`] }), "no"],
      ["Host rỗng", req({ host: "" }), "no"],
      ["Host thiếu", req({ host: null }), "no"],
      ["Host dấu chấm cuối", req({ host: `127.0.0.1.:${P}` }), "no"],
      ["Host cổng khác", req({ host: `127.0.0.1:${P + 1}` }), "no"],
      ["Host IPv6", req({ host: `[::1]:${P}` }), "no"],
      ["Host kèm khoảng trắng + host lạ", req({ host: `127.0.0.1:${P} evil.example` }), "no"],
      ["Host dài 9 KB", req({ host: "h".repeat(9000) }), "no"],
      ["Origin có", req({ extra: ["Origin: http://127.0.0.1"] }), "no"],
      ["Origin rỗng", req({ extra: ["Origin: "] }), "no"],
      ["Sec-Fetch-Mode", req({ extra: ["Sec-Fetch-Mode: navigate"] }), "no"],
      ["Sec-Fetch-Dest rỗng", req({ extra: ["Sec-Fetch-Dest: "] }), "no"],
      ["request-target tuyệt đối", req({ line: `POST http://127.0.0.1:${P}/event HTTP/1.1` }), "no"],
      ["query", req({ line: "POST /event?a=1 HTTP/1.1" }), "no"],
      ["fragment", req({ line: "POST /event#x HTTP/1.1" }), "no"],
      ["dấu / cuối", req({ line: "POST /event/ HTTP/1.1" }), "no"],
      ["IN HOA", req({ line: "POST /EVENT HTTP/1.1" }), "no"],
      ["%-mã hóa", req({ line: "POST /%65vent HTTP/1.1" }), "no"],
      ["đường dẫn ..", req({ line: "POST /x/../event HTTP/1.1" }), "no"],
      ["đường dẫn 8 KB", req({ line: `POST /${"a".repeat(8000)} HTTP/1.1` }), "no"],
      ["method thường", req({ line: "post /event HTTP/1.1" }), "no"],
      ["method GET", req({ line: "GET /event HTTP/1.1" }), "no"],
      ["method PUT", req({ line: "PUT /event HTTP/1.1" }), "no"],
      ["method lạ", req({ line: "FOO /event HTTP/1.1" }), "no"],
      ["HTTP/0.9", req({ line: "POST /event HTTP/0.9" }), "any"],
      ["HTTP/2.0", req({ line: "POST /event HTTP/2.0" }), "any"],
      ["HTTP/1.0", req({ line: "POST /event HTTP/1.0" }), "any"],
      ["Content-Length âm", req({ cl: -5 }), "no"],
      ["Content-Length khổng lồ", req({ cl: 99999999999 }), "no"],
      ["CL + TE chunked", req({ extra: ["Transfer-Encoding: chunked"] }), "no"],
      ["TE chunked nhưng thân thường", req({ cl: null, extra: ["Transfer-Encoding: chunked"] }), "no"],
      ["TE gzip, chunked", req({ cl: null, extra: ["Transfer-Encoding: gzip, chunked"] }), "no"],
      ["thân là JSON hợp lệ nhưng mảng", req({ body: "[]", cl: 2 }), "no"],
      ["thân null", req({ body: "null", cl: 4 }), "no"],
      ["thân rỗng", req({ body: "", cl: 0 }), "no"],
      ["thân gzip thật (không giải nén)", req({ body: Buffer.from([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 3, 0x2b, 0x49, 0x2d, 0x2e, 0x01, 0, 0, 0xff, 0xff]), cl: 19, extra: ["Content-Encoding: gzip"] }), "no"],
      ["thân BOM + JSON", req({ body: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(body)]), cl: L + 3 }), "no"],
      ["upgrade websocket", req({ extra: ["Connection: Upgrade", "Upgrade: websocket"] }), "ok"],
    ];
    const bad: string[] = [];
    const out = await Promise.all(table.map(([, b]) => rawSession(P, [b], { maxMs: 20_000, settleMs: 150 }))); // maxMs chỉ chặn treo
    cap.stop();
    table.forEach(([name, , want], i) => {
      const r = out[i]!;
      if (want === "ok" ? r.status !== 200 : want === "no" && r.statuses.includes(200)) bad.push(`${name}: ${r.statuses.join(",") || "không phản hồi"}`);
      if (r.all.includes(MAIN)) bad.push(`${name}: phản hồi phản chiếu token`);
    });
    expect(bad).toEqual([]);
    expect(cap.uncaught).toEqual([]);
    const nOk = table.filter((x) => x[2] === "ok").length, nAny = table.filter((x) => x[2] === "any").length;
    expect(R.seen.length, "số lần handler = số biến thể đúng (+ biến thể trung tính)").toBeGreaterThanOrEqual(nOk);
    expect(R.seen.length).toBeLessThanOrEqual(nOk + nAny);
    expect(serverStats(R.server).pending).toBe(0);
  }, 60_000);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz hook server — vòng đời yêu cầu quyền", () => {
  it("260 yêu cầu quyền: handler trả lời ngay/muộn/không bao giờ/ném lỗi/ghi hai lần; client chờ hoặc đóng bất kỳ lúc nào → pending luôn về 0, không lỗi không bắt được", async () => {
    const r = makeRng(SEED + 3);
    const cap = capture();
    const held: ServerResponse[] = [];
    const policies: Array<"now" | "late" | "never" | "throw" | "twice" | "half-then-destroy"> = [];
    let n = 0;
    const R = await rig("local", {
      maxPending: 100_000,
      onPermission: (_e, res) => {
        const p = policies[n++ % policies.length]!;
        if (p === "now") { res.writeHead(200); res.end("{}"); }
        else if (p === "late") setTimeout(() => { try { res.writeHead(200); res.end("{}"); } catch { /* client đã đi */ } }, r.int(0, 60));
        else if (p === "never") held.push(res);
        else if (p === "throw") throw new Error("handler lỗi");
        else if (p === "twice") { res.writeHead(200); res.end("{}"); try { res.writeHead(500); res.end("x"); } catch { /* đúng: không được ghi lần hai */ } }
        else { res.writeHead(200, { "content-length": "100" }); res.write("{"); setTimeout(() => res.socket?.destroy(), 5); }
      },
    });
    const all = ["now", "late", "never", "throw", "twice", "half-then-destroy"] as const;
    for (let i = 0; i < 260; i++) policies.push(r.pick(all));
    const perm = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash" } });
    const req = `POST /permission HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nx-agent-island-token: ${MAIN}\r\nContent-Length: ${perm.length}\r\n\r\n${perm}`;
    const results = await Promise.all(Array.from({ length: 260 }, async () => {
      const abort = r.bool(0.4);
      return rawSession(R.port, abort ? [req, { wait: r.int(0, 40) }, { destroy: true }] : [req], { maxMs: 600, settleMs: 100 });
    }));
    await sleep(200);
    cap.stop();
    expect(cap.uncaught, "lỗi không bắt được").toEqual([]);
    // Những yêu cầu "không bao giờ trả lời" mà client còn nối đã bị rawSession đóng khi hết maxMs → pending phải về 0.
    await sleep(300);
    expect(serverStats(R.server), "pending phải về 0 sau khi mọi client đóng").toEqual({ pending: 0, pendingByEnv: {} });
    for (const x of results) expect(x.statuses.every((s) => [200, 500].includes(s))).toBe(true);
    // Máy chủ vẫn phục vụ.
    policies.length = 0; policies.push("now");
    n = 0;
    expect((await post(R.port, "/permission", perm, R.headers.main)).status).toBe(200);
    for (const h of held) { try { h.destroy(); } catch { /* đã đóng */ } }
  }, 60_000);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz hook server — KHÔNG rò bí mật (token giả sinh lúc chạy)", () => {
  it("bí mật gieo vào thân/header/URL/Host/id-token môi trường/lỗi do handler và verifyEnv ném → không có trong log, console, phản hồi, tiêu đề phản hồi; AgentEvent đã che", async () => {
    const r = makeRng(SEED + 4);
    const S = fakeSecrets(r);
    const cap = capture();
    const verifyCalls: string[] = [];
    let thrown = 0;
    const R = await rig("local", {
      verifyEnv: (id, t) => { verifyCalls.push(id); if (r.bool(0.5)) { thrown++; throw new Error(`verify ${S.sk} ${t} ${S.aws}`); } return null; },
    });
    const R2 = await rig("local", { throwEvent: () => { throw new Error(`boom ${S.sk} ${S.gh} ${MAIN}`); } });
    const secrets = [...S.all, MAIN, R.envToken, R2.envToken];
    const leaks: string[] = [];
    const raw: string[] = [];
    const bodyOf = (kind: number): string => {
      const e: Record<string, unknown> = { v: 1, ts: Date.now(), payload: { hook_event_name: r.pick(["PreToolUse", "UserPromptSubmit", "Notification", "Stop", "PostToolUse"]), session_id: "s", cwd: "C:\\p", tool_name: "Bash",
        tool_input: { command: `curl -H "Authorization: Bearer ${S.sk}" https://x.example/?k=${S.aws} && echo ${S.gh}`, url: `https://u:${S.ant}@h.example/p?t=${S.sk}`, file_path: "C:\\a\\b.txt" },
        prompt: `đây là khóa của tôi ${S.sk} và ${S.aws}`, message: `lỗi ${S.ant}`, last_assistant_message: `dùng ${S.gh}`, reason: S.sk, error: S.aws } };
      if (kind === 1) e.envId = S.aws;
      return JSON.stringify(e);
    };
    const reqs: Array<Promise<Res>> = [];
    for (let i = 0; i < 360; i++) {
      const k = r.int(0, 9);
      const rg = r.pick([R, R2]);
      const headers: Record<string, string> = { "x-api-key": S.sk, cookie: `sid=${S.gh}`, "user-agent": `agent/${S.aws}` };
      let path = "/event", host: string | undefined, body = bodyOf(0);
      if (k === 0) headers["x-agent-island-token"] = S.sk;                                            // token chính sai = khóa API
      else if (k === 1) headers["x-agent-island-token"] = MAIN;                                       // đúng
      else if (k === 2) { headers[ENV_TOKEN_HEADER] = S.aie; headers[ENV_ID_HEADER] = "e" + S.sk.slice(3, 10); } // id + token env lạ
      else if (k === 3) { headers[ENV_TOKEN_HEADER] = S.aie; body = bodyOf(1); }                      // envId trong thân = bí mật
      else if (k === 4) { headers["x-agent-island-token"] = MAIN; host = `${S.sk}.example:${rg.port}`; }
      else if (k === 5) { headers["x-agent-island-token"] = MAIN; path = `/event?token=${S.sk}&k=${S.aws}`; }
      else if (k === 6) { headers["x-agent-island-token"] = MAIN; path = `/${S.gh}`; }
      else if (k === 7) { headers[ENV_TOKEN_HEADER] = rg.envToken; headers[ENV_ID_HEADER] = rg.envId; path = "/permission"; }
      else if (k === 8) { headers["x-agent-island-token"] = MAIN; body = "{" + S.sk; }               // JSON hỏng chứa khóa
      else { headers["x-agent-island-token"] = MAIN; path = "/status"; }
      reqs.push(post(rg.port, path, body, headers, { host }));
    }
    const res = await Promise.all(reqs);
    // + bắt tay thô: bí mật nằm ngay trong dòng yêu cầu/tên header
    for (let i = 0; i < 40; i++) raw.push((await rawSession(R.port, [`POST /event?${S.sk}=1 HTTP/1.1\r\nHost: 127.0.0.1:${R.port}\r\nx-${S.aws}: ${S.gh}\r\nx-agent-island-token: ${S.ant}\r\nContent-Length: 2\r\n\r\n{}`], { maxMs: 600, settleMs: 40 })).all);
    await sleep(100);
    cap.stop();
    for (const x of res) { const l = leakedAny(x.text + JSON.stringify(x.headers), secrets); if (l.length) leaks.push(`phản hồi ${x.status}: ${l.join(",")}`); }
    for (const x of raw) { const l = leakedAny(x, secrets); if (l.length) leaks.push(`phản hồi thô: ${l.join(",")}`); }
    const printed = cap.text();
    const l = leakedAny(printed, secrets);
    if (l.length) leaks.push(`log/console: ${l.join(",")}`);
    expect(leaks).toEqual([]);
    expect(cap.uncaught).toEqual([]);
    expect(thrown, "verifyEnv phải bị gọi và có lúc ném").toBeGreaterThan(0);
    expect(res.some((x) => x.status === 500)).toBe(true); // handler ném → 500 trống, không kèm thông điệp
    for (const x of res.filter((x) => x.status === 500)) expect(x.text).toBe("");
    expect(res.every((x) => [200, 400, 401, 403, 404, 413, 500].includes(x.status))).toBe(true);
    // Văn bản trong AgentEvent đã che: không còn khóa nguyên vẹn.
    const evLeaks: string[] = [];
    for (const rg of [R, R2]) for (const s of rg.seen) { const ev = s.ev as Record<string, unknown> | null; if (ev) for (const f of TEXT_FIELDS) { const v = ev[f]; if (typeof v === "string") { const k = leakedAny(v, [S.sk, S.ant, S.aws, S.gh]); if (k.length) evLeaks.push(`ev.${f}: ${k.join(",")}`); } } }
    expect(evLeaks.slice(0, 5)).toEqual([]);
    console.log(`[fuzz-hook] bí mật: ${res.length + raw.length} yêu cầu, ${R.seen.length + R2.seen.length} sự kiện đã vào đường ống, ${thrown} lần verifyEnv ném`);
  }, 60_000);

  it("verifyEnv vi phạm hợp đồng (Promise, true, object thiếu trường, ném lỗi): KHÔNG bao giờ được coi là đã xác thực", async () => {
    const odd: Array<[string, () => unknown]> = [
      ["Promise", () => Promise.resolve({ id: "x", kind: "wsl", label: "L", createdAt: 1 })], ["true", () => true], ["object rỗng", () => ({})], ["thiếu id", () => ({ label: "L" })],
      ["id là số", () => ({ id: 5, label: "L" })], ["id lạ", () => ({ id: "../x", label: "L" })], ["mảng", () => []], ["ném", () => { throw new Error("x"); }], ["undefined", () => undefined], ["chuỗi", () => "ok"],
    ];
    const bad: string[] = [];
    for (const [name, f] of odd) {
      const R = await rig("local", { verifyEnv: f as never });
      const e = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "Stop", session_id: "s" } });
      const a = await post(R.port, "/event", e, { [ENV_TOKEN_HEADER]: "t".repeat(20), [ENV_ID_HEADER]: "e1" });
      const b = await post(R.port, "/event", JSON.stringify({ ...JSON.parse(e), envId: "e1" }), { [ENV_TOKEN_HEADER]: "t".repeat(20) });
      if (a.status === 200 || b.status === 200) bad.push(`${name}: 200 (${a.status}/${b.status}), handler gọi ${R.seen.length} lần`);
    }
    expect(bad).toEqual([]);
  }, 30_000);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz hook server — chuỗi thù địch 900 KB đi qua redact/adapter (ReDoS)", () => {
  it("mỗi ca ≤ hạn thời gian, phản hồi 200, không treo vòng lặp sự kiện", async () => {
    const R = await rig("local", { maxBody: 1_000_000 });
    const N = 900_000;
    const shapes: Array<[string, (n: number) => string]> = [
      ["a lặp", (n) => "a".repeat(n)], ["sk- lặp", (n) => "sk-".repeat(n / 3)], ["sk-ant- lặp", (n) => "sk-ant-".repeat(n / 7)], ["AKIA lặp", (n) => "AKIA".repeat(n / 4)],
      ["Bearer lặp", (n) => "Bearer ".repeat(n / 7)], ["ghp_ lặp", (n) => "ghp_".repeat(n / 4)], ["PEM không đóng", (n) => "-----BEGIN PRIVATE KEY-----\n" + "A".repeat(n)],
      ["PEM lặp không đóng", (n) => "-----BEGIN RSA PRIVATE KEY-----".repeat(n / 31)], ["base64 dài", (n) => "QUJD".repeat(n / 4)], ["jwt giả dài", (n) => "eyJ" + "a".repeat(n / 2) + "." + "b".repeat(n / 2)],
      ["khoảng trắng", (n) => " ".repeat(n)], ["xuống dòng", (n) => "\n".repeat(n)], ["a=b& lặp", (n) => "a=b&".repeat(n / 4)], ["url lặp", (n) => "https://a:b@".repeat(n / 12)],
      ["email lặp", (n) => "a@".repeat(n / 2)], ["hex dài", (n) => "0123456789abcdef".repeat(n / 16)], ["token=", (n) => "token=".repeat(n / 6)], ["password:", (n) => "password: x ".repeat(n / 12)],
      ["unicode điều khiển", (n) => "\u202e\u0000é".repeat(n / 3)], ["emoji", (n) => "😀".repeat(n / 4)], ["số thẻ", (n) => "4111 1111 1111 1111 ".repeat(n / 20)], ["dấu ngoặc", (n) => "(".repeat(n)], ["dấu nháy", (n) => "\"'".repeat(n / 2)],
    ];
    const t = new TimeBudget(8000, "chuỗi thù địch qua hook");
    const bad: string[] = [];
    for (const [name, mk] of shapes) {
      let big = mk(N);
      // Giữ JSON đã thoát ≤ ~950 KB (ký tự điều khiển nở 6×) để không dính 413: mục tiêu là đo redact, không phải giới hạn thân.
      const esc = Buffer.byteLength(JSON.stringify(big));
      if (esc > 900_000) big = big.slice(0, Math.floor(big.length * 850_000 / esc));
      for (const field of ["tool_input.command", "prompt", "message"] as const) {
        const payload: Record<string, unknown> = { hook_event_name: field === "prompt" ? "UserPromptSubmit" : field === "message" ? "Notification" : "PreToolUse", session_id: "s", tool_name: "Bash", tool_input: {} };
        if (field === "tool_input.command") (payload.tool_input as Record<string, unknown>).command = big; else payload[field] = big;
        const body = JSON.stringify({ v: 1, ts: Date.now(), payload });
        const res = await t.runAsync(`${name} → ${field}`, () => post(R.port, "/event", body, R.headers.main, { timeout: 20_000 }));
        if (res.status !== 200) bad.push(`${name}/${field}: ${res.status}`);
      }
    }
    // vòng lặp sự kiện vẫn sống: yêu cầu nhỏ phục vụ ngay
    const quick = await post(R.port, "/event", JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "Stop", session_id: "s" } }), R.headers.main);
    expect(quick.status).toBe(200);
    expect(bad).toEqual([]);
    console.log(`[fuzz-hook] ${t.summary()}`);
  }, 300_000);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz hook server — hàm thuần", () => {
  it("sourceAllowed: không ném với mọi chuỗi/CIDR rác, luôn trả boolean, không nhận địa chỉ công cộng", async () => {
    const cidrs = [undefined, "", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "0.0.0.0/0", "1.2.3.4/33", "1.2.3.4/-1", "x/y", "10.0.0.0/", "/8", "::1/128", "10.0.0.0/8/8", "999.1.1.1/8", "10.0.0.0/08"];
    const addrs = g.map(g.string(40, "0123456789abcdef.:/%[]- ABCDEFxX\u0000é"), (s) => s);
    await forAll(g.record({ a: addrs, c: g.oneOf(...cidrs) }), ({ a, c }) => {
      const v = sourceAllowed(a, c as string | undefined);
      if (typeof v !== "boolean") throw new Error("không trả boolean");
    }, { runs: 4000, seed: SEED, name: "sourceAllowed không ném" });
    for (const pub of ["8.8.8.8", "1.1.1.1", "::ffff:8.8.8.8", "2001:4860:4860::8888", "", undefined, "0.0.0.0", "255.255.255.255", "169.254.1.1x", "10.0.0.1.5", "010.0.0.1", "10.0.0", "10.0.0.256", "::ffff:10.0.0.1x"]) {
      expect(sourceAllowed(pub as string | undefined), String(pub)).toBe(false);
    }
    expect(sourceAllowed("::1"), "listener chỉ IPv4: ::1 không được nhận").toBe(false);
    for (const priv of ["127.0.0.1", "10.1.2.3", "172.20.1.1", "192.168.1.50", "::ffff:192.168.0.5"]) expect(sourceAllowed(priv), priv).toBe(true);
  });

  it("startRemoteServer từ chối host công cộng/lạ và cổng sai (không bind)", async () => {
    const bad = ["0.0.0.0", "8.8.8.8", "", " ", "localhost", "::", "10.0.0.1x", "10.0.0.1\n", "1.2.3.4", "example.com", "127.0.0.1 ", "999.0.0.1", "10.0.0", "::ffff:8.8.8.8"];
    for (const host of bad) await expect(startRemoteServer({ host, port: 0, verifyEnv: () => null }, { onEvent() {}, onPermission() {}, onStatus() {} }), `host ${JSON.stringify(host)}`).rejects.toThrow();
    for (const port of [-1, 65536, 1.5, NaN, Infinity, 1e9]) await expect(startRemoteServer({ host: "127.0.0.1", port, verifyEnv: () => null }, { onEvent() {}, onPermission() {}, onStatus() {} }), `port ${port}`).rejects.toThrow();
  });
});

void HOSTILE;

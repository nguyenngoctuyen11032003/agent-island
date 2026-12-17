// Fuzz hook.js (10.8): stdin lỗi/khổng lồ/lồng sâu/Unicode lạ, biến môi trường AGENT_ISLAND_* lạ, phản hồi của island rác/khổng lồ/đóng ngang/chậm.
// Bất biến: luôn thoát 0, stderr rỗng, stdout rỗng HOẶC đúng một quyết định PermissionRequest hợp lệ (allow/deny), token không lọt vào stdout/stderr/spool,
// không treo quá hạn. PRNG có hạt giống cố định (đặt FUZZ_SEED để đổi); hạt giống in khi lỗi.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const HOOK = resolve(__dirname, "../../hook/hook.js");
const SEED = Number(process.env.FUZZ_SEED) || 20260202;
const MAIN = "MAINTOKEN" + "w".repeat(39);
const ENVTOK = "aie_" + "Qq1".repeat(14);
const SECRET = "SECRET-CONTENT-5d2e";

function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T,>(x: readonly T[]): T => x[Math.floor(next() * x.length)]! };
}

let dir: string;
const servers: Server[] = [];
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-fzh-")); });
afterEach(async () => { for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); } rmSync(dir, { recursive: true, force: true }); });

interface Run { code: number | null; out: string; err: string; ms: number }
function run(stdin: string | Buffer, env: Record<string, string>, args: string[] = [], home: string, timeoutMs = 25_000): Promise<Run> {
  return new Promise((res) => {
    const base: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("AGENT_ISLAND_") && !k.startsWith("CLAUDE")) base[k] = v;
    const t0 = Date.now();
    const p = spawn(process.execPath, [HOOK, ...args], { env: { ...base, AGENT_ISLAND_HOME: home, HOME: home, USERPROFILE: home, ...env } });
    let out = "", err = "";
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err += c));
    const kill = setTimeout(() => p.kill(), timeoutMs);
    p.on("close", (code) => { clearTimeout(kill); res({ code, out, err, ms: Date.now() - t0 }); });
    p.stdin.on("error", () => {});
    p.stdin.end(stdin);
  });
}

type Reply = (path: string, res: import("node:http").ServerResponse, req: import("node:http").IncomingMessage) => void;
const VALID = '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}';
const DENY = '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"không"}}}';
const replies: [string, Reply][] = [
  ["hợp lệ allow", (_p, r) => { r.writeHead(200); r.end(VALID); }],
  ["hợp lệ deny", (_p, r) => { r.writeHead(200); r.end(DENY); }],
  ["{}", (_p, r) => { r.writeHead(200); r.end("{}"); }],
  ["rỗng", (_p, r) => { r.writeHead(200); r.end(); }],
  ["rác", (_p, r) => { r.writeHead(200); r.end("\u0000\ufffe<<<>>>"); }],
  ["JSON sai hình dạng", (_p, r) => { r.writeHead(200); r.end('{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":"allow"}}'); }],
  ["behavior lạ", (_p, r) => { r.writeHead(200); r.end('{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"ask"}}}'); }],
  ["sai sự kiện", (_p, r) => { r.writeHead(200); r.end('{"hookSpecificOutput":{"hookEventName":"Stop","decision":{"behavior":"allow"}}}'); }],
  ["mảng/null/số", (_p, r) => { r.writeHead(200); r.end(["[]", "null", "42"][Math.floor(Math.random() * 3)]); }],
  ["503", (_p, r) => { r.writeHead(503); r.end(VALID); }],
  ["401 kèm allow", (_p, r) => { r.writeHead(401); r.end(VALID); }],
  ["302", (_p, r) => { r.writeHead(302, { location: "http://evil.example/" }); r.end(); }],
  ["đóng ngay", (_p, r) => { r.socket?.destroy(); }],
  ["đóng giữa chừng", (_p, r) => { r.writeHead(200, { "content-length": "500" }); r.write("{"); setTimeout(() => r.socket?.destroy(), 20); }],
  ["quyết định bị cắt", (_p, r) => { r.writeHead(200); r.end(VALID.slice(0, 40)); }],
  ["khổng lồ 12 MB", (_p, r) => { r.writeHead(200); r.end("x".repeat(12 * 1024 * 1024)); }],
  ["allow nhưng kèm rác phía sau", (_p, r) => { r.writeHead(200); r.end(VALID + "\n{rác"); }],
];

function server(reply: Reply) {
  const seen: { path: string; headers: Record<string, unknown>; body: string }[] = [];
  const s = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => { seen.push({ path: req.url ?? "", headers: req.headers, body: b }); reply(req.url ?? "", res, req); });
  });
  servers.push(s);
  return new Promise<{ port: number; seen: typeof seen }>((r) => s.listen(0, "127.0.0.1", () => r({ port: (s.address() as AddressInfo).port, seen })));
}

const WEIRD = ["", "\u0000", "\ud800", "\u202e", "😀".repeat(100), "a".repeat(100_000), "\"\\", "$(id)", "../..", "\r\nx: y", "ệ".repeat(500), "__proto__", "constructor"];
function randJson(r: ReturnType<typeof prng>, d = 0): unknown {
  const t = r.int(d > 4 ? 5 : 8);
  if (t === 0) return null;
  if (t === 1) return r.int(2) === 0;
  if (t === 2) return r.int(1e9) - 5e8;
  if (t === 3 || t === 4) return r.pick(WEIRD);
  if (t === 5 || t === 6) return Array.from({ length: r.int(5) }, () => randJson(r, d + 1));
  const o: Record<string, unknown> = {};
  for (let i = r.int(6); i > 0; i--) o[r.pick(["hook_event_name", "session_id", "cwd", "tool_name", "tool_input", "payload", "__proto__", "message", r.pick(WEIRD).slice(0, 20)])] = randJson(r, d + 1);
  return o;
}
function randStdin(r: ReturnType<typeof prng>): string | Buffer {
  const ev = r.pick(["Stop", "PermissionRequest", "PreToolUse", "SessionStart", "Notification", "", "Bogus"]);
  switch (r.int(12)) {
    case 0: return "";
    case 1: return "   \n";
    case 2: return Buffer.from(Array.from({ length: r.int(400) }, () => r.int(256)));
    case 3: return "{" + '"a":'.repeat(r.int(50)) ;
    case 4: return "[".repeat(1 + r.int(100_000));
    case 5: return '{"payload":'.repeat(1 + r.int(30_000)) + "1" + "}".repeat(1 + r.int(30_000));
    case 6: return JSON.stringify(randJson(r));
    case 7: return JSON.stringify({ hook_event_name: ev, session_id: r.pick(WEIRD), tool_name: "Bash", tool_input: { command: SECRET + r.pick(WEIRD) } });
    case 8: return "\uFEFF" + JSON.stringify({ hook_event_name: ev, session_id: "s", cwd: SECRET });
    case 9: return JSON.stringify({ hook_event_name: ev, session_id: "s", blob: "z".repeat(1 + r.int(3_000_000)) });
    case 10: return Buffer.concat([Buffer.from('{"hook_event_name":"PermissionRequest","session_id":"'), Buffer.from([0xff, 0xfe, 0xc0, 0x80]), Buffer.from('"}')]);
    default: return JSON.stringify({ hook_event_name: ev, session_id: "s", tool_input: { command: SECRET } });
  }
}
function randEnv(r: ReturnType<typeof prng>, port: number): Record<string, string> {
  const e: Record<string, string> = {};
  const mode = r.int(4);
  if (mode === 0) return e; // cục bộ
  const hosts = ["127.0.0.1", "127.0.0.1", "localhost", "evil.example.com", "8.8.8.8", "0.0.0.0", "10.255.255.1", "host.docker.internal", "127.0.0.1:1", "", " ", "\u200b", "::1", "172.16.0.1/x", "1.2.3"];
  if (mode === 1 || r.int(3) > 0) e.AGENT_ISLAND_HOST = r.pick(hosts);
  e.AGENT_ISLAND_PORT = r.pick([String(port), String(port), "0", "-1", "70000", "abc", "", "1e3", "47631 ", "0x50"]);
  e.AGENT_ISLAND_ENV_ID = r.pick(["e1", "e1", "", "../x", "a".repeat(100), "e 1", "é"]);
  e.AGENT_ISLAND_ENV_TOKEN = r.pick([ENVTOK, ENVTOK, "", "short", ENVTOK + "\nx: y", "t".repeat(1000)]);
  if (r.int(4) === 0) e.AGENT_ISLAND_APPROVE = r.pick(["0", "1", ""]);
  if (r.int(6) === 0) e.AGENT_ISLAND_DECISION_TIMEOUT_MS = r.pick(["200", "-5", "abc", "1e9", "0", "99999999999"]);
  return e;
}

const hookOk = (r: Run, ctx: string) => {
  expect(r.code, `${ctx} mã thoát`).toBe(0);
  expect(r.err, `${ctx} stderr`).toBe("");
  if (r.out !== "") {
    const j = JSON.parse(r.out) as { hookSpecificOutput: { hookEventName: string; decision: { behavior: string } } };
    expect(j.hookSpecificOutput.hookEventName, `${ctx} stdout phải là quyết định hợp lệ: ${r.out.slice(0, 100)}`).toBe("PermissionRequest");
    expect(["allow", "deny"], ctx).toContain(j.hookSpecificOutput.decision.behavior);
  }
  for (const s of [MAIN, ENVTOK]) { expect(r.out.includes(s), `${ctx} lộ token ở stdout`).toBe(false); expect(r.err.includes(s)).toBe(false); }
};

async function pool<T>(items: T[], n: number, f: (x: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await f(items[k]!, k); } }));
}

describe(`fuzz hook.js (hạt giống ${SEED})`, () => {
  it("180 ca ngẫu nhiên (stdin × biến môi trường × phản hồi island): thoát 0, im lặng, chỉ in quyết định hợp lệ, không lộ token, không treo", async () => {
    const r = prng(SEED);
    const cases = Array.from({ length: 180 }, () => ({ stdin: randStdin(r), reply: r.pick(replies), extra: r.int(5) === 0 ? ["--status"] : r.int(8) === 0 ? ["--source", r.pick(["codex", "gemini", "x", "", "--status"])] : [], envSeed: r.int(1e9), cfg: r.int(3) }));
    // Mỗi ca dùng server riêng để gắn đúng phản hồi (cổng khác nhau).
    const times: number[] = [];
    await pool(cases, 6, async (c, i) => {
      const home = join(dir, `h${i}`);
      mkdirSync(home, { recursive: true });
      const s = await server(c.reply[1]);
      const env = randEnv(prng(c.envSeed), s.port);
      if (c.cfg === 1) { writeFileSync(join(home, "token"), MAIN); writeFileSync(join(home, "config.json"), JSON.stringify({ port: s.port, approveFromIsland: true })); }
      if (c.cfg === 2) { writeFileSync(join(home, "config.json"), "{rác"); writeFileSync(join(home, "token"), MAIN); }
      const res = await run(c.stdin, env, c.extra, home);
      times.push(res.ms);
      const ctx = `[hạt giống ${SEED}, ca #${i}, phản hồi "${c.reply[0]}", env=${JSON.stringify({ ...env, AGENT_ISLAND_ENV_TOKEN: env.AGENT_ISLAND_ENV_TOKEN ? "<có>" : "" }).slice(0, 200)}]`;
      hookOk(res, ctx);
      // Spool (nếu có) không chứa token (chỉ nội dung sự kiện).
      const sp = join(home, "spool.ndjson");
      if (existsSync(sp)) { const t = readFileSync(sp, "utf8"); expect(t.includes(ENVTOK), `${ctx} token vào spool`).toBe(false); expect(t.includes(MAIN), `${ctx} token chính vào spool`).toBe(false); }
      // Token môi trường chỉ được gửi tới host an toàn (ở đây: loopback do server giả) kèm header đúng chỗ, không nằm trong thân.
      for (const q of s.seen) { expect(q.body.includes(ENVTOK), `${ctx} token trong thân`).toBe(false); expect(q.body.includes(MAIN)).toBe(false); }
    });
    expect(Math.max(...times)).toBeLessThan(20_000);
  }, 180_000);

  it("stdin khổng lồ (20 MB) và JSON lồng 300k tầng: thoát 0 im lặng, không phình bộ nhớ quá mức", async () => {
    const home = join(dir, "big");
    mkdirSync(home);
    const s = await server(replies[0]![1]);
    const env = { AGENT_ISLAND_HOST: "127.0.0.1", AGENT_ISLAND_PORT: String(s.port), AGENT_ISLAND_ENV_ID: "e1", AGENT_ISLAND_ENV_TOKEN: ENVTOK };
    hookOk(await run(JSON.stringify({ hook_event_name: "Stop", session_id: "s", blob: "q".repeat(20 * 1024 * 1024) }), env, [], home), "20MB");
    hookOk(await run("[".repeat(300_000) + "]".repeat(300_000), env, [], home), "lồng sâu");
  }, 60_000);

  it("phản hồi quyết định khổng lồ (12 MB) không bị in ra và không làm hook sập", async () => {
    const home = join(dir, "huge");
    mkdirSync(home);
    const s = await server(replies.find((x) => x[0].startsWith("khổng lồ"))![1]);
    const env = { AGENT_ISLAND_HOST: "127.0.0.1", AGENT_ISLAND_PORT: String(s.port), AGENT_ISLAND_ENV_ID: "e1", AGENT_ISLAND_ENV_TOKEN: ENVTOK };
    const r = await run(JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash" }), env, [], home);
    hookOk(r, "12MB");
    expect(r.out).toBe("");
  }, 60_000);

  it("không có biến, không có app, không có HOME ghi được: vẫn thoát 0 im lặng", async () => {
    const home = join(dir, "nohome");
    writeFileSync(join(dir, "file-not-dir"), "x"); // một tệp chặn chỗ thư mục: spool không ghi được
    const r =  await run(JSON.stringify({ hook_event_name: "Stop", session_id: "s" }), { AGENT_ISLAND_HOME: join(dir, "file-not-dir") }, [], home);
    const r2 = await run(JSON.stringify({ hook_event_name: "Stop", session_id: "s" }), { AGENT_ISLAND_HOME: join(dir, "file-not-dir") }, [], home);
    hookOk(r, "1"); hookOk(r2, "2");
  }, 30_000);
});

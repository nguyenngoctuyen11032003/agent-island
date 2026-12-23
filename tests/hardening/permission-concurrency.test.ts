import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { request, type Server } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "../../src/main/server";
import { PermissionBroker } from "../../src/main/permissions";
import type { HookEnvelope } from "../../src/adapters/hooks";

/** Server thật + PermissionBroker thật + hook.js thật: nhiều yêu cầu cùng lúc phải đi đúng đường, không lẫn nhau. */
const HOOK = resolve(__dirname, "../../hook/hook.js");
const TOKEN = "t".repeat(48);

let home: string;
let server: Server | undefined;
let broker: PermissionBroker;
let port = 48100 + Math.floor(Math.random() * 300);
const procs: ChildProcess[] = [];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "ai-conc-"));
  mkdirSync(join(home, ".agent-island"));
  writeFileSync(join(home, ".agent-island", "token"), TOKEN);
  broker = new PermissionBroker();
  port++;
});
afterEach(async () => {
  for (const p of procs.splice(0)) p.kill();
  if (server) { server.closeAllConnections(); await new Promise((r) => server!.close(r)); server = undefined; }
  rmSync(home, { recursive: true, force: true });
});

async function boot(maxPending = 64) {
  writeFileSync(join(home, ".agent-island", "config.json"), JSON.stringify({ port, approveFromIsland: true }));
  server = await startServer(port, TOKEN, {
    onEvent: () => {},
    onStatus: () => {},
    onPermission: (env: HookEnvelope, res) => {
      const p = (env.payload ?? {}) as Record<string, unknown>;
      broker.add(String(p.session_id ?? "?"), p, res);
    },
  }, { maxPending });
}

interface Hook { done: Promise<{ code: number | null; out: string; ms: number }> }
function hook(sessionId: string, command: string): Hook {
  const t = Date.now();
  const p = spawn(process.execPath, [HOOK], { env: { ...process.env, USERPROFILE: home, HOME: home, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "" }, windowsHide: true });
  procs.push(p);
  let out = "";
  p.stdout.on("data", (c) => (out += c));
  const done = new Promise<{ code: number | null; out: string; ms: number }>((r) => p.on("close", (code) => r({ code, out, ms: Date.now() - t })));
  p.stdin.end(JSON.stringify({ hook_event_name: "PermissionRequest", session_id: sessionId, tool_name: "Bash", tool_input: { command } }));
  return { done };
}

const until = async (cond: () => boolean, ms = 15_000) => {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error("hết giờ chờ điều kiện");
    await new Promise((r) => setTimeout(r, 20));
  }
};

const behavior = (out: string) => JSON.parse(out).hookSpecificOutput.decision.behavior as string;

describe("nhiều yêu cầu quyền cùng lúc (hook thật)", () => {
  it("12 yêu cầu từ 3 phiên (có phiên trùng): ID duy nhất, mỗi hook nhận đúng quyết định của mình", async () => {
    await boot();
    const N = 12;
    const hooks = Array.from({ length: N }, (_, i) => hook(`s${i % 3}`, `echo job-${i}`));
    await until(() => broker.list().length === N);
    const list = broker.list();
    expect(new Set(list.map((p) => p.id)).size).toBe(N);
    // Quyết định xen kẽ: chẵn allow, lẻ deny; trả lời theo thứ tự ngược với thứ tự đến.
    const order = [...list].reverse();
    for (const p of order) {
      const i = Number(/job-(\d+)/.exec(p.detail)![1]);
      expect(broker.decide(p.id, i % 2 === 0 ? "allow" : "deny")).toBe(true);
    }
    const results = await Promise.all(hooks.map((h) => h.done));
    results.forEach((r, i) => {
      expect(r.code).toBe(0);
      expect(behavior(r.out), `job-${i}`).toBe(i % 2 === 0 ? "allow" : "deny");
    });
    expect(broker.list()).toHaveLength(0);
  }, 30_000);

  it("quyết định một yêu cầu không làm các hook khác nhúc nhích", async () => {
    await boot();
    const hs = [hook("A", "echo one"), hook("A", "echo two"), hook("B", "echo three")];
    await until(() => broker.list().length === 3);
    const two = broker.list().find((p) => p.detail === "echo two")!;
    broker.decide(two.id, "allow");
    const r2 = await hs[1]!.done;
    expect(behavior(r2.out)).toBe("allow");
    await new Promise((r) => setTimeout(r, 300));
    expect(broker.list().map((p) => p.detail).sort()).toEqual(["echo one", "echo three"]);
    // hai hook còn lại vẫn treo: trả cho terminal rồi mới kết thúc, không in quyết định
    broker.releaseAll();
    const rest = await Promise.all([hs[0]!.done, hs[2]!.done]);
    for (const r of rest) expect(r).toMatchObject({ code: 0, out: "" });
  }, 30_000);

  it("vượt maxPending: yêu cầu thừa nhận 503 ngay và hook rơi về terminal (không in gì), các yêu cầu đang treo không bị ảnh hưởng", async () => {
    await boot(3);
    const held = [hook("s", "echo h0"), hook("s", "echo h1"), hook("s", "echo h2")];
    await until(() => broker.list().length === 3);
    const extra = [hook("s", "echo x0"), hook("t", "echo x1")];
    const rs = await Promise.all(extra.map((h) => h.done));
    for (const r of rs) { expect(r).toMatchObject({ code: 0, out: "" }); expect(r.ms).toBeLessThan(10_000); }
    expect(broker.list().map((p) => p.detail).sort()).toEqual(["echo h0", "echo h1", "echo h2"]);
    // Giải phóng một chỗ: yêu cầu mới lại được nhận.
    broker.decide(broker.list().find((p) => p.detail === "echo h0")!.id, "deny");
    await held[0]!.done;
    await new Promise((r) => setTimeout(r, 100));
    const again = hook("s", "echo again");
    await until(() => broker.list().length === 3);
    broker.releaseAll();
    await Promise.all([held[1]!.done, held[2]!.done, again.done]);
  }, 40_000);

  it("app thoát (releaseAll + đóng server) khi còn nhiều yêu cầu treo: mọi hook thoát 0, không in gì", async () => {
    await boot();
    const hs = Array.from({ length: 6 }, (_, i) => hook(`s${i % 2}`, `echo bye-${i}`));
    await until(() => broker.list().length === 6);
    broker.releaseAll();
    server!.closeAllConnections();
    const rs = await Promise.all(hs.map((h) => h.done));
    for (const r of rs) expect(r).toMatchObject({ code: 0, out: "" });
  }, 30_000);

  it("app sập đột ngột (đóng kết nối không trả lời): mọi hook thoát 0, không in gì, broker dọn sạch", async () => {
    await boot();
    const hs = Array.from({ length: 4 }, (_, i) => hook("s", `echo crash-${i}`));
    await until(() => broker.list().length === 4);
    server!.closeAllConnections();
    const rs = await Promise.all(hs.map((h) => h.done));
    for (const r of rs) expect(r).toMatchObject({ code: 0, out: "" });
    await until(() => broker.list().length === 0);
  }, 30_000);

  it("hook bị hủy (người dùng trả lời ở terminal): yêu cầu biến mất, chỗ treo được trả lại", async () => {
    await boot(1);
    const h = hook("s", "echo cancelme");
    await until(() => broker.list().length === 1);
    procs[0]!.kill();
    await h.done;
    await until(() => broker.list().length === 0);
    const h2 = hook("s", "echo next");
    await until(() => broker.list().length === 1);
    broker.decide(broker.list()[0]!.id, "allow");
    expect(behavior((await h2.done).out)).toBe("allow");
  }, 30_000);
});

describe("server: bộ đếm treo không rò rỉ", () => {
  it("client gửi xong rồi ngắt NGAY (không chờ): 300 lần với maxPending=2 vẫn không rò bộ đếm", async () => {
    await boot(2);
    const body = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "echo x" } } });
    for (let i = 0; i < 300; i++) {
      const r = request({ host: "127.0.0.1", port, path: "/permission", method: "POST", headers: { "x-agent-island-token": TOKEN, "content-length": Buffer.byteLength(body) } });
      r.on("error", () => {});
      r.end(body, () => r.destroy());
      if (i % 20 === 0) await new Promise((res) => setTimeout(res, 5));
    }
    await new Promise((res) => setTimeout(res, 500));
    expect(broker.list()).toHaveLength(0); // không giữ yêu cầu "ma"
    const codes: number[] = [];
    const held: Array<() => void> = [];
    for (let i = 0; i < 2; i++) {
      const r = request({ host: "127.0.0.1", port, path: "/permission", method: "POST", headers: { "x-agent-island-token": TOKEN } }, (res) => { codes.push(res.statusCode ?? 0); res.resume(); });
      r.on("error", () => {});
      r.end(body);
      held.push(() => r.destroy());
    }
    await until(() => broker.list().length === 2);
    expect(codes).toEqual([]); // cả hai được nhận (đang treo), không bị 503 vì bộ đếm rò
    broker.releaseAll();
    held.forEach((f) => f());
  }, 30_000);

  const post = (body: string) => new Promise<number>((resolveStatus) => {
    const r = request({ host: "127.0.0.1", port, path: "/permission", method: "POST", headers: { "x-agent-island-token": TOKEN } }, (res) => { res.resume(); resolveStatus(res.statusCode ?? 0); });
    r.on("error", () => resolveStatus(-1));
    r.end(body);
  });

  it("client hủy 20 lần liên tiếp với maxPending=2: yêu cầu thứ 21 vẫn được nhận (không 503)", async () => {
    await boot(2);
    for (let i = 0; i < 20; i++) {
      const r = request({ host: "127.0.0.1", port, path: "/permission", method: "POST", headers: { "x-agent-island-token": TOKEN } });
      r.on("error", () => {});
      r.end(JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: `echo ${i}` } } }));
      await new Promise((res) => setTimeout(res, 15));
      r.destroy();
    }
    await until(() => broker.list().length === 0);
    const status = post(JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "echo last" } } }));
    await until(() => broker.list().length === 1);
    broker.decide(broker.list()[0]!.id, "allow");
    expect(await status).toBe(200);
  }, 30_000);
});

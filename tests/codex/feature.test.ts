import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Cô lập hoàn toàn: HOME/USERPROFILE/CODEX_HOME tạm TRƯỚC khi nạp module (paths.ts đọc homedir lúc nạp).
const root = mkdtempSync(join(tmpdir(), "codex-feature-"));
const saved = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME, AGENT_ISLAND_HOME: process.env.AGENT_ISLAND_HOME };
process.env.USERPROFILE = root;
process.env.HOME = root;
process.env.AGENT_ISLAND_HOME = "";
process.env.CODEX_HOME = join(root, ".codex");
const ai = join(root, ".agent-island");

type Feature = typeof import("../../src/main/features/codex");
let f: Feature;
let server: Server;
let port = 0;
const bodies: Array<{ agent: string; payload: { hook_event_name: string; session_id: string } }> = [];

beforeAll(async () => {
  mkdirSync(ai, { recursive: true });
  writeFileSync(join(ai, "token"), "tok");
  server = createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { bodies.push(JSON.parse(b)); res.end("{}"); }); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  port = (server.address() as AddressInfo).port;
  f = await import("../../src/main/features/codex");
}, 30_000);
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  Object.assign(process.env, saved);
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
  rmSync(root, { recursive: true, force: true });
});

describe("Kiểm tra kết nối (hook thật → server giả)", () => {
  it("app nhận được: deliver ok, gửi đủ chuỗi sự kiện mô phỏng của MỘT phiên", async () => {
    writeFileSync(join(ai, "config.json"), JSON.stringify({ port }));
    const r = await f.connectionTest({ endDelayMs: 0 });
    expect(r.steps.find((s) => s.id === "node")!.ok).toBe(true);
    expect(r.steps.find((s) => s.id === "deliver")).toEqual({ id: "deliver", ok: true });
    expect(r.steps.find((s) => s.id === "hooks")!.ok).toBe(false); // chưa cài: báo nhưng không làm hỏng kết quả gửi
    const mine = bodies.filter((b) => b.payload.session_id === r.sessionId);
    expect(mine.map((b) => b.payload.hook_event_name)).toEqual(["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"]);
    expect(mine.every((b) => b.agent === "codex")).toBe(true);
  }, 30_000);

  it("hook thoát 0 mà app không thấy phiên thử: deliver lỗi 'not-received'", async () => {
    writeFileSync(join(ai, "config.json"), JSON.stringify({ port }));
    const r = await f.connectionTest({ endDelayMs: 60_000, received: () => false });
    expect(r.ok).toBe(false);
    expect(r.steps.find((s) => s.id === "deliver")).toEqual({ id: "deliver", ok: false, detail: "not-received" });
    const seen = await f.connectionTest({ endDelayMs: 60_000, received: (id) => bodies.some((b) => b.payload.session_id === id) });
    expect(seen.steps.find((s) => s.id === "deliver")).toEqual({ id: "deliver", ok: true });
  }, 30_000);

  it("app không chạy: deliver lỗi 'spool'", async () => {
    writeFileSync(join(ai, "config.json"), JSON.stringify({ port: 9 }));
    const r = await f.connectionTest({ endDelayMs: 60_000 });
    expect(r.ok).toBe(false);
    expect(r.steps.find((s) => s.id === "deliver")).toEqual({ id: "deliver", ok: false, detail: "spool" });
    expect(readFileSync(join(ai, "spool.ndjson"), "utf8")).toContain(r.sessionId!);
  }, 30_000);
});

describe("IPC codex:* (ctx giả)", () => {
  function ctx() {
    const handlers = new Map<string, (...a: unknown[]) => unknown>();
    const sent: string[] = [];
    return {
      handlers, sent,
      c: { id: "codex", settings: () => ({ approveFromIsland: true, features: {} }), host: {} as never, handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn), send: vi.fn(), broadcast: (ch: string) => sent.push(ch), log: vi.fn() } as never,
    };
  }

  it("đăng ký đúng kênh mới, không dùng lại codex:install/codex:uninstall", () => {
    const x = ctx();
    f.register(x.c);
    expect([...x.handlers.keys()].sort()).toEqual(["codex:hooks-install", "codex:hooks-uninstall", "codex:status", "codex:test", "codex:usage"]);
  });

  it("hooks-install: tham số sai kiểu bị từ chối; chưa có Codex → no-codex; có → cài, phát codex:changed", async () => {
    const x = ctx();
    f.register(x.c);
    const install = x.handlers.get("codex:hooks-install")!;
    expect(await install({}, "yes")).toMatchObject({ ok: false, error: "failed" });
    expect(await install({}, true)).toMatchObject({ ok: false, error: "no-codex" });
    mkdirSync(process.env.CODEX_HOME!, { recursive: true });
    expect(await install({}, true)).toMatchObject({ ok: true, changed: true });
    expect(x.sent).toEqual(["codex:changed"]);
    const st = (await x.handlers.get("codex:status")!({})) as { hooks: { state: string }; hookFile: boolean; dirExists: boolean };
    expect(st).toMatchObject({ hooks: { state: "on" }, hookFile: true, dirExists: true });
    expect(await x.handlers.get("codex:hooks-uninstall")!({})).toMatchObject({ ok: true, changed: true });
  }, 30_000);

  it("usage: chưa có phiên Codex → danh sách rỗng (trạng thái rỗng)", async () => {
    const x = ctx();
    f.register(x.c);
    expect(await x.handlers.get("codex:usage")!({})).toMatchObject({ windows: [] });
  }, 30_000);
});

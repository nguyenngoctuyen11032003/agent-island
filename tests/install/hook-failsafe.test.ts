import { spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { createServer as netServer } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TOMBSTONE_HOOK_JS, isTombstone } from "../../src/core/startup-uninstall";

/**
 * Hook bị bỏ lại khi island không còn (tắt app, đã gỡ cài đặt, mất dữ liệu): agent KHÔNG được bị chặn hay bị làm phiền.
 * Chạy hook.js THẬT bằng Node với AGENT_ISLAND_HOME tạm (không đụng ~/.agent-island): thoát 0 và không in gì ra stdout/stderr.
 */
const ROOT = join(__dirname, "..", "..");
const HOOK = join(ROOT, "hook", "hook.js");
let tmp: string; let closedPort = 0;

function run(script: string, input: string, home: string, extraArgs: string[] = [], env: Record<string, string> = {}) {
  const e: NodeJS.ProcessEnv = { ...process.env, AGENT_ISLAND_HOME: home, ...env };
  for (const k of ["AGENT_ISLAND_INTERNAL", "AGENT_ISLAND_HOST", "AGENT_ISLAND_PORT", "AGENT_ISLAND_ENV_ID", "AGENT_ISLAND_ENV_TOKEN", "ELECTRON_RUN_AS_NODE", "NODE_OPTIONS"]) delete e[k];
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [script, ...extraArgs], { input, env: e, encoding: "utf8", timeout: 30_000, windowsHide: true });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, ms: Date.now() - t0 };
}
function home(name: string, cfg: Record<string, unknown> = {}) {
  const h = join(tmp, name); mkdirSync(h, { recursive: true });
  writeFileSync(join(h, "config.json"), JSON.stringify({ port: closedPort, ...cfg }));
  writeFileSync(join(h, "token"), "t".repeat(48));
  return h;
}

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), "ai-hookfs-"));
  // Cổng chắc chắn không có ai nghe: mở rồi đóng.
  await new Promise<void>((res) => { const s = netServer(); s.listen(0, "127.0.0.1", () => { closedPort = (s.address() as { port: number }).port; s.close(() => res()); }); });
});
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

const EVENT = JSON.stringify({ hook_event_name: "Stop", session_id: "s1", cwd: "C:\\x" });
const PERM = JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "s1", tool_name: "Bash", tool_input: { command: "ls" } });

describe("hook.js khi island không chạy", () => {
  it("sự kiện thường: thoát 0, KHÔNG in gì, đưa vào spool để phát lại sau", () => {
    const h = home("a");
    const r = run(HOOK, EVENT, h);
    expect(r).toMatchObject({ status: 0, stdout: "", stderr: "" });
    expect(readFileSync(join(h, "spool.ndjson"), "utf8")).toContain('"Stop"');
  });
  it("xin quyền (bật duyệt từ island) mà island vắng: thoát 0, không in quyết định → terminal tự hỏi, không treo", () => {
    const h = home("b", { approveFromIsland: true });
    const r = run(HOOK, PERM, h);
    expect(r).toMatchObject({ status: 0, stdout: "", stderr: "" });
    expect(r.ms).toBeLessThan(10_000);
  });
  it("đầu vào rác / rỗng / không phải JSON / status line: luôn thoát 0, im lặng", () => {
    const h = home("c");
    for (const input of ["", "không phải json", "{", "[]", "null", "\u0000\u0001", "x".repeat(200_000)]) {
      expect(run(HOOK, input, h)).toMatchObject({ status: 0, stdout: "", stderr: "" });
    }
    expect(run(HOOK, JSON.stringify({ rate_limits: {} }), h, ["--status"])).toMatchObject({ status: 0, stdout: "", stderr: "" });
  });
  it("thư mục dữ liệu không tồn tại và không ghi được: vẫn thoát 0, im lặng", () => {
    // đường dẫn tuyệt đối dưới một TỆP (không phải thư mục) → mkdir/ghi spool thất bại
    const file = join(tmp, "la-tep"); writeFileSync(file, "x");
    expect(run(HOOK, EVENT, join(file, "con"))).toMatchObject({ status: 0, stdout: "", stderr: "" });
  });
  it("island trả lỗi 500 / thân lạ: không in gì, thoát 0", async () => {
    const srv: Server = createServer((_q, s) => { s.statusCode = 500; s.end("boom"); });
    await new Promise<void>((res) => srv.listen(0, "127.0.0.1", () => res()));
    const port = (srv.address() as { port: number }).port;
    try {
      const h = home("d", { port, approveFromIsland: true });
      // spawnSync chặn vòng lặp sự kiện của test: chạy hook ở tiến trình con bất đồng bộ
      const { spawn } = await import("node:child_process");
      const go = (input: string) => new Promise<{ status: number | null; out: string; err: string }>((res) => {
        const e = { ...process.env, AGENT_ISLAND_HOME: h }; delete e.AGENT_ISLAND_INTERNAL;
        const p = spawn(process.execPath, [HOOK], { env: e, windowsHide: true }); let out = "", err = "";
        p.stdout.on("data", (c) => (out += c)); p.stderr.on("data", (c) => (err += c)); p.on("close", (code) => res({ status: code, out, err })); p.stdin.end(input);
      });
      for (const input of [EVENT, PERM]) expect(await go(input)).toEqual({ status: 0, out: "", err: "" });
    } finally { srv.close(); }
  });
});

describe("bia mộ hook.js (trình gỡ xóa dữ liệu nhưng giữ hook)", () => {
  it("nội dung bia mộ: thoát 0, không in gì, kể cả khi agent đẩy đầu vào lớn", () => {
    const f = join(tmp, "tomb", "hook.js"); mkdirSync(join(tmp, "tomb"), { recursive: true }); writeFileSync(f, TOMBSTONE_HOOK_JS);
    for (const input of ["", EVENT, PERM, "x".repeat(300_000)]) expect(run(f, input, join(tmp, "tomb"))).toMatchObject({ status: 0, stdout: "", stderr: "" });
    expect(isTombstone(readFileSync(f, "utf8"))).toBe(true);
    expect(isTombstone("process.exit(1);")).toBe(false);
    expect(isTombstone(TOMBSTONE_HOOK_JS.replace(/\r\n/g, "\n"))).toBe(true);
    expect(existsSync(join(tmp, "tomb", "spool.ndjson"))).toBe(false);
  });
  it("lý do tồn tại: nếu hook.js biến mất hẳn thì node thoát mã khác 0 và in lỗi ở MỖI sự kiện", () => {
    const r = run(join(tmp, "khong-co", "hook.js"), EVENT, tmp);
    expect(r.status).not.toBe(0);
    expect(r.stderr.length).toBeGreaterThan(0);
  });
});

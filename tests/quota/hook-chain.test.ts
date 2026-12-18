import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeChain } from "../../src/core/statusline-chain";

/** hook.js --status [--chain …] chạy THẬT bằng node, HOME tạm và máy chủ giả ở 127.0.0.1 (không chạm island/dữ liệu thật). */
const HOOK = resolve(__dirname, "../../hook/hook.js");
let home: string;
let server: Server | null = null;
let got: Array<{ url: string; body: { payload: Record<string, unknown> } }> = [];
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "qa-hook-"));
  mkdirSync(join(home, ".agent-island"));
  writeFileSync(join(home, ".agent-island", "token"), "tok-xyz\n");
  got = [];
  server = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => { got.push({ url: req.url ?? "", body: JSON.parse(b) }); res.writeHead(200); res.end("{}"); });
  });
  const port = await new Promise<number>((r) => server!.listen(0, "127.0.0.1", () => r((server!.address() as AddressInfo).port)));
  writeFileSync(join(home, ".agent-island", "config.json"), JSON.stringify({ port }));
});
afterEach(async () => { await new Promise<void>((r) => server!.close(() => r())); rmSync(home, { recursive: true, force: true }); });

function run(args: string[], stdin: string): Promise<{ code: number | null; out: string; err: string; ms: number }> {
  const t0 = Date.now();
  return new Promise((r) => {
    const p = spawn(process.execPath, [HOOK, ...args], { env: { ...process.env, USERPROFILE: home, HOME: home, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "" }, windowsHide: true });
    let out = "", err = "";
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err += c));
    p.on("close", (code) => r({ code, out, err, ms: Date.now() - t0 }));
    p.stdin.end(stdin);
  });
}
const STATUS_JSON = JSON.stringify({ session_id: "s1", rate_limits: { five_hour: { used_percentage: 42, resets_at: 1900000000 } }, context_window: { used_percentage: 7 } });
const node = (js: string) => `"${process.execPath}" -e "${js}"`;

describe("hook.js --status (không nối): hành vi cũ", () => {
  it("gửi /status, không in gì, thoát 0", async () => {
    const r = await run(["--status"], STATUS_JSON);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
    expect(got).toHaveLength(1);
    expect(got[0]!.url).toBe("/status");
    expect((got[0]!.body.payload.rate_limits as { five_hour: { used_percentage: number } }).five_hour.used_percentage).toBe(42);
  });
});

describe("hook.js --status --chain: nối status line của người dùng", () => {
  it("chuyển số hạn mức cho island VÀ in lại đúng đầu ra của lệnh gốc (lệnh gốc nhận cùng đầu vào)", async () => {
    const cmd = node("let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const j=JSON.parse(s);process.stdout.write('TT '+j.session_id+' '+j.rate_limits.five_hour.used_percentage+'% tiếng Việt ✓')})");
    const r = await run(["--status", "--chain", encodeChain(cmd)], STATUS_JSON);
    expect(r.code).toBe(0);
    expect(r.out).toBe("TT s1 42% tiếng Việt ✓");
    expect(got).toHaveLength(1);
    expect(got[0]!.url).toBe("/status");
  });
  it("lệnh gốc không tồn tại/thoát lỗi: vẫn thoát 0, vẫn gửi số liệu, không in rác", async () => {
    const r = await run(["--status", "--chain", encodeChain("lenh-khong-ton-tai-xyz-123")], STATUS_JSON);
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
    expect(got).toHaveLength(1);
  });
  it("lệnh gốc treo: bị cắt sau ~4 giây, vẫn thoát 0", async () => {
    const r = await run(["--status", "--chain", encodeChain(node("setTimeout(()=>{},60000)"))], STATUS_JSON);
    expect(r.code).toBe(0);
    expect(r.ms).toBeLessThan(9000);
    expect(got).toHaveLength(1);
  }, 20000);
  it("phần nối hỏng (không phải base64url) → coi như không nối, không in gì", async () => {
    const r = await run(["--status", "--chain", "!!không-hợp-lệ"], STATUS_JSON);
    expect(r).toMatchObject({ code: 0, out: "" });
  });
  it("đầu vào không phải JSON: lệnh gốc vẫn nhận nguyên văn và vẫn in", async () => {
    const r = await run(["--status", "--chain", encodeChain(node("process.stdin.pipe(process.stdout)"))], "không-phải-json");
    expect(r.code).toBe(0);
    expect(r.out).toBe("không-phải-json");
  });
});

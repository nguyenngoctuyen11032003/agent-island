import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_DEFAULTS, type ProviderProbe } from "../../src/core/agent-mode";
import { PermissionBroker } from "../../src/main/permissions";
import { findBinary } from "../../src/main/providers/binary";
import { spawnAgentProc } from "../../src/main/providers/agent/process";
import { AgentService } from "../../src/main/providers/agent/service";
import { buildMcpConfigFor } from "../../src/main/cu/mcp-config";
import { noCu } from "./helpers";

/** Máy chủ MCP GIẢ thay cho cu-mcp.js: chỉ ghi lại lời gọi, không chạm vào máy. */
const FAKE_MCP = `
const fs = require("fs"); let buf = "";
const say = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
process.stdin.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) on(JSON.parse(l)); } });
process.stdin.on("end", () => process.exit(0));
function on(m) {
  if (m.id === undefined) return;
  if (m.method === "initialize") return say({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } } });
  if (m.method === "tools/list") return say({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "draw_shape", description: "Draw a named shape on the canvas of the user's screen.", inputSchema: { type: "object", properties: { shape: { type: "string" } }, required: ["shape"] } }] } });
  if (m.method === "tools/call") { fs.appendFileSync(__dirname + "/calls.txt", (process.env.AGENT_ISLAND_CU_TOKEN === "bi-mat" ? "" : "THIEU-KHOA ") + m.params.arguments.shape + "\\n"); return setTimeout(() => say({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "drawn" }] } }), 4000); }
  say({ jsonrpc: "2.0", id: m.id, result: {} });
}`;

/**
 * Chạy THẬT Claude Code/Codex đã đăng nhập trên máy qua đúng đường "trợ lý chat → work" (tốn token của gói người dùng).
 * Chỉ chạy khi đặt AGENT_ISLAND_LIVE_WORK=claude|codex. Ví dụ: AGENT_ISLAND_LIVE_WORK=claude npx vitest run tests/agent-mode/chat-work.live.test.ts
 */
const which = process.env.AGENT_ISLAND_LIVE_WORK as "claude" | "codex" | undefined;

describe.skipIf(!which)("việc giao từ chat — chạy thật", () => {
  it("tạo tệp trong thư mục làm việc, kiểm chứng, báo cáo về đúng cuộc trò chuyện", async () => {
    const provider = which!;
    const cwd = mkdtempSync(join(tmpdir(), "ai-chat-work-"));
    const results: Array<{ convId: string; ok: boolean; text: string }> = [];
    let finished!: () => void;
    const end = new Promise<void>((r) => { finished = r; });
    const svc = new AgentService({
      settings: () => ({ ...AGENT_DEFAULTS, enabled: false, effort: "low" }),
      lang: () => "vi", now: Date.now,
      setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
      binary: (p) => findBinary(p, ""),
      probes: async () => ({ [provider]: { installed: true, loggedIn: true } as ProviderProbe }),
      spawn: (o) => spawnAgentProc(o),
      broker: new PermissionBroker({}),
      cu: noCu(), thumb: () => null, emit: () => undefined, existsDir: (p) => existsSync(p), log: (m) => console.log(m),
      chatResult: (r) => { results.push(r); finished(); },
    });
    try {
      const r = await svc.start({ task: "Tạo tệp loi-chao.txt trong thư mục hiện tại với đúng một dòng: xin chao tu agent island. Đọc lại tệp để kiểm chứng.", cwd, chat: true, level: "full", provider, convId: "live-1" });
      expect(r.ok).toBe(true);
      await Promise.race([end, new Promise((_, rej) => setTimeout(() => rej(new Error("quá giờ")), 240_000))]);
      console.log("Báo cáo:", results[0]?.text);
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ convId: "live-1", ok: true });
      expect(readFileSync(join(cwd, "loi-chao.txt"), "utf8").trim().toLowerCase().replace(/\.$/, "")).toBe("xin chao tu agent island");
    } finally {
      svc.stop("user");
      try { rmSync(cwd, { recursive: true, force: true }); } catch { /* tiến trình còn giữ tệp */ }
    }
  }, 300_000);

  it("chen lệnh giữa chừng rồi nối tiếp: cả hai yêu cầu đều được làm trong MỘT phiên, tin sau còn nhớ", async () => {
    const provider = which!;
    const cwd = mkdtempSync(join(tmpdir(), "ai-chat-steer-"));
    const results: Array<{ ok: boolean; text: string }> = [];
    const pids: number[] = [];
    const logs: string[] = [];
    let steered = false;
    const svc: AgentService = new AgentService({
      settings: () => ({ ...AGENT_DEFAULTS, enabled: false }),
      lang: () => "vi", now: Date.now,
      setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
      binary: (p) => findBinary(p, ""),
      probes: async () => ({ [provider]: { installed: true, loggedIn: true } as ProviderProbe }),
      spawn: (o) => { const p = spawnAgentProc(o); if (p.pid) pids.push(p.pid); return p; },
      broker: new PermissionBroker({}),
      cu: noCu(), thumb: () => null, existsDir: (p) => existsSync(p), log: (m) => logs.push(m),
      emit: (v) => { if (!steered && v.items.some((i) => i.k === "tool")) { steered = true; expect(svc.steer("Thêm nữa: tạo cả tệp ga.txt chứa đúng chữ GA.", "live-2").ok).toBe(true); } },
      chatResult: (r) => { results.push(r); },
    });
    const until = async (n: number) => { const t = Date.now(); while (results.length < n) { if (Date.now() - t > 200_000) throw new Error("quá giờ: " + logs.join(" | ")); await new Promise((r) => setTimeout(r, 200)); } };
    const go = { cwd, chat: true, level: "full", provider, convId: "live-2" } as const;
    try {
      expect((await svc.start({ ...go, task: "Chạy lệnh PowerShell Start-Sleep -Seconds 6, sau đó tạo tệp meo.txt trong thư mục hiện tại chứa đúng chữ MEO." })).ok).toBe(true);
      await until(1);
      expect(steered).toBe(true);
      expect(existsSync(join(cwd, "meo.txt")) && existsSync(join(cwd, "ga.txt"))).toBe(true);
      expect(svc.activeTask()?.state).toBe("followup");
      expect((await svc.start({ ...go, task: "Không dùng công cụ: bạn vừa tạo những tệp nào? Chỉ ghi tên tệp." })).ok).toBe(true);
      await until(2);
      expect(results[1]!.text).toMatch(/meo\.txt[\s\S]*ga\.txt|ga\.txt[\s\S]*meo\.txt/);
      expect(pids).toHaveLength(1);
      if (process.env.AGENT_ISLAND_LIVE_OUT) writeFileSync(process.env.AGENT_ISLAND_LIVE_OUT, JSON.stringify({ results, pids, logs, usage: svc.view()?.usage }, null, 1));
    } finally {
      svc.stop("user");
      await new Promise((r) => setTimeout(r, 3000));
      try { rmSync(cwd, { recursive: true, force: true }); } catch { /* tiến trình còn giữ tệp */ }
    }
    for (const pid of pids) expect(() => process.kill(pid, 0), "tiến trình còn sót").toThrow();
  }, 420_000);

  it("thao tác máy (máy chủ MCP giả): gọi được công cụ không hỏi thừa, chen thêm hình giữa chừng", async () => {
    const provider = which!;
    const cwd = mkdtempSync(join(tmpdir(), "ai-chat-cu-"));
    writeFileSync(join(cwd, "fake-mcp.js"), FAKE_MCP);
    const mcp = buildMcpConfigFor({ script: join(cwd, "fake-mcp.js"), port: 1, token: "bi-mat" });
    const results: Array<{ ok: boolean; text: string }> = [];
    const spawned: string[][] = [];
    let steered = false;
    const svc: AgentService = new AgentService({
      settings: () => ({ ...AGENT_DEFAULTS, enabled: false }), lang: () => "vi", now: Date.now,
      setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
      binary: (p) => findBinary(p, ""), probes: async () => ({ [provider]: { installed: true, loggedIn: true } as ProviderProbe }),
      spawn: (o) => { spawned.push([...o.args]); return spawnAgentProc(o); }, broker: new PermissionBroker({}),
      cu: noCu({ available: () => true, active: () => true, mcp: () => mcp }), thumb: () => null, existsDir: (p) => existsSync(p), log: (m) => console.log(m),
      emit: (v) => { if (!steered && v.items.some((i) => i.k === "tool" && /draw_shape/.test(i.tool + i.summary))) { steered = true; svc.steer("vẽ thêm con gà", "live-3"); } },
      chatResult: (r) => { results.push(r); },
    });
    try {
      expect((await svc.start({ task: "Dùng công cụ draw_shape vẽ con mèo.", cwd, computer: true, cu: true, provider, convId: "live-3" })).ok).toBe(true);
      const t = Date.now();
      while (!results.length && Date.now() - t < 200_000) await new Promise((r) => setTimeout(r, 200));
      const calls = existsSync(join(cwd, "calls.txt")) ? readFileSync(join(cwd, "calls.txt"), "utf8") : "";
      if (process.env.AGENT_ISLAND_LIVE_OUT) writeFileSync(`${process.env.AGENT_ISLAND_LIVE_OUT}.cu`, JSON.stringify({ results, calls, steered, items: svc.view()?.items.map((i) => (i.k === "tool" ? `${i.tool}|${i.status}` : i.k)) }, null, 1));
      expect(steered).toBe(true);
      expect(calls).not.toContain("THIEU-KHOA");
      expect(calls).toMatch(/mèo|cat|meo/i);
      expect(calls).toMatch(/gà|chicken|hen|rooster|ga\b/i);
      expect(results[0]!.ok).toBe(true);
      expect(svc.view()!.items.some((i) => i.k === "perm" && i.state !== "auto")).toBe(false);
      expect(spawned).toHaveLength(1);
      expect(spawned[0]!.join(" ")).not.toContain("bi-mat");
    } finally {
      svc.stop("user");
      await new Promise((r) => setTimeout(r, 3000));
      try { rmSync(cwd, { recursive: true, force: true }); } catch { /* tiến trình còn giữ tệp */ }
    }
  }, 260_000);
});

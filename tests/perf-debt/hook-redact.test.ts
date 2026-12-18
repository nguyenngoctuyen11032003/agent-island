// Việc 6: máy chủ hook che bí mật trong cwd / transcript_path / agent_id (nợ ghi ở NOTES/qa-fuzz.md).
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { adapterFor } from "../../src/adapters/registry";
import { redactHookIdentity, redactIdText, redactPathText } from "../../src/core/hook-redact";
import { reduce } from "../../src/core/reducer";
import { startServer, type ServerHandlers } from "../../src/main/server";

// Bí mật GIẢ sinh lúc chạy (không phải khóa thật); đủ dài/đúng dạng để `redact` nhận ra.
const GH = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const SK = "sk-" + "proj1234567890abcdefABCDEF";
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstuvwxyz";

describe("che đường dẫn/định danh của phong bì hook", () => {
  it("đường dẫn bình thường giữ NGUYÊN (không dương tính giả)", () => {
    const ok = [
      "C:\\Users\\Tuyen\\Projects\\agent-island", "D:\\Code\\ICS\\ICS\\Agent_Island\\Agent_Island\\.claude\\worktrees\\perf-debt", "C:\\work\\web-app", "\\\\wsl$\\Ubuntu\\home\\tuyen\\dự-án\\ứng-dụng",
      "/home/tuyen/projects/agent-island", "/mnt/d/Code/ICS/ICS/Agent_Island", "/Users/me/Library/Application Support/Code/User/workspaceStorage",
      "C:\\Users\\u\\.claude\\projects\\C--work-web-app\\8f3a2c1e-5b7d-4e9a-9c1f-0a2b3c4d5e6f.jsonl", "/home/u/.codex/sessions/2026/12/18/rollout-2026-12-18T10-11-12-019b1234-abcd-7000-8000-0123456789ab.jsonl",
      "C:\\proj\\node_modules\\.pnpm\\react@19.0.0_abcdef0123456789\\node_modules\\react", "C:\\Users\\u\\AppData\\Local\\Temp\\ai-e2e-soak-a42M0h",
      // đoạn rất dài, chỉ chữ+số+dấu `/` (mẫu base64 trần sẽ nuốt nếu áp lên cả đường dẫn)
      "/home/user/Projects2/AgentIsland9/NodeModules7/PackageAlpha3/SourceDirectory4/ComponentsLibrary5/UtilitiesHelpers6/FinalFolder1",
      "C:\\Users\\Tuyen\\OneDrive - Công ty\\Tài liệu\\Dự án 2026", "E:\\", "/", "", "relative\\path\\x",
      "C:\\build\\3f2a9c4e8b1d7a6c5e0f9d8c7b6a5f4e3d2c1b0a", // băm git dài (40 hex) làm tên thư mục
    ];
    for (const p of ok) expect(redactPathText(p), p).toBe(p);
  });

  it("che bí mật nằm trong đoạn đường dẫn, giữ phần còn lại và dấu phân tách", () => {
    const a = redactPathText(`C:\\work\\token=${GH}\\src`);
    expect(a).not.toContain(GH);
    expect(a.startsWith("C:\\work\\") && a.endsWith("\\src")).toBe(true);
    const b = redactPathText(`/home/u/${SK}/repo`);
    expect(b).not.toContain(SK);
    expect(b.startsWith("/home/u/") && b.endsWith("/repo")).toBe(true);
    expect(redactPathText(`D:\\x\\password=hunter2secret\\y`)).not.toContain("hunter2secret");
    expect(redactPathText(`/srv/${JWT}/a`)).not.toContain(JWT);
  });

  it("bỏ ký tự điều khiển (chống chèn dòng nhật ký) và cắt độ dài", () => {
    expect(redactPathText("C:\\a\r\n[ERROR] giả mạo\\b")).toBe("C:\\a[ERROR] giả mạo\\b");
    expect(redactPathText("x".repeat(5000)).length).toBe(1024);
    expect(redactIdText("ag\u0000ent\n1")).toBe("agent1");
    expect(redactIdText("a".repeat(999)).length).toBe(200);
  });

  it("agent_id: che bí mật, giữ id thường (uuid, tên ngắn)", () => {
    for (const id of ["agent-1", "a1b2c3d4", "8f3a2c1e-5b7d-4e9a-9c1f-0a2b3c4d5e6f", "sub_0123456789abcdef"]) expect(redactIdText(id), id).toBe(id);
    expect(redactIdText(JWT)).not.toContain(JWT);
    expect(redactIdText(`id ${GH}`)).not.toContain(GH);
  });

  it("redactHookIdentity: chỉ đụng đúng trường, đếm số trường đổi, hỗ trợ camelCase và workspace_roots", () => {
    const p: Record<string, unknown> = { cwd: `C:\\w\\${SK}`, transcript_path: "C:\\t\\ok.jsonl", transcriptPath: `/x/${GH}`, agent_id: JWT, agentId: "ok", workspace_roots: ["C:\\ok", `/y/${GH}`, 5], prompt: `giữ nguyên ${GH}`, n: 3 };
    expect(redactHookIdentity(p)).toBe(4); // cwd, transcriptPath, agent_id, workspace_roots
    expect(JSON.stringify([p.cwd, p.transcript_path, p.transcriptPath, p.agent_id, p.agentId, p.workspace_roots])).not.toMatch(/ghp_|sk-proj|eyJ/);
    expect(p.transcript_path).toBe("C:\\t\\ok.jsonl");
    expect(p.agentId).toBe("ok");
    expect((p.workspace_roots as unknown[])[0]).toBe("C:\\ok");
    expect((p.workspace_roots as unknown[])[2]).toBe(5);
    expect(p.prompt).toBe(`giữ nguyên ${GH}`); // trường văn bản khác do adapter/`shorten` lo
    expect(redactHookIdentity(undefined)).toBe(0);
    expect(redactHookIdentity({ cwd: 5, agent_id: null })).toBe(0);
  });

  it("thời gian tuyến tính với đường dẫn/định danh thù địch dài", () => {
    const t = performance.now();
    redactPathText(("KEY".repeat(300) + "\\").repeat(40));
    redactIdText("KEY".repeat(5000));
    redactPathText("a\\".repeat(3000));
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

// ---- qua máy chủ HTTP thật ----------------------------------------------------------------------------------------------
const TOKEN = "TOK" + "z".repeat(40);
const open: Server[] = [];
afterEach(async () => { for (const s of open.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); } });

function post(port: number, path: string, body: unknown): Promise<number> {
  return new Promise((resolve) => {
    const b = Buffer.from(JSON.stringify(body));
    const r = request({ host: "127.0.0.1", port, path, method: "POST", agent: false, headers: { host: `127.0.0.1:${port}`, "content-length": String(b.length), "x-agent-island-token": TOKEN } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
    r.on("error", () => resolve(-1));
    r.end(b);
  });
}

describe("máy chủ hook che trước khi giao cho ứng dụng", () => {
  it("/event: cwd, transcript_path, agent_id đã che ở cả phong bì lẫn AgentEvent chuẩn hóa; trường thường giữ nguyên", async () => {
    const seen: Array<{ env: Record<string, unknown>; ev: unknown }> = [];
    const h: ServerHandlers = {
      onEvent: (env) => { const a = adapterFor(env.agent ?? "claude"); seen.push({ env: env as never, ev: a?.normalize(env as never, { storePrompt: true }) ?? null }); },
      onPermission: (_e, res) => { res.writeHead(200); res.end("{}"); },
      onStatus: () => {},
    };
    const s = await startServer(0, TOKEN, h, { rateMax: 1e9 });
    open.push(s);
    const port = (s.address() as AddressInfo).port;
    const code = await post(port, "/event", {
      v: 1, agent: "claude", ts: Date.now(), claudePid: 1, ppid: 1, env: {},
      payload: { hook_event_name: "SubagentStart", session_id: "s1", cwd: `C:\\work\\${SK}\\app`, transcript_path: `C:\\t\\${GH}.jsonl`, agent_id: JWT, agent_type: "explore" },
    });
    expect(code).toBe(200);
    expect(seen).toHaveLength(1);
    const dump = JSON.stringify(seen[0]);
    expect(dump).not.toContain(SK);
    expect(dump).not.toContain(GH);
    expect(dump).not.toContain(JWT);
    const p = seen[0]!.env.payload as Record<string, unknown>;
    expect(String(p.cwd).startsWith("C:\\work\\") && String(p.cwd).endsWith("\\app")).toBe(true);
    expect(p.session_id).toBe("s1");
    expect(p.agent_type).toBe("explore");
  });

  it("/permission: cwd che trước khi vào hàng đợi quyền; đường dẫn sạch không đổi", async () => {
    const got: Array<Record<string, unknown>> = [];
    const h: ServerHandlers = {
      onEvent: () => {},
      onPermission: (e, res) => { got.push(e.payload as Record<string, unknown>); res.writeHead(200); res.end("{}"); },
      onStatus: () => {},
    };
    const s = await startServer(0, TOKEN, h, { rateMax: 1e9 });
    open.push(s);
    const port = (s.address() as AddressInfo).port;
    await post(port, "/permission", { v: 1, agent: "claude", ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "ls" }, cwd: `D:\\r\\api_key=${SK}` } });
    await post(port, "/permission", { v: 1, agent: "claude", ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "ls" }, cwd: "D:\\repo\\infra" } });
    expect(got).toHaveLength(2);
    expect(JSON.stringify(got[0])).not.toContain(SK);
    expect(got[1]!.cwd).toBe("D:\\repo\\infra");
  });

  it("phiên dựng từ phong bì đã che không còn bí mật trong cwd/transcriptPath/agentId (reducer)", () => {
    const env = { v: 1, agent: "claude", ts: 5, payload: { hook_event_name: "SubagentStart", session_id: "s2", cwd: "C:\\x", transcript_path: "C:\\x\\t.jsonl", agent_id: "ag", agent_type: "x" } };
    redactHookIdentity(env.payload as never);
    const ev = adapterFor("claude")!.normalize(env as never, { storePrompt: true });
    const s = reduce(undefined, ev!);
    expect(JSON.stringify(s)).not.toMatch(/ghp_|sk-proj/);
    expect(s.cwd).toBe("C:\\x");
  });
});

import { describe, expect, it } from "vitest";
import { classifyToolDanger } from "../../src/core/danger";
import { codexIsolation, codexServerArgs, codexShell, CodexServerSession, codexThreadParams, posixWords, threadUnsafeReasons, type CodexServerCfg } from "../../src/core/agent-mode-codex";
import { ClaudeAgentParser, type AgentWire } from "../../src/core/agent-mode-parse";
import type { AgentProcOpts } from "../../src/main/providers/agent/process";
import { FakeCodexServer, FakeProc, L } from "./helpers";

const CFG: CodexServerCfg = { level: "full", cwd: "C:\\work\\proj", system: "lời nhắc", userConfig: true, userMcp: false };
const PS = '"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command ';

/** Phiên thật nối với app-server giả; `ev` gom mọi sự kiện. */
function session(cfg: Partial<CodexServerCfg> = {}, o: ConstructorParameters<typeof FakeCodexServer>[1] = {}) {
  const ev: AgentWire[] = [];
  const p = new FakeProc({ onLine: (l: string) => { ev.push(...s.feed(l)); } } as unknown as AgentProcOpts);
  const s = new CodexServerSession({ ...CFG, ...cfg }, (x) => p.writeLine(x));
  return { s, p, ev, srv: new FakeCodexServer(p, o), ends: () => ev.filter((e) => e.w === "turn_end") };
}
const ask = (p: FakeProc, method: string, params: Record<string, unknown>, id: unknown = 0) => p.out({ id, method, params: { threadId: "t1", turnId: "turn1", itemId: "i1", ...params } });

describe("bóc lớp shell của Codex (bộ phân loại nguy hiểm phải thấy lệnh thật)", () => {
  it("tách từ kiểu POSIX; không chắc thì null", () => {
    expect(posixWords(`a 'b c' "d \\"e\\"" f\\ g`)).toEqual(["a", "b c", 'd "e"', "f g"]);
    for (const bad of ["a 'b", 'a "b', "a; b", "a | b", "a $(b)", "a > b", "a\\"]) expect(posixWords(bad), bad).toBeNull();
  });
  it("lệnh nguy hiểm bọc trong powershell -Command vẫn bị nhận ra", () => {
    const c = codexShell(`${PS}'Remove-Item -Recurse -Force C:\\Users\\me\\Documents'`);
    expect(c).toEqual({ tool: "PowerShell", command: "Remove-Item -Recurse -Force C:\\Users\\me\\Documents" });
    expect(classifyToolDanger(c.tool, { command: c.command }, CFG.cwd).dangerous).toBe(true);
    expect(classifyToolDanger("PowerShell", { command: "npm test" }, CFG.cwd).dangerous).toBe(false);
  });
  it("bash -lc bóc được; cờ lạ, lệnh mã hóa, chuỗi mập mờ ⇒ 'shell' (bộ duyệt luôn hỏi)", () => {
    expect(codexShell("bash -lc 'ls -la'")).toEqual({ tool: "Bash", command: "ls -la" });
    for (const raw of [`${PS.replace("-Command", "-EncodedCommand")}abcd`, `${PS}'a' ; del x`, "cmd /c del x", "ls"]) expect(codexShell(raw).tool, raw).toBe("shell");
  });
});

describe("cấu hình app-server: không đường điều khiển máy nào ngoài người gác của app", () => {
  it("đối số tắt computer_use/browser; không token, không cờ nới quyền", () => {
    const a = codexServerArgs({ cu: null, userMcp: false }).join(" ");
    for (const f of ["computer_use", "browser_use", "in_app_browser", "apps"]) expect(a).toContain(`--disable ${f}`);
    expect(a).not.toMatch(/danger|bypass|yolo|token/i);
  });
  it("tắt MCP điều khiển máy kể cả khi người dùng cho nạp MCP riêng; giữ plugin tài liệu", () => {
    const config = { mcp_servers: { cua_repl: {}, node_repl: {}, github: {}, "agent-island-cu": {} }, plugins: { "computer-use@x": { enabled: true }, "documents@x": { enabled: true }, "tat@x": { enabled: false } } };
    expect(codexIsolation(config, { userConfig: true, userMcp: true })).toEqual({ "mcp_servers.cua_repl.enabled": false, "mcp_servers.node_repl.enabled": false, plugins: { "computer-use@x": { enabled: false }, "documents@x": { enabled: true }, "tat@x": { enabled: false } } });
    expect(codexIsolation(config, { userConfig: true, userMcp: false })).toHaveProperty(["mcp_servers.github.enabled"], false);
  });
  it("chỉ read-only / workspace-write + luôn hỏi người dùng; tham số khác bị chặn", () => {
    for (const level of ["ask", "edits", "full"] as const) expect(threadUnsafeReasons(codexThreadParams({ ...CFG, level }, {}))).toEqual([]);
    expect(threadUnsafeReasons({ sandbox: "danger-full-access", approvalPolicy: "never", approvalsReviewer: "auto_review" })).toHaveLength(3);
  });
});

describe("phiên app-server", () => {
  it("giao việc → chen giữa lượt đúng lượt đang chạy → một kết quả; tin sau đó cùng thread", () => {
    const { s, srv, ends } = session();
    s.begin("vẽ con mèo"); srv.pump();
    expect(s.ready).toBe(true);
    expect(s.steer("vẽ thêm con gà")).toBe(true); srv.pump();
    expect(srv.calls("turn/steer")[0]!.params).toMatchObject({ threadId: "t1", expectedTurnId: "turn1", input: [{ type: "text", text: "vẽ thêm con gà" }] });
    srv.tokens(100); srv.say("đã vẽ mèo và gà"); srv.end();
    expect(ends()).toEqual([{ w: "turn_end", ok: true, text: "đã vẽ mèo và gà", tokens: 100 }]);
    expect(s.followUp("tô màu")).toBe(true); srv.pump(); srv.tokens(130); srv.say("đã tô"); srv.end();
    expect(srv.calls("thread/start")).toHaveLength(1);
    expect(ends()[1]).toEqual({ w: "turn_end", ok: true, text: "đã tô", tokens: 30 });
  });
  it("chen khi thread chưa mở ⇒ giữ lại, gửi ngay khi lượt bắt đầu", () => {
    const { s, srv } = session();
    s.begin("a"); s.steer("b"); srv.pump();
    expect(srv.calls("turn/steer").map((x) => x.params!.expectedTurnId)).toEqual(["turn1"]);
  });
  it("chen sát lúc xong (máy chủ báo không còn lượt) ⇒ chưa phải kết quả cuối, tự thành lượt nối tiếp", () => {
    const { s, srv, ends } = session({}, { steerFails: true });
    s.begin("a"); srv.pump();
    s.steer("b"); srv.say("xong a"); srv.end();
    expect(ends()[0]).toMatchObject({ ok: true, more: true, text: "xong a" });
    srv.pump();
    expect(srv.calls("turn/start").map((x) => (x.params!.input as Array<{ text: string }>)[0]!.text)).toEqual(["a", "b"]);
    srv.say("xong b"); srv.end();
    expect(ends()[1]).toEqual({ w: "turn_end", ok: true, text: "xong b" });
  });
  it("duyệt lệnh: id 0 vẫn trả lời đúng, nội dung đã bóc; từ chối ⇒ decline; hủy khi máy chủ tự giải quyết", () => {
    const { s, p, srv, ev } = session();
    s.begin("a"); srv.pump();
    ask(p, "item/commandExecution/requestApproval", { command: `${PS}'npm test'`, cwd: "C:/work/proj/" });
    expect(ev.at(-1)).toMatchObject({ w: "perm", requestId: "0", tool: "PowerShell", input: { command: "npm test" } });
    expect(s.answer("0", true)).toBe(true);
    expect(p.written.at(-1)).toEqual({ id: 0, result: { decision: "accept" } });
    expect(s.answer("0", true)).toBe(false);
    ask(p, "item/commandExecution/requestApproval", { command: "x" }, 1); s.answer("1", false);
    expect(p.written.at(-1)).toEqual({ id: 1, result: { decision: "decline" } });
    ask(p, "item/commandExecution/requestApproval", { command: "x" }, 2);
    p.out({ method: "serverRequest/resolved", params: { threadId: "t1", requestId: 2 } });
    expect(ev.at(-1)).toEqual({ w: "perm_cancel", requestId: "2" });
  });
  it("mở mạng, gõ vào tiến trình, chạy ở thư mục khác, sửa nhiều tệp ⇒ công cụ bộ duyệt không bao giờ tự cho phép", () => {
    const { s, p, srv, ev } = session();
    s.begin("a"); srv.pump();
    const tool = (m: string, x: Record<string, unknown>, id: number) => { ask(p, m, x, id); return (ev.at(-1) as { tool: string }).tool; };
    const cmd = "item/commandExecution/requestApproval";
    expect(tool(cmd, { command: "curl x", networkApprovalContext: { host: "a.b" } }, 1)).toBe("codex-network");
    expect(tool(cmd, { kind: "writeStdin", command: "y" }, 2)).toBe("codex-stdin");
    expect(tool(cmd, { command: `${PS}'npm test'`, cwd: "C:\\khac" }, 3)).toBe("shell");
    srv.item({ type: "fileChange", id: "f1", changes: [{ path: "a" }, { path: "b" }] }, false);
    expect(tool("item/fileChange/requestApproval", { itemId: "f1" }, 4)).toBe("apply_patch");
    srv.item({ type: "fileChange", id: "f2", changes: [{ path: "C:\\work\\proj\\a.txt" }] }, false);
    expect(tool("item/fileChange/requestApproval", { itemId: "f2" }, 5)).toBe("Edit");
  });
  it("xin nới quyền cho cả lượt ⇒ không cấp; yêu cầu lạ ⇒ lỗi, không treo", () => {
    const { s, p, srv } = session();
    s.begin("a"); srv.pump();
    ask(p, "item/permissions/requestApproval", { permissions: { network: true } }, 7);
    expect(p.written.at(-1)).toEqual({ id: 7, result: { permissions: {}, scope: "turn" } });
    ask(p, "gì đó mới", {}, 8);
    expect(p.written.at(-1)).toMatchObject({ id: 8, error: { code: -32601 } });
  });
  it("ngắt lượt; lỗi lượt mang nội dung lỗi; hỏng trước khi mở thread ⇒ server_failed", () => {
    const a = session();
    a.s.begin("a"); a.srv.pump(); a.s.interrupt();
    expect(a.srv.calls("turn/interrupt")[0]!.params).toEqual({ threadId: "t1", turnId: "turn1" });
    a.srv.end("failed", { message: "hết lượt", codexErrorInfo: "usageLimitExceeded" });
    expect(a.ends()[0]).toMatchObject({ ok: false, text: "hết lượt", errorTag: "rate_limit" });
    for (const failAt of ["initialize", "config/read", "thread/start"]) {
      const b = session({}, { failAt }); b.s.begin("a"); b.srv.pump();
      expect(b.ev, failAt).toEqual([{ w: "server_failed", text: "hỏng" }]);
      expect(b.s.ready).toBe(false);
    }
  });
  it("ảnh của công cụ MCP (điều khiển máy) qua Codex được đọc", () => {
    const { s, srv, ev } = session();
    s.begin("a"); srv.pump();
    srv.item({ type: "mcpToolCall", id: "k", server: "agent-island-cu", tool: "screenshot", arguments: {}, status: "completed", result: { content: [{ type: "text", text: "ok" }, { type: "image", data: "QUJD", mimeType: "image/jpeg" }] } });
    expect(ev.at(-2)).toMatchObject({ w: "tool", tool: "mcp__agent-island-cu__screenshot" });
    expect(ev.at(-1)).toMatchObject({ w: "tool_result", error: false, images: [{ mime: "image/jpeg", data: "QUJD" }] });
  });
});

describe("Claude: biết yêu cầu chen thêm đã vào việc hay còn chờ", () => {
  const feed = (p: ClaudeAgentParser, o: unknown) => p.feed(JSON.stringify(o));
  it("chưa nhận tin chen mà đã có result ⇒ more; nhận rồi ⇒ kết quả cuối", () => {
    const p = new ClaudeAgentParser();
    p.sent(); feed(p, L.replay("a")); p.sent();
    expect(feed(p, L.end("một")).at(-1)).toMatchObject({ w: "turn_end", more: true });
    feed(p, L.replay("b"));
    expect(feed(p, L.end("hai")).at(-1)).not.toHaveProperty("more");
  });
  it("CLI cũ không phát lại tin ⇒ không treo chờ", () => {
    const p = new ClaudeAgentParser();
    p.sent(); p.sent();
    expect(feed(p, L.end("x")).at(-1)).not.toHaveProperty("more");
  });
});

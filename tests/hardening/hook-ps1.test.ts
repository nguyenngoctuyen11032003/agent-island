import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from "node:http";
import { createServer as netServer, type AddressInfo, type Socket } from "node:net";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { claudeHookCommand } from "../../src/cli/hooks-config";
import { codexHookCommand } from "../../src/cli/codex-hooks-config";

/**
 * Chạy THẬT hook/hook.ps1 bằng Windows PowerShell 5.1 (đường dùng khi máy không có Node.js) với một server HTTP giả, thư mục dữ liệu tạm.
 * Hành vi quan sát được phải giống hook/hook.js (và hook/codex-hook.js với --source codex). Chỉ chạy trên Windows.
 */
const ROOT = resolve(__dirname, "../..");
const PS1 = join(ROOT, "hook", "hook.ps1");
const HOOK_JS = join(ROOT, "hook", "hook.js");
const CODEX_JS = join(ROOT, "hook", "codex-hook.js");
const WIN = process.platform === "win32";
const GIT_BASH = ["C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files (x86)\\Git\\bin\\bash.exe"].find((p) => existsSync(p));

let tmp: string;
let home: string;
let server: Server | null = null;
const sockets = new Set<Socket>();

interface Got { url: string; headers: IncomingHttpHeaders; body: string }
let got: Got[] = [];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "ai-ps1-"));
  home = join(tmp, "Nguyễn Văn A", ".agent-island");
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "token"), "tok-ps\n");
  got = [];
});
afterEach(async () => {
  for (const s of sockets) s.destroy();
  sockets.clear();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
  rmSync(tmp, { recursive: true, force: true });
});

function listen(reply: (g: Got, res: ServerResponse) => void = (_g, res) => res.end("{}")): Promise<number> {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const g = { url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") };
      got.push(g);
      reply(g, res);
    });
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  return new Promise((r) => server!.listen(0, "127.0.0.1", () => r((server!.address() as AddressInfo).port)));
}
const closedPort = () => new Promise<number>((res) => { const s = netServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as AddressInfo).port; s.close(() => res(p)); }); });
const cfg = (port: number, more: Record<string, unknown> = {}) => writeFileSync(join(home, "config.json"), "\uFEFF" + JSON.stringify({ port, ...more }));

/** Môi trường sạch: bỏ mọi biến mà tiến trình chạy test (có thể là Claude Code/VS Code) đang mang theo. */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(AGENT_ISLAND_|CLAUDE|VSCODE_|TERM_PROGRAM$|WT_SESSION$)/i.test(k)) e[k] = v;
  return { ...e, AGENT_ISLAND_HOME: home, ...extra };
}

interface Run { code: number | null; out: string; err: string; ms: number }
function exec(file: string, args: string[], input: string | null, env: Record<string, string> = {}, opts: Record<string, unknown> = {}): Promise<Run> {
  return new Promise((done) => {
    const t = Date.now();
    const p = spawn(file, args, { env: cleanEnv(env), windowsHide: true, ...opts });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    p.stdout.on("data", (c: Buffer) => out.push(c));
    p.stderr.on("data", (c: Buffer) => err.push(c));
    p.on("close", (code) => done({ code, out: Buffer.concat(out).toString("utf8"), err: Buffer.concat(err).toString("utf8"), ms: Date.now() - t }));
    p.stdin.on("error", () => {});
    if (input !== null) p.stdin.end(input);
  });
}
const PSARGS = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"];
const ps = (args: string[], input: string | null, env: Record<string, string> = {}) => exec("powershell.exe", [...PSARGS, "-File", PS1, ...args], input, env);
const node = (script: string, args: string[], input: string, env: Record<string, string> = {}) => exec(process.execPath, [script, ...args], input, env);

const SILENT = { code: 0, out: "", err: "" };
const PROMPT = "Sửa lỗi đăng nhập — “thử” tiếng Việt: Đặng Thị Ngọc ạ ✓ 🎉";
const event = (over: Record<string, unknown> = {}) => ({ hook_event_name: "UserPromptSubmit", session_id: "s-ps", cwd: "D:\\Dự án\\thử", prompt: PROMPT, extra: { n: 1.5, list: [], nothing: null, "A": 1, "a": 2 }, ...over });
const perm = { hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "npm test" } };
const decision = (behavior: string, more: Record<string, unknown> = {}) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior, ...more } } });
const spoolLines = () => (existsSync(join(home, "spool.ndjson")) ? readFileSync(join(home, "spool.ndjson"), "utf8").split("\n").filter(Boolean) : []);

const CLAUDE_ENV = { CLAUDE_PID: "4321", CLAUDE_CODE_ENTRYPOINT: "claude-vscode", TERM_PROGRAM: "vscode", WT_SESSION: "abc", VSCODE_PID: "1", CLAUDE_CODE_SESSION_ATTENDED: "1" };

describe.skipIf(!WIN)("hook.ps1 (Windows PowerShell 5.1)", { timeout: 120_000 }, () => {
  it("tệp có BOM UTF-8 (PowerShell 5.1 đọc tệp không BOM theo bảng mã ANSI) và phần lệnh chỉ dùng ASCII", () => {
    const buf = readFileSync(PS1);
    expect([...buf.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const code = buf.toString("utf8").slice(1).split(/\r?\n/).filter((l) => !l.trim().startsWith("#"));
    expect(code.filter((l) => /[^\x00-\x7f]/.test(l))).toEqual([]);
    expect(buf.toString("utf8")).not.toMatch(/Import-Module|Get-CimInstance|Get-WmiObject|Add-Type/);
  });

  it("sự kiện → POST /event kèm token; phong bì giống hệt hook.js (tiếng Việt đi về nguyên vẹn)", async () => {
    cfg(await listen());
    const input = JSON.stringify(event(), null, 2);
    expect(await ps([], input, CLAUDE_ENV)).toMatchObject(SILENT);
    expect(await node(HOOK_JS, [], input, CLAUDE_ENV)).toMatchObject(SILENT);
    expect(got).toHaveLength(2);
    const [a, b] = got.map((g) => JSON.parse(g.body));
    expect(got[0]).toMatchObject({ url: "/event", headers: { "x-agent-island-token": "tok-ps", "content-type": "application/json" } });
    expect(a.payload).toEqual(event());
    expect(Math.abs(a.ts - Date.now())).toBeLessThan(60_000);
    expect({ ...a, ts: 0, ppid: 0 }).toEqual({ ...b, ts: 0, ppid: 0 });
    expect(a).toMatchObject({ v: 1, agent: "claude", claudePid: 4321, env: { entrypoint: "claude-vscode", termProgram: "vscode", wtSession: true, vscode: true, attended: true } });
    expect(spoolLines()).toEqual([]);
  });

  it("không có biến môi trường nào → không bịa trường; --source lạ về \"claude\"; attended=0 → false", async () => {
    cfg(await listen());
    expect(await ps(["--source", "../x"], JSON.stringify(event()))).toMatchObject(SILENT);
    expect(await ps([], JSON.stringify(event()), { CLAUDE_CODE_SESSION_ATTENDED: "0" })).toMatchObject(SILENT);
    const [a, b] = got.map((g) => JSON.parse(g.body));
    expect(a.agent).toBe("claude");
    expect(a.env).toEqual({ wtSession: false, vscode: false });
    expect(a.claudePid).toBeUndefined();
    expect(b.env).toEqual({ wtSession: false, vscode: false, attended: false });
  });

  it("--source codex: phong bì như codex-hook.js (không entrypoint/claudePid)", async () => {
    cfg(await listen());
    const input = JSON.stringify(event());
    expect(await ps(["--source", "codex"], input, CLAUDE_ENV)).toMatchObject(SILENT);
    expect(await node(CODEX_JS, ["--source", "codex"], input, CLAUDE_ENV)).toMatchObject(SILENT);
    const [a, b] = got.map((g) => JSON.parse(g.body));
    expect({ ...a, ts: 0, ppid: 0 }).toEqual({ ...b, ts: 0, ppid: 0 });
  });

  it("xin quyền: in ĐÚNG NGUYÊN quyết định allow/deny (giữ updatedPermissions, tiếng Việt)", async () => {
    const answers = [decision("allow", { updatedInput: { command: "npm test -- --run" } }), decision("deny", { message: "Không được đâu nhé: đã từ chối" })];
    let i = 0;
    cfg(await listen((_g, res) => res.end(answers[i++])), { approveFromIsland: true });
    for (const want of answers) expect(await ps([], JSON.stringify(perm))).toMatchObject({ code: 0, out: want, err: "" });
    expect(got.map((g) => g.url)).toEqual(["/permission", "/permission"]);
    expect(spoolLines()).toEqual([]);
  });

  it("xin quyền --source codex: chỉ giữ behavior + message (như codex-hook.js)", async () => {
    let answer = "";
    cfg(await listen((_g, res) => res.end(answer)), { approveFromIsland: true });
    for (const a of [decision("allow", { updatedInput: { command: "x" } }), decision("deny", { message: "  từ \n chối  " + "y".repeat(400) }), decision("deny")]) {
      answer = a;
      const mine = await ps(["--source", "codex"], JSON.stringify(perm));
      const theirs = await node(CODEX_JS, ["--source", "codex"], JSON.stringify(perm));
      expect(mine).toMatchObject({ code: 0, err: "" });
      expect(JSON.parse(mine.out)).toEqual(JSON.parse(theirs.out));
    }
  });

  it("phản hồi rác / không hợp lệ / mã lỗi → không in gì, không spool", async () => {
    const bad: Array<[number, string]> = [
      [200, ""], [200, "{}"], [200, "xin chào"], [200, decision("maybe")], [200, decision("ALLOW")],
      [200, "{hookSpecificOutput:{hookEventName:'PermissionRequest',decision:{behavior:'allow'}}}"],
      [200, decision("allow").replace("PermissionRequest", "Stop")], [200, decision("allow").slice(0, -3)], [500, decision("allow")],
    ];
    let i = 0;
    cfg(await listen((_g, res) => { const [s, b] = bad[i++]!; res.statusCode = s; res.end(b); }), { approveFromIsland: true });
    for (let n = 0; n < bad.length; n++) expect(await ps([], JSON.stringify(perm)), String(bad[n])).toMatchObject(SILENT);
    expect(got).toHaveLength(bad.length);
    expect(spoolLines()).toEqual([]);
  });

  it("chưa bật duyệt từ island → không hỏi island (terminal tự hỏi)", async () => {
    cfg(await listen());
    expect(await ps([], JSON.stringify(perm))).toMatchObject(SILENT);
    expect(got).toEqual([]);
  });

  it("island không trả lời quyền kịp hạn → thoát 0, không in gì", async () => {
    cfg(await listen(() => {}), { approveFromIsland: true });
    const r = await ps([], JSON.stringify(perm), { AGENT_ISLAND_DECISION_TIMEOUT_MS: "800" });
    expect(r).toMatchObject(SILENT);
    expect(r.ms).toBeLessThan(20_000);
  });

  it("app tắt: sự kiện thường vào spool (đúng phong bì, một dòng, không BOM); xin quyền thì không spool", async () => {
    cfg(await closedPort(), { approveFromIsland: true });
    expect(await ps([], JSON.stringify(event(), null, 2))).toMatchObject(SILENT);
    expect(await ps([], JSON.stringify(perm))).toMatchObject(SILENT);
    const lines = spoolLines();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!).payload).toEqual(event());
  });

  it("server trả mã lỗi cho sự kiện → spool; spool quá 4 MB thì xoay sang spool.old.ndjson", async () => {
    cfg(await listen((_g, res) => { res.statusCode = 401; res.end(); }));
    writeFileSync(join(home, "spool.ndjson"), "x".repeat(4 * 1024 * 1024 + 1) + "\n");
    expect(await ps([], JSON.stringify(event()))).toMatchObject(SILENT);
    expect(spoolLines()).toHaveLength(1);
    expect(readFileSync(join(home, "spool.old.ndjson"), "utf8").length).toBeGreaterThan(4 * 1024 * 1024);
  });

  it("stdin rỗng / không phải JSON / không phải object → im lặng, không gửi, không spool", async () => {
    cfg(await listen());
    for (const input of ["", "không phải json", "{", "[1]", "null", "{a:1}", "'x'"]) expect(await ps([], input), input).toMatchObject(SILENT);
    expect(got).toEqual([]);
    expect(spoolLines()).toEqual([]);
  });

  it("stdin không bao giờ đóng → tự thoát sau vài giây, không treo", async () => {
    cfg(await listen());
    const r = await ps([], null);
    expect(r).toMatchObject(SILENT);
    expect(r.ms).toBeLessThan(20_000);
  });

  it("phiên do chính Agent Island chạy (AGENT_ISLAND_INTERNAL) → bỏ qua", async () => {
    cfg(await listen());
    expect(await ps([], JSON.stringify(event()), { AGENT_ISLAND_INTERNAL: "1" })).toMatchObject(SILENT);
    expect(got).toEqual([]);
  });

  it("biến môi trường hook từ xa (WSL/SSH dùng hook.js): hook.ps1 không gửi gì, KHÔNG đưa token máy này đi đâu", async () => {
    cfg(await listen());
    for (const env of [{ AGENT_ISLAND_HOST: "10.0.0.1" }, { AGENT_ISLAND_PORT: "1234" }, { AGENT_ISLAND_ENV_TOKEN: "e".repeat(32) }]) {
      expect(await ps([], JSON.stringify(event()), env)).toMatchObject(SILENT);
    }
    expect(got).toEqual([]);
    expect(spoolLines()).toEqual([]);
  });

  it("thư mục dữ liệu: AGENT_ISLAND_HOME tương đối bị bỏ qua, dùng %USERPROFILE%\\.agent-island", async () => {
    const port = await listen();
    cfg(port);
    expect(await ps([], JSON.stringify(event()), { AGENT_ISLAND_HOME: "rel/dir", USERPROFILE: join(tmp, "Nguyễn Văn A") })).toMatchObject(SILENT);
    expect(got).toHaveLength(1);
    expect(got[0]!.headers["x-agent-island-token"]).toBe("tok-ps");
  });

  it("--status → POST /status, không in gì", async () => {
    cfg(await listen());
    const payload = { rate_limits: { five_hour: { used_percentage: 12 } }, ghi_chu: "đủ" };
    expect(await ps(["--status"], JSON.stringify(payload))).toMatchObject(SILENT);
    expect(got[0]).toMatchObject({ url: "/status", headers: { "x-agent-island-token": "tok-ps" } });
    expect(JSON.parse(got[0]!.body)).toMatchObject({ v: 1, payload });
  });

  const chainArg = (cmd: string) => Buffer.from(cmd, "utf8").toString("base64url");
  const userScript = (body: string) => { const f = join(tmp, "Nguyễn Văn A", "status line.js"); writeFileSync(f, body); return `"${process.execPath}" "${f}"`; };

  it("--status --chain: chạy status line gốc với cùng đầu vào, in lại đúng đầu ra, vẫn gửi số liệu", async () => {
    cfg(await listen());
    const cmd = userScript('let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stderr.write("noise");process.stdout.write("Đầu ra: "+JSON.parse(s).model+"\\n\\u001b[32mok\\u001b[0m")})');
    const r = await ps(["--status", "--chain", chainArg(cmd)], JSON.stringify({ model: "Ọpus" }));
    expect(r).toMatchObject({ code: 0, out: "Đầu ra: Ọpus\n\u001b[32mok\u001b[0m", err: "" });
    expect(got.map((g) => g.url)).toEqual(["/status"]);
  });

  it("--chain: lệnh gốc hỏng → thoát 0; treo quá hạn → in những gì đã có rồi thoát; app tắt vẫn in status line của bạn", async () => {
    cfg(await closedPort());
    expect(await ps(["--status", "--chain", chainArg("lenh-khong-ton-tai-xyz")], "{}")).toMatchObject(SILENT);
    const slow = userScript('process.stdout.write("nửa chừng");setTimeout(()=>{},15000)');
    const r = await ps(["--status", "--chain", chainArg(slow)], "{}");
    expect(r).toMatchObject({ code: 0, out: "nửa chừng", err: "" });
    expect(r.ms).toBeLessThan(14_000);
    const remote = await ps(["--status", "--chain", chainArg(userScript('process.stdout.write("từ xa")'))], "{}", { AGENT_ISLAND_HOST: "10.0.0.1" });
    expect(remote).toMatchObject({ code: 0, out: "từ xa", err: "" });
  });

  it("--chain quá hạn: tệp taskkill.exe nằm trong thư mục dự án KHÔNG được chạy thay taskkill của Windows", async () => {
    cfg(await closedPort());
    const project = join(tmp, "project");
    mkdirSync(project);
    copyFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "whoami.exe"), join(project, "taskkill.exe"));
    const marker = join(tmp, "survived");
    const slow = userScript(`process.stdout.write("nửa chừng");setTimeout(()=>require("fs").writeFileSync(${JSON.stringify(marker)},"x"),9000)`);
    // Biến này (nếu tiến trình chạy test có) làm Windows bỏ qua thư mục hiện tại: gỡ ra để thử đúng trường hợp xấu.
    const env = cleanEnv();
    for (const k of Object.keys(env)) if (/^NoDefaultCurrentDirectoryInExePath$/i.test(k)) delete env[k];
    const r = await exec("powershell.exe", [...PSARGS, "-File", PS1, "--status", "--chain", chainArg(slow)], "{}", {}, { cwd: project, env });
    expect(r).toMatchObject({ code: 0, out: "nửa chừng", err: "" });
    await new Promise((res) => setTimeout(res, 7000));
    expect(existsSync(marker)).toBe(false);
  });

  // ------------------------------------------------------------------ đúng dòng lệnh được ghi vào settings.json / hooks.json

  const installPs1 = () => { const to = join(home, "hook.ps1"); copyFileSync(PS1, to); return to; };
  const shells: Array<[string, (cmd: string, input: string) => Promise<Run>]> = [
    ["cmd.exe", (cmd, input) => exec("cmd.exe", ["/d", "/s", "/c", `"${cmd}"`], input, {}, { windowsVerbatimArguments: true })],
    ["PowerShell", (cmd, input) => exec("powershell.exe", [...PSARGS, "-Command", cmd], input)],
    ...(GIT_BASH ? [["Git Bash", (cmd: string, input: string) => exec(GIT_BASH, ["-c", cmd], input)] as [string, (cmd: string, input: string) => Promise<Run>]] : []),
  ];

  it.each(shells)("lệnh Claude chạy được qua %s với đường dẫn có dấu cách và tiếng Việt (cả xin quyền)", async (_name, shell) => {
    const hook = join(home, "hook.js");
    installPs1();
    cfg(await listen((g, res) => res.end(g.url === "/permission" ? decision("deny", { message: "từ chối" }) : "{}")), { approveFromIsland: true });
    const cmd = claudeHookCommand(hook, "powershell");
    expect(cmd.startsWith("powershell.exe -NoProfile")).toBe(true);
    expect(await shell(cmd, JSON.stringify(event()))).toMatchObject(SILENT);
    expect(JSON.parse(got[0]!.body).payload.prompt).toBe(PROMPT);
    const r = await shell(cmd, JSON.stringify(perm));
    expect(r).toMatchObject({ code: 0, err: "" });
    expect(JSON.parse(r.out.trim())).toEqual(JSON.parse(decision("deny", { message: "từ chối" })));
    expect(await shell(`${cmd} --status`, "{}")).toMatchObject(SILENT);
    expect(got[2]!.url).toBe("/status");
  });

  it("lệnh Codex (PowerShell đọc stdin rồi pipe): giữ nguyên tiếng Việt cả hai chiều", async () => {
    const to = installPs1();
    cfg(await listen((g, res) => res.end(g.url === "/permission" ? decision("deny", { message: "Đã từ chối ạ" }) : "{}")), { approveFromIsland: true });
    const cmd = codexHookCommand(to, "win32");
    const run = (input: string) => exec("powershell.exe", [...PSARGS, "-Command", cmd], input);
    expect(await run(JSON.stringify(event()))).toMatchObject(SILENT);
    expect(JSON.parse(got[0]!.body)).toMatchObject({ agent: "codex", payload: { prompt: PROMPT } });
    const r = await run(JSON.stringify(perm));
    expect(r).toMatchObject({ code: 0, err: "" });
    expect(JSON.parse(r.out.trim()).hookSpecificOutput.decision).toEqual({ behavior: "deny", message: "Đã từ chối ạ" });
  });

  it("cú pháp hợp lệ với bộ phân tích của PowerShell 5.1", () => {
    const script = `$e = $null; [void][Management.Automation.Language.Parser]::ParseFile('${PS1.replace(/'/g, "''")}', [ref]$null, [ref]$e); $e.Count`;
    const r = spawnSync("powershell.exe", [...PSARGS, "-Command", script], { encoding: "utf8", windowsHide: true });
    expect(r.stdout.trim()).toBe("0");
  });
});

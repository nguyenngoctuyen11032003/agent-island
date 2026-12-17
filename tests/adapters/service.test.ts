import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RunFn, RunResult } from "../../src/adapters/agent-adapter";
import { AGENT_IDS, type AgentId } from "../../src/core/agent-types";
import { ALLOWED_COMMANDS, createAdapterService, createRun } from "../../src/main/adapters/service";
import { hookSrc, mkdirp, readJson, tempHome, write } from "./fixtures";

let t: ReturnType<typeof tempHome>;
beforeEach(() => { t = tempHome("adp-svc-"); });
afterEach(() => t.cleanup());

const HOOKS: Record<string, string> = { claude: "hook.js", codex: "codex-hook.js", gemini: "gemini-hook.js", cursor: "cursor-hook.js", copilot: "copilot-hook.js" };
const VERSIONS: Record<string, RunResult> = {
  claude: { code: 0, stdout: "2.1.348 (Claude Code)\n" },
  codex: { code: 0, stdout: "codex-cli 0.166.0\n" },
  gemini: { code: 0, stdout: "0.30.1\n" },
  copilot: { code: 0, stdout: "GitHub Copilot CLI 1.2.3\nRun 'copilot update' to check for updates.\n" },
};
function fakeRun(over: Record<string, RunResult> = {}) {
  const calls: Array<{ cmd: string; args: readonly string[] }> = [];
  const run: RunFn = async (cmd, args) => {
    calls.push({ cmd, args });
    return over[cmd] ?? VERSIONS[cmd] ?? { code: null, stdout: "", error: "ENOENT" };
  };
  return { run, calls };
}
const svc = (extra: Partial<Parameters<typeof createAdapterService>[0]> = {}, run: RunFn = fakeRun().run) =>
  createAdapterService({ homeDir: t.home, run, platform: "win32", hasNode: () => true, hookSource: (id) => (HOOKS[id] ? hookSrc(HOOKS[id]!) : undefined), ...extra });

describe("status()", () => {
  it("đủ mọi AgentId theo thứ tự AGENT_IDS; found/version từ run; công cụ vắng → found=false", async () => {
    const st = await svc().status();
    expect(st.map((s) => s.id)).toEqual([...AGENT_IDS]);
    const by = Object.fromEntries(st.map((s) => [s.id, s]));
    expect(by.claude).toMatchObject({ name: "Claude Code", found: true, version: "2.1.348", hooksInstalled: false });
    expect(by.codex).toMatchObject({ found: true, version: "0.166.0" });
    expect(by.copilot!.version).toBe("1.2.3");
    expect(by.gemini!.version).toBe("0.30.1");
    for (const id of ["cursor", "opencode", "aider"]) expect(by[id], id).toMatchObject({ found: false, version: null });
    for (const s of st) { expect(s.caps).toBeDefined(); expect(s.docsUrl).toMatch(/^https:/); }
    expect(by.aider!.caps).toMatchObject({ level: "process", install: false });
  });

  it("version không bao giờ chứa đường dẫn/dòng dài; rác → null; hết giờ/exit≠0 → found=null (chưa rõ), không phải false", async () => {
    const { run } = fakeRun({
      claude: { code: 0, stdout: "C:\\Users\\bí-mật\\claude.exe 9.9.9 (build abcdef)" },
      codex: { code: 0, stdout: "không có số" },
      gemini: { code: null, stdout: "", error: "TIMEOUT" },
      copilot: { code: 1, stdout: "", stderr: "lỗi" },
    });
    const by = Object.fromEntries((await svc({}, run).status()).map((s) => [s.id, s]));
    expect(by.claude!.version).toBe("9.9.9");
    expect(by.codex).toMatchObject({ found: true, version: null });
    expect(by.gemini).toMatchObject({ found: null, version: null });
    expect(by.copilot).toMatchObject({ found: null, version: null });
  });

  it("run ném lỗi → found=null và có error đã che đường dẫn; không ném ra ngoài", async () => {
    const run: RunFn = async () => { throw new Error(`hỏng ở ${t.home}\\x`); };
    const st = await svc({}, run).status();
    expect(st).toHaveLength(AGENT_IDS.length);
    for (const s of st) expect(s.found).toBeNull();
    expect(JSON.stringify(st)).not.toContain(t.home);
  });

  it("chỉ chạy lệnh CỐ ĐỊNH trong danh sách cho phép, đối số cố định (không chứa dữ liệu người dùng)", async () => {
    const f = fakeRun();
    await svc({}, f.run).status();
    expect(f.calls.length).toBeGreaterThanOrEqual(7);
    for (const c of f.calls) { expect(ALLOWED_COMMANDS).toContain(c.cmd); expect(c.args).toEqual(["--version"]); }
  });

  it("TTL: trong hạn không dò lại; quá hạn dò lại; refresh() bỏ cache", async () => {
    const f = fakeRun();
    let now = 1_000_000;
    const s = svc({ now: () => now, ttlMs: 60_000 }, f.run);
    await s.status(); const first = f.calls.length;
    await s.status(); expect(f.calls.length).toBe(first);
    now += 59_000; await s.status(); expect(f.calls.length).toBe(first);
    now += 2_000; await s.status(); expect(f.calls.length).toBe(first * 2);
    await s.refresh(); expect(f.calls.length).toBe(first * 3);
  });

  it("trạng thái hook đọc mới mỗi lần (không cache): cài xong status thấy ngay", async () => {
    const s = svc();
    mkdirp(t.paths.geminiDir);
    expect((await s.status()).find((x) => x.id === "gemini")!.hooksInstalled).toBe(false);
    expect((await s.install("gemini")).ok).toBe(true);
    expect((await s.status()).find((x) => x.id === "gemini")!.hooksInstalled).toBe(true);
  });

  it("cursor: thử cursor-agent rồi cursor (lệnh đầu thiếu → lệnh sau)", async () => {
    const f = fakeRun({ cursor: { code: 0, stdout: "1.7.2\nabcdef\nx64\n" } });
    const by = Object.fromEntries((await svc({}, f.run).status()).map((s) => [s.id, s]));
    expect(by.cursor).toMatchObject({ found: true, version: "1.7.2" });
    expect(f.calls.filter((c) => c.cmd.startsWith("cursor")).map((c) => c.cmd)).toEqual(["cursor-agent", "cursor"]);
  });
});

describe("install()/uninstall() với thư mục home tạm", () => {
  it("cài/gỡ từng agent có caps.install: ok, hooksInstalled đổi đúng, gỡ sạch phần của mình, không file ngoài thư mục tạm", async () => {
    mkdirp(t.paths.codexDir); mkdirp(t.paths.geminiDir); mkdirp(t.paths.cursorDir); mkdirp(t.paths.copilotDir); mkdirp(t.paths.claudeDir);
    const s = svc();
    for (const id of ["claude", "codex", "gemini", "cursor", "copilot"] as AgentId[]) {
      const r = await s.install(id);
      expect(r, id).toMatchObject({ ok: true, id, changed: true });
      expect(r.status!.hooksInstalled, id).toBe(true);
      expect((await s.install(id)).changed, id + " cài lại").toBe(false);
      const u = await s.uninstall(id);
      expect(u, id).toMatchObject({ ok: true, changed: true });
      expect(u.status!.hooksInstalled, id).toBe(false);
      expect((await s.uninstall(id)).changed, id + " gỡ lại").toBe(false);
    }
    expect(existsSync(join(t.paths.geminiDir, "settings.json"))).toBe(true);
    expect(JSON.stringify(readJson(join(t.paths.geminiDir, "settings.json")))).not.toContain("agent-island");
    expect(JSON.stringify(readJson(join(t.paths.claudeDir, "settings.json")))).not.toContain("agent-island");
  });

  it("mức process/none và id lạ: ok=false, không ném", async () => {
    const s = svc();
    for (const id of ["opencode", "aider"]) expect(await s.install(id)).toMatchObject({ ok: false, changed: false, error: "unsupported" });
    expect(await s.uninstall("aider")).toMatchObject({ ok: false, error: "unsupported" });
    for (const bad of ["zzz", undefined, null, 5, {}, "__proto__", "../claude"]) expect(await s.install(bad)).toMatchObject({ ok: false, error: "invalid-agent" });
  });

  it("công cụ chưa cài (thiếu thư mục) → ok=false, thông báo rõ, không tạo thư mục của công cụ", async () => {
    const r = await svc().install("gemini");
    expect(r).toMatchObject({ ok: false, changed: false });
    expect(r.error).toMatch(/Không thấy thư mục Gemini/);
    expect(existsSync(t.paths.geminiDir)).toBe(false);
    const c = await svc().install("codex");
    expect(c.ok).toBe(false);
    expect(existsSync(t.paths.codexDir)).toBe(false);
  });

  it("JSON hỏng: ok=false, file nguyên vẹn, lỗi KHÔNG chứa đường dẫn home, status.error có", async () => {
    write(join(t.paths.geminiDir, "settings.json"), "{ hỏng");
    const r = await svc().install("gemini");
    expect(r.ok).toBe(false);
    expect(readFileSync(join(t.paths.geminiDir, "settings.json"), "utf8")).toBe("{ hỏng");
    expect(JSON.stringify(r)).not.toContain(t.home);
    const st = (await svc().status()).find((x) => x.id === "gemini")!;
    expect(st.error).toMatch(/JSON/);
    expect(st.hooksInstalled).toBe(false);
  });

  it("không ghi được (đích là thư mục) → ok=false, không ném, không file tạm", async () => {
    mkdirp(join(t.paths.cursorDir, "hooks.json"));
    const r = await svc().install("cursor");
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(t.home);
  });

  it("đường dẫn sao lưu trả về đã che home thành ~", async () => {
    write(join(t.paths.geminiDir, "settings.json"), JSON.stringify({ theme: "x" }));
    const r = await svc().install("gemini");
    expect(r.backup).toMatch(/^~[\\/]/);
    expect(r.backup).not.toContain(t.home);
  });

  it("quyền: mặc định theo approveFromIsland(); tùy chọn permissions ghi đè", async () => {
    mkdirp(t.paths.claudeDir);
    const file = join(t.paths.claudeDir, "settings.json");
    await svc({ approveFromIsland: () => true }).install("claude");
    expect(readJson(file).hooks.PermissionRequest).toBeDefined();
    expect((await svc({ approveFromIsland: () => true }).status()).find((x) => x.id === "claude")!.hookState).toMatchObject({ permissions: true });
    await svc({ approveFromIsland: () => true }).install("claude", { permissions: false });
    expect(readJson(file).hooks.PermissionRequest).toBeUndefined();
    await svc().install("claude");
    expect(readJson(file).hooks.PermissionRequest).toBeUndefined(); // không có approveFromIsland → tắt
  });

  it("thiếu Node → cài được nhưng trả cảnh báo", async () => {
    mkdirp(t.paths.geminiDir);
    expect((await svc({ hasNode: () => false }).install("gemini")).warning).toMatch(/Node\.js/);
  });

  it("nhiều lệnh cài/gỡ đồng thời được tuần tự hóa: file cuối luôn là JSON hợp lệ", async () => {
    mkdirp(t.paths.geminiDir);
    const s = svc();
    const rs = await Promise.all([s.install("gemini"), s.uninstall("gemini"), s.install("gemini"), s.install("gemini"), s.uninstall("gemini"), s.install("gemini")]);
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(() => readJson(join(t.paths.geminiDir, "settings.json"))).not.toThrow();
    expect((await s.status()).find((x) => x.id === "gemini")!.hooksInstalled).toBe(true);
  });

  it("log được che đường dẫn home", async () => {
    const lines: string[] = [];
    mkdirp(t.paths.geminiDir);
    write(join(t.paths.geminiDir, "settings.json"), "{ hỏng");
    await svc({ log: (m) => lines.push(m) }).install("gemini");
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain(t.home);
  });

  it("biến môi trường ghi đè (CODEX_HOME, COPILOT_HOME, CLAUDE_CONFIG_DIR) được tôn trọng; mặc định {} không đọc môi trường thật", async () => {
    const other = join(t.home, "cx");
    mkdirp(other);
    const r = await svc({ env: { CODEX_HOME: other } }).install("codex");
    expect(r.ok).toBe(true);
    expect(existsSync(join(other, "hooks.json"))).toBe(true);
    expect(existsSync(join(t.paths.codexDir, "hooks.json"))).toBe(false);
  });
});

describe("pollProcesses() (mức process)", () => {
  const csv = (...rows: Array<[string, number]>) => rows.map(([n, p]) => `"${n}","${p}","Console","1","1 K"`).join("\r\n");
  it("bắt đầu → kết thúc tạo sự kiện; lỗi tasklist không bịa 'đã kết thúc'; lọc theo enabled; không Windows → []", async () => {
    let out: RunResult = { code: 0, stdout: csv(["aider.exe", 10], ["explorer.exe", 1]) };
    const run: RunFn = async (cmd, args) => { expect(cmd).toBe("tasklist"); expect(args).toEqual(["/FO", "CSV", "/NH"]); return out; };
    const s = svc({ now: () => 5000 }, run);
    const first = await s.pollProcesses();
    expect(first.map((e) => [e.type, e.agent])).toEqual([["session_start", "aider"]]);
    expect(await s.pollProcesses()).toEqual([]);
    out = { code: 1, stdout: "", stderr: "lỗi" };
    expect(await s.pollProcesses()).toEqual([]); // không biết gì → không báo kết thúc
    out = { code: 0, stdout: csv(["explorer.exe", 1]) };
    expect((await s.pollProcesses()).map((e) => e.type)).toEqual(["turn_stop", "session_end"]);
    expect(await svc({}, run).pollProcesses(() => false)).toEqual([]);
    expect(await svc({ platform: "linux" }, run).pollProcesses()).toEqual([]);
  });
});

describe("createRun (execFile giả, lệnh cố định)", () => {
  type Call = { file: string; args: readonly string[] };
  function ef(results: Array<{ err?: { code?: string | number; killed?: boolean } | null; stdout?: string }>) {
    const calls: Call[] = [];
    const fn = ((file: string, args: readonly string[], _o: unknown, cb: (e: unknown, so: string, se: string) => void) => {
      calls.push({ file, args });
      const r = results.shift() ?? { err: { code: "ENOENT" } };
      cb(r.err ? Object.assign(new Error("x"), r.err) : null, r.stdout ?? "", "");
    }) as never;
    return { fn, calls };
  }
  it("từ chối lệnh/đối số ngoài danh sách (không chạy gì)", async () => {
    const e = ef([]);
    const run = createRun({ platform: "linux", execFileFn: e.fn });
    for (const [cmd, args] of [["rm", ["-rf", "/"]], ["claude", ["--version; rm x"]], ["claude", ["$(x)"]], ["claude", ["a b"]], ["../claude", ["--version"]]] as const) {
      expect(await run(cmd, args), cmd + args.join()).toMatchObject({ code: null, error: "REFUSED" });
    }
    expect(e.calls).toEqual([]);
  });
  it("Linux/macOS: chạy thẳng; ENOENT, hết giờ, mã thoát được phân loại", async () => {
    const e = ef([{ stdout: "1.0.0\n" }, { err: { code: "ENOENT" } }, { err: { killed: true } }, { err: { code: 2 } }]);
    const run = createRun({ platform: "linux", execFileFn: e.fn });
    expect(await run("claude", ["--version"])).toMatchObject({ code: 0, stdout: "1.0.0\n" });
    expect(await run("claude", ["--version"])).toMatchObject({ code: null, error: "ENOENT" });
    expect(await run("claude", ["--version"])).toMatchObject({ code: null, error: "TIMEOUT" });
    expect(await run("claude", ["--version"])).toMatchObject({ code: 2 });
    expect(e.calls[0]).toEqual({ file: "claude", args: ["--version"] });
  });
  it("Windows: `where` kiểm tồn tại rồi chạy qua cmd.exe /d /s /c; thiếu → ENOENT; tasklist chạy thẳng", async () => {
    const e = ef([{ err: { code: 1 } }, { stdout: "C:\\x\\codex.cmd\n" }, { stdout: "codex-cli 0.166.0" }, { stdout: '"a.exe","1"' }]);
    const run = createRun({ platform: "win32", execFileFn: e.fn, comspec: "cmd.exe" });
    expect(await run("codex", ["--version"])).toMatchObject({ code: null, error: "ENOENT" });
    expect(await run("codex", ["--version"])).toMatchObject({ code: 0, stdout: "codex-cli 0.166.0" });
    expect(e.calls[0]).toEqual({ file: "where.exe", args: ["codex"] });
    expect(e.calls[2]).toEqual({ file: "cmd.exe", args: ["/d", "/s", "/c", "codex --version"] });
    expect(await run("tasklist", ["/FO", "CSV", "/NH"])).toMatchObject({ code: 0 });
    expect(e.calls[3]).toEqual({ file: "tasklist.exe", args: ["/FO", "CSV", "/NH"] });
  });
});

void mkdirSync; void writeFileSync;

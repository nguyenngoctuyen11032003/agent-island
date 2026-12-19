import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CliSetupEvent, ProviderStatus } from "../../src/core/provider-types";
import { cmpVersion, findBinary, findManaged, managedExe, type FindDeps } from "../../src/main/providers/binary";
import { allowedUrl, CliSetup, downloadVerified, findDeviceCode, findLoginUrl, type SetupDeps } from "../../src/main/providers/cli-setup";

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const sha512 = (b: Buffer) => createHash("sha512").update(b).digest("base64");

function resp(body: string | Buffer, init: { status?: number; url?: string } = {}): Response {
  const buf = typeof body === "string" ? Buffer.from(body) : body;
  const r = new Response(buf, { status: init.status ?? 200, headers: { "content-length": String(buf.length) } });
  if (init.url) Object.defineProperty(r, "url", { value: init.url });
  return r;
}

describe("allowedUrl / findLoginUrl / findDeviceCode", () => {
  it("chỉ https + máy chủ trong danh sách, không cổng lạ/thông tin đăng nhập", () => {
    const hosts = ["claude.ai"];
    expect(allowedUrl("https://claude.ai/oauth/authorize?x=1", hosts)).not.toBeNull();
    expect(allowedUrl("https://sub.claude.ai/x", hosts)).not.toBeNull();
    expect(allowedUrl("http://claude.ai/x", hosts)).toBeNull();
    expect(allowedUrl("https://evil-claude.ai/x", hosts)).toBeNull();
    expect(allowedUrl("https://claude.ai.evil.com/x", hosts)).toBeNull();
    expect(allowedUrl("https://user:pw@claude.ai/x", hosts)).toBeNull();
    expect(allowedUrl("https://claude.ai:8443/x", hosts)).toBeNull();
    expect(allowedUrl("not a url", hosts)).toBeNull();
  });
  it("lấy liên kết đăng nhập thật của Claude/Codex, bỏ liên kết lạ", () => {
    const claude = "Opening browser to sign in…\nIf the browser didn't open, visit:\nhttps://claude.ai/oauth/authorize?z-120JDgr04\nPaste code here if prompted > ";
    expect(findLoginUrl(claude)).toBe("https://claude.ai/oauth/authorize?z-120JDgr04");
    expect(findLoginUrl("1. Open https://auth.openai.com/codex/device now.")).toBe("https://auth.openai.com/codex/device");
    expect(findLoginUrl("visit https://evil.example/phish then https://claude.ai/login")).toBe("https://claude.ai/login");
    expect(findLoginUrl("visit https://evil.example/phish")).toBeUndefined();
  });
  it("mã thiết bị", () => {
    expect(findDeviceCode("2. Enter this one-time code (expires in 15 minutes)\n   9W11-L03JX\n")).toBe("9W11-L03JX");
    expect(findDeviceCode("no code here")).toBeUndefined();
  });
});

describe("findManaged / findBinary", () => {
  const exists = new Set<string>();
  const d = (over: Partial<FindDeps> = {}): FindDeps => ({
    platform: "win32", arch: "x64", home: "C:\\Users\\u", env: {}, exists: (p) => exists.has(p), realpath: (p) => p, where: async () => [],
    managedRoot: "C:\\data\\cli", listDirs: (dir) => (dir.endsWith("claude") ? ["2.1.9", "2.1.10", ".tmp-2.2.0", "junk"] : dir.endsWith("codex") ? ["0.179.0", "0.180.0-alpha.8"] : []), ...over,
  });
  beforeEach(() => exists.clear());
  it("so sánh phiên bản theo số, bản alpha thấp hơn bản chính thức", () => {
    expect(cmpVersion("2.1.10", "2.1.9")).toBeGreaterThan(0);
    expect(cmpVersion("0.179.0", "0.179.0-alpha.1")).toBeGreaterThan(0);
  });
  it("chọn phiên bản mới nhất còn nguyên file chạy; bỏ .tmp và thư mục lạ", () => {
    exists.add(managedExe("C:\\data\\cli\\claude\\2.1.9", "claude", "x64"));
    expect(findManaged("claude", d())?.exe).toBe(managedExe("C:\\data\\cli\\claude\\2.1.9", "claude", "x64"));
    exists.add(managedExe("C:\\data\\cli\\claude\\2.1.10", "claude", "x64"));
    expect(findManaged("claude", d())).toEqual({ exe: managedExe("C:\\data\\cli\\claude\\2.1.10", "claude", "x64"), via: "managed" });
  });
  it("codex: đường dẫn vendor/<triple>/bin/codex.exe, arm64 dùng bộ ba arm64", () => {
    expect(managedExe("D", "codex", "arm64")).toContain("aarch64-pc-windows-msvc");
    exists.add(managedExe("C:\\data\\cli\\codex\\0.179.0", "codex", "x64"));
    expect(findManaged("codex", d())?.exe).toContain("0.179.0");
  });
  it("không có root / không phải Windows → null", () => {
    exists.add(managedExe("C:\\data\\cli\\claude\\2.1.9", "claude", "x64"));
    expect(findManaged("claude", d({ managedRoot: undefined }))).toBeNull();
    expect(findManaged("claude", d({ platform: "linux" }))).toBeNull();
  });
  it("CLI người dùng tự cài luôn được ưu tiên hơn bản tự tải", async () => {
    const mine = "C:\\Users\\u\\.local\\bin\\claude.exe";
    exists.add(mine); exists.add(managedExe("C:\\data\\cli\\claude\\2.1.10", "claude", "x64"));
    expect((await findBinary("claude", "", d({ where: async () => [mine] })))?.via).toBe("path");
    exists.delete(mine);
    expect((await findBinary("claude", "", d()))?.via).toBe("managed");
  });
});

describe("downloadVerified", () => {
  let dir = "";
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-dl-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const data = Buffer.from("hello-binary".repeat(1000));
  const base = (over = {}) => ({ url: "https://downloads.claude.ai/x/claude.exe", hosts: ["downloads.claude.ai"], dest: join(dir, "a.bin"), algo: "sha256" as const, encoding: "hex" as const, expected: sha256(data), ...over });

  it("đúng mã băm → ghi tệp + báo tiến trình", async () => {
    const prog = vi.fn();
    await downloadVerified(base(), { fetch: async () => resp(data) }, new AbortController().signal, prog);
    expect(existsSync(join(dir, "a.bin"))).toBe(true);
    expect(prog).toHaveBeenLastCalledWith(data.length, data.length);
  });
  it("sai mã băm → ném lỗi và XÓA tệp", async () => {
    await expect(downloadVerified(base({ expected: "0".repeat(64) }), { fetch: async () => resp(data) }, new AbortController().signal, () => undefined)).rejects.toThrow(/băm/);
    expect(existsSync(join(dir, "a.bin"))).toBe(false);
  });
  it("sai kích thước → từ chối", async () => {
    await expect(downloadVerified(base({ expectedBytes: data.length + 1 }), { fetch: async () => resp(data) }, new AbortController().signal, () => undefined)).rejects.toThrow();
    expect(existsSync(join(dir, "a.bin"))).toBe(false);
  });
  it("địa chỉ ngoài danh sách / chuyển hướng ra ngoài / HTTP lỗi → từ chối", async () => {
    const f = vi.fn(async () => resp(data));
    await expect(downloadVerified(base({ url: "https://evil.example/x" }), { fetch: f }, new AbortController().signal, () => undefined)).rejects.toThrow(/không hợp lệ/);
    expect(f).not.toHaveBeenCalled();
    await expect(downloadVerified(base(), { fetch: async () => resp(data, { url: "https://evil.example/y" }) }, new AbortController().signal, () => undefined)).rejects.toThrow(/chuyển hướng/);
    await expect(downloadVerified(base(), { fetch: async () => resp("x", { status: 404 }) }, new AbortController().signal, () => undefined)).rejects.toThrow(/404/);
  });
  it("hủy giữa chừng → xóa tệp dở", async () => {
    const ctl = new AbortController();
    await expect(downloadVerified(base(), { fetch: async () => resp(data) }, ctl.signal, () => ctl.abort())).rejects.toThrow(/cancelled/);
    expect(existsSync(join(dir, "a.bin"))).toBe(false);
  });
});

describe("CliSetup", () => {
  let root = "";
  const events: CliSetupEvent[] = [];
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), "ai-setup-")); events.length = 0; });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const exe = Buffer.from("MZ-fake-claude-exe");
  const mkDeps = (over: Partial<SetupDeps> = {}): SetupDeps & { logins: string[] } => {
    const logins: string[] = [];
    return {
      logins, root, platform: "win32", arch: "x64",
      fetch: async (url) => {
        if (url.endsWith("/latest")) return resp("2.1.353\n");
        if (url.endsWith("/manifest.json")) return resp(JSON.stringify({ platforms: { "win32-x64": { checksum: sha256(exe), size: exe.length } } }));
        if (url.endsWith("/claude.exe")) return resp(exe);
        return resp("nope", { status: 404 });
      },
      locate: async () => null,
      extract: async () => undefined,
      run: async () => ({ code: 0, out: "2.1.353 (Claude Code)" }),
      spawn: (() => { throw new Error("không dự kiến spawn"); }) as unknown as SetupDeps["spawn"],
      killTree: () => undefined, openExternal: vi.fn(), emit: (e) => events.push(e), refresh: vi.fn(),
      detect: async (id) => ({ id, installed: true, loggedIn: true } as ProviderStatus), ...over,
    };
  };

  it("cài Claude: tải → kiểm băm → chạy thử → đổi tên thư mục phiên bản; phát tiến trình rồi done", async () => {
    const deps = mkDeps();
    const r = await new CliSetup(deps).install("claude");
    expect(r).toEqual({ ok: true });
    expect(existsSync(managedExe(join(root, "claude", "2.1.353"), "claude", "x64"))).toBe(true);
    expect(existsSync(join(root, "claude", ".tmp-2.1.353"))).toBe(false);
    expect(events.map((e) => e.step).filter(Boolean)).toEqual(expect.arrayContaining(["fetch", "download", "verify", "check"]));
    expect(events.at(-1)).toMatchObject({ id: "claude", phase: "install", state: "done" });
    expect(deps.refresh).toHaveBeenCalled();
  });
  it("mã băm sai → không cài, không để lại thư mục tạm, báo lỗi", async () => {
    const deps = mkDeps({ fetch: async (url) => (url.endsWith("/claude.exe") ? resp(Buffer.from("tampered")) : mkDeps().fetch(url)) });
    const r = await new CliSetup(deps).install("claude");
    expect(r.ok).toBe(false);
    expect(existsSync(join(root, "claude", "2.1.353"))).toBe(false);
    expect(existsSync(join(root, "claude", ".tmp-2.1.353"))).toBe(false);
    expect(events.at(-1)).toMatchObject({ state: "error" });
  });
  it("chạy thử thất bại (virus chặn…) → không công bố đã cài", async () => {
    const r = await new CliSetup(mkDeps({ run: async () => ({ code: 1, out: "blocked" }) })).install("claude");
    expect(r.ok).toBe(false);
    expect(existsSync(join(root, "claude", "2.1.353"))).toBe(false);
  });
  it("manifest không có mã kiểm tra / phiên bản lạ → từ chối", async () => {
    const noSum = mkDeps({ fetch: async (url) => (url.endsWith("/manifest.json") ? resp(JSON.stringify({ platforms: {} })) : mkDeps().fetch(url)) });
    expect((await new CliSetup(noSum).install("claude")).ok).toBe(false);
    const badVer = mkDeps({ fetch: async (url) => (url.endsWith("/latest") ? resp("<html>error</html>") : mkDeps().fetch(url)) });
    expect((await new CliSetup(badVer).install("claude")).ok).toBe(false);
  });
  it("cài Codex: npm dist-tag → tarball + sha512 → giải nén → codex.exe", async () => {
    const tgz = Buffer.from("fake-tgz");
    const integrity = `sha512-${sha512(tgz)}`;
    const extract = vi.fn(async (_a: string, dest: string) => { const e = managedExe(dest, "codex", "x64"); mkdirSync(join(e, ".."), { recursive: true }); writeFileSync(e, "MZ"); });
    const deps = mkDeps({
      extract,
      fetch: async (url) => {
        if (url.endsWith("/@openai/codex/win32-x64")) return resp(JSON.stringify({ version: "0.179.0-win32-x64", dist: { tarball: "https://registry.npmjs.org/@openai/codex/-/codex-0.179.0-win32-x64.tgz", integrity } }));
        if (url.endsWith(".tgz")) return resp(tgz);
        return resp("nope", { status: 404 });
      },
    });
    const r = await new CliSetup(deps).install("codex");
    expect(r).toEqual({ ok: true });
    expect(extract).toHaveBeenCalledOnce();
    expect(existsSync(managedExe(join(root, "codex", "0.179.0"), "codex", "x64"))).toBe(true);
  });
  it("tarball từ máy chủ lạ trong metadata → từ chối (không tin URL tùy ý)", async () => {
    const deps = mkDeps({ fetch: async () => resp(JSON.stringify({ version: "0.179.0-win32-x64", dist: { tarball: "https://evil.example/x.tgz", integrity: `sha512-${"A".repeat(86)}==` } })) });
    expect((await new CliSetup(deps).install("codex")).ok).toBe(false);
  });
  it("không phải Windows → báo không hỗ trợ cài tự động", async () => {
    const r = await new CliSetup(mkDeps({ platform: "linux" })).install("claude");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Windows/);
  });
  it("mỗi nhà cung cấp một thao tác một lúc", async () => {
    const s = new CliSetup(mkDeps());
    const a = s.install("claude");
    expect((await s.install("claude")).ok).toBe(false);
    await a;
  });

  // ---- đăng nhập
  function fakeChild() {
    const c = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; stdin: { writable: boolean; write: ReturnType<typeof vi.fn>; on(): void } };
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.stdin = { writable: true, write: vi.fn(), on: () => undefined };
    return c;
  }
  const bin = { exe: "C:\\cli\\claude.exe", via: "managed" as const };

  it("đăng nhập Claude: chạy `claude auth login --claudeai`, hiện liên kết + ô dán mã, thoát 0 → done", async () => {
    const child = fakeChild();
    const spawn = vi.fn(() => child);
    const deps = mkDeps({ locate: async () => bin, spawn: spawn as unknown as SetupDeps["spawn"] });
    const s = new CliSetup(deps);
    const p = s.login("claude");
    await new Promise((r) => setTimeout(r, 5));
    expect(spawn).toHaveBeenCalledWith(bin.exe, ["auth", "login", "--claudeai"], expect.objectContaining({ windowsHide: true }));
    child.stdout.emit("data", Buffer.from("Opening browser to sign in…\nIf the browser didn't open, visit:\nhttps://claude.ai/oauth/authorize?abc\nPaste code here if prompted > "));
    expect(events.at(-1)).toMatchObject({ phase: "login", state: "running", step: "code", url: "https://claude.ai/oauth/authorize?abc", needCode: true });
    expect(s.openLoginUrl("claude")).toBe(true);
    expect(deps.openExternal).toHaveBeenCalledWith("https://claude.ai/oauth/authorize?abc");
    expect(s.submitCode("claude", "bad code with spaces")).toBe(false);
    expect(s.submitCode("claude", "AbC123-xyz#state")).toBe(true);
    expect(child.stdin.write).toHaveBeenCalledWith("AbC123-xyz#state\n");
    child.emit("close", 0);
    expect(await p).toEqual({ ok: true });
    expect(events.at(-1)).toMatchObject({ phase: "login", state: "done" });
    expect(s.busy("claude")).toBe(false);
  });
  it("đăng nhập Codex bằng mã thiết bị: `codex login --device-auth`, hiện mã", async () => {
    const child = fakeChild();
    const spawn = vi.fn(() => child);
    const s = new CliSetup(mkDeps({ locate: async () => ({ exe: "codex.exe", via: "managed" as const }), spawn: spawn as unknown as SetupDeps["spawn"] }));
    const p = s.login("codex", { device: true });
    await new Promise((r) => setTimeout(r, 5));
    expect(spawn).toHaveBeenCalledWith("codex.exe", ["login", "--device-auth"], expect.anything());
    child.stdout.emit("data", Buffer.from("1. Open \u001b[94mhttps://auth.openai.com/codex/device\u001b[0m\n2. Enter this one-time code\n   \u001b[94m9W11-L03JX\u001b[0m\n"));
    expect(events.at(-1)).toMatchObject({ url: "https://auth.openai.com/codex/device", code: "9W11-L03JX", step: "wait" });
    child.emit("close", 0);
    expect((await p).ok).toBe(true);
  });
  it("thoát 0 nhưng CLI vẫn báo chưa đăng nhập → lỗi, không báo thành công", async () => {
    const child = fakeChild();
    const s = new CliSetup(mkDeps({ locate: async () => bin, spawn: (() => child) as unknown as SetupDeps["spawn"], detect: async (id) => ({ id, installed: true, loggedIn: false }) }));
    const p = s.login("claude");
    await new Promise((r) => setTimeout(r, 5));
    child.emit("close", 0);
    expect((await p).ok).toBe(false);
    expect(events.at(-1)).toMatchObject({ state: "error" });
  });
  it("thoát ≠ 0 → lỗi kèm dòng cuối CLI in (đã che secret)", async () => {
    const child = fakeChild();
    const s = new CliSetup(mkDeps({ locate: async () => bin, spawn: (() => child) as unknown as SetupDeps["spawn"] }));
    const p = s.login("claude");
    await new Promise((r) => setTimeout(r, 5));
    child.stderr.emit("data", Buffer.from("Error: OAuth failed\n"));
    child.emit("close", 1);
    expect((await p).ok).toBe(false);
    expect(events.at(-1)).toMatchObject({ state: "error", message: expect.stringContaining("OAuth failed") });
  });
  it("hủy → giết cây tiến trình, trạng thái cancelled", async () => {
    const child = fakeChild();
    const killTree = vi.fn(() => { child.emit("close", null); });
    const s = new CliSetup(mkDeps({ locate: async () => bin, spawn: (() => child) as unknown as SetupDeps["spawn"], killTree }));
    const p = s.login("claude");
    await new Promise((r) => setTimeout(r, 5));
    expect(s.cancel("claude")).toBe(true);
    expect((await p).message).toBe("cancelled");
    expect(killTree).toHaveBeenCalled();
    expect(events.at(-1)).toMatchObject({ state: "cancelled" });
  });
  it("chưa có CLI → login báo not_installed; setup() cài trước rồi đăng nhập", async () => {
    expect((await new CliSetup(mkDeps()).login("claude")).message).toBe("not_installed");
    const child = fakeChild();
    let installed = false;
    const base = mkDeps();
    const deps = mkDeps({
      locate: async () => (installed ? bin : null),
      run: async () => { installed = true; return { code: 0, out: "ok" }; },
      spawn: (() => { queueMicrotask(() => child.emit("close", 0)); return child; }) as unknown as SetupDeps["spawn"],
      fetch: base.fetch,
    });
    const r = await new CliSetup(deps).setup("claude");
    expect(r.ok).toBe(true);
    expect(events.map((e) => `${e.phase}:${e.state}`)).toEqual(expect.arrayContaining(["install:done", "login:done"]));
  });
  it("submitCode / openLoginUrl khi không có phiên đăng nhập → false", () => {
    const s = new CliSetup(mkDeps());
    expect(s.submitCode("claude", "abcdef")).toBe(false);
    expect(s.openLoginUrl("claude")).toBe(false);
    expect(s.cancel("claude")).toBe(false);
  });
});

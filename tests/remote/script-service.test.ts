import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MAX_REMOTE_ENVS } from "../../src/core/agent-types";
import type { NetIfaces } from "../../src/core/remote-env";
import { createEnvStore, type EnvStore } from "../../src/main/remote/env-store";
import { buildSetupScript, sampleClaudeHooks } from "../../src/main/remote/script";
import { createRemoteService, type RemoteSettings } from "../../src/main/remote/service";
import { startServer, type ServerHandlers } from "../../src/main/server";

const HOOK_SRC = readFileSync(resolve(__dirname, "../../hook/hook.js"), "utf8");
const TOKEN = "aie_" + "Zz9Yy8Xx".repeat(5);

const v4 = (address: string, netmask: string) => ({ address, netmask, family: "IPv4", internal: false, cidr: null });
const WSL_IFACES: NetIfaces = { "vEthernet (WSL)": [v4("172.24.64.1", "255.255.240.0")], "Wi-Fi": [v4("192.168.20.41", "255.255.255.0")] };
let ctr = 0;
const mem = () => {
  const files = new Map<string, string>();
  return { existsSync: (f: string) => files.has(f), readFileSync: (f: string) => files.get(f) ?? "", writeFileSync: (f: string, d: string) => { files.set(f, d); }, renameSync: (a: string, b: string) => { files.set(b, files.get(a) ?? ""); files.delete(a); }, mkdirSync: () => undefined, files };
};
const input = (over = {}) => ({ kind: "wsl" as const, label: "WSL: Ubuntu", envId: "e1", hookSource: HOOK_SRC, port: 47631, wslMode: "mirrored" as const, ...over });

describe("buildSetupScript", () => {
  it("không curl|sh, không wget, heredoc có trích dẫn, umask 077, chmod 600 cho tệp token", () => {
    const { script } = buildSetupScript(input({ token: TOKEN }));
    expect(script).not.toMatch(/curl|wget|\|\s*(ba)?sh\b|eval\b/);
    for (const m of script.matchAll(/<<\s*(['"]?)([A-Z_0-9]+)\1/g)) expect(m[1], "heredoc phải có nháy").toBe("'");
    expect(script).toContain("umask 077");
    expect(script).toContain('chmod 600 "$AI_DIR/env.sh.tmp"');
    expect(script).toContain("set -eu");
    expect(script.startsWith("#!/usr/bin/env bash")).toBe(true);
  });
  it("token chỉ có khi được truyền vào; không có → hỏi ẩn lúc chạy, không nhúng gì", () => {
    const withTok = buildSetupScript(input({ token: TOKEN })).script;
    expect(withTok).toContain(TOKEN);
    expect(withTok.split(TOKEN).length - 1).toBe(1);
    const without = buildSetupScript(input()).script;
    expect(without).not.toContain(TOKEN);
    expect(without).toContain("read -r -s AI_TOKEN");
  });
  it("host theo loại/chế độ: mirrored 127.0.0.1; NAT dò `ip route` + địa chỉ dự phòng; ssh -R; container host.docker.internal", () => {
    expect(buildSetupScript(input()).host).toBe("127.0.0.1");
    const nat = buildSetupScript(input({ wslMode: "nat", natAddress: "172.24.64.1" }));
    expect(nat.script).toContain("ip route show default");
    expect(nat.script).toContain("172.24.64.1");
    expect(nat.script).not.toContain("0.0.0.0");
    expect(nat.firewallCommand).toContain("-LocalAddress 172.24.64.1");
    expect(nat.firewallCommand).toContain("-RemoteAddress LocalSubnet");
    const ssh = buildSetupScript(input({ kind: "ssh", remotePort: 47700 }));
    expect(ssh.sshCommand).toBe("ssh -R 47700:127.0.0.1:47631 <người-dùng>@<máy-chủ>");
    expect(ssh.script).toContain("AGENT_ISLAND_PORT=47700");
    expect(buildSetupScript(input({ kind: "container" })).host).toBe("host.docker.internal");
  });
  it("nhãn xấu không phá được kịch bản (xuống dòng/lệnh trong nhãn chỉ nằm trong dòng chú thích)", () => {
    const { script } = buildSetupScript(input({ label: "x\n$(touch /tmp/pwn)\n`id`; rm -rf ~" }));
    for (const l of script.split("\n")) if (l.includes("touch /tmp/pwn")) expect(l.startsWith("#")).toBe(true);
  });
  it("đầu vào không hợp lệ bị từ chối (không sinh kịch bản chứa giá trị lạ)", () => {
    expect(() => buildSetupScript(input({ envId: "a b" }))).toThrow();
    expect(() => buildSetupScript(input({ envId: "x';rm -rf /;'" }))).toThrow();
    expect(() => buildSetupScript(input({ token: "x'; id #" }))).toThrow();
    expect(() => buildSetupScript(input({ port: 0 }))).toThrow();
    expect(() => buildSetupScript(input({ wslMode: "nat", natAddress: "8.8.8.8" }))).toThrow();
    expect(() => buildSetupScript(input({ kind: "ssh", remotePort: 99999 }))).toThrow();
  });
  it("mẫu hooks khớp định dạng settings.json của Claude Code và không chứa token", () => {
    const j = JSON.parse(sampleClaudeHooks());
    expect(Object.keys(j.hooks)).toContain("PermissionRequest");
    expect(j.hooks.PermissionRequest[0].hooks[0]).toMatchObject({ type: "command", timeout: 600 });
    expect(j.hooks.Stop[0].hooks[0].command).toContain("env.sh");
    expect(JSON.stringify(j)).not.toMatch(/aie_/);
  });
});

// Chạy kịch bản THẬT bằng Git Bash (không phải bash.exe của WSL ở System32: không chạy gì trong WSL của bạn).
const GIT_BASH = ["C:/Program Files/Git/bin/bash.exe", "/usr/bin/bash", "/bin/bash"].find((p) => existsSync(p));
describe.skipIf(!GIT_BASH)("chạy kịch bản bằng bash thật trong thư mục tạm", { timeout: 90_000 }, () => {
  let dir: string;
  let servers: Server[] = [];
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-script-")); });
  afterEach(async () => { for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); } rmSync(dir, { recursive: true, force: true }); });
  const home = () => join(dir, "h").replace(/\\/g, "/");
  // Kịch bản ghi ra tệp UTF-8 rồi chạy (tránh làm méo tiếng Việt qua dòng lệnh Windows).
  const bash = (script: string, stdin?: string) => { const f = join(dir, "run.sh"); writeFileSync(f, script, "utf8"); return spawnSync(GIT_BASH!, [f.replace(/\\/g, "/")], { input: stdin, env: { ...process.env, HOME: home(), AGENT_ISLAND_HOME: "" }, encoding: "utf8", timeout: 30_000 }); };

  /** Bất đồng bộ: server giả nằm cùng tiến trình nên không được chặn vòng lặp sự kiện. */
  const bashAsync = (script: string) => new Promise<{ status: number | null; stdout: string; stderr: string }>((res) => {
    const f = join(dir, "run-async.sh");
    writeFileSync(f, script, "utf8");
    const p = spawn(GIT_BASH!, [f.replace(/\\/g, "/")], { env: { ...process.env, HOME: home(), AGENT_ISLAND_HOME: "" } });
    let stdout = "", stderr = "";
    p.stdout.on("data", (c) => (stdout += c)); p.stderr.on("data", (c) => (stderr += c));
    p.on("close", (status) => res({ status, stdout, stderr }));
  });

  it("bash -n: cú pháp đúng cho mọi loại/chế độ", () => {
    const variants = [input({ token: TOKEN }), input(), input({ wslMode: "nat", natAddress: "172.24.64.1", token: TOKEN }), input({ wslMode: "nat" }), input({ kind: "ssh", token: TOKEN }), input({ kind: "container", token: TOKEN }), input({ label: "nhãn 'lạ' \"x\" $y" , token: TOKEN })];
    for (const v of variants) {
      const r = spawnSync(GIT_BASH!, ["-n"], { input: buildSetupScript(v).script, encoding: "utf8" });
      expect(r.status, `${v.kind}/${v.wslMode}: ${r.stderr}`).toBe(0);
    }
  });

  it("chạy thật: tạo hook.js đúng nội dung, env.sh (có token) và mẫu hooks; không đụng ~/.claude; token không lọt ra stdout", () => {
    const { script } = buildSetupScript(input({ token: TOKEN, envId: "e77" }));
    const r = bash(script);
    expect(r.status, r.stderr).toBe(0);
    const d = join(dir, "h", ".agent-island");
    expect(readFileSync(join(d, "hook.js"), "utf8").trim()).toBe(HOOK_SRC.replace(/\r\n/g, "\n").trim());
    const envSh = readFileSync(join(d, "env.sh"), "utf8");
    expect(envSh).toContain("export AGENT_ISLAND_ENV_ID=e77");
    expect(envSh).toContain(`export AGENT_ISLAND_ENV_TOKEN='${TOKEN}'`);
    expect(envSh).toContain("export AGENT_ISLAND_HOST=127.0.0.1");
    expect(envSh).toContain("export AGENT_ISLAND_PORT=47631");
    expect(JSON.parse(readFileSync(join(d, "claude-hooks.sample.json"), "utf8")).hooks.Stop).toBeTruthy();
    expect(existsSync(join(dir, "h", ".claude"))).toBe(false);
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
    if (process.platform !== "win32") expect(statSync(join(d, "env.sh")).mode & 0o777).toBe(0o600);
  });

  it("không có token trong kịch bản: đọc từ stdin (read -s) và ghi đúng vào env.sh", () => {
    const { script } = buildSetupScript(input({ envId: "e78" }));
    expect(script).not.toContain(TOKEN);
    const r = bash(script, TOKEN + "\n");
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(dir, "h", ".agent-island", "env.sh"), "utf8")).toContain(`export AGENT_ISLAND_ENV_TOKEN='${TOKEN}'`);
  });

  it("NAT: env.sh dò cổng mặc định, rơi về địa chỉ đã chọn khi `ip` không có", () => {
    const { script } = buildSetupScript(input({ token: TOKEN, wslMode: "nat", natAddress: "172.24.64.1" }));
    expect(bash(script).status).toBe(0);
    const p = bash('. "$HOME/.agent-island/env.sh"; echo "HOST=$AGENT_ISLAND_HOST"');
    expect(p.stdout).toMatch(/HOST=\S+/); // Git Bash không có `ip`: rơi về địa chỉ dự phòng
    expect(p.stdout).toContain("HOST=172.24.64.1");
    const stub = bash('mkdir -p "$HOME/bin"; printf \'#!/bin/sh\\necho "default via 172.30.96.1 dev eth0"\\n\' > "$HOME/bin/ip"; chmod +x "$HOME/bin/ip"; PATH="$HOME/bin:$PATH"; . "$HOME/.agent-island/env.sh"; echo "HOST=$AGENT_ISLAND_HOST"');
    expect(stub.stdout).toContain("HOST=172.30.96.1");
  });

  it("đầu-cuối: cài bằng kịch bản rồi chạy hook đã cài → server thật xác thực token môi trường và gắn nhãn từ kho", async () => {
    const store = createEnvStore({ file: join(dir, "envs.json") });
    const { env, token } = store.create("wsl", "WSL: Ubuntu");
    const seen: { remote?: unknown }[] = [];
    const h: ServerHandlers = { onEvent: (_e, remote) => { seen.push({ remote }); }, onPermission: () => {}, onStatus: () => {} };
    const s = await startServer(0, "m".repeat(40), h, { verifyEnv: (i, t) => store.verify(i, t) });
    servers.push(s);
    const port = (s.address() as AddressInfo).port;
    const { script } = buildSetupScript(input({ token, envId: env.id, port }));
    const run = await bashAsync(`${script}\n. "$HOME/.agent-island/env.sh"\nexport AGENT_ISLAND_HOME="$HOME/ai"\necho '{"hook_event_name":"Stop","session_id":"s1"}' | node "$HOME/.agent-island/hook.js"`);
    expect(run.status, run.stderr).toBe(0);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.remote).toEqual(env);
    expect(run.stdout + run.stderr).not.toContain(token);
  }, 60_000);
});

describe("createRemoteService", () => {
  const mk = (settings: RemoteSettings, o: { wslconfig?: string | null; ifaces?: NetIfaces; store?: EnvStore } = {}) => {
    const store = o.store ?? createEnvStore({ file: "/x/e.json", fs: mem(), random: (n) => Buffer.alloc(n, ++ctr % 250) });
    const st = { ...settings };
    const started: { host: string; port: number; cidr?: string }[] = [];
    const closed: string[] = [];
    let ifaces = o.ifaces ?? WSL_IFACES;
    const svc = createRemoteService({
      store, hookSource: () => HOOK_SRC, settings: () => st, port: () => 47631,
      readWslConfig: () => (o.wslconfig === undefined ? null : o.wslconfig), interfaces: () => ifaces,
      handlers: { onEvent: () => {}, onPermission: () => {}, onStatus: () => {} },
      startRemote: async (opts) => {
        started.push({ host: opts.host, port: opts.port, cidr: opts.cidr });
        const fake = { on() {}, closeAllConnections() {}, close(cb: () => void) { closed.push(opts.host); cb(); } } as unknown as Server;
        return fake;
      },
    });
    return { svc, store, st, started, closed, setIfaces: (i: NetIfaces) => { ifaces = i; } };
  };

  it("status: phát hiện chế độ từ .wslconfig; mặc định NAT khi không có tệp; ép chế độ", () => {
    expect(mk({ enabled: false, wslMode: "auto" }).svc.status().wsl).toMatchObject({ detected: "nat", mode: "nat", configFound: false, source: "wslconfig" });
    expect(mk({ enabled: false, wslMode: "auto" }, { wslconfig: "[wsl2]\nnetworkingMode=mirrored" }).svc.status().wsl).toMatchObject({ detected: "mirrored", mode: "mirrored", configFound: true });
    expect(mk({ enabled: false, wslMode: "nat" }, { wslconfig: "[wsl2]\nnetworkingMode=mirrored" }).svc.status().wsl).toMatchObject({ mode: "nat", mismatch: true, source: "forced" });
    expect(mk({ enabled: false, wslMode: "auto" }, { wslconfig: "[wsl2]\nnetworkingMode=bridged" }).svc.status().wsl.mode).toBe("unsupported");
  });

  it("sync: tắt → không mở; bật + NAT → mở ĐÚNG địa chỉ vEthernet với cidr; mirrored → không cần; không địa chỉ → báo", async () => {
    const off = mk({ enabled: false, wslMode: "auto" });
    expect(await off.svc.sync()).toMatchObject({ state: "off", reason: "disabled" });
    expect(off.started).toEqual([]);

    const nat = mk({ enabled: true, wslMode: "auto" });
    expect(await nat.svc.sync()).toMatchObject({ state: "listening", address: "172.24.64.1", port: 47631, cidr: "172.24.64.0/20" });
    expect(nat.started).toEqual([{ host: "172.24.64.1", port: 47631, cidr: "172.24.64.0/20" }]);
    expect(nat.started.every((s) => s.host !== "0.0.0.0" && s.host !== "192.168.20.41")).toBe(true);
    await nat.svc.sync(); // đã đúng: không mở lại
    expect(nat.started).toHaveLength(1);
    expect(nat.svc.status().listener).toMatchObject({ state: "listening", address: "172.24.64.1" });

    const mir = mk({ enabled: true, wslMode: "auto" }, { wslconfig: "[wsl2]\nnetworkingMode=mirrored" });
    expect(await mir.svc.sync()).toMatchObject({ state: "off", reason: "not-needed" });
    expect(mir.started).toEqual([]);

    const none = mk({ enabled: true, wslMode: "nat" }, { ifaces: { "Wi-Fi": WSL_IFACES["Wi-Fi"] } });
    expect(await none.svc.sync()).toMatchObject({ state: "unavailable", reason: "no-address" });
    expect(none.started).toEqual([]);

    const uns = mk({ enabled: true, wslMode: "auto" }, { wslconfig: "[wsl2]\nnetworkingMode=none" });
    expect(await uns.svc.sync()).toMatchObject({ state: "off", reason: "unsupported-mode" });
  });

  it("sync: địa chỉ vEthernet đổi (WSL khởi động lại) → đóng cái cũ, mở cái mới; tắt remote → đóng", async () => {
    const t = mk({ enabled: true, wslMode: "auto" });
    await t.svc.sync();
    t.setIfaces({ "vEthernet (WSL)": [v4("172.30.0.1", "255.255.240.0")] });
    await t.svc.sync();
    expect(t.closed).toEqual(["172.24.64.1"]);
    expect(t.started.map((s) => s.host)).toEqual(["172.24.64.1", "172.30.0.1"]);
    t.st.enabled = false;
    expect(await t.svc.sync()).toMatchObject({ state: "off", reason: "disabled" });
    expect(t.closed).toEqual(["172.24.64.1", "172.30.0.1"]);
    await t.svc.stop();
  });

  it("sync: lỗi bind (cổng bận) → unavailable/error, không ném", async () => {
    const store = createEnvStore({ file: "/x/e.json", fs: mem() });
    const svc = createRemoteService({
      store, hookSource: () => "", settings: () => ({ enabled: true, wslMode: "nat" }), port: () => 1, readWslConfig: () => null, interfaces: () => WSL_IFACES,
      handlers: { onEvent: () => {}, onPermission: () => {}, onStatus: () => {} },
      startRemote: async () => { throw Object.assign(new Error("in use"), { code: "EADDRINUSE" }); },
    });
    expect(await svc.sync()).toMatchObject({ state: "unavailable", reason: "error", error: "EADDRINUSE" });
  });

  it("verifyEnv: tắt remote → luôn null (kể cả token đúng); bật → xác thực và ghi lastSeen", () => {
    const t = mk({ enabled: false, wslMode: "auto" });
    const r = t.svc.create({ kind: "wsl", label: "A" });
    if (!r.ok) throw new Error("create");
    expect(t.svc.verifyEnv(r.env.id, r.token)).toBeNull();
    t.st.enabled = true;
    expect(t.svc.verifyEnv(r.env.id, r.token)?.id).toBe(r.env.id);
    expect(t.svc.list()[0]!.lastSeenAt).toBeGreaterThan(0);
    expect(t.svc.verifyEnv(r.env.id, "sai")).toBeNull();
  });

  it("create: trả token + kịch bản chứa đúng token đó MỘT lần; list/status/setupScript sau đó không chứa token; kho không lưu token", () => {
    const fs = mem();
    const store = createEnvStore({ file: "/x/e.json", fs, random: (n) => Buffer.alloc(n, ++ctr % 250) });
    const t = mk({ enabled: true, wslMode: "auto" }, { store });
    const c = t.svc.create({ kind: "wsl", label: "WSL: Ubuntu" });
    if (!c.ok) throw new Error("create");
    expect(c.script).toContain(c.token);
    expect(c.script).toContain(`export AGENT_ISLAND_ENV_ID=${c.env.id}`);
    const later = [JSON.stringify(t.svc.list()), JSON.stringify(t.svc.status()), [...fs.files.values()].join("\n")];
    const again = t.svc.setupScript({ envId: c.env.id });
    expect(again.ok).toBe(true);
    later.push(JSON.stringify(again));
    for (const x of later) expect(x).not.toContain(c.token);
    // token dán lại: đúng → nhúng; sai → từ chối, không nhúng thứ lạ
    const pasted = t.svc.setupScript({ envId: c.env.id, token: c.token });
    expect(pasted.ok && "script" in pasted && pasted.script.includes(c.token)).toBe(true);
    expect(t.svc.setupScript({ envId: c.env.id, token: "aie_" + "q".repeat(43) })).toEqual({ ok: false, error: "bad-token" });
    expect(t.svc.setupScript({ envId: c.env.id, token: "x'; id #" })).toEqual({ ok: false, error: "bad-token" });
  });

  it("create: kiểm tham số, trần, chế độ không hỗ trợ (không tạo môi trường mồ côi); thu hồi", () => {
    const t = mk({ enabled: true, wslMode: "auto" }, { wslconfig: "[wsl2]\nnetworkingMode=bridged" });
    expect(t.svc.create({ kind: "vm" })).toEqual({ ok: false, error: "kind" });
    expect(t.svc.create({ kind: undefined })).toEqual({ ok: false, error: "kind" });
    expect(t.svc.create({ kind: "wsl" })).toEqual({ ok: false, error: "wsl-unsupported" });
    expect(t.svc.list()).toEqual([]);
    expect(t.svc.create({ kind: "ssh", label: "ssh: h" }).ok).toBe(true); // ssh không phụ thuộc chế độ WSL
    const m = mk({ enabled: true, wslMode: "mirrored" });
    for (let i = 0; i < MAX_REMOTE_ENVS; i++) expect(m.svc.create({ kind: "container", label: String(i) }).ok).toBe(true);
    expect(m.svc.create({ kind: "container" })).toEqual({ ok: false, error: "limit" });
    const first = m.svc.list()[0]!;
    expect(m.svc.revoke(first.id)).toBe(true);
    expect(m.svc.revoke(first.id)).toBe(false);
    expect(m.svc.revoke(5)).toBe(false);
    expect(m.svc.setupScript({ envId: first.id })).toEqual({ ok: false, error: "revoked" });
    expect(m.svc.setupScript({ envId: "lạ" })).toEqual({ ok: false, error: "notfound" });
  });

  it("status NAT có lệnh tường lửa chỉ cho địa chỉ đã chọn và mạng cục bộ", () => {
    const f = mk({ enabled: true, wslMode: "nat" }).svc.status().firewallCommand!;
    expect(f).toContain("-LocalAddress 172.24.64.1");
    expect(f).toContain("-RemoteAddress LocalSubnet");
    expect(mk({ enabled: true, wslMode: "mirrored" }).svc.status().firewallCommand).toBeUndefined();
  });
});

// Dùng createServer để tránh cảnh báo biến không dùng khi bỏ test e2e.
void createServer;

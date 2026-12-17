import { afterEach, describe, expect, it } from "vitest";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { ENV_TOKEN_HEADER, type RemoteEnv } from "../../src/core/agent-types";
import { pickListenAddress, type NetIfaces } from "../../src/core/remote-env";
import { createEnvStore, type EnvStore } from "../../src/main/remote/env-store";
import { serverStats, sourceAllowed, startRemoteServer, startServer, type ServerHandlers, type ServerOptions } from "../../src/main/server";

const MAIN = "m".repeat(48);
const servers: Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
});

const portOf = (s: Server) => (s.address() as AddressInfo).port;
interface Res { status: number; body: string }
function post(s: Server, host: string, path: string, body: string, headers: Record<string, string> = {}, hostHeader?: string, localAddress?: string): Promise<Res> {
  return new Promise((resolve) => {
    const r = request({ host, port: portOf(s), path, method: "POST", localAddress, headers: { host: hostHeader ?? `${host}:${portOf(s)}`, ...headers } }, (res) => {
      let b = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (b += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: b }));
    });
    r.on("error", () => resolve({ status: -1, body: "" }));
    r.end(body);
  });
}

interface Seen { kind: "event" | "perm" | "status"; env: Record<string, unknown>; remote?: RemoteEnv }
function recorder(seen: Seen[] = []): ServerHandlers & { seen: Seen[]; perms: import("node:http").ServerResponse[] } {
  const perms: import("node:http").ServerResponse[] = [];
  return {
    seen, perms,
    onEvent: (env, remote) => { seen.push({ kind: "event", env: env as never, remote }); },
    onPermission: (env, res, remote) => { seen.push({ kind: "perm", env: env as never, remote }); perms.push(res); },
    onStatus: (p) => { seen.push({ kind: "status", env: p }); },
  };
}
const ev = (extra: object = {}) => JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "Stop", session_id: "s" }, ...extra });
const perm = (extra: object = {}) => JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s" }, ...extra });

function setup(opts: ServerOptions = {}): { store: EnvStore; a: { env: RemoteEnv; token: string }; b: { env: RemoteEnv; token: string }; h: ReturnType<typeof recorder> } {
  let n = 0;
  const store = createEnvStore({ file: "/x/envs.json", fs: { existsSync: () => false, readFileSync: () => "", writeFileSync: () => {}, renameSync: () => {}, mkdirSync: () => {} }, random: (k) => Buffer.alloc(k, ++n) });
  void opts;
  return { store, a: store.create("wsl", "WSL: Ubuntu"), b: store.create("ssh", "ssh: máy-chủ"), h: recorder() };
}
const start = async (h: ServerHandlers, store: EnvStore, o: ServerOptions = {}) => {
  const s = await startServer(0, MAIN, h, { verifyEnv: (id, t) => store.verify(id, t), ...o });
  servers.push(s);
  return s;
};

describe("listener cục bộ: token môi trường", () => {
  it("token môi trường hợp lệ (id ở header) → handler nhận `remote` lấy từ KHO, phong bì mang envId đã xác thực", async () => {
    const { store, a, h } = setup();
    const s = await start(h, store);
    const r = await post(s, "127.0.0.1", "/event", ev(), { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id });
    expect(r.status).toBe(200);
    expect(h.seen).toHaveLength(1);
    expect(h.seen[0]!.remote).toEqual(a.env);
    expect(h.seen[0]!.env.envId).toBe(a.env.id);
  });

  it("envId chỉ có trong phong bì (không có header id) vẫn được kiểm sau khi đọc body", async () => {
    const { store, a, h } = setup();
    const s = await start(h, store);
    const ok = await post(s, "127.0.0.1", "/event", ev({ envId: a.env.id }), { [ENV_TOKEN_HEADER]: a.token });
    expect(ok.status).toBe(200);
    expect(h.seen[0]!.remote?.label).toBe("WSL: Ubuntu");
    expect((await post(s, "127.0.0.1", "/event", ev(), { [ENV_TOKEN_HEADER]: a.token })).status).toBe(401); // không có envId ở đâu cả
    expect((await post(s, "127.0.0.1", "/event", ev({ envId: "lạ" }), { [ENV_TOKEN_HEADER]: a.token })).status).toBe(401);
    expect(h.seen).toHaveLength(1);
  });

  it("token sai, envId lạ, token môi trường khác, header trống, id sai định dạng → 401, handler không chạy", async () => {
    const { store, a, b, h } = setup();
    const s = await start(h, store);
    const cases: Record<string, string>[] = [
      { [ENV_TOKEN_HEADER]: "sai", "x-agent-island-env-id": a.env.id },
      { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": "khong-co" },
      { [ENV_TOKEN_HEADER]: b.token, "x-agent-island-env-id": a.env.id },
      { [ENV_TOKEN_HEADER]: "", "x-agent-island-env-id": a.env.id },
      { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": "../../etc" },
      { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": "a".repeat(200) },
    ];
    for (const hd of cases) expect((await post(s, "127.0.0.1", "/event", ev(), hd)).status, JSON.stringify(hd)).toBe(401);
    expect(h.seen).toHaveLength(0);
  });

  it("môi trường đã thu hồi → 401 ngay; môi trường khác vẫn dùng được", async () => {
    const { store, a, b, h } = setup();
    const s = await start(h, store);
    const hdA = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    expect((await post(s, "127.0.0.1", "/event", ev(), hdA)).status).toBe(200);
    store.revoke(a.env.id);
    expect((await post(s, "127.0.0.1", "/event", ev(), hdA)).status).toBe(401);
    expect((await post(s, "127.0.0.1", "/event", ev(), { [ENV_TOKEN_HEADER]: b.token, "x-agent-island-env-id": b.env.id })).status).toBe(200);
  });

  it("không có verifyEnv hoặc verifyEnv ném lỗi → 401 (không 500, không sập)", async () => {
    const h = recorder();
    const s1 = await startServer(0, MAIN, h);
    servers.push(s1);
    const hd = { [ENV_TOKEN_HEADER]: "t".repeat(40), "x-agent-island-env-id": "e1" };
    expect((await post(s1, "127.0.0.1", "/event", ev(), hd)).status).toBe(401);
    const s2 = await startServer(0, MAIN, h, { verifyEnv: () => { throw new Error("hỏng"); } });
    servers.push(s2);
    expect((await post(s2, "127.0.0.1", "/event", ev(), hd)).status).toBe(401);
    expect((await post(s2, "127.0.0.1", "/event", ev(), { "x-agent-island-token": MAIN })).status).toBe(200); // token chính vẫn chạy
  });

  it("nhãn giả mạo: phong bì tự khai envLabel/label/envId của môi trường khác không có tác dụng; nhãn lấy từ kho", async () => {
    const { store, a, b, h } = setup();
    const s = await start(h, store);
    const forged = ev({ envId: b.env.id, envLabel: "WSL: Ubuntu", label: "WSL: Ubuntu", remote: { label: "x" }, payload: { hook_event_name: "Stop", session_id: "s" } });
    // Header khai a, phong bì khai b: chỉ tin header đã xác thực.
    const r = await post(s, "127.0.0.1", "/event", forged, { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id });
    expect(r.status).toBe(200);
    expect(h.seen[0]!.remote).toEqual(a.env);
    expect(h.seen[0]!.env.envId).toBe(a.env.id); // bị ghi đè
    // Không có token môi trường b: không thể nhận nhãn b.
    const r2 = await post(s, "127.0.0.1", "/event", ev({ envId: b.env.id }), { [ENV_TOKEN_HEADER]: a.token });
    expect(r2.status).toBe(401);
  });

  it("phong bì cục bộ (token chính) tự khai envId thì bị xóa: không thể mạo danh môi trường", async () => {
    const { store, a, h } = setup();
    const s = await start(h, store);
    expect((await post(s, "127.0.0.1", "/event", ev({ envId: a.env.id }), { "x-agent-island-token": MAIN })).status).toBe(200);
    expect(h.seen[0]!.remote).toBeUndefined();
    expect("envId" in h.seen[0]!.env).toBe(false);
  });

  it("host.docker.internal chỉ được chấp nhận khi có token môi trường hợp lệ (token chính + Host đó vẫn 403)", async () => {
    const { store, a, h } = setup();
    const s = await start(h, store);
    const dock = `host.docker.internal:${portOf(s)}`;
    expect((await post(s, "127.0.0.1", "/event", ev(), { "x-agent-island-token": MAIN }, dock)).status).toBe(403);
    expect((await post(s, "127.0.0.1", "/event", ev(), { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id }, dock)).status).toBe(200);
    expect((await post(s, "127.0.0.1", "/event", ev(), { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id }, `evil.example:${portOf(s)}`)).status).toBe(403);
  });

  it("Origin vẫn bị chặn với token môi trường; /status từ môi trường bị từ chối và không tới onStatus", async () => {
    const { store, a, h } = setup();
    const s = await start(h, store);
    const hd = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    expect((await post(s, "127.0.0.1", "/event", ev(), { ...hd, origin: "https://evil.example" })).status).toBe(403);
    expect((await post(s, "127.0.0.1", "/status", ev(), hd)).status).toBe(404);
    expect(h.seen.filter((x) => x.kind === "status")).toHaveLength(0);
  });

  it("quyền từ xa: onPermission nhận remote; bộ đếm theo môi trường, quá trần riêng → 503; đóng kết nối thì giải phóng", async () => {
    const { store, a, b, h } = setup();
    const s = await start(h, store, { maxPendingPerEnv: 2, maxPending: 64 });
    const hdA = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    void post(s, "127.0.0.1", "/permission", perm(), hdA);
    void post(s, "127.0.0.1", "/permission", perm(), hdA);
    await new Promise((r) => setTimeout(r, 150));
    expect(h.seen.filter((x) => x.kind === "perm" && x.remote?.id === a.env.id)).toHaveLength(2);
    expect(serverStats(s).pendingByEnv[a.env.id]).toBe(2);
    expect((await post(s, "127.0.0.1", "/permission", perm(), hdA)).status).toBe(503);
    // môi trường khác và máy chủ cục bộ vẫn còn chỗ
    void post(s, "127.0.0.1", "/permission", perm(), { [ENV_TOKEN_HEADER]: b.token, "x-agent-island-env-id": b.env.id });
    void post(s, "127.0.0.1", "/permission", perm(), { "x-agent-island-token": MAIN });
    await new Promise((r) => setTimeout(r, 150));
    expect(serverStats(s).pending).toBe(4);
    s.closeAllConnections();
    await new Promise((r) => setTimeout(r, 150));
    expect(serverStats(s)).toEqual({ pending: 0, pendingByEnv: {} });
  });
});

describe("giới hạn tốc độ riêng theo môi trường", () => {
  it("một môi trường spam bị 429 nhưng môi trường khác và máy chủ cục bộ không bị ảnh hưởng", async () => {
    const { store, a, b, h } = setup();
    const s = await start(h, store, { rateMaxPerEnv: 5, rateMax: 5, rateWindowMs: 60_000 });
    const hdA = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    const codes: number[] = [];
    for (let i = 0; i < 9; i++) codes.push((await post(s, "127.0.0.1", "/event", ev(), hdA)).status);
    expect(codes.filter((c) => c === 200)).toHaveLength(5);
    expect(codes.slice(5).every((c) => c === 429)).toBe(true);
    for (let i = 0; i < 5; i++) expect((await post(s, "127.0.0.1", "/event", ev(), { [ENV_TOKEN_HEADER]: b.token, "x-agent-island-env-id": b.env.id })).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await post(s, "127.0.0.1", "/event", ev(), { "x-agent-island-token": MAIN })).status).toBe(200);
    expect((await post(s, "127.0.0.1", "/event", ev(), { "x-agent-island-token": MAIN })).status).toBe(429); // trần cục bộ vẫn hoạt động
  });
  it("hạn mức theo envId cũng áp dụng khi envId chỉ có trong phong bì", async () => {
    const { store, a, h } = setup();
    const s = await start(h, store, { rateMaxPerEnv: 2, rateWindowMs: 60_000 });
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await post(s, "127.0.0.1", "/event", ev({ envId: a.env.id }), { [ENV_TOKEN_HEADER]: a.token })).status);
    expect(codes).toEqual([200, 200, 429, 429]);
  });
  it("cửa sổ trôi qua thì được phép lại", async () => {
    const { store, a, h } = setup();
    const s = await start(h, store, { rateMaxPerEnv: 1, rateWindowMs: 120 });
    const hd = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    expect((await post(s, "127.0.0.1", "/event", ev(), hd)).status).toBe(200);
    expect((await post(s, "127.0.0.1", "/event", ev(), hd)).status).toBe(429);
    await new Promise((r) => setTimeout(r, 160));
    expect((await post(s, "127.0.0.1", "/event", ev(), hd)).status).toBe(200);
  });
});

describe("listener thứ hai (WSL NAT)", () => {
  const startRemote = async (h: ServerHandlers, store: EnvStore, o: Partial<Parameters<typeof startRemoteServer>[0]> = {}) => {
    const s = await startRemoteServer({ host: "127.0.0.1", port: 0, verifyEnv: (id, t) => store.verify(id, t), ...o }, h);
    servers.push(s);
    return s;
  };
  it("từ chối bind 0.0.0.0, IPv6, địa chỉ công cộng, tên máy, cổng sai (không bao giờ mở ra mạng)", async () => {
    const { store, h } = setup();
    for (const host of ["0.0.0.0", "::", "::1", "8.8.8.8", "192.169.1.1", "169.254.1.1", "localhost", "", "172.32.0.1"]) {
      await expect(startRemoteServer({ host, port: 0, verifyEnv: (i, t) => store.verify(i, t) }, h), host).rejects.toThrow(RangeError);
    }
    for (const port of [-1, 70000, 1.5, NaN]) await expect(startRemoteServer({ host: "127.0.0.1", port, verifyEnv: () => null }, h)).rejects.toThrow(RangeError);
  });
  it("bind đúng địa chỉ đã chọn", async () => {
    const { store, h } = setup();
    const s = await startRemote(h, store);
    expect((s.address() as AddressInfo).address).toBe("127.0.0.1");
  });
  it("token chính của máy KHÔNG hợp lệ ở đây (401); token môi trường hợp lệ; thiếu token 401", async () => {
    const { store, a, h } = setup();
    const s = await startRemote(h, store);
    expect((await post(s, "127.0.0.1", "/event", ev(), { "x-agent-island-token": MAIN })).status).toBe(401);
    expect((await post(s, "127.0.0.1", "/event", ev(), {})).status).toBe(401);
    expect((await post(s, "127.0.0.1", "/event", ev(), { "x-agent-island-token": MAIN, [ENV_TOKEN_HEADER]: "sai", "x-agent-island-env-id": a.env.id })).status).toBe(401);
    expect(h.seen).toHaveLength(0);
    const ok = await post(s, "127.0.0.1", "/event", ev(), { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id });
    expect(ok.status).toBe(200);
    expect(h.seen[0]!.remote?.id).toBe(a.env.id);
  });
  it("Host phải đúng host:port đã bind; Host lạ/localhost/host.docker.internal → 403; Origin → 403", async () => {
    const { store, a, h } = setup();
    const s = await startRemote(h, store);
    const hd = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    for (const host of [`localhost:${portOf(s)}`, `host.docker.internal:${portOf(s)}`, `evil.example:${portOf(s)}`, `127.0.0.1:1`, "127.0.0.1"]) {
      expect((await post(s, "127.0.0.1", "/event", ev(), hd, host)).status, host).toBe(403);
    }
    expect((await post(s, "127.0.0.1", "/event", ev(), { ...hd, origin: "http://x" })).status).toBe(403);
    expect((await post(s, "127.0.0.1", "/status", ev(), hd)).status).toBe(404);
    expect(h.seen).toHaveLength(0);
  });
  it("nguồn ngoài mạng của giao diện đã chọn bị 403 (cidr); không cidr thì nhận địa chỉ riêng/loopback", async () => {
    const { store, a, h } = setup();
    const hd = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    const s1 = await startRemote(h, store, { cidr: "10.99.0.0/16" });
    expect((await post(s1, "127.0.0.1", "/event", ev(), hd)).status).toBe(403);
    const s2 = await startRemote(h, store, { cidr: "127.0.0.0/8" });
    expect((await post(s2, "127.0.0.1", "/event", ev(), hd)).status).toBe(200);
  });
  it("sourceAllowed: IPv4 riêng/loopback (cả dạng ::ffff:), không nhận công cộng/IPv6/rỗng; cidr thu hẹp", () => {
    for (const x of ["10.0.0.5", "172.24.64.7", "192.168.1.1", "::ffff:172.24.64.7", "127.0.0.1"]) expect(sourceAllowed(x), x).toBe(true);
    for (const x of ["8.8.8.8", "::ffff:8.8.8.8", "fe80::1", "::1", "", undefined, "0.0.0.0", "169.254.1.1"]) expect(sourceAllowed(x as string), String(x)).toBe(false);
    expect(sourceAllowed("172.24.64.7", "172.24.64.0/20")).toBe(true);
    expect(sourceAllowed("172.24.80.1", "172.24.64.0/20")).toBe(false);
    expect(sourceAllowed("10.0.0.1", "172.24.64.0/20")).toBe(false);
  });
  it("quyền qua listener thứ hai: trả lời đến đúng hook, rate limit riêng theo môi trường", async () => {
    const { store, a, h } = setup();
    const s = await startRemote(h, store, { rateMaxPerEnv: 2, rateWindowMs: 60_000 });
    const hd = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    const pr = post(s, "127.0.0.1", "/permission", perm(), hd);
    await new Promise((r) => setTimeout(r, 100));
    expect(h.seen[0]).toMatchObject({ kind: "perm" });
    h.perms[0]!.writeHead(200); h.perms[0]!.end('{"x":1}');
    expect(await pr).toEqual({ status: 200, body: '{"x":1}' });
    expect((await post(s, "127.0.0.1", "/event", ev(), hd)).status).toBe(200);
    expect((await post(s, "127.0.0.1", "/event", ev(), hd)).status).toBe(429);
  });
});

// Thử thật trên giao diện ảo (vEthernet WSL/Default Switch/Docker) nếu máy có — đúng cách chọn của sản phẩm. Nguồn là chính địa chỉ đó (không loopback),
// nên kiểm được giới hạn theo IP và chặn dò token. Máy không có giao diện như vậy: bỏ qua.
const cand = pickListenAddress(networkInterfaces() as unknown as NetIfaces);
describe.skipIf(!cand)(`listener thứ hai trên giao diện ảo thật (${cand?.iface ?? "không có"})`, () => {
  const real = async (h: ServerHandlers, store: EnvStore, o: ServerOptions = {}) => {
    const s = await startRemoteServer({ host: cand!.address, port: 0, cidr: cand!.cidr, verifyEnv: (id, t) => store.verify(id, t), ...o }, h);
    servers.push(s);
    return s;
  };
  it("bind đúng địa chỉ riêng đã chọn (không phải 0.0.0.0) và nhận token môi trường từ nguồn không phải loopback", async () => {
    const { store, a, h } = setup();
    const s = await real(h, store);
    expect((s.address() as AddressInfo).address).toBe(cand!.address);
    const r = await post(s, cand!.address, "/event", ev(), { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id }, undefined, cand!.address);
    expect(r.status).toBe(200);
    expect((await post(s, cand!.address, "/event", ev(), { "x-agent-island-token": MAIN }, undefined, cand!.address)).status).toBe(401);
  });
  it("không nghe trên loopback (127.0.0.1 không tới được listener này)", async () => {
    const { store, h } = setup();
    const s = await real(h, store);
    const r = await new Promise<number>((resolve) => {
      const q = request({ host: "127.0.0.1", port: portOf(s), method: "POST", path: "/event", timeout: 1500 }, (x) => resolve(x.statusCode ?? 0));
      q.on("error", () => resolve(-1)); q.on("timeout", () => { q.destroy(); resolve(-2); }); q.end("{}");
    });
    expect(r).toBeLessThan(0);
  });
  it("dò token: quá ngưỡng xác thực hỏng từ một IP ngoài loopback → 429, kể cả khi sau đó dùng đúng token", async () => {
    const { store, a, h } = setup();
    const s = await real(h, store, { authFailMax: 3, rateWindowMs: 60_000 });
    const bad = { [ENV_TOKEN_HEADER]: "sai", "x-agent-island-env-id": a.env.id };
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await post(s, cand!.address, "/event", ev(), bad, undefined, cand!.address)).status);
    expect(codes).toEqual([401, 401, 401, 429, 429]);
    expect((await post(s, cand!.address, "/event", ev(), { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id }, undefined, cand!.address)).status).toBe(429);
  });
  it("hạn mức theo IP nguồn", async () => {
    const { store, a, h } = setup();
    const s = await real(h, store, { rateMaxPerIp: 2, rateMaxPerEnv: 100, rateWindowMs: 60_000 });
    const hd = { [ENV_TOKEN_HEADER]: a.token, "x-agent-island-env-id": a.env.id };
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await post(s, cand!.address, "/event", ev(), hd, undefined, cand!.address)).status);
    expect(codes).toEqual([200, 200, 429, 429]);
  });
});

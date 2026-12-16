import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalPayload } from "../../src/core/update-verify";
import { UpdateService, verifyManifestSignature, type UpdateStatus } from "../../src/main/updater";

/** Server feed tự dựng trên 127.0.0.1 (không gọi máy chủ thật). */
let server: Server;
let base = "";
let routes: Record<string, { status?: number; body: Buffer | string; headers?: Record<string, string> }> = {};
let dir = "";

beforeEach(async () => {
  routes = {};
  dir = mkdtempSync(join(tmpdir(), "ai-upd-"));
  server = createServer((req, res) => {
    const r = routes[req.url ?? ""];
    if (!r) { res.statusCode = 404; res.end("not found"); return; }
    res.writeHead(r.status ?? 200, r.headers ?? {});
    res.end(r.body);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise((ok) => server.close(ok));
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); // bất đồng bộ: xem tests/shelf.test.ts
});

const installer = Buffer.from("MZ fake installer ".repeat(1000));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

function keys() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(-32).toString("base64");
  return { raw, signWith: (s: string) => sign(null, Buffer.from(s), privateKey).toString("base64") };
}

function serve(manifest: Record<string, unknown>, file: Buffer = installer) {
  routes["/latest.json"] = { body: JSON.stringify(manifest), headers: { "content-type": "application/json" } };
  routes["/Agent-Island-Setup-0.2.0.exe"] = { body: file };
}
const manifest = (over: Record<string, unknown> = {}) => ({ version: "0.2.0", url: `${base}/Agent-Island-Setup-0.2.0.exe`, sha256: sha(installer), size: installer.length, notes: "Sửa lỗi", ...over });

function service(over: Partial<ConstructorParameters<typeof UpdateService>[0]> = {}) {
  const launched: string[] = [];
  let quit = 0;
  const statuses: UpdateStatus[] = [];
  const s = new UpdateService({
    currentVersion: "0.1.0",
    feedUrl: `${base}/latest.json`,
    downloadDir: dir,
    allowLoopbackHttp: true,
    publicKey: "",
    launchInstaller: (f) => { launched.push(f); },
    quit: () => { quit++; },
    onStatus: (st) => statuses.push(st),
    ...over,
  });
  return { s, launched, statuses, quits: () => quit };
}

describe("UpdateService.check", () => {
  it("có bản mới → available, chưa tải gì", async () => {
    serve(manifest());
    const { s } = service();
    const st = await s.check();
    expect(st).toMatchObject({ state: "available", version: "0.2.0", current: "0.1.0", notes: "Sửa lỗi", signature: "not-configured" });
    expect(readdirSync(dir)).toEqual([]);
  });
  it("cùng phiên bản → up-to-date; hạ cấp → up-to-date (từ chối)", async () => {
    serve(manifest({ version: "0.1.0" }));
    expect((await service().s.check()).state).toBe("up-to-date");
    serve(manifest({ version: "0.0.9" }));
    expect(await service().s.check()).toMatchObject({ state: "up-to-date", refused: "downgrade" });
  });
  it("metadata sai → error bad-manifest", async () => {
    serve(manifest({ sha256: "123" }));
    expect(await service().s.check()).toMatchObject({ state: "error", code: "bad-manifest" });
    routes["/latest.json"] = { body: "{không phải json" };
    expect(await service().s.check()).toMatchObject({ state: "error", code: "bad-manifest" });
  });
  it("feed 404 (chưa có release / repo private) → no-release, không phải lỗi", async () => {
    const st = await service({ feedUrl: `${base}/nope.json` }).s.check();
    expect(st).toMatchObject({ state: "no-release" });
    expect(st.state).not.toBe("error");
  });
  it("feed 410 → no-release", async () => {
    routes["/gone.json"] = { status: 410, body: "gone" };
    expect(await service({ feedUrl: `${base}/gone.json` }).s.check()).toMatchObject({ state: "no-release" });
  });
  it("feed lỗi HTTP khác (500) → vẫn error network", async () => {
    routes["/boom.json"] = { status: 500, body: "boom" };
    expect(await service({ feedUrl: `${base}/boom.json` }).s.check()).toMatchObject({ state: "error", code: "network", message: "HTTP 500" });
  });
  it("không kết nối được (cổng đóng) → error network", async () => {
    const closed = createServer();
    await new Promise<void>((ok) => closed.listen(0, "127.0.0.1", ok));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((ok) => closed.close(ok));
    expect(await service({ feedUrl: `http://127.0.0.1:${port}/latest.json` }).s.check()).toMatchObject({ state: "error", code: "network" });
  });
  it("feed http ngoài loopback bị từ chối, không gọi mạng", async () => {
    expect(await service({ feedUrl: "http://example.com/latest.json" }).s.check()).toMatchObject({ state: "error", code: "bad-feed" });
  });
  it("có khóa công khai: thiếu chữ ký / sai chữ ký → bad-signature; đúng → valid", async () => {
    const k = keys();
    serve(manifest());
    expect(await service({ publicKey: k.raw }).s.check()).toMatchObject({ state: "error", code: "bad-signature" });
    const m = manifest();
    serve({ ...m, sig: k.signWith(canonicalPayload({ ...m, version: "0.2.1" })) });
    expect(await service({ publicKey: k.raw }).s.check()).toMatchObject({ state: "error", code: "bad-signature" });
    serve({ ...m, sig: k.signWith(canonicalPayload(m)) });
    expect(await service({ publicKey: k.raw }).s.check()).toMatchObject({ state: "available", signature: "valid" });
  });
});

describe("UpdateService.download/install", () => {
  it("không tải khi chưa có bản mới (không bao giờ tải ngầm)", async () => {
    expect(await service().s.download()).toMatchObject({ state: "error", code: "not-available" });
  });
  it("tải, kiểm SHA-256 → ready; cài chỉ khi gọi install(), rồi thoát app", async () => {
    serve(manifest());
    const { s, launched, statuses, quits } = service();
    await s.check();
    const st = await s.download();
    expect(st).toMatchObject({ state: "ready", version: "0.2.0" });
    expect(statuses.some((x) => x.state === "downloading")).toBe(true);
    const file = join(dir, "Agent-Island-Setup-0.2.0.exe");
    expect(existsSync(file)).toBe(true);
    expect(launched).toEqual([]);
    expect(await s.install()).toMatchObject({ state: "installing" });
    expect(launched).toEqual([file]);
    expect(quits()).toBe(1);
  });
  it("hash không khớp → hash-mismatch, xóa tệp tạm", async () => {
    serve(manifest({ sha256: "f".repeat(64) }));
    const { s } = service();
    await s.check();
    expect(await s.download()).toMatchObject({ state: "error", code: "hash-mismatch" });
    expect(readdirSync(dir)).toEqual([]);
  });
  it("tệp lớn hơn khai báo → size-mismatch", async () => {
    serve(manifest({ size: 100 }));
    const { s } = service();
    await s.check();
    expect(await s.download()).toMatchObject({ state: "error", code: "size-mismatch" });
    expect(readdirSync(dir)).toEqual([]);
  });
  it("tệp bị sửa sau khi tải → từ chối cài", async () => {
    serve(manifest());
    const { s, launched } = service();
    await s.check();
    await s.download();
    writeFileSync(join(dir, "Agent-Island-Setup-0.2.0.exe"), "tampered");
    expect(await s.install()).toMatchObject({ state: "error", code: "hash-mismatch" });
    expect(launched).toEqual([]);
  });
  it("lỗi mạng khi tải → thử lại được với manifest đã kiểm", async () => {
    serve(manifest());
    delete routes["/Agent-Island-Setup-0.2.0.exe"];
    const { s } = service();
    await s.check();
    expect(await s.download()).toMatchObject({ state: "error", code: "network", canRetryDownload: true });
    routes["/Agent-Island-Setup-0.2.0.exe"] = { body: installer };
    expect(await s.download()).toMatchObject({ state: "ready" });
  });
  it("install() khi chưa ready → từ chối", async () => {
    const { s, launched } = service();
    expect(await s.install()).toMatchObject({ state: "error", code: "not-ready" });
    expect(launched).toEqual([]);
  });
  it("chuyển hướng sang URL không được phép → bị chặn", async () => {
    serve(manifest());
    routes["/Agent-Island-Setup-0.2.0.exe"] = { status: 302, body: "", headers: { location: "http://example.com/x.exe" } };
    const { s } = service();
    await s.check();
    const st = await s.download();
    expect(st).toMatchObject({ state: "error" });
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("verifyManifestSignature", () => {
  it("khóa sai dạng → false, không ném", () => {
    expect(verifyManifestSignature(manifest() as never, "không-phải-khóa")).toBe(false);
  });
});

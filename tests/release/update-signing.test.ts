import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { buildManifest, canonicalPayload as scriptPayload } from "../../scripts/make-update-manifest.mjs";
import { canonicalPayload, parseManifest, type UpdateManifest } from "../../src/core/update-verify";
import { parsePublicKey, UPDATE_PUBLIC_KEY, UpdateService, verifyManifestSignature } from "../../src/main/updater";

/**
 * Kịch bản tấn công vào chữ ký Ed25519 của latest.json (prompt 14.1). Mọi khóa ở đây sinh trong bộ nhớ lúc chạy test.
 */

const installer = Buffer.from("MZ fake installer ".repeat(1000));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const H = sha(installer);
const URL_OK = "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe";

function keys() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(-32).toString("base64");
  return { raw, signWith: (s: string) => sign(null, Buffer.from(s), privateKey).toString("base64") };
}

const base: UpdateManifest = { version: "0.2.0", url: URL_OK, sha256: H, size: installer.length };
const signed = (k: ReturnType<typeof keys>, m: UpdateManifest = base): UpdateManifest => ({ ...m, sig: k.signWith(canonicalPayload(m)) });

describe("UPDATE_PUBLIC_KEY", () => {
  it("vẫn để trống trong mã nguồn (khóa thật do người phát hành dán qua PR)", () => {
    expect(UPDATE_PUBLIC_KEY).toBe("");
  });
});

describe("verifyManifestSignature: bản ký đúng và các kiểu sửa", () => {
  const k = keys();
  const good = signed(k);

  it("chữ ký đúng → true", () => {
    expect(verifyManifestSignature(good, k.raw)).toBe(true);
  });
  it.each([
    ["version", { version: "0.2.1" }],
    ["url", { url: "https://github.com/o/r/releases/download/v0.2.0/Evil.exe" }],
    ["sha256", { sha256: "b".repeat(64) }],
    ["size", { size: base.size + 1 }],
  ])("đổi %s sau khi ký → false", (_n, patch) => {
    expect(verifyManifestSignature({ ...good, ...patch }, k.raw)).toBe(false);
  });
  it("chữ ký của khóa khác → false", () => {
    expect(verifyManifestSignature(signed(keys()), k.raw)).toBe(false);
  });
  it("không có sig → false", () => {
    expect(verifyManifestSignature(base, k.raw)).toBe(false);
  });
  it("chữ ký bị cắt → false; chữ ký rỗng → false", () => {
    expect(verifyManifestSignature({ ...good, sig: good.sig!.slice(0, 40) }, k.raw)).toBe(false);
    expect(verifyManifestSignature({ ...good, sig: "" }, k.raw)).toBe(false);
  });
  it("base64 hỏng: ký tự lạ chèn thêm KHÔNG được chấp nhận (chống chữ ký biến dạng)", () => {
    expect(verifyManifestSignature({ ...good, sig: good.sig + "!!!" }, k.raw)).toBe(false);
    expect(verifyManifestSignature({ ...good, sig: "%%%" }, k.raw)).toBe(false);
    expect(verifyManifestSignature({ ...good, sig: good.sig!.replace(/.$/, "") + "\n" }, k.raw)).toBe(false);
  });
  it("chữ ký dài hơn 64 byte (nối thêm byte) → false", () => {
    const longer = Buffer.concat([Buffer.from(good.sig!, "base64"), Buffer.from([0])]).toString("base64");
    expect(verifyManifestSignature({ ...good, sig: longer }, k.raw)).toBe(false);
  });
});

describe("parsePublicKey: khóa cấu hình hỏng phải bị phát hiện", () => {
  const k = keys();
  it("khóa đúng → ok", () => {
    expect(parsePublicKey(k.raw).ok).toBe(true);
  });
  it.each([
    ["rỗng", ""],
    ["toàn khoảng trắng", "   "],
    ["không phải base64", "không-phải-khóa!"],
    ["quá ngắn (31 byte)", Buffer.alloc(31, 1).toString("base64")],
    ["quá dài (33 byte)", Buffer.alloc(33, 1).toString("base64")],
    ["32 byte nhưng chèn ký tự rác phía sau", keys().raw + "!!"],
    ["có khoảng trắng ở giữa", (() => { const r = keys().raw; return `${r.slice(0, 10)} ${r.slice(10)}`; })()],
    ["PEM thay vì base64 thô", "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA\n-----END PUBLIC KEY-----"],
  ])("từ chối: %s", (_n, v) => {
    const r = parsePublicKey(v);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/khóa công khai/i);
  });
  it("verifyManifestSignature với khóa hỏng → false, không ném", () => {
    expect(verifyManifestSignature(signed(k), "abc")).toBe(false);
  });
});

describe("canonicalPayload: chống nhập nhằng ranh giới trường", () => {
  it.each([
    ["version", { ...base, version: "0.2.0\nhttps://x/y.exe" }],
    ["url (LF)", { ...base, url: URL_OK + "\n" + H }],
    ["url (CR)", { ...base, url: URL_OK + "\r" }],
    ["sha256", { ...base, sha256: H + "\n1" }],
  ])("trường %s chứa xuống dòng → ném lỗi (không bao giờ tạo chuỗi nhập nhằng)", (_n, m) => {
    expect(() => canonicalPayload(m)).toThrow();
    expect(() => scriptPayload(m)).toThrow();
  });
  it("dù kẻ tấn công có chữ ký cho chuỗi nhập nhằng, verify vẫn từ chối manifest có xuống dòng", () => {
    const k = keys();
    const evil: UpdateManifest = { ...base, url: URL_OK + "\n" + H };
    const handmade = `agent-island-update/1\n${evil.version}\n${evil.url}\n${evil.sha256}\n${evil.size}`;
    expect(verifyManifestSignature({ ...evil, sig: k.signWith(handmade) }, k.raw)).toBe(false);
  });
  it("hai manifest khác nhau luôn cho chuỗi ký khác nhau (không va chạm do ghép trường)", () => {
    const seen = new Map<string, string>();
    const urls = ["https://a/b.exe", "https://a/b", "https://a/b.exe1", "https://a/"];
    const versions = ["0.2.0", "0.2.0-1", "1.0.0", "0.2.01"];
    const sizes = [1, 10, 11, 1000];
    for (const version of versions) for (const url of urls) for (const size of sizes) {
      const m = { version, url, sha256: H, size };
      const p = canonicalPayload(m);
      const key = JSON.stringify(m);
      if (seen.has(p)) expect(seen.get(p)).toBe(key);
      seen.set(p, key);
    }
    expect(seen.size).toBe(versions.length * urls.length * sizes.length);
  });
  it("script ký và app dùng cùng chuỗi cho cả trường hợp bình thường", () => {
    expect(scriptPayload(base)).toBe(canonicalPayload(base));
  });
});

describe("parseManifest: ký tự điều khiển / ngoài ASCII trong trường được ký", () => {
  it.each([
    ["url có xuống dòng giữa đường dẫn", URL_OK.replace("Agent-Island", "Agent\n-Island")],
    ["url có tab", URL_OK.replace("Agent-Island", "Agent\t-Island")],
    ["url có khoảng trắng đầu", " " + URL_OK],
    ["url có khoảng trắng cuối", URL_OK + " "],
    ["url có ký tự Unicode", URL_OK.replace("Agent-Island", "Agеnt-Island")], // chữ 'е' Cyrillic
  ])("từ chối: %s", (_n, url) => {
    expect(parseManifest({ ...base, url }).ok).toBe(false);
  });
  it("version có xuống dòng bị từ chối", () => {
    expect(parseManifest({ ...base, version: "0.2.0\n" }).ok).toBe(false);
  });
});

describe("UpdateService: kịch bản tấn công qua feed", () => {
  let server: Server;
  let baseUrl = "";
  let routes: Record<string, { body: Buffer | string; headers?: Record<string, string> }> = {};
  let dir = "";

  beforeEach(async () => {
    routes = {};
    dir = mkdtempSync(join(tmpdir(), "ai-sig-"));
    server = createServer((req, res) => {
      const r = routes[req.url ?? ""];
      if (!r) { res.statusCode = 404; res.end("nf"); return; }
      res.writeHead(200, r.headers ?? {});
      res.end(r.body);
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await new Promise((ok) => server.close(ok));
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  const exe = (v = "0.2.0") => `/Agent-Island-Setup-${v}.exe`;
  const mf = (over: Record<string, unknown> = {}): UpdateManifest => ({ version: "0.2.0", url: `${baseUrl}${exe()}`, sha256: H, size: installer.length, ...over } as UpdateManifest);
  const serve = (m: Record<string, unknown>, file: Buffer = installer) => {
    routes["/latest.json"] = { body: JSON.stringify(m) };
    routes[exe()] = { body: file };
  };
  const svc = (over: Partial<ConstructorParameters<typeof UpdateService>[0]> = {}) =>
    new UpdateService({ currentVersion: "0.1.0", feedUrl: `${baseUrl}/latest.json`, downloadDir: dir, allowLoopbackHttp: true, launchInstaller: () => {}, quit: () => {}, ...over });

  it("manifest đã ký rồi bị đổi version/url/sha256/size → bad-signature", async () => {
    const k = keys();
    const good = signed(k, mf());
    for (const patch of [{ version: "0.2.1" }, { url: `${baseUrl}/Other.exe` }, { sha256: "c".repeat(64) }, { size: installer.length + 5 }]) {
      serve({ ...good, ...patch });
      expect(await svc({ publicKey: k.raw }).check(), JSON.stringify(patch)).toMatchObject({ state: "error", code: "bad-signature" });
    }
  });
  it("chữ ký của khóa khác → bad-signature", async () => {
    serve(signed(keys(), mf()));
    expect(await svc({ publicKey: keys().raw }).check()).toMatchObject({ state: "error", code: "bad-signature" });
  });
  it("chữ ký bị cắt → bad-signature; base64 hỏng → từ chối (bad-manifest hoặc bad-signature), không bao giờ available", async () => {
    const k = keys();
    const good = signed(k, mf());
    serve({ ...good, sig: good.sig!.slice(0, 30) });
    expect(await svc({ publicKey: k.raw }).check()).toMatchObject({ state: "error", code: "bad-signature" });
    serve({ ...good, sig: "!!!không-phải-base64!!!" });
    const st = await svc({ publicKey: k.raw }).check();
    expect(st.state).toBe("error");
    expect(["bad-manifest", "bad-signature"]).toContain((st as { code: string }).code);
  });
  it("manifest không có sig khi đã cấu hình khóa → từ chối", async () => {
    const k = keys();
    serve(mf());
    expect(await svc({ publicKey: k.raw }).check()).toMatchObject({ state: "error", code: "bad-signature" });
  });

  it.each([
    ["sai độ dài", Buffer.alloc(16, 7).toString("base64")],
    ["không phải base64", "%%%%"],
    ["toàn khoảng trắng", "   "],
  ])("khóa công khai cấu hình hỏng (%s) → fail-closed với lỗi bad-key rõ ràng, kể cả khi manifest ký hợp lệ", async (_n, badKey) => {
    const k = keys();
    for (const m of [mf(), signed(k, mf())]) {
      serve(m);
      const st = await svc({ publicKey: badKey }).check();
      expect(st).toMatchObject({ state: "error", code: "bad-key" });
      expect((st as { message: string }).message).toMatch(/khóa công khai/i);
    }
  });
  it("hỏng khóa không bị xem là 'chưa cấu hình' và không tải được gì", async () => {
    serve(mf());
    const s = svc({ publicKey: "abc" });
    await s.check();
    expect(await s.download()).toMatchObject({ state: "error", code: "not-available" });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("requireSignature=true mà chưa có khóa → fail-closed bad-key, thông báo nói rõ 'chưa cấu hình'", async () => {
    serve(mf());
    const st = await svc({ publicKey: "", requireSignature: true }).check();
    expect(st).toMatchObject({ state: "error", code: "bad-key" });
    expect((st as { message: string }).message).toMatch(/chưa cấu hình/);
  });
  it("chưa có khóa (mặc định) → hành vi cũ: chỉ kiểm SHA-256, signature = not-configured, kể cả khi manifest có sig rác", async () => {
    serve(mf());
    expect(await svc({ publicKey: "" }).check()).toMatchObject({ state: "available", signature: "not-configured" });
    serve({ ...mf(), sig: "QUJD" });
    expect(await svc({ publicKey: "" }).check()).toMatchObject({ state: "available", signature: "not-configured" });
    expect(await svc({}).check()).toMatchObject({ state: "available", signature: "not-configured" });
  });
  it("khóa đúng + chữ ký đúng → available, signature = valid, và tải/cài chạy được; trạng thái ready giữ 'valid'", async () => {
    const k = keys();
    serve(signed(k, mf()));
    const s = svc({ publicKey: k.raw });
    expect(await s.check()).toMatchObject({ state: "available", signature: "valid" });
    expect(await s.download()).toMatchObject({ state: "ready", signature: "valid" });
  });

  it("hạ cấp: bản cũ hơn có chữ ký hợp lệ vẫn bị từ chối, không tải", async () => {
    const k = keys();
    serve(signed(k, mf({ version: "0.0.9", url: `${baseUrl}${exe("0.0.9")}` })));
    const s = svc({ publicKey: k.raw, currentVersion: "0.1.0" });
    expect(await s.check()).toMatchObject({ state: "up-to-date", refused: "downgrade" });
    expect(await s.download()).toMatchObject({ state: "error", code: "not-available" });
    expect(readdirSync(dir)).toEqual([]);
  });
  it("hạ cấp bằng cách sửa version của manifest đã ký → bad-signature (kiểm chữ ký trước khi xét phiên bản)", async () => {
    const k = keys();
    serve({ ...signed(k, mf()), version: "0.0.1" });
    expect(await svc({ publicKey: k.raw }).check()).toMatchObject({ state: "error", code: "bad-signature" });
  });

  it("SHA-256 khớp manifest đã ký nhưng tệp tải về là tệp khác (cùng kích thước) → hash-mismatch, xóa tệp", async () => {
    const k = keys();
    const swapped = Buffer.from(installer);
    swapped[100] ^= 0xff;
    serve(signed(k, mf()), swapped);
    const s = svc({ publicKey: k.raw });
    await s.check();
    expect(await s.download()).toMatchObject({ state: "error", code: "hash-mismatch" });
    expect(readdirSync(dir)).toEqual([]);
  });
  it("tệp tải về khác kích thước → size-mismatch, xóa tệp", async () => {
    const k = keys();
    serve(signed(k, mf()), Buffer.concat([installer, Buffer.from("thêm")]));
    const s = svc({ publicKey: k.raw });
    await s.check();
    expect(await s.download()).toMatchObject({ state: "error", code: "size-mismatch" });
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("make-update-manifest: không ký chuỗi nhập nhằng", () => {
  it("buildManifest ném lỗi khi url chứa xuống dòng", () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-bm-"));
    const file = join(dir, "a.exe");
    writeFileSync(file, "x");
    const { privateKey } = generateKeyPairSync("ed25519");
    const pem = privateKey.export({ format: "pem", type: "pkcs8" });
    expect(() => buildManifest({ file, version: "0.2.0", url: "https://a/a.exe\nb", signingKeyPem: pem })).toThrow();
    rmSync(dir, { recursive: true, force: true });
  });
});

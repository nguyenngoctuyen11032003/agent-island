import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UPDATE_ALLOWED_HOSTS } from "../../src/core/update-config";
import { canonicalPayload, type UpdateManifest } from "../../src/core/update-verify";
import { UpdateService, type SeenStore } from "../../src/main/updater";
import { createFileSeenStore } from "../../src/main/updater/state-store";
import { DAY, EXE, H, installer, iso, keys, makeService, serve, signed, startFeed, v2Manifest, type Feed } from "./v2-helpers";

/**
 * Kịch bản tấn công/kiểm tra vào luồng cập nhật manifest v2 (prompt 14.1) chạy trên máy chủ giả 127.0.0.1.
 * Mọi khóa Ed25519 sinh tạm trong test; không có khóa thật.
 */

let f: Feed;
let dir = "";
beforeEach(async () => { f = await startFeed(); dir = mkdtempSync(join(tmpdir(), "ai-v2-")); });
afterEach(async () => { await f.close(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });

const mf = (over: Partial<UpdateManifest> = {}) => v2Manifest(`${f.base}${EXE}`, over);
const seenFile = () => join(dir, "update-seen.json");
const code = (s: { state: string }) => (s as { code?: string }).code;

describe("v2: chấp nhận bản hợp lệ", () => {
  it("khóa đúng + v2 hợp lệ → available, signature valid, scheme 2, không cảnh báo", async () => {
    const k = keys();
    serve(f, signed(k, mf()));
    const st = await makeService(f, dir, { publicKey: k.raw }).s.check();
    expect(st).toMatchObject({ state: "available", signature: "valid", scheme: 2, version: "0.2.0", notes: "Sửa lỗi\ndòng hai" });
    expect((st as { warnings?: unknown }).warnings).toBeUndefined();
  });
  it("chưa cấu hình khóa: v2 vẫn chạy (chỉ SHA-256), nhưng manifest hết hạn vẫn bị từ chối", async () => {
    serve(f, mf());
    expect(await makeService(f, dir).s.check()).toMatchObject({ state: "available", signature: "not-configured", scheme: 2 });
    serve(f, mf({ releasedAt: iso(Date.now() - 40 * DAY), expiresAt: iso(Date.now() - DAY) }));
    expect(await makeService(f, dir).s.check()).toMatchObject({ state: "error", code: "expired" });
  });
  it("chưa có khóa: seq KHÔNG được ghi (dữ liệu chưa xác thực không được đầu độc trạng thái)", async () => {
    serve(f, mf({ seq: 999_999 }));
    await makeService(f, dir, { seenStore: createFileSeenStore(seenFile()) }).s.check();
    expect(existsSync(seenFile())).toBe(false);
  });
});

describe("v2: sửa manifest giữa đường (đã ký rồi mới sửa) → bad-signature", () => {
  const k = keys();
  const cases: Array<[string, Partial<UpdateManifest>]> = [
    ["version", { version: "0.2.1" }],
    ["url", {}],
    ["sha256", { sha256: "c".repeat(64) }],
    ["size", { size: installer.length + 1 }],
    ["notes", { notes: "Tải bản này ngay: http://evil" }],
    ["seq", { seq: 101 }],
    ["expiresAt (kéo dài hạn)", {}],
    ["releasedAt", {}],
  ];
  it.each(cases)("đổi %s", async (name, patch) => {
    const good = signed(k, mf());
    const tamper: Partial<UpdateManifest> = { ...patch };
    if (name === "url") tamper.url = `${f.base}/Other.exe`;
    if (name.startsWith("expiresAt")) tamper.expiresAt = iso(Date.parse(good.expiresAt!) + 5 * DAY);
    if (name === "releasedAt") tamper.releasedAt = iso(Date.parse(good.releasedAt!) + 1000);
    serve(f, { ...good, ...tamper });
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check(), name).toMatchObject({ state: "error", code: "bad-signature" });
  });
  it("xóa notes khỏi manifest đã ký, hoặc thêm notes vào manifest ký không có notes → bad-signature", async () => {
    const withNotes = signed(k, mf());
    const { notes: _n, ...stripped } = withNotes;
    serve(f, stripped);
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ code: "bad-signature" });
    const noNotes = mf(); delete noNotes.notes;
    serve(f, { ...signed(k, noNotes), notes: "thêm" });
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ code: "bad-signature" });
  });
  it("chữ ký chắp rác base64 / cắt bớt / xuống dòng → từ chối", async () => {
    const good = signed(k, mf());
    for (const sig of [good.sig + "!!!", good.sig!.slice(0, 50), good.sig + "\n", good.sig!.replace(/.$/, "") + "\r\n", ""]) {
      serve(f, { ...good, sig });
      const st = await makeService(f, dir, { publicKey: k.raw }).s.check();
      expect(st.state).toBe("error");
      expect(["bad-signature", "bad-manifest"]).toContain(code(st));
    }
  });
  it("thiếu chữ ký khi đã cấu hình khóa; chữ ký của khóa khác → bad-signature", async () => {
    serve(f, mf());
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ code: "bad-signature" });
    serve(f, signed(keys(), mf()));
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ code: "bad-signature" });
  });
  it("trường chứa xuống dòng bị từ chối ngay ở bước đọc manifest (version/url/expiresAt)", async () => {
    for (const patch of [{ version: "0.2.0\n9.9.9" }, { url: `${f.base}${EXE}\n${H}` }, { expiresAt: iso(Date.now() + DAY) + "\n" }, { releasedAt: iso(Date.now() - DAY) + "\r" }]) {
      serve(f, { ...mf(), ...patch, sig: "QUJD" });
      expect(await makeService(f, dir, { publicKey: k.raw }).s.check(), JSON.stringify(patch)).toMatchObject({ state: "error", code: "bad-manifest" });
    }
  });
  it("sai đã ký: ký thật rồi, seq của kẻ tấn công KHÔNG được ghi nhớ (không đầu độc)", async () => {
    const store = createFileSeenStore(seenFile());
    serve(f, { ...signed(k, mf({ seq: 5 })), seq: 10 ** 9 });
    expect(await makeService(f, dir, { publicKey: k.raw, seenStore: store }).s.check()).toMatchObject({ code: "bad-signature" });
    expect(existsSync(seenFile())).toBe(false);
    serve(f, signed(k, mf({ seq: 5 })));
    expect(await makeService(f, dir, { publicKey: k.raw, seenStore: store }).s.check()).toMatchObject({ state: "available" });
  });
});

describe("v2↔v1: hạ cấp lược đồ", () => {
  const k = keys();
  const v1Signed = (over: Partial<UpdateManifest> = {}) => {
    const m: UpdateManifest = { version: "0.2.0", url: `${f.base}${EXE}`, sha256: H, size: installer.length, ...over };
    return { ...m, sig: k.signWith(canonicalPayload(m)) };
  };
  it("v1 hợp lệ khi chưa từng thấy v2 → vẫn kiểm đúng như trước, kèm cảnh báo 'legacy-scheme'", async () => {
    serve(f, v1Signed());
    const st = await makeService(f, dir, { publicKey: k.raw }).s.check();
    expect(st).toMatchObject({ state: "available", signature: "valid", scheme: 1, warnings: ["legacy-scheme"] });
    const h = makeService(f, dir, { publicKey: k.raw });
    await h.s.check();
    expect(await h.s.download()).toMatchObject({ state: "ready", warnings: ["legacy-scheme"] });
  });
  it("ĐÃ thấy v2 → manifest v1 cũ (đúng chữ ký, nhưng không có seq/hạn) bị chặn: scheme-downgrade", async () => {
    const store = createFileSeenStore(seenFile());
    serve(f, signed(k, mf({ seq: 7 })));
    expect(await makeService(f, dir, { publicKey: k.raw, seenStore: store }).s.check()).toMatchObject({ state: "available", scheme: 2 });
    serve(f, v1Signed());
    const st = await makeService(f, dir, { publicKey: k.raw, seenStore: store }).s.check();
    expect(st).toMatchObject({ state: "error", code: "scheme-downgrade" });
  });
  it("kẻ tấn công đổi scheme v2 → v1 trên manifest đã ký v2 để bỏ seq/expiresAt: chữ ký hỏng, cả khi app chưa thấy v2", async () => {
    const good = signed(k, mf({ seq: 3 }));
    const { seq: _s, expiresAt: _e, ...asV1 } = good;
    serve(f, { ...asV1, scheme: "agent-island-update/1" });
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ code: "bad-signature" });
    const { scheme: _sc, ...bare } = asV1; // bỏ luôn trường scheme: hình dạng v1 thuần
    serve(f, bare);
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ code: "bad-signature" });
  });
  it("giữ seq/expiresAt nhưng đổi scheme sang v1 (để lọt qua) → từ chối vì nhập nhằng", async () => {
    const good = signed(k, mf());
    serve(f, { ...good, scheme: "agent-island-update/1" });
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ state: "error", code: "bad-manifest" });
    const { scheme: _x, ...noScheme } = good;
    serve(f, noScheme);
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ state: "error", code: "bad-manifest" });
  });
  it("minScheme = 2 (bản build đòi v2): v1 bị chặn ngay từ lần cài đầu, kể cả chưa thấy v2", async () => {
    serve(f, v1Signed());
    expect(await makeService(f, dir, { publicKey: k.raw, minScheme: 2 }).s.check()).toMatchObject({ code: "scheme-downgrade" });
  });
  it("lược đồ chưa biết → unsupported-scheme (không bị coi là v1)", async () => {
    serve(f, { ...signed(k, mf()), scheme: "agent-island-update/3" });
    expect(await makeService(f, dir, { publicKey: k.raw }).s.check()).toMatchObject({ code: "unsupported-scheme" });
  });
});

describe("chống phát lại (seq)", () => {
  const k = keys();
  const run = (store: SeenStore, over: Partial<UpdateManifest> = {}, opts: Parameters<UpdateService["check"]>[0] = {}) => {
    serve(f, signed(k, mf(over)));
    return makeService(f, dir, { publicKey: k.raw, seenStore: store }).s.check(opts);
  };
  it("seq cũ hơn đã thấy → replay; seq mới hơn → ok; trạng thái bền qua lần khởi động lại (tệp)", async () => {
    await run(createFileSeenStore(seenFile()), { seq: 10 });
    // "khởi động lại": kho mới đọc cùng tệp
    expect(await run(createFileSeenStore(seenFile()), { seq: 9 })).toMatchObject({ state: "error", code: "replay" });
    expect(await run(createFileSeenStore(seenFile()), { seq: 11 })).toMatchObject({ state: "available" });
    expect(await run(createFileSeenStore(seenFile()), { seq: 10 })).toMatchObject({ code: "replay" });
  });
  it("cùng seq + cùng bản (kiểm định kỳ khi còn đang chờ cập nhật) → ok; cùng seq nhưng nội dung khác → replay", async () => {
    const store = createFileSeenStore(seenFile());
    expect(await run(store, { seq: 10 })).toMatchObject({ state: "available" });
    expect(await run(store, { seq: 10 })).toMatchObject({ state: "available" });
    expect(await run(store, { seq: 10, sha256: "d".repeat(64) })).toMatchObject({ code: "replay" });
    expect(await run(store, { seq: 10, version: "0.3.0" })).toMatchObject({ code: "replay" });
  });
  it("manifest làm mới (cùng bản, seq cao hơn, hạn mới) → ok, chỉ là up-to-date khi đã ở bản đó", async () => {
    const store = createFileSeenStore(seenFile());
    await run(store, { seq: 10 });
    expect(await run(store, { seq: 11, expiresAt: iso(Date.now() + 60 * DAY) })).toMatchObject({ state: "available" });
  });
  it("replay vẫn bị chặn dù phiên bản trong manifest cũ vẫn cao hơn bản đang chạy (đúng điều version-only không chống được)", async () => {
    const store = createFileSeenStore(seenFile());
    await run(store, { seq: 50, version: "0.3.0" });
    const st = await run(store, { seq: 20, version: "0.2.0" });
    expect(st).toMatchObject({ state: "error", code: "replay" });
  });
  it("người dùng tự chọn cài lại: reinstall bỏ qua seq và cho phép cùng phiên bản, nhưng vẫn bắt buộc chữ ký/hạn dùng", async () => {
    const store = createFileSeenStore(seenFile());
    await run(store, { seq: 50 });
    expect(await run(store, { seq: 3 })).toMatchObject({ code: "replay" });
    expect(await run(store, { seq: 3 }, { reinstall: true })).toMatchObject({ state: "available", signature: "valid" });
    // cùng phiên bản đang chạy: bình thường up-to-date, reinstall thì cho cài lại
    serve(f, signed(k, mf({ seq: 60 })));
    const same = (opts = {}) => makeService(f, dir, { publicKey: k.raw, seenStore: store, currentVersion: "0.2.0" }).s.check(opts);
    expect(await same()).toMatchObject({ state: "up-to-date" });
    expect(await same({ reinstall: true })).toMatchObject({ state: "available", version: "0.2.0" });
    // reinstall KHÔNG vượt qua hết hạn / sai chữ ký
    serve(f, signed(k, mf({ seq: 61, releasedAt: iso(Date.now() - 40 * DAY), expiresAt: iso(Date.now() - DAY) })));
    expect(await same({ reinstall: true })).toMatchObject({ code: "expired" });
    serve(f, signed(keys(), mf({ seq: 62 })));
    expect(await same({ reinstall: true })).toMatchObject({ code: "bad-signature" });
  });
  it("tệp trạng thái ghi nguyên tử: không để lại tệp tạm, nội dung là JSON hợp lệ", async () => {
    await run(createFileSeenStore(seenFile()), { seq: 4 });
    expect(readdirSync(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    expect(JSON.parse(readFileSync(seenFile(), "utf8"))).toMatchObject({ v: 1, maxScheme: 2, seen: { primary: { seq: 4, version: "0.2.0" } } });
  });
  it("tệp trạng thái hỏng → coi như chưa thấy gì (báo qua onCorrupt), không làm hỏng app", async () => {
    writeFileSync(seenFile(), "{ không phải json");
    let corrupt = 0;
    expect(await run(createFileSeenStore(seenFile(), () => corrupt++), { seq: 2 })).toMatchObject({ state: "available" });
    expect(corrupt).toBe(1);
  });
  it("không ghi được trạng thái → từ chối (io), không cập nhật khi mất bảo vệ chống phát lại", async () => {
    const bad: SeenStore = { load: () => ({ v: 1, maxScheme: 1, seen: {}, retired: [], maxNow: 0 }), save: () => { throw new Error("đĩa đầy"); } };
    expect(await run(bad, { seq: 2 })).toMatchObject({ state: "error", code: "io" });
  });
});

describe("hạn dùng và đồng hồ", () => {
  const k = keys();
  const go = (over: Partial<UpdateManifest>, deps: Partial<ConstructorParameters<typeof UpdateService>[0]> = {}) => {
    serve(f, signed(k, mf(over)));
    return makeService(f, dir, { publicKey: k.raw, ...deps }).s.check();
  };
  it("hết hạn → expired (không có bản nào được đưa ra)", async () => {
    const st = await go({ releasedAt: iso(Date.now() - 50 * DAY), expiresAt: iso(Date.now() - 60_000) });
    expect(st).toMatchObject({ state: "error", code: "expired" });
  });
  it("hạn quá xa (91 ngày sau releasedAt) → bad-validity; đúng 90 ngày → ok; hạn trước ngày phát hành → bad-validity", async () => {
    const rel = Date.now() - 3_600_000;
    expect(await go({ releasedAt: iso(rel), expiresAt: iso(rel + 91 * DAY) })).toMatchObject({ code: "bad-validity" });
    expect(await go({ releasedAt: iso(rel), expiresAt: iso(rel + 90 * DAY) })).toMatchObject({ state: "available" });
    expect(await go({ releasedAt: iso(rel), expiresAt: iso(rel - DAY) })).toMatchObject({ code: "bad-validity" });
  });
  it("đồng hồ máy lệch (nhanh hoặc chậm 3 ngày so với máy chủ) → clock-skew rõ ràng, không âm thầm chấp nhận", async () => {
    for (const shift of [3 * DAY, -3 * DAY]) {
      const st = await go({}, { now: () => Date.now() + shift });
      expect(st, String(shift)).toMatchObject({ state: "error", code: "clock-skew" });
      expect((st as { message: string }).message).toMatch(/đồng hồ/i);
    }
  });
  it("ngày phát hành nằm ở tương lai (> 1 ngày) → clock-skew", async () => {
    expect(await go({ releasedAt: iso(Date.now() + 3 * DAY), expiresAt: iso(Date.now() + 30 * DAY) })).toMatchObject({ code: "clock-skew" });
  });
  it("đồng hồ bị chỉnh lùi sau khi đã xác thực một bản → clock-skew (không dùng đồng hồ lùi để kéo dài hạn)", async () => {
    const store = createFileSeenStore(seenFile());
    const T = Date.now();
    serve(f, signed(k, mf({ seq: 5 })));
    await makeService(f, dir, { publicKey: k.raw, seenStore: store }).s.check();
    // máy chủ (header Date) cũng nói giờ lùi, để chỉ còn kiểm tra "lùi so với lần trước" kích hoạt
    f.routes["/latest.json"]!.headers = { date: new Date(T - 3 * DAY).toUTCString() };
    const back = () => T - 3 * DAY;
    const st = await makeService(f, dir, { publicKey: k.raw, seenStore: store, now: back }).s.check();
    expect(st).toMatchObject({ state: "error", code: "clock-skew" });
    expect((st as { message: string }).message).toMatch(/chỉnh lùi/);
  });
});

describe("bộ khóa chính + phụ và xoay khóa (qua UpdateService)", () => {
  const p = keys(), b = keys();
  const go = (k: ReturnType<typeof keys>, over: Partial<UpdateManifest>, deps: Partial<ConstructorParameters<typeof UpdateService>[0]> = {}) => {
    serve(f, signed(k, mf(over)));
    return makeService(f, dir, { publicKey: p.raw, backupPublicKey: b.raw, ...deps }).s.check();
  };
  it("ký bằng khóa chính hoặc khóa phụ đều hợp lệ; khóa thứ ba bị từ chối", async () => {
    expect(await go(p, {})).toMatchObject({ state: "available", signature: "valid" });
    expect(await go(b, {})).toMatchObject({ state: "available", signature: "valid" });
    expect(await go(keys(), {})).toMatchObject({ code: "bad-signature" });
  });
  it("xoay khóa: sau khi nhận một bản ký bằng khóa PHỤ, app thu hồi khóa chính (bản ký bằng khóa chính cũ/lộ bị từ chối)", async () => {
    const store = createFileSeenStore(seenFile());
    expect(await go(p, { seq: 5 }, { seenStore: store })).toMatchObject({ state: "available" });
    expect(await go(b, { seq: 6 }, { seenStore: store })).toMatchObject({ state: "available" });
    const st = await go(p, { seq: 7 }, { seenStore: store });
    expect(st).toMatchObject({ state: "error", code: "bad-signature" });
    expect((st as { message: string }).message).toMatch(/thu hồi/);
    expect(await go(b, { seq: 8 }, { seenStore: store })).toMatchObject({ state: "available" });
  });
  it("khóa chính bị lộ và kẻ tấn công ký seq khổng lồ: bản ký bằng khóa phụ vẫn qua (seq tách theo khóa)", async () => {
    const store = createFileSeenStore(seenFile());
    await go(p, { seq: 10 ** 12 }, { seenStore: store });
    expect(await go(b, { seq: 1 }, { seenStore: store })).toMatchObject({ state: "available" });
  });
  it("cấu hình khóa sai → bad-key, fail-closed: khóa phụ hỏng / trùng khóa chính / có khóa phụ mà thiếu khóa chính", async () => {
    serve(f, signed(p, mf()));
    expect(await makeService(f, dir, { publicKey: p.raw, backupPublicKey: "rác" }).s.check()).toMatchObject({ code: "bad-key" });
    expect(await makeService(f, dir, { publicKey: p.raw, backupPublicKey: p.raw }).s.check()).toMatchObject({ code: "bad-key" });
    expect(await makeService(f, dir, { publicKey: "", backupPublicKey: b.raw }).s.check()).toMatchObject({ code: "bad-key" });
    expect(f.hits).toEqual([]); // dừng trước khi chạm mạng
  });
});

describe("miền cố định và chuyển hướng", () => {
  const k = keys();
  const hosts = UPDATE_ALLOWED_HOSTS;
  const FEED = "https://github.com/o/r/releases/latest/download/latest.json";
  const URLX = "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe";
  const redirect = (to: string): Response => new Response(null, { status: 302, headers: { location: to } });
  const svc = (fetchImpl: typeof fetch, over: Partial<ConstructorParameters<typeof UpdateService>[0]> = {}) =>
    makeService(f, dir, { feedUrl: FEED, allowLoopbackHttp: false, allowedHosts: hosts, publicKey: k.raw, fetch: fetchImpl, ...over });

  it("feed chuyển hướng ra miền lạ → bị chặn, không đọc nội dung", async () => {
    let touched = false;
    const fx = (async (u: string) => { if (u.startsWith("https://evil.example")) { touched = true; return new Response("{}"); } return redirect("https://evil.example/latest.json"); }) as unknown as typeof fetch;
    expect(await svc(fx).s.check()).toMatchObject({ state: "error", code: "network" });
    expect(touched).toBe(false);
  });
  it("feed chuyển hướng sang http (hạ cấp giao thức) → bị chặn", async () => {
    const fx = (async () => redirect("http://github.com/o/r/latest.json")) as unknown as typeof fetch;
    expect(await svc(fx).s.check()).toMatchObject({ state: "error", code: "network" });
  });
  it("manifest trỏ trình cài ra miền lạ → bad-manifest (kể cả khi ký đúng)", async () => {
    const m = signed(k, v2Manifest("https://evil.example/Agent-Island-Setup-0.2.0.exe"));
    const fx = (async () => new Response(JSON.stringify(m))) as unknown as typeof fetch;
    expect(await svc(fx).s.check()).toMatchObject({ state: "error", code: "bad-manifest" });
  });
  it("tải trình cài bị chuyển hướng ra miền lạ → bị chặn, không để lại tệp", async () => {
    const m = signed(k, v2Manifest(URLX));
    const fx = (async (u: string) => {
      if (u === FEED) return new Response(JSON.stringify(m));
      if (u === URLX) return redirect("https://evil.example/Agent-Island-Setup-0.2.0.exe");
      return new Response(installer);
    }) as unknown as typeof fetch;
    const h = svc(fx);
    expect(await h.s.check()).toMatchObject({ state: "available" });
    expect(await h.s.download()).toMatchObject({ state: "error", code: "network", canRetryDownload: true });
    expect(readdirSync(dir)).toEqual([]);
  });
  it("chuyển hướng hợp lệ sang CDN của GitHub vẫn được (github.com → release-assets/objects.githubusercontent.com)", async () => {
    const m = signed(k, v2Manifest(URLX));
    const fx = (async (u: string) => {
      if (u === FEED) return redirect("https://github.com/o/r/releases/download/v0.2.0/latest.json");
      if (u === "https://github.com/o/r/releases/download/v0.2.0/latest.json") return redirect("https://release-assets.githubusercontent.com/x/latest.json");
      if (u === "https://release-assets.githubusercontent.com/x/latest.json") return new Response(JSON.stringify(m));
      if (u === URLX) return redirect("https://objects.githubusercontent.com/y/setup.exe");
      return new Response(installer, { headers: { "content-length": String(installer.length) } });
    }) as unknown as typeof fetch;
    const h = svc(fx);
    expect(await h.s.check()).toMatchObject({ state: "available", signature: "valid" });
    expect(await h.s.download()).toMatchObject({ state: "ready" });
  });
  it("cổng lạ trên miền hợp lệ (github.com:8443) và tên miền giống (github.com.evil, xgithub.com) bị từ chối", async () => {
    for (const u of ["https://github.com:8443/a/latest.json", "https://github.com.evil.example/latest.json", "https://xgithub.com/latest.json", "https://githubusercontent.com/latest.json", "https://raw.githubusercontent.com/o/r/main/latest.json"]) {
      const fx = (async () => new Response("{}")) as unknown as typeof fetch;
      expect(await svc(fx, { feedUrl: u }).s.check(), u).toMatchObject({ state: "error", code: "bad-feed" });
    }
  });
});

describe("tệp tải về bị thay (v2)", () => {
  const k = keys();
  it("cùng kích thước khác nội dung → hash-mismatch và xóa tệp; khác kích thước → size-mismatch", async () => {
    const swapped = Buffer.from(installer); swapped[7] ^= 0xff;
    serve(f, signed(k, mf()), swapped);
    const h = makeService(f, dir, { publicKey: k.raw });
    await h.s.check();
    expect(await h.s.download()).toMatchObject({ code: "hash-mismatch" });
    expect(readdirSync(dir)).toEqual([]);
    serve(f, signed(k, mf()), Buffer.concat([installer, Buffer.from("x")]));
    const h2 = makeService(f, dir, { publicKey: k.raw });
    await h2.s.check();
    expect(await h2.s.download()).toMatchObject({ code: "size-mismatch" });
  });
  it("tệp bị thay SAU khi tải → install() từ chối, không chạy trình cài", async () => {
    serve(f, signed(k, mf()));
    const h = makeService(f, dir, { publicKey: k.raw });
    await h.s.check(); await h.s.download();
    writeFileSync(join(dir, "Agent-Island-Setup-0.2.0.exe"), "tampered");
    expect(await h.s.install()).toMatchObject({ code: "hash-mismatch" });
    expect(h.launched).toEqual([]);
  });
});

describe("hoãn ('để sau') và báo trước khi cài", () => {
  const k = keys();
  it("không bao giờ tự tải hay tự cài: sau check chỉ có available, thư mục tải trống, không chạy trình cài", async () => {
    serve(f, signed(k, mf()));
    const h = makeService(f, dir, { publicKey: k.raw });
    await h.s.check();
    expect(readdirSync(dir)).toEqual([]);
    expect(h.launched).toEqual([]);
    expect(f.hits).not.toContain(EXE);
  });
  it("'Để sau' (dismiss) sau khi đã tải: giữ nguyên tệp, không cài; kiểm tra lại vẫn đề nghị cùng bản", async () => {
    serve(f, signed(k, mf()));
    const h = makeService(f, dir, { publicKey: k.raw });
    await h.s.check(); await h.s.download();
    expect(h.s.dismiss()).toMatchObject({ state: "idle" });
    expect(existsSync(join(dir, "Agent-Island-Setup-0.2.0.exe"))).toBe(true);
    expect(h.launched).toEqual([]);
    expect(h.quits()).toBe(0);
    expect(await h.s.check()).toMatchObject({ state: "available", version: "0.2.0" });
  });
  it("báo trước khi cài: người dùng hủy → không chạy trình cài, không thoát, quay lại trạng thái ready; đồng ý → cài", async () => {
    serve(f, signed(k, mf()));
    const asked: unknown[] = [];
    let answer = false;
    const prepared: unknown[] = [];
    const h = makeService(f, dir, {
      publicKey: k.raw,
      beforeInstall: (i) => { asked.push(i); return answer; },
      rollback: { prepareInstall: (i) => prepared.push(i), noteCurrent: () => {}, canRollbackTo: () => true },
    });
    await h.s.check(); await h.s.download();
    expect(await h.s.install()).toMatchObject({ state: "ready" });
    expect(h.launched).toEqual([]);
    expect(h.quits()).toBe(0);
    expect(prepared).toEqual([]);
    expect(asked[0]).toMatchObject({ from: "0.1.0", to: "0.2.0", canRollback: true });
    answer = true;
    expect(await h.s.install()).toMatchObject({ state: "installing" });
    expect(h.launched).toHaveLength(1);
    expect(h.quits()).toBe(1);
    expect(prepared).toEqual([{ from: "0.1.0", to: { version: "0.2.0", sha256: H, size: installer.length, url: `${f.base}${EXE}` } }]);
  });
});

describe("thủ công tự động end-to-end: script ký thật → máy chủ giả → check → download → verify → install", () => {
  it("manifest do scripts/make-update-manifest.mjs tạo (v2) đi trọn quy trình và bị chặn khi phát lại", async () => {
    // @ts-expect-error script .mjs không có khai báo kiểu
    const { buildManifest } = await import("../../scripts/make-update-manifest.mjs");
    const { generateKeyPairSync } = await import("node:crypto");
    const pair = generateKeyPairSync("ed25519");
    const raw = (pair.publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(-32).toString("base64");
    const exe = join(dir, "build.exe");
    writeFileSync(exe, installer);
    const m = buildManifest({ file: exe, version: "0.2.0", url: `${f.base}${EXE}`, notes: "Ghi chú\nnhiều dòng", signingKeyPem: pair.privateKey.export({ format: "pem", type: "pkcs8" }), seq: 42 });
    expect(m.scheme).toBe("agent-island-update/2");
    serve(f, m);
    const store = createFileSeenStore(seenFile());
    const dl = join(dir, "dl");
    const h = makeService(f, dl, { publicKey: raw, seenStore: store });
    const st = await h.s.check();
    expect(st).toMatchObject({ state: "available", signature: "valid", scheme: 2, notes: "Ghi chú\nnhiều dòng" });
    expect(await h.s.download()).toMatchObject({ state: "ready", signature: "valid" });
    expect(await h.s.install()).toMatchObject({ state: "installing", version: "0.2.0" });
    expect(h.launched).toEqual([join(dl, "Agent-Island-Setup-0.2.0.exe")]);
    expect(h.quits()).toBe(1);
    expect(h.statuses.map((s) => s.state)).toEqual(expect.arrayContaining(["checking", "available", "downloading", "ready", "installing"]));
    // kẻ tấn công phát lại manifest cũ hơn (seq thấp, ký hợp lệ)
    const older = buildManifest({ file: exe, version: "0.2.0", url: `${f.base}${EXE}`, signingKeyPem: pair.privateKey.export({ format: "pem", type: "pkcs8" }), seq: 41 });
    serve(f, older);
    expect(await makeService(f, dl, { publicKey: raw, seenStore: store }).s.check()).toMatchObject({ state: "error", code: "replay" });
  });
});

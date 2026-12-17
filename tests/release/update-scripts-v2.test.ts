import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { buildManifest, refreshManifest } from "../../scripts/make-update-manifest.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { generateUpdateKey } from "../../scripts/gen-update-key.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { checkSigning, readConfiguredBackupKey } from "../../scripts/release-check.mjs";
import { parseManifest } from "../../src/core/update-verify";
import { matchKeySlot, verifyManifestSignature } from "../../src/main/updater";
import { DAY } from "./v2-helpers";

const MAKE = resolve(__dirname, "../../scripts/make-update-manifest.mjs");
const GEN = resolve(__dirname, "../../scripts/gen-update-key.mjs");
const URL_OK = "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe";
const T0 = Date.parse("2026-12-20T00:00:00.000Z");

let dirs: string[] = [];
const tmp = (p = "ai-s2-") => { const d = mkdtempSync(join(tmpdir(), p)); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); dirs = []; });

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { pem: privateKey.export({ format: "pem", type: "pkcs8" }) as string, pub: (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(-32).toString("base64") };
};
function installerIn(d: string) { const f = join(d, "Agent-Island-Setup-0.2.0.exe"); writeFileSync(f, "MZ installer bytes"); return f; }

describe("make-update-manifest: v2 mặc định", () => {
  it("mặc định phát v2 có scheme/seq/releasedAt/expiresAt; ký cả notes; app đọc và xác minh được", () => {
    const d = tmp(), k = pair();
    const m = buildManifest({ file: installerIn(d), version: "0.2.0", url: URL_OK, notes: "Dòng 1\nDòng 2", signingKeyPem: k.pem, releasedAt: new Date(T0).toISOString() });
    expect(m).toMatchObject({ scheme: "agent-island-update/2", seq: Math.floor(T0 / 1000), releasedAt: "2026-12-20T00:00:00.000Z", expiresAt: new Date(T0 + 60 * DAY).toISOString(), notes: "Dòng 1\nDòng 2" });
    const parsed = parseManifest(JSON.parse(JSON.stringify(m)));
    expect(parsed.ok && verifyManifestSignature(parsed.manifest, k.pub)).toBe(true);
    expect(parsed.ok && verifyManifestSignature({ ...parsed.manifest, notes: "khác" }, k.pub)).toBe(false);
  });
  it("--scheme 1 (cờ tương thích): phát lược đồ cũ, không có seq/expiresAt, vẫn ký được", () => {
    const d = tmp(), k = pair();
    const m = buildManifest({ file: installerIn(d), version: "0.2.0", url: URL_OK, signingKeyPem: k.pem, scheme: 1 });
    expect(m.scheme).toBeUndefined();
    expect(m.seq).toBeUndefined();
    expect(m.expiresAt).toBeUndefined();
    const parsed = parseManifest(JSON.parse(JSON.stringify(m)));
    expect(parsed.ok && verifyManifestSignature(parsed.manifest, k.pub)).toBe(true);
  });
  it("valid-days ngoài 1..90, seq sai, ngày sai → từ chối ngay ở script (không phát manifest app sẽ bác)", () => {
    const d = tmp(); const file = installerIn(d);
    for (const validDays of [0, 91, 1.5, -1, Number.NaN]) expect(() => buildManifest({ file, version: "0.2.0", url: URL_OK, validDays }), String(validDays)).toThrow();
    expect(() => buildManifest({ file, version: "0.2.0", url: URL_OK, validDays: 90 })).not.toThrow();
    expect(() => buildManifest({ file, version: "0.2.0", url: URL_OK, seq: 0 })).toThrow();
    expect(() => buildManifest({ file, version: "0.2.0", url: URL_OK, releasedAt: "không phải ngày" })).toThrow();
    expect(() => buildManifest({ file, version: "0.2.0", url: URL_OK, scheme: 3 })).toThrow();
  });
  it("không ký chuỗi nhập nhằng ngay cả khi không có khóa (url/version có xuống dòng)", () => {
    const d = tmp(); const file = installerIn(d);
    expect(() => buildManifest({ file, version: "0.2.0", url: URL_OK + "\n9" })).toThrow();
    expect(() => buildManifest({ file, version: "0.2.0\r", url: URL_OK })).toThrow();
  });
  it("seq mặc định tăng theo thời gian: hai lần phát hành cách nhau 1 giờ cho seq tăng", () => {
    const d = tmp(); const file = installerIn(d);
    const a = buildManifest({ file, version: "0.2.0", url: URL_OK, releasedAt: new Date(T0).toISOString() });
    const b = buildManifest({ file, version: "0.2.0", url: URL_OK, releasedAt: new Date(T0 + 3_600_000).toISOString() });
    expect(b.seq).toBeGreaterThan(a.seq);
  });
  it("--refresh: ký lại cùng bản với seq mới và hạn mới; từ chối seq không tăng", () => {
    const d = tmp(), k = pair(); const file = installerIn(d);
    const old = buildManifest({ file, version: "0.2.0", url: URL_OK, notes: "n", signingKeyPem: k.pem, releasedAt: new Date(T0).toISOString() });
    const r = refreshManifest({ previous: old, signingKeyPem: k.pem, releasedAt: new Date(T0 + 50 * DAY).toISOString(), validDays: 60 });
    expect(r).toMatchObject({ version: "0.2.0", sha256: old.sha256, size: old.size, url: old.url, notes: "n" });
    expect(r.seq).toBeGreaterThan(old.seq);
    expect(Date.parse(r.expiresAt)).toBe(T0 + 110 * DAY);
    const parsed = parseManifest(JSON.parse(JSON.stringify(r)));
    expect(parsed.ok && verifyManifestSignature(parsed.manifest, k.pub)).toBe(true);
    expect(() => refreshManifest({ previous: old, signingKeyPem: k.pem, releasedAt: new Date(T0).toISOString() })).toThrow(/seq/);
    expect(() => refreshManifest({ previous: { version: "1" }, signingKeyPem: k.pem })).toThrow();
  });
  it("CLI: tạo latest.json v2 ký bằng UPDATE_SIGNING_KEY; --valid-days 120 → mã thoát 1", () => {
    const d = tmp(), k = pair(); const file = installerIn(d);
    const out = join(d, "latest.json");
    const run = (extra: string[]) => spawnSync(process.execPath, [MAKE, "--file", file, "--version", "0.2.0", "--url", URL_OK, "--out", out, ...extra], { encoding: "utf8", env: { ...process.env, UPDATE_SIGNING_KEY: k.pem } });
    const r = run([]);
    expect(r.status).toBe(0);
    const m = JSON.parse(readFileSync(out, "utf8"));
    expect(m).toMatchObject({ scheme: "agent-island-update/2" });
    expect(m.sig).toBeTruthy();
    expect(r.stdout).toMatch(/v2/);
    expect(run(["--valid-days", "120"]).status).toBe(1);
    const v1 = run(["--scheme", "1"]);
    expect(v1.status).toBe(0);
    expect(JSON.parse(readFileSync(out, "utf8")).scheme).toBeUndefined();
    expect(run(["--scheme", "7"]).status).toBe(2);
  });
  it("CLI --refresh", () => {
    const d = tmp(), k = pair(); const file = installerIn(d);
    const out = join(d, "latest.json");
    const env = { ...process.env, UPDATE_SIGNING_KEY: k.pem };
    spawnSync(process.execPath, [MAKE, "--file", file, "--version", "0.2.0", "--url", URL_OK, "--out", out, "--released-at", new Date(Date.now() - 40 * DAY).toISOString()], { encoding: "utf8", env });
    const before = JSON.parse(readFileSync(out, "utf8"));
    const r = spawnSync(process.execPath, [MAKE, "--refresh", out], { encoding: "utf8", env });
    expect(r.status).toBe(0);
    const after = JSON.parse(readFileSync(out, "utf8"));
    expect(after.seq).toBeGreaterThan(before.seq);
    expect(Date.parse(after.expiresAt)).toBeGreaterThan(Date.parse(before.expiresAt));
    expect(after.sha256).toBe(before.sha256);
  });
});

describe("gen-update-key --backup", () => {
  it("in UPDATE_BACKUP_PUBLIC_KEY (không phải UPDATE_PUBLIC_KEY), cảnh báo cất offline; ghi tệp ngoài repo, vẫn từ chối trong repo", () => {
    const d = tmp(); const pem = join(d, "backup.pem");
    const r = spawnSync(process.execPath, [GEN, "--backup", pem], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/UPDATE_BACKUP_PUBLIC_KEY = "[A-Za-z0-9+/=]{44}"/);
    expect(r.stdout).not.toMatch(/\bUPDATE_PUBLIC_KEY\b/);
    expect(r.stdout).not.toMatch(/PRIVATE KEY/);
    expect(readFileSync(pem, "utf8")).toMatch(/BEGIN PRIVATE KEY/);
    const inRepo = spawnSync(process.execPath, [GEN, "--backup", resolve(__dirname, "../../khoa-phu-thu.pem")], { encoding: "utf8" });
    expect(inRepo.status).toBe(1);
  });
  it("không đường dẫn: khóa riêng ra stdout một lần, cảnh báo nhắc KHÔNG đặt vào CI; cờ lạ → mã 2", () => {
    const r = spawnSync(process.execPath, [GEN, "--backup"], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/OFFLINE/);
    expect(r.stderr).toMatch(/KHÔNG đặt khóa phụ vào/);
    expect(spawnSync(process.execPath, [GEN, "--backup", "--bậy"], { encoding: "utf8" }).status).toBe(2);
    expect(spawnSync(process.execPath, [GEN, "a.pem", "b.pem"], { encoding: "utf8" }).status).toBe(2);
  });
  it("khóa phụ sinh ra ký được và app nhận đúng là khóa PHỤ", () => {
    const main = generateUpdateKey(), bk = generateUpdateKey();
    const d = tmp();
    const m = buildManifest({ file: installerIn(d), version: "0.2.0", url: URL_OK, signingKeyPem: bk.privatePem });
    const parsed = parseManifest(JSON.parse(JSON.stringify(m)));
    expect(parsed.ok && matchKeySlot(parsed.manifest, { primary: main.publicKeyB64, backup: bk.publicKeyB64 })).toBe("backup");
  });
});

describe("release-check --manifest với v2 và khóa phụ", () => {
  function fakeRepo(primary: string, backup?: string) {
    const d = tmp("ai-rc2-");
    mkdirSync(join(d, "src", "main"), { recursive: true });
    writeFileSync(join(d, "src", "main", "updater.ts"), `export const UPDATE_PUBLIC_KEY = "${primary}";\n${backup === undefined ? "" : `export const UPDATE_BACKUP_PUBLIC_KEY = "${backup}";\n`}`);
    return d;
  }
  function manifestFile(d: string, over: Record<string, unknown> = {}, signingKeyPem?: string) {
    const m = { ...buildManifest({ file: installerIn(d), version: "0.2.0", url: URL_OK, signingKeyPem, releasedAt: new Date(T0).toISOString() }), ...over };
    // ký lại sau khi sửa trường để thử đúng một lỗi mỗi lần
    const p = join(d, "latest.json");
    writeFileSync(p, JSON.stringify(m));
    return p;
  }
  const now = T0 + DAY;

  it("v2 ký đúng khóa chính, có khóa phụ hợp lệ → đạt, không cảnh báo", () => {
    const p = pair(), b = pair(), d = fakeRepo(p.pub, b.pub);
    expect(checkSigning(manifestFile(d, {}, p.pem), d, now)).toEqual({ errors: [], warnings: [] });
  });
  it("ký bằng khóa PHỤ → đạt nhưng cảnh báo to về xoay khóa (khóa chính sẽ bị thu hồi)", () => {
    const p = pair(), b = pair(), d = fakeRepo(p.pub, b.pub);
    const r = checkSigning(manifestFile(d, {}, b.pem), d, now);
    expect(r.errors).toEqual([]);
    expect(r.warnings.join()).toMatch(/KHÓA PHỤ/);
  });
  it("ký bằng khóa thứ ba → CHẶN, thông báo nhắc cả khóa phụ", () => {
    const p = pair(), b = pair(), d = fakeRepo(p.pub, b.pub);
    expect(checkSigning(manifestFile(d, {}, pair().pem), d, now).errors.join()).toMatch(/KHÔNG khớp[^]*khóa phụ/);
  });
  it("khóa phụ khai báo mà hỏng / trùng khóa chính / có khóa phụ mà thiếu khóa chính → CHẶN", () => {
    const p = pair();
    let d = fakeRepo(p.pub, "abc");
    expect(checkSigning(manifestFile(d, {}, p.pem), d, now).errors.join()).toMatch(/UPDATE_BACKUP_PUBLIC_KEY hỏng/);
    d = fakeRepo(p.pub, p.pub);
    expect(checkSigning(manifestFile(d, {}, p.pem), d, now).errors.join()).toMatch(/trùng/);
    d = fakeRepo("", pair().pub);
    expect(checkSigning(manifestFile(d), d, now).errors.join()).toMatch(/còn trống/);
  });
  it("khóa chính đã điền, khóa phụ còn trống → cảnh báo không xoay được; cây mã cũ chưa có khai báo khóa phụ → im lặng", () => {
    const p = pair();
    let d = fakeRepo(p.pub, "");
    expect(checkSigning(manifestFile(d, {}, p.pem), d, now)).toMatchObject({ errors: [], warnings: [expect.stringMatching(/Chưa có khóa phụ/)] });
    d = fakeRepo(p.pub);
    expect(readConfiguredBackupKey(d)).toBeNull();
    expect(checkSigning(manifestFile(d, {}, p.pem), d, now)).toEqual({ errors: [], warnings: [] });
  });
  it.each([
    ["hết hạn", { expiresAt: new Date(T0 - DAY).toISOString() }, /expired/],
    ["hạn quá 90 ngày", { expiresAt: new Date(T0 + 91 * DAY).toISOString() }, /90 ngày/],
    ["hạn không sau ngày phát hành", { expiresAt: new Date(T0).toISOString() }, /không sau/],
    ["thiếu seq", { seq: undefined }, /seq/],
    ["seq = 0", { seq: 0 }, /seq/],
    ["releasedAt sai dạng", { releasedAt: "20/12/2026" }, /releasedAt/],
    ["lược đồ lạ", { scheme: "agent-island-update/9" }, /lược đồ lạ/],
  ])("v2 %s → CHẶN (kể cả khi chưa cấu hình khóa)", (_n, over, re) => {
    const d = fakeRepo("");
    expect(checkSigning(manifestFile(d, over as Record<string, unknown>), d, now).errors.join()).toMatch(re as RegExp);
  });
  it("v2 sắp hết hạn (< 14 ngày) → cảnh báo làm mới; v1 khi có khóa → cảnh báo lược đồ cũ; v1 mang seq → CHẶN", () => {
    const p = pair(), d = fakeRepo(p.pub);
    expect(checkSigning(manifestFile(d, {}, p.pem), d, T0 + 50 * DAY).warnings.join()).toMatch(/làm mới/);
    const v1 = buildManifest({ file: installerIn(d), version: "0.2.0", url: URL_OK, signingKeyPem: p.pem, scheme: 1 });
    const pth = join(d, "v1.json");
    writeFileSync(pth, JSON.stringify(v1));
    expect(checkSigning(pth, d, now).warnings.join()).toMatch(/lược đồ cũ v1/);
    writeFileSync(pth, JSON.stringify({ ...v1, seq: 3 }));
    expect(checkSigning(pth, d, now).errors.join()).toMatch(/nhập nhằng/);
  });
});

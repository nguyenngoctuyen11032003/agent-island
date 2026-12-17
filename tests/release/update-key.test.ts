import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { generateUpdateKey, isInside, REPO_ROOT } from "../../scripts/gen-update-key.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { buildManifest } from "../../scripts/make-update-manifest.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { checkSigning } from "../../scripts/release-check.mjs";
import { parseManifest } from "../../src/core/update-verify";
import { parsePublicKey, verifyManifestSignature } from "../../src/main/updater";

const SCRIPT = resolve(__dirname, "../../scripts/gen-update-key.mjs");
const TARGET = "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe";
const run = (args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
const pubOf = (stdout: string) => /UPDATE_PUBLIC_KEY = "([^"]+)"/.exec(stdout)?.[1] ?? "";

let dirs: string[] = [];
const tmp = (p = "ai-key-") => { const d = mkdtempSync(join(tmpdir(), p)); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); dirs = []; });

function installerIn(dir: string) {
  const f = join(dir, "Agent-Island-Setup-0.2.0.exe");
  writeFileSync(f, "MZ installer bytes");
  return f;
}

describe("gen-update-key", () => {
  it("round-trip: gen → ký bằng make-update-manifest → app xác minh thành công", () => {
    const d = tmp();
    const pem = join(d, "key.pem");
    const r = run([pem]);
    expect(r.status).toBe(0);
    const pub = pubOf(r.stdout);
    expect(parsePublicKey(pub).ok).toBe(true);
    const m = buildManifest({ file: installerIn(d), version: "0.2.0", url: TARGET, signingKeyPem: readFileSync(pem, "utf8") });
    const parsed = parseManifest(JSON.parse(JSON.stringify(m)));
    expect(parsed.ok && verifyManifestSignature(parsed.manifest, pub)).toBe(true);
    // khóa của lần sinh khác không xác minh được
    expect(parsed.ok && verifyManifestSignature(parsed.manifest, generateUpdateKey().publicKeyB64)).toBe(false);
  });
  it("khóa riêng không xuất hiện trên stdout khi ghi ra tệp; tệp là PKCS#8 PEM", () => {
    const d = tmp();
    const pem = join(d, "key.pem");
    const r = run([pem]);
    expect(r.stdout).not.toMatch(/PRIVATE KEY/);
    expect(readFileSync(pem, "utf8")).toMatch(/^-----BEGIN PRIVATE KEY-----/);
  });
  it("không ghi đè tệp đã có", () => {
    const d = tmp();
    const pem = join(d, "key.pem");
    writeFileSync(pem, "giữ nguyên");
    expect(run([pem]).status).toBe(1);
    expect(readFileSync(pem, "utf8")).toBe("giữ nguyên");
  });
  it("TỪ CHỐI ghi khóa riêng vào thư mục repo (đường dẫn tương đối, tuyệt đối, thư mục con chưa tồn tại)", () => {
    const targets = [join(REPO_ROOT, "update-key-test.pem"), join(REPO_ROOT, "docs", "update-key-test.pem"), join(REPO_ROOT, "chua-co-thu-muc", "sâu", "k.pem")];
    for (const t of targets) {
      const r = run([t]);
      expect(r.status, t).toBe(1);
      expect(r.stderr).toMatch(/trong thư mục repo/);
      expect(existsSync(t), t).toBe(false);
    }
    const rel = spawnSync(process.execPath, [SCRIPT, "tuong-doi.pem"], { encoding: "utf8", cwd: REPO_ROOT });
    expect(rel.status).toBe(1);
    expect(existsSync(join(REPO_ROOT, "tuong-doi.pem"))).toBe(false);
  });
  it("isInside: nhận ra đường dẫn trong/ngoài repo, kể cả '..' và tiền tố tên tương tự", () => {
    expect(isInside(join(REPO_ROOT, "a", "b.pem"))).toBe(true);
    expect(isInside(join(REPO_ROOT, "x", "..", "k.pem"))).toBe(true);
    expect(isInside(join(REPO_ROOT, "..", "ngoai.pem"))).toBe(false);
    expect(isInside(`${REPO_ROOT}-khac${"/"}k.pem`)).toBe(false);
    expect(isInside(join(tmpdir(), "k.pem"))).toBe(false);
  });
  it("không đường dẫn: in khóa riêng ra stdout một lần kèm cảnh báo (stderr), không tạo tệp", () => {
    const r = run([]);
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/CẢNH BÁO/);
    const pem = /-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/.exec(r.stdout)?.[0];
    expect(pem).toBeTruthy();
    const d = tmp();
    const m = buildManifest({ file: installerIn(d), version: "0.2.0", url: TARGET, signingKeyPem: pem });
    const parsed = parseManifest(JSON.parse(JSON.stringify(m)));
    expect(parsed.ok && verifyManifestSignature(parsed.manifest, pubOf(r.stdout))).toBe(true);
  });
  it("tùy chọn lạ → mã thoát 2, không sinh khóa", () => {
    const r = run(["--help"]);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
  });
  it("mỗi lần chạy ra cặp khóa khác nhau", () => {
    expect(generateUpdateKey().publicKeyB64).not.toBe(generateUpdateKey().publicKeyB64);
  });
});

describe("release-check --manifest (chốt chặn trước khi phát hành)", () => {
  function fakeRepo(publicKey: string) {
    const d = tmp("ai-rc-");
    mkdirSync(join(d, "src", "main"), { recursive: true });
    writeFileSync(join(d, "src", "main", "updater.ts"), `export const UPDATE_PUBLIC_KEY = "${publicKey}";\n`);
    return d;
  }
  function manifestFile(d: string, signingKeyPem?: string) {
    const m = buildManifest({ file: installerIn(d), version: "0.2.0", url: TARGET, signingKeyPem });
    const p = join(d, "latest.json");
    writeFileSync(p, JSON.stringify(m));
    return p;
  }
  const pair = () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    return { pem: privateKey.export({ format: "pem", type: "pkcs8" }) as string, pub: (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(-32).toString("base64") };
  };

  it("chưa cấu hình khóa trong app → cho phát hành (có cảnh báo), dù có ký hay không", () => {
    const d = fakeRepo("");
    expect(checkSigning(manifestFile(d), d)).toMatchObject({ errors: [], warnings: [expect.stringMatching(/chưa ký|còn trống/)] });
    expect(checkSigning(manifestFile(d, pair().pem), d).errors).toEqual([]);
  });
  it("đã cấu hình khóa + ký đúng khóa → đạt", () => {
    const k = pair();
    const d = fakeRepo(k.pub);
    expect(checkSigning(manifestFile(d, k.pem), d)).toEqual({ errors: [], warnings: [] });
  });
  it("đã cấu hình khóa mà thiếu secret ký (manifest không có sig) → CHẶN", () => {
    const d = fakeRepo(pair().pub);
    expect(checkSigning(manifestFile(d), d).errors.join()).toMatch(/KHÔNG có chữ ký/);
  });
  it("secret là khóa khác với khóa công khai trong app → CHẶN", () => {
    const d = fakeRepo(pair().pub);
    expect(checkSigning(manifestFile(d, pair().pem), d).errors.join()).toMatch(/KHÔNG khớp/);
  });
  it("khóa công khai trong app hỏng → CHẶN", () => {
    const d = fakeRepo("abc");
    expect(checkSigning(manifestFile(d, pair().pem), d).errors.join()).toMatch(/hỏng/);
  });
});

describe("release.yml", () => {
  const yml = readFileSync(resolve(__dirname, "../../.github/workflows/release.yml"), "utf8");
  it("truyền secret UPDATE_SIGNING_KEY cho bước tạo latest.json và chạy chốt chặn trước khi tạo Release", () => {
    expect(yml).toMatch(/UPDATE_SIGNING_KEY:\s*\$\{\{\s*secrets\.UPDATE_SIGNING_KEY\s*\}\}/);
    const iManifest = yml.indexOf("make-update-manifest.mjs");
    const iGuard = yml.indexOf("release-check.mjs --manifest");
    const iRelease = yml.indexOf("gh release create");
    expect(iManifest).toBeGreaterThan(-1);
    expect(iGuard).toBeGreaterThan(iManifest);
    expect(iRelease).toBeGreaterThan(iGuard);
  });
  it("thiếu secret vẫn phát hành (không có bước nào bắt buộc secret), và ghi rõ bản chưa ký", () => {
    expect(yml).not.toMatch(/exit 1/);
    expect(yml).toMatch(/\[ -z "\$UPDATE_SIGNING_KEY" \]/);
    expect(yml).toMatch(/CHƯA ký Ed25519/);
  });
});

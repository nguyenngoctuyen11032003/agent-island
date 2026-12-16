import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { buildManifest, canonicalPayload as scriptPayload } from "../../scripts/make-update-manifest.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { checkRelease } from "../../scripts/release-check.mjs";
import { canonicalPayload, parseManifest } from "../../src/core/update-verify";
import { verifyManifestSignature } from "../../src/main/updater";

let dir = "";
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });

describe("make-update-manifest", () => {
  it("canonicalPayload của script trùng với app", () => {
    const m = { version: "1.2.3", url: "https://x/y.exe", sha256: "a".repeat(64), size: 9 };
    expect(scriptPayload(m)).toBe(canonicalPayload(m));
  });
  it("manifest có ký được app chấp nhận và kiểm chữ ký đúng", () => {
    dir = mkdtempSync(join(tmpdir(), "ai-man-"));
    const file = join(dir, "Agent-Island-Setup-0.2.0.exe");
    writeFileSync(file, "MZ installer");
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const m = buildManifest({ file, version: "0.2.0", url: "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe", notes: "n", signingKeyPem: privateKey.export({ format: "pem", type: "pkcs8" }) });
    const parsed = parseManifest(JSON.parse(JSON.stringify(m)));
    expect(parsed.ok).toBe(true);
    const raw = (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(-32).toString("base64");
    expect(parsed.ok && verifyManifestSignature(parsed.manifest, raw)).toBe(true);
    expect(m.size).toBe(12);
  });
  it("không có khóa → không có sig", () => {
    dir = mkdtempSync(join(tmpdir(), "ai-man-"));
    const file = join(dir, "a.exe");
    writeFileSync(file, "x");
    expect(buildManifest({ file, version: "0.2.0", url: "https://a/a.exe" }).sig).toBeUndefined();
  });
});

describe("release-check", () => {
  function repo(version: string, notes?: string) {
    dir = mkdtempSync(join(tmpdir(), "ai-rel-"));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version }));
    mkdirSync(join(dir, "docs", "releases"), { recursive: true });
    if (notes !== undefined) writeFileSync(join(dir, "docs", "releases", `v${version}.md`), notes);
    return dir;
  }
  it("đạt khi tag = version và có ghi chú", () => {
    expect(checkRelease("v0.2.0", repo("0.2.0", "# Agent Island 0.2.0\n\nSửa lỗi cập nhật."))).toEqual([]);
  });
  it("báo lỗi khi tag lệch version, thiếu ghi chú, hay còn TODO", () => {
    expect(checkRelease("v0.3.0", repo("0.2.0", "# Agent Island 0.2.0\n\nSửa lỗi cập nhật.")).join()).toMatch(/khác version/);
    expect(checkRelease("v0.2.0", repo("0.2.0")).join()).toMatch(/Thiếu ghi chú/);
    expect(checkRelease("v0.2.0", repo("0.2.0", "# 0.2.0\n\nTODO viết ghi chú ở đây")).join()).toMatch(/TODO/);
    expect(checkRelease("0.2.0", repo("0.2.0", "# Agent Island 0.2.0\n\nSửa lỗi.")).join()).toMatch(/không đúng dạng/);
  });
});

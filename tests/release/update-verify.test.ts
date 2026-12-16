import { describe, expect, it } from "vitest";
import { canonicalPayload, checkUrl, decideUpdate, hashMatches, MAX_INSTALLER_BYTES, parseManifest, parseSha256File } from "../../src/core/update-verify";

const H = "a".repeat(64);
const good = { version: "0.2.0", url: "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe", sha256: H, size: 1000 };

describe("parseManifest", () => {
  it("nhận manifest hợp lệ, chuẩn hóa hash về chữ thường", () => {
    const r = parseManifest({ ...good, sha256: H.toUpperCase(), notes: "Sửa lỗi", releasedAt: "2026-12-01T00:00:00Z", sig: "QUJD" });
    expect(r).toEqual({ ok: true, manifest: { ...good, notes: "Sửa lỗi", releasedAt: "2026-12-01T00:00:00Z", sig: "QUJD" } });
  });
  it.each([
    ["không phải object", null],
    ["mảng", [good]],
    ["thiếu version", { ...good, version: undefined }],
    ["version sai", { ...good, version: "1.0" }],
    ["url http", { ...good, url: "http://example.com/a.exe" }],
    ["url có thông tin đăng nhập", { ...good, url: "https://u:p@example.com/a.exe" }],
    ["url không phải .exe", { ...good, url: "https://example.com/a.zip" }],
    ["url quá dài", { ...good, url: "https://e.com/" + "a".repeat(2100) + ".exe" }],
    ["hash ngắn", { ...good, sha256: "abc" }],
    ["hash không phải hex", { ...good, sha256: "z".repeat(64) }],
    ["size 0", { ...good, size: 0 }],
    ["size thập phân", { ...good, size: 1.5 }],
    ["size quá lớn", { ...good, size: MAX_INSTALLER_BYTES + 1 }],
    ["notes không phải chuỗi", { ...good, notes: 5 }],
    ["sig không phải base64", { ...good, sig: "%%%" }],
  ])("từ chối: %s", (_name, raw) => {
    expect(parseManifest(raw).ok).toBe(false);
  });
  it("http chỉ được cho 127.0.0.1 khi bật allowLoopbackHttp", () => {
    const local = { ...good, url: "http://127.0.0.1:47706/a.exe" };
    expect(parseManifest(local).ok).toBe(false);
    expect(parseManifest(local, { allowLoopbackHttp: true }).ok).toBe(true);
    expect(parseManifest({ ...good, url: "http://evil.com/a.exe" }, { allowLoopbackHttp: true }).ok).toBe(false);
  });
  it("cắt notes dài", () => {
    const r = parseManifest({ ...good, notes: "x".repeat(50_000) });
    expect(r.ok && r.manifest.notes?.length).toBe(20_000);
  });
});

describe("checkUrl", () => {
  it("chỉ https (hoặc http loopback khi cho phép)", () => {
    expect(checkUrl("https://a.b/x.json")).toBe(true);
    expect(checkUrl("file:///C:/x.exe")).toBe(false);
    expect(checkUrl("http://localhost:1/x", { allowLoopbackHttp: true })).toBe(true);
    expect(checkUrl("không phải url")).toBe(false);
  });
});

describe("decideUpdate", () => {
  const m = (version: string) => ({ ...good, version });
  it("có bản mới hơn → available", () => {
    expect(decideUpdate({ current: "0.1.0", manifest: m("0.2.0") })).toEqual({ action: "available", reason: "newer" });
  });
  it("cùng phiên bản → none/same", () => {
    expect(decideUpdate({ current: "0.2.0", manifest: m("0.2.0") })).toEqual({ action: "none", reason: "same" });
  });
  it("từ chối hạ cấp", () => {
    expect(decideUpdate({ current: "0.3.0", manifest: m("0.2.0") })).toEqual({ action: "none", reason: "downgrade" });
  });
  it("từ chối bản thử nghiệm trừ khi cho phép", () => {
    expect(decideUpdate({ current: "0.1.0", manifest: m("0.2.0-rc.1") })).toEqual({ action: "none", reason: "prerelease" });
    expect(decideUpdate({ current: "0.1.0", manifest: m("0.2.0-rc.1"), allowPrerelease: true }).action).toBe("available");
  });
  it("phiên bản hiện tại sai dạng → không cập nhật", () => {
    expect(decideUpdate({ current: "dev", manifest: m("0.2.0") })).toEqual({ action: "none", reason: "invalid-current" });
  });
});

describe("hashMatches / parseSha256File", () => {
  it("so khớp không phân biệt hoa thường, sai độ dài là không khớp", () => {
    expect(hashMatches(H, H.toUpperCase())).toBe(true);
    expect(hashMatches(H, "b".repeat(64))).toBe(false);
    expect(hashMatches(H, H.slice(1))).toBe(false);
    expect(hashMatches("", "")).toBe(false);
  });
  it("đọc định dạng sha256sum (có/không tên tệp, có dấu *)", () => {
    expect(parseSha256File(`${H}  Agent-Island-Setup-0.2.0.exe\n`, "Agent-Island-Setup-0.2.0.exe")).toBe(H);
    expect(parseSha256File(`${H.toUpperCase()} *Agent-Island-Setup-0.2.0.exe`)).toBe(H);
    expect(parseSha256File(H)).toBe(H);
  });
  it("tên tệp khác hoặc nội dung rác → null", () => {
    expect(parseSha256File(`${H}  other.exe`, "Agent-Island-Setup-0.2.0.exe")).toBeNull();
    expect(parseSha256File("hello")).toBeNull();
  });
});

describe("canonicalPayload", () => {
  it("cố định thứ tự trường, không phụ thuộc notes/sig", () => {
    const a = canonicalPayload({ ...good, notes: "x", sig: "QUJD" });
    expect(a).toBe(`agent-island-update/1\n0.2.0\n${good.url}\n${H}\n1000`);
    expect(canonicalPayload(good)).toBe(a);
  });
});

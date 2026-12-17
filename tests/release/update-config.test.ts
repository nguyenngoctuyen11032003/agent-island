import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ENV_FEED, ENV_PUBKEY, resolveUpdateConfig, UPDATE_ALLOWED_HOSTS } from "../../src/core/update-config";
import { UPDATE_ERROR_CODES, UPDATE_ERROR_TEXT, UPDATE_WARNING_TEXT, updateErrorText } from "../../src/core/update-messages";
import { checkUrl } from "../../src/core/update-verify";
import { DEFAULT_FEED } from "../../src/main/updater";
import { keys } from "./v2-helpers";

const SECRET_KEY = keys().raw;
const SECRET_FEED = "https://nguoi-dung-rieng.example/latest.json?token=BI-MAT-123";
const base = { defaultFeed: DEFAULT_FEED, keys: { primary: "", backup: undefined } };

describe("biến môi trường ghi đè chỉ có tác dụng khi chưa đóng gói", () => {
  it("bản đóng gói BỎ QUA cả hai biến, dùng feed mặc định + danh sách miền cố định + khóa trong mã", () => {
    const c = resolveUpdateConfig({ ...base, packaged: true, keys: { primary: "KHOA-TRONG-MA" }, env: { [ENV_FEED]: SECRET_FEED, [ENV_PUBKEY]: SECRET_KEY } });
    expect(c).toMatchObject({ feedUrl: DEFAULT_FEED, allowLoopbackHttp: false, allowedHosts: UPDATE_ALLOWED_HOSTS, keys: { primary: "KHOA-TRONG-MA" }, appliedEnv: [] });
    expect(c.ignoredEnv).toEqual([ENV_FEED, ENV_PUBKEY]);
  });
  it("kết quả (và do đó log) không bao giờ chứa GIÁ TRỊ của biến bị bỏ qua, chỉ tên biến", () => {
    const c = resolveUpdateConfig({ ...base, packaged: true, env: { [ENV_FEED]: SECRET_FEED, [ENV_PUBKEY]: SECRET_KEY } });
    const dump = JSON.stringify(c);
    expect(dump).not.toContain("BI-MAT-123");
    expect(dump).not.toContain(SECRET_KEY);
    expect(dump).not.toContain("nguoi-dung-rieng");
  });
  it("bản đóng gói không có biến → ignoredEnv rỗng (không log thừa)", () => {
    expect(resolveUpdateConfig({ ...base, packaged: true, env: {} }).ignoredEnv).toEqual([]);
    expect(resolveUpdateConfig({ ...base, packaged: true, env: { [ENV_FEED]: "   " } }).ignoredEnv).toEqual([]);
  });
  it("bản dev: áp dụng feed/khóa ghi đè; feed loopback http được phép; danh sách miền bỏ khi ghi đè feed", () => {
    const loop = resolveUpdateConfig({ ...base, packaged: false, env: { [ENV_FEED]: "http://127.0.0.1:47706/latest.json", [ENV_PUBKEY]: SECRET_KEY } });
    expect(loop).toMatchObject({ feedUrl: "http://127.0.0.1:47706/latest.json", allowLoopbackHttp: true, keys: { primary: SECRET_KEY }, ignoredEnv: [], appliedEnv: [ENV_FEED, ENV_PUBKEY] });
    expect(loop.allowedHosts).toBeUndefined();
    const https = resolveUpdateConfig({ ...base, packaged: false, env: { [ENV_FEED]: "https://thu-nghiem.example/latest.json" } });
    expect(https).toMatchObject({ allowLoopbackHttp: false });
    expect(https.allowedHosts).toBeUndefined();
  });
  it("bản dev: http không phải loopback vẫn không được phép (để check() báo bad-feed)", () => {
    const c = resolveUpdateConfig({ ...base, packaged: false, env: { [ENV_FEED]: "http://example.com/latest.json" } });
    expect(c.allowLoopbackHttp).toBe(false);
    expect(checkUrl(c.feedUrl, { allowLoopbackHttp: c.allowLoopbackHttp })).toBe(false);
  });
  it("bản dev không có biến: vẫn dùng danh sách miền cố định", () => {
    expect(resolveUpdateConfig({ ...base, packaged: false, env: {} }).allowedHosts).toBe(UPDATE_ALLOWED_HOSTS);
  });
  it("features/release.ts chỉ đọc biến qua resolveUpdateConfig và ghi log tên biến (quét mã)", () => {
    const src = readFileSync(resolve(__dirname, "../../src/main/features/release.ts"), "utf8");
    expect(src).toMatch(/resolveUpdateConfig\(\{\s*packaged: app\.isPackaged/);
    expect(src).toMatch(/ignoredEnv\.join/);
    expect((src.match(/process\.env\.AGENT_ISLAND_UPDATE/g) ?? []).length).toBe(2); // chỉ hai chỗ truyền vào env: của resolveUpdateConfig
    expect(src).not.toMatch(/lg\.write\([^)]*process\.env/);
  });
});

describe("miền cố định", () => {
  it("feed mặc định hợp lệ theo chính sách bản đóng gói; danh sách chỉ có github.com và CDN phát hành của GitHub", () => {
    expect(checkUrl(DEFAULT_FEED, { allowedHosts: UPDATE_ALLOWED_HOSTS })).toBe(true);
    expect([...UPDATE_ALLOWED_HOSTS].sort()).toEqual(["github-releases.githubusercontent.com", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"]);
    expect(Object.isFrozen(UPDATE_ALLOWED_HOSTS)).toBe(true);
  });
  it("host lạ, http, cổng lạ, thông tin đăng nhập đều bị từ chối", () => {
    const p = { allowedHosts: UPDATE_ALLOWED_HOSTS };
    for (const u of ["https://evil.example/a.exe", "http://github.com/a.exe", "https://github.com:444/a.exe", "https://u:p@github.com/a.exe", "https://GITHUB.com.evil.example/a", "ftp://github.com/a", "file:///C:/a.exe"]) expect(checkUrl(u, p), u).toBe(false);
    expect(checkUrl("https://GitHub.com/o/r/releases/download/v1/a.exe", p)).toBe(true);
  });
  it("loopback http chỉ khi allowLoopbackHttp và không bị danh sách miền cản (dành cho test)", () => {
    expect(checkUrl("http://127.0.0.1:1/x", { allowLoopbackHttp: true, allowedHosts: UPDATE_ALLOWED_HOSTS })).toBe(true);
    expect(checkUrl("http://127.0.0.1:1/x", { allowedHosts: UPDATE_ALLOWED_HOSTS })).toBe(false);
  });
});

describe("thông điệp lỗi/cảnh báo", () => {
  it("mọi mã lỗi đều có chuỗi vi + en không rỗng", () => {
    for (const c of UPDATE_ERROR_CODES) {
      expect(UPDATE_ERROR_TEXT[c].vi.length, c).toBeGreaterThan(10);
      expect(UPDATE_ERROR_TEXT[c].en.length, c).toBeGreaterThan(10);
      expect(updateErrorText(c, "vi")).toBe(UPDATE_ERROR_TEXT[c].vi);
    }
    expect(updateErrorText("không-có", "en")).toBe("Update failed.");
    expect(UPDATE_WARNING_TEXT["legacy-scheme"].vi).toMatch(/lược đồ ký cũ/);
  });
  it("mọi mã mà updater.ts ném ra đều nằm trong danh sách có chuỗi hiển thị (quét mã)", () => {
    const src = readFileSync(resolve(__dirname, "../../src/main/updater.ts"), "utf8");
    const used = new Set([...src.matchAll(/new UpdateError\("([a-z-]+)"/g)].map((m) => m[1]!));
    for (const c of used) expect(UPDATE_ERROR_CODES as readonly string[], c).toContain(c);
    for (const c of ["replay", "expired", "bad-validity", "clock-skew", "scheme-downgrade", "unsupported-scheme", "rollback-unavailable"]) expect(UPDATE_ERROR_CODES as readonly string[]).toContain(c);
  });
});

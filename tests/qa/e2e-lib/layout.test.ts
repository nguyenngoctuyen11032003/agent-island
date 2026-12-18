import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "..");
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
const scen = readdirSync(join(ROOT, "scripts", "e2e", "scenarios")).filter((f) => f.endsWith(".mjs")).sort();

describe("bố cục E2E/soak/perf-check", () => {
  it("script npm trỏ tới tệp có thật", () => {
    for (const k of ["e2e", "soak", "perf:check"]) {
      const m = /node\s+(\S+\.mjs)/.exec(pkg.scripts[k] ?? "");
      expect(m, `script ${k}`).not.toBeNull();
      expect(existsSync(join(ROOT, m![1])), m![1]).toBe(true);
    }
  });
  it("có đủ kịch bản đã nâng từ M6–M10 + hành trình + trợ năng", () => {
    for (const p of ["s1-", "s2-", "s3-", "s4-", "s5-", "s6-", "s7-"]) expect(scen.some((f) => f.startsWith(p)), p).toBe(true);
  });
  it("mỗi kịch bản dùng startScenario với tên đúng tên tệp, chạy qua S.run (có chó canh + thoát êm), không đường dẫn tuyệt đối riêng", () => {
    for (const f of scen) {
      const src = readFileSync(join(ROOT, "scripts", "e2e", "scenarios", f), "utf8");
      expect(src, f).toContain(`startScenario("${f.replace(/\.mjs$/, "")}"`);
      expect(src, f).toContain("S.run(");
      expect(src, f).not.toMatch(/[A-Za-z]:[\\/](Users|Code)[\\/]/);
      expect(src, f).not.toMatch(/taskkill|killall|pkill/i); // chỉ kill theo PID của mình trong lib
      expect(src, f).not.toMatch(/\bfetch\(\s*[`"']http:\/\/127/); // fetch tới máy chủ hook bị 403 (Sec-Fetch-*): dùng http.request
    }
  });
  it("thư viện không chứa đường dẫn tuyệt đối riêng và chỉ kill theo PID", () => {
    for (const f of readdirSync(join(ROOT, "scripts", "e2e", "lib"))) {
      const src = readFileSync(join(ROOT, "scripts", "e2e", "lib", f), "utf8");
      expect(src, f).not.toMatch(/[A-Za-z]:[\\/](Users|Code)[\\/]/);
      if (/taskkill/.test(src)) expect(src, f).toMatch(/taskkill[^\n]*"\/PID"/); // theo PID, không theo tên tiến trình
      expect(src, f).not.toMatch(/\/IM\b|pkill|killall/);
    }
  });
  it("Browser.close được gọi KHÔNG await (Electron đóng kết nối ngay)", () => {
    const src = readFileSync(join(ROOT, "scripts", "e2e", "lib", "app.mjs"), "utf8");
    expect(src).toMatch(/void browserClose\(/);
    expect(src).not.toMatch(/await browserClose\(/);
  });
  it("soak.mjs không có tuỳ chọn tự chạy 72 giờ làm mặc định", () => {
    const src = readFileSync(join(ROOT, "scripts", "soak.mjs"), "utf8");
    expect(src).toMatch(/--hours 72.*CẦN NGƯỜI DÙNG CHẠY/);
  });
});

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, read, yamlBlock } from "./helpers";

// Các khóa hợp lệ của FuseOptionsV1 trong electron-builder 26 (app-builder-lib/out/configuration.d.ts).
const VALID_KEYS = ["runAsNode", "enableCookieEncryption", "enableNodeOptionsEnvironmentVariable", "enableNodeCliInspectArguments", "enableEmbeddedAsarIntegrityValidation", "onlyLoadAppFromAsar", "loadBrowserProcessSpecificV8Snapshot", "grantFileProtocolExtraPrivileges", "resetAdHocDarwinSignature"];

const WANT: Record<string, string> = {
  runAsNode: "false",
  enableNodeOptionsEnvironmentVariable: "false",
  enableNodeCliInspectArguments: "false",
  onlyLoadAppFromAsar: "true",
  enableEmbeddedAsarIntegrityValidation: "true",
  enableCookieEncryption: "true",
  // Renderer nạp bằng file:// (src/main/app/windows.ts: pathToFileURL). Đã THỬ thật với `false`: cửa sổ island không nạp được
  // (chrome-error://chromewebdata). Chỉ đổi được sang false khi chuyển sang giao thức tùy biến (xem NOTES/sec-supply.md).
  grantFileProtocolExtraPrivileges: "true",
};

describe("electronFuses trong electron-builder.yml", () => {
  const yml = read("electron-builder.yml");
  const fuses = yamlBlock(yml, "electronFuses");

  it("có đủ khóa và đúng giá trị mong muốn", () => {
    for (const [k, v] of Object.entries(WANT)) expect(fuses[k], `fuse ${k}`).toBe(v);
  });
  it("không có khóa lạ (electron-builder bỏ qua im lặng khóa gõ sai)", () => {
    for (const k of Object.keys(fuses)) expect(VALID_KEYS, `khóa lạ ${k}`).toContain(k);
  });
  it("ba cờ nguy hiểm đều TẮT", () => {
    expect(fuses.runAsNode).toBe("false");
    expect(fuses.enableNodeOptionsEnvironmentVariable).toBe("false");
    expect(fuses.enableNodeCliInspectArguments).toBe("false");
  });
  it("không có khóa `build` trong package.json (sẽ xung đột với electron-builder.yml)", () => {
    expect(JSON.parse(read("package.json")).build).toBeUndefined();
  });
  it("renderer thật sự nạp bằng file:// nên giá trị grantFileProtocolExtraPrivileges có lý do", () => {
    expect(read("src/main/app/windows.ts")).toMatch(/pathToFileURL\(/);
  });
});

describe("mã nguồn không dựa vào ELECTRON_RUN_AS_NODE khi chạy bản đóng gói", () => {
  it("không có chỗ nào trong src/ (app + CLI) đặt hoặc cần ELECTRON_RUN_AS_NODE", () => {
    const r = spawnSync("git", ["grep", "-l", "ELECTRON_RUN_AS_NODE", "--", "src", "hook"], { cwd: ROOT, encoding: "utf8" });
    expect((r.stdout ?? "").trim()).toBe("");
  });
  it("xung đột đã biết với trình gỡ NSIS được ghi trong NOTES (không để bị quên)", () => {
    const nsh = read("packaging/installer.nsh");
    if (/ELECTRON_RUN_AS_NODE/.test(nsh)) {
      const notes = read("NOTES/sec-supply.md");
      expect(notes).toMatch(/installer\.nsh/);
      expect(notes).toMatch(/uninstall-cleanup/);
    }
  });
  it("CLI island chạy được bằng Node hệ thống: chỉ dùng module có sẵn của Node", () => {
    for (const f of ["island.ts", "island-cli.ts", "island-args.ts", "island-config.ts", "island-http.ts"]) {
      const imports = [...read(`src/cli/${f}`).matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]!);
      for (const i of imports) expect(i.startsWith("node:") || i.startsWith("."), `${f} import ${i}`).toBe(true);
      expect(read(`src/cli/${f}`)).not.toMatch(/from\s+"electron"/);
    }
  });
});

// Chỉ chạy khi máy đã build `npx electron-builder --dir` (CI không build bản đóng gói trong job test).
const exe = join(ROOT, "release", "win-unpacked", "Agent Island.exe");
describe.skipIf(!existsSync(exe))("fuse trong .exe đã đóng gói (đọc lại thật bằng @electron/fuses)", () => {
  it("giá trị trong nhị phân khớp cấu hình", () => {
    const r = spawnSync(process.execPath, [join(ROOT, "node_modules", "@electron", "fuses", "dist", "bin.js"), "read", "--app", exe], { encoding: "utf8" });
    const out = r.stdout ?? "";
    expect(out).toMatch(/RunAsNode is Disabled/);
    expect(out).toMatch(/EnableNodeOptionsEnvironmentVariable is Disabled/);
    expect(out).toMatch(/EnableNodeCliInspectArguments is Disabled/);
    expect(out).toMatch(/OnlyLoadAppFromAsar is Enabled/);
    expect(out).toMatch(/EnableEmbeddedAsarIntegrityValidation is Enabled/);
    expect(out).toMatch(/EnableCookieEncryption is Enabled/);
  });
});

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** packaging/island.cmd: shim `island` gọi Node hệ thống. Chạy thật bằng cmd.exe (chỉ Windows). */
const SRC = join(__dirname, "..", "..", "packaging", "island.cmd");
const win = process.platform === "win32";
let tmp: string;

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), "ai-islandcmd-"));
  copyFileSync(SRC, join(tmp, "island.cmd"));                      // nguyên byte như bản được đóng gói (LF của kho)
  const cli = join(tmp, "resources", "app.asar.unpacked", "dist", "main", "cli");
  mkdirSync(cli, { recursive: true });
  writeFileSync(join(cli, "island.js"), 'console.log(JSON.stringify(process.argv.slice(2))); process.exit(Number(process.env.FAKE_EXIT || 0));');
});
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

const sys = () => process.env.SystemRoot ?? "C:\\Windows";
const cmd = (args: string[], env: NodeJS.ProcessEnv) => spawnSync("cmd.exe", ["/d", "/c", join(tmp, "island.cmd"), ...args], { env, encoding: "utf8", timeout: 30_000, windowsHide: true });

describe.skipIf(!win)("island.cmd", () => {
  it("không dùng cú pháp khối nhiều dòng (file LF của kho vẫn chạy đúng)", () => {
    const t = readFileSync(SRC, "utf8");
    expect(t).not.toMatch(/\(\s*\n/);
  });
  it("chuyển nguyên đối số và mã thoát của island.js", () => {
    const env = { ...process.env, FAKE_EXIT: "3" };
    const r = cmd(["live", "start", "--title", "xin chào"], env);
    expect(r.status).toBe(3);
    expect(JSON.parse(r.stdout.trim())).toEqual(["live", "start", "--title", "xin chào"]);
  });
  it("thiếu Node.js trên PATH: báo rõ hai ngôn ngữ, mã 127, không in gì ra stdout", () => {
    const env: NodeJS.ProcessEnv = { SystemRoot: sys(), PATH: join(sys(), "System32") };   // PATH rút gọn: không có node
    const r = cmd(["x"], env);
    expect(r.status).toBe(127);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("Node.js");
    expect(r.stderr).toMatch(/khong tim thay/);
    expect(r.stderr).toMatch(/was not found/);
  });
});

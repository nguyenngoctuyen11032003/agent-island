import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildLaunch } from "../src/main/launch";

// Rà soát 2026-12-23: PowerShell 5.1 không thoát dấu " khi gọi chương trình, nên "sửa "foo" ngay" bị cắt thành nhiều đối số
// (agent chỉ nhận nửa đầu, và phần trong nháy có thể thành cờ dòng lệnh). Chạy PowerShell thật với agent giả in lại đối số.
describe.runIf(process.platform === "win32")("giao việc cho agent giữ nguyên câu", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "ai-launch-"));
    writeFileSync(join(dir, "echo.cjs"), `console.log("ARGS"+Buffer.from(JSON.stringify(process.argv.slice(2))).toString("base64"))`);
    writeFileSync(join(dir, "claude.ps1"), `& node "$PSScriptRoot/echo.cjs" $args`); // như shim npm: một lần gọi chương trình thật
    writeFileSync(join(dir, "codex.cmd"), `@node "%~dp0echo.cjs" %*\r\n`);
  });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); });
  const run = (agent: "claude" | "codex", task: string): string[] => {
    const plan = buildLaunch(agent, task, dir, "win32")!;
    const cmd = plan.args.at(-1)!;
    expect(cmd).not.toContain('"'); // đi qua `cmd /c start`: không được có nháy kép
    const out = execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cmd], { env: { ...process.env, ...plan.env, PATH: `${dir};${process.env.PATH}` }, encoding: "utf8" });
    return JSON.parse(Buffer.from(/ARGS(\S+)/.exec(out)![1]!, "base64").toString("utf8")) as string[];
  };
  it.each([
    ['sửa "foo bar" ngay'],
    ['xem "x --dangerously-skip-permissions y" rồi báo'],
    ['đường dẫn "C:\\a b\\" & echo $(calc) `x` ; $env:PATH'],
    ["không có nháy"],
  ])("%s", (task) => { expect(run("claude", task)).toEqual([task]); });
  it("kết thúc bằng dấu \\ vẫn là một đối số", () => { const a = run("claude", "mở C:\\a b\\"); expect(a).toHaveLength(1); expect(a[0]!.trim()).toBe("mở C:\\a b\\"); });
  it("agent cài dạng .cmd: nháy kép thành nháy đơn, vẫn một đối số", () => { expect(run("codex", 'sửa "foo & bar" ngay')).toEqual(["sửa 'foo & bar' ngay"]); });
}, 60_000);

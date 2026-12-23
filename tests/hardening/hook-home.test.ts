import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Hook phải ghi spool và đọc token/cấu hình ở CÙNG thư mục với app (AGENT_ISLAND_HOME), nếu không sự kiện của
// hồ sơ thử nghiệm sẽ lẫn vào dữ liệu thật hoặc bị mất.
let data: string, fakeHome: string;
beforeEach(() => { data = mkdtempSync(join(tmpdir(), "ai-data-")); fakeHome = mkdtempSync(join(tmpdir(), "ai-home-")); writeFileSync(join(data, "config.json"), JSON.stringify({ port: 1 })); });
afterEach(() => { rmSync(data, { recursive: true, force: true }); rmSync(fakeHome, { recursive: true, force: true }); });

const run = (hook: string, extra: Record<string, string>, args: string[] = []) =>
  execFileSync(process.execPath, [resolve(hook), ...args], { input: JSON.stringify({ hook_event_name: "Stop", session_id: "h1" }), env: { ...process.env, USERPROFILE: fakeHome, HOME: fakeHome, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "", ...extra }, timeout: 10_000 });

describe("hook.js tôn trọng AGENT_ISLAND_HOME", () => {
  it("đặt đường dẫn tuyệt đối: spool nằm ở đó, không ở ~/.agent-island", () => {
    run("hook/hook.js", { AGENT_ISLAND_HOME: data });
    expect(existsSync(join(data, "spool.ndjson"))).toBe(true);
    expect(readFileSync(join(data, "spool.ndjson"), "utf8")).toContain("h1");
    expect(existsSync(join(fakeHome, ".agent-island", "spool.ndjson"))).toBe(false);
  });
  it("không đặt: giữ ~/.agent-island như cũ", () => {
    run("hook/hook.js", {});
    expect(existsSync(join(fakeHome, ".agent-island", "spool.ndjson"))).toBe(true);
  });
  it("đường dẫn tương đối bị bỏ qua (khớp quy tắc của app)", () => {
    run("hook/hook.js", { AGENT_ISLAND_HOME: "rel/dir" });
    expect(existsSync(join(fakeHome, ".agent-island", "spool.ndjson"))).toBe(true);
  });
  it("codex-hook.js cũng vậy", () => {
    run("hook/codex-hook.js", { AGENT_ISLAND_HOME: data });
    expect(existsSync(join(data, "spool.ndjson"))).toBe(true);
    expect(existsSync(join(fakeHome, ".agent-island", "spool.ndjson"))).toBe(false);
  });
});

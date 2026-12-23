import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addCodexHooks, addHooks, hookCommand, install, isInstalled, NODE_MISSING_WARNING, removeHooks } from "../src/cli/hooks-config";

const mine = hookCommand("C:\\Users\\A B\\.agent-island\\hook.js");
const user = {
  model: "sonnet",
  hooks: {
    Stop: [{ hooks: [{ type: "command", command: "my-stop.sh", timeout: 30 }] }],
    SessionStart: [{ matcher: "^(startup)$", hooks: [{ type: "command", command: "x" }] }],
  },
};

describe("install / uninstall hooks (hàm thuần)", () => {
  it("gộp, không ghi đè hook sẵn có", () => {
    const out = addHooks(user, mine, false);
    expect(out.hooks!.Stop!.length).toBe(2);
    expect(out.hooks!.Stop![0]).toEqual(user.hooks.Stop[0]);
    expect(out.hooks!.PreToolUse!.length).toBe(1);
    expect(out.model).toBe("sonnet");
  });
  it("idempotent: cài nhiều lần không trùng", () => {
    const once = addHooks(user, mine, false);
    const twice = addHooks(once, mine, false);
    expect(twice).toEqual(once);
  });
  it("uninstall trả về đúng nội dung ban đầu", () => {
    expect(removeHooks(addHooks(user, mine, false))).toEqual(user);
    expect(removeHooks(addHooks({}, mine, true))).toEqual({});
  });
  it("quote đường dẫn có dấu cách và backslash", () => {
    expect(mine).toBe('node "C:\\Users\\A B\\.agent-island\\hook.js"');
    expect(isInstalled(addHooks({}, mine, false))).toBe(true);
  });
  it("hook quanh mỗi công cụ chạy nền; hook quyết định, Stop và SessionEnd thì không", () => {
    const h = addHooks({}, mine, true).hooks!;
    const bg = Object.keys(h).filter((k) => h[k]![0]!.hooks![0]!.async === true);
    expect(bg.sort()).toEqual(["PostToolUse", "PostToolUseFailure", "PreToolUse"]);
    const old = { hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: mine, timeout: 5 }] }] } }; // cài từ bản trước
    expect(addHooks(old, mine, true)).toEqual(addHooks({}, mine, true));
    expect(removeHooks(addHooks(user, mine, true))).toEqual(user);
  });
  it("--permissions thêm PermissionRequest với timeout dài; bỏ đi thì gỡ", () => {
    const p = addHooks(user, mine, true);
    expect(p.hooks!.PermissionRequest![0]!.hooks![0]!.timeout).toBe(600);
    expect(addHooks(p, mine, false).hooks!.PermissionRequest).toBeUndefined();
  });
});

describe("status line của Agent Island", () => {
  it("đặt khi chưa có status line riêng và gỡ sạch", () => {
    const out = addHooks(user, mine, false);
    expect(out.statusLine).toEqual({ type: "command", command: `${mine} --status` });
    expect(isInstalled(out)).toBe(true);
    expect(removeHooks(out).statusLine).toBeUndefined();
    expect(removeHooks(out)).toEqual(user);
  });
  it("không đè status line của bạn, cũng không gỡ nó", () => {
    const own = { ...user, statusLine: { type: "command", command: "my-line.sh" } };
    const out = addHooks(own, mine, false);
    expect(out.statusLine).toEqual(own.statusLine);
    expect(removeHooks(out).statusLine).toEqual(own.statusLine);
  });
  it("cài lại (đổi đường dẫn) cập nhật status line của mình", () => {
    const again = addHooks(addHooks(user, mine, false), hookCommand("D:\\new\\agent-island\\hook.js"), false);
    expect(again.statusLine!.command).toContain("D:\\new");
  });
});

describe("hook Codex", () => {
  const codexJs = "C:\\Users\\A B\\.agent-island\\hook.js";
  it("thêm đủ sự kiện Codex, giữ hook của bạn, PermissionRequest chỉ khi bật", () => {
    const own = { hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } };
    const out = addCodexHooks(own, codexJs, false);
    expect(Object.keys(out.hooks!).sort()).toEqual(["PostToolUse", "PreToolUse", "SessionEnd", "SessionStart", "Stop", "UserPromptSubmit"]);
    expect(out.hooks!.Stop![0]).toEqual(own.hooks.Stop[0]);
    expect(out.hooks!.Stop!.length).toBe(2);
    expect(addCodexHooks(own, codexJs, true).hooks!.PermissionRequest![0]!.hooks![0]!.timeout).toBe(600);
  });
  it("lệnh đọc stdin bằng PowerShell và gắn --source codex; cài lại không nhân đôi; gỡ sạch", () => {
    const once = addCodexHooks({}, codexJs, true);
    const cmd = once.hooks!.Stop![0]!.hooks![0]!.command as string;
    expect(cmd).toContain("ReadToEnd()");
    expect(cmd).toContain("--source codex");
    expect(cmd).toContain(codexJs);
    const twice = addCodexHooks(once, codexJs, true);
    expect(twice.hooks!.Stop!.length).toBe(1);
    expect(isInstalled(twice)).toBe(true);
    expect(removeHooks(twice)).toEqual({});
  });
});

describe("install: cảnh báo khi thiếu Node.js", () => {
  it("thiếu node -> vẫn ghi hook nhưng trả warning; có node -> không warning", () => {
    const file = join(mkdtempSync(join(tmpdir(), "ai-hooks-")), "settings.json");
    const r = install(file, "C:\\agent-island\\hook.js", false, () => false);
    expect(r.warning).toBe(NODE_MISSING_WARNING);
    expect(isInstalled(JSON.parse(readFileSync(file, "utf8")))).toBe(true);
    expect(install(file, "C:\\agent-island\\hook.js", false, () => true).warning).toBeUndefined();
  });
});

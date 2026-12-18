import { describe, expect, it } from "vitest";
import { classifyAction, needsApproval, parseToolCall, type CuAction, type FocusInfo } from "../../src/core/cu";
import { prng } from "./core-helpers";

const act = (tool: string, args?: unknown): CuAction => { const r = parseToolCall(tool, args); if (!r.ok) throw new Error(r.message); return r.action; };
const key = (k: string, f?: FocusInfo) => classifyAction(act("key", { keys: k }), f);

describe("rủi ro THẤP: chụp/di chuột/cuộn/đợi/liệt kê", () => {
  for (const a of [act("screenshot"), act("move", { x: 1, y: 1 }), act("scroll", { direction: "down" }), act("wait", { ms: 10 }), act("list_windows")]) {
    it(a.type, () => expect(classifyAction(a)).toMatchObject({ risk: "low", sensitive: false }));
  }
});

describe("rủi ro VỪA: nhấp, kéo, gõ chữ thường, phím thường, mở app, chuyển cửa sổ", () => {
  it("các hành động", () => {
    for (const a of [act("click", { x: 1, y: 1 }), act("double_click", { x: 1, y: 1 }), act("right_click", { x: 1, y: 1 }), act("drag", { start_x: 1, start_y: 1, end_x: 5, end_y: 5 }),
      act("type_text", { text: "xin chào" }), act("open_app", { name: "Paint" }), act("open_app", { name: "Notepad" }), act("focus_window", { title: "x" })]) expect(classifyAction(a).risk, a.type).toBe("medium");
    for (const k of ["a", "enter", "tab", "ctrl+c", "ctrl+v", "ctrl+s", "ctrl+z", "alt+tab", "f5", "esc", "delete", "win+d", "win+e", "ctrl+shift+t", "ctrl+a"]) expect(key(k).risk, k).toBe("medium");
  });
});

describe("rủi ro CAO: tổ hợp hệ thống / mất dữ liệu", () => {
  it("Win+R, Win+X, Win+I, Alt+F4, Ctrl+Shift+Esc, Ctrl+W/Q/F4, Shift+Delete, Ctrl+Alt+bất kỳ", () => {
    for (const k of ["win+r", "win+x", "win+i", "win+s", "alt+f4", "ctrl+shift+esc", "ctrl+w", "ctrl+q", "ctrl+f4", "shift+delete", "ctrl+alt+t", "ctrl+shift+delete", "win"]) {
      const r = key(k); expect(r.risk, k).toBe(k === "win" ? "high" : "high"); expect(r.reasons[0]).toMatch(/^high/);
    }
    expect(key("win+r").reasons).toContain("high:hotkey");
    expect(key("alt+f4").reasons).toContain("high:data-loss");
  });
  it("CHẶN hẳn: Ctrl+Alt+Del, Win+L", () => {
    expect(key("ctrl+alt+delete").risk).toBe("blocked"); expect(key("win+l").risk).toBe("blocked");
  });
  it("mở shell/công cụ hệ thống = cao; tệp thực thi/đường dẫn = chặn", () => {
    for (const n of ["cmd", "PowerShell", "Windows Terminal", "regedit", "Command Prompt", "Run", "Control Panel"]) expect(classifyAction(act("open_app", { name: n })), n).toMatchObject({ risk: "high", reasons: ["high:shell"] });
    for (const n of ["evil.exe", "C:\\Windows\\System32\\cmd.exe", "run.bat", "x.ps1", "a/b", "../x", "setup.msi", "calc.exe ", "http://evil", "\\\\srv\\share\\a", "a.lnk"]) expect(classifyAction(act("open_app", { name: n })).risk, n).toBe("blocked");
  });
  it("gõ vào ô mật khẩu / UAC / cài đặt bảo mật = cao + nhạy cảm", () => {
    const t = act("type_text", { text: "hunter2" });
    expect(classifyAction(t, { isPassword: true })).toMatchObject({ risk: "high", sensitive: true, reasons: ["high:password"] });
    expect(classifyAction(t, { name: "Mật khẩu" })).toMatchObject({ risk: "high", sensitive: true });
    expect(classifyAction(t, { automationId: "txtPassword" }).risk).toBe("high");
    expect(classifyAction(t, { name: "Enter your PIN" }).risk).toBe("high");
    expect(classifyAction(t, { windowTitle: "User Account Control" })).toMatchObject({ risk: "high", sensitive: true });
    expect(classifyAction(t, { secureDesktop: true }).risk).toBe("high");
    expect(classifyAction(t, { windowTitle: "Windows Security" })).toMatchObject({ risk: "high" });
    expect(classifyAction(t, { windowTitle: "Bảo mật Windows" }).risk).toBe("high");
    expect(classifyAction(t, { name: "Search", windowTitle: "Notepad" }).risk).toBe("medium");
  });
  it("gõ/Enter trong shell hoặc hộp Run = cao", () => {
    expect(classifyAction(act("type_text", { text: "dir" }), { processName: "powershell.exe" })).toMatchObject({ risk: "high", reasons: ["high:shell"] });
    expect(classifyAction(act("type_text", { text: "dir" }), { windowTitle: "Run" }).risk).toBe("high");
    expect(key("enter", { processName: "cmd.exe" }).risk).toBe("high");
    expect(key("enter", { processName: "notepad.exe" }).risk).toBe("medium");
  });
  it("chữ trông như lệnh phá hủy = cao (danger.ts)", () => {
    expect(classifyAction(act("type_text", { text: "rm -rf /" })).reasons).toContain("high:danger-text");
    expect(classifyAction(act("type_text", { text: "Remove-Item -Recurse -Force C:\\Windows" })).risk).toBe("high");
    expect(classifyAction(act("type_text", { text: "Hôm nay trời đẹp" })).risk).toBe("medium");
  });
  it("nhấp trong cửa sổ UAC/bảo mật = cao", () => {
    expect(classifyAction(act("click", { x: 1, y: 1 }), { windowTitle: "User Account Control" })).toMatchObject({ risk: "high", reasons: ["high:uac"] });
    expect(classifyAction(act("click", { x: 1, y: 1 }), { windowTitle: "Windows Security" }).risk).toBe("high");
  });
});

describe("needsApproval: bảng mức phiên × rủi ro", () => {
  it("ask-medium: hỏi vừa+cao; ask-high: chỉ hỏi cao; thấp luôn chạy; blocked không bao giờ chạy", () => {
    expect(needsApproval("low", "ask-medium")).toBe("run"); expect(needsApproval("low", "ask-high")).toBe("run");
    expect(needsApproval("medium", "ask-medium")).toBe("ask"); expect(needsApproval("medium", "ask-high")).toBe("run");
    expect(needsApproval("high", "ask-medium")).toBe("ask"); expect(needsApproval("high", "ask-high")).toBe("ask");
    expect(needsApproval("blocked", "ask-medium")).toBe("block"); expect(needsApproval("blocked", "ask-high")).toBe("block");
  });
  it("thuộc tính: KHÔNG có mức nào cho rủi ro cao/blocked chạy không hỏi", () => {
    const r = prng(3);
    const tools = [["click", { x: 1, y: 1 }], ["type_text", { text: "x" }], ["key", { keys: "win+r" }], ["key", { keys: "alt+f4" }], ["open_app", { name: "cmd" }], ["key", { keys: "a" }]] as const;
    for (let i = 0; i < 500; i++) {
      const [t, a] = r.pick(tools);
      const f: FocusInfo = { isPassword: r.chance(0.3), windowTitle: r.pick(["", "Notepad", "User Account Control", "Run"]), processName: r.pick(["", "cmd.exe", "paint.exe"]) };
      const res = classifyAction(act(t, a), f);
      for (const level of ["ask-medium", "ask-high"] as const) {
        const d = needsApproval(res.risk, level);
        if (res.risk === "high") expect(d).toBe("ask");
        if (res.risk === "blocked") expect(d).toBe("block");
      }
    }
  });
});

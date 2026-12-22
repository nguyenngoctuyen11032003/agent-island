import { describe, expect, it } from "vitest";
import { sameAccelerator } from "../../src/core/hotkey";

describe("rv9b: sameAccelerator chuẩn hóa tên phím bổ trợ", () => {
  it("Windows/Linux: Ctrl, Control, CommandOrControl, CmdOrCtrl là một", () => {
    expect(sameAccelerator("Ctrl+Alt+K", "CommandOrControl+Alt+K")).toBe(true);
    expect(sameAccelerator("Control+K", "CmdOrCtrl+K")).toBe(true);
    expect(sameAccelerator("ctrl+shift+x", "Shift+CommandOrControl+X")).toBe(true);
  });
  it("Option = Alt, Meta = Super", () => {
    expect(sameAccelerator("Option+Ctrl+K", "Alt+Ctrl+K")).toBe(true);
    expect(sameAccelerator("Meta+K", "Super+K")).toBe(true);
  });
  it("Cmd/Command không phải Ctrl trên Windows", () => {
    expect(sameAccelerator("Cmd+K", "Ctrl+K")).toBe(false);
    expect(sameAccelerator("Command+K", "CommandOrControl+K")).toBe(false);
  });
  it("macOS: CommandOrControl là Cmd, khác Control", () => {
    expect(sameAccelerator("CommandOrControl+K", "Cmd+K", true)).toBe(true);
    expect(sameAccelerator("CommandOrControl+K", "Control+K", true)).toBe(false);
  });
  it("phím khác nhau vẫn khác; rỗng không trùng", () => {
    expect(sameAccelerator("Ctrl+K", "Ctrl+J")).toBe(false);
    expect(sameAccelerator("Ctrl+K", "Ctrl+Alt+K")).toBe(false);
    expect(sameAccelerator("", "")).toBe(false);
  });
});

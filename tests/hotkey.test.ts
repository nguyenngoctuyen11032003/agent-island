import { describe, expect, it } from "vitest";
import { captureAccelerator, prettyAccelerator, sameAccelerator } from "../src/core/hotkey";

const k = (code: string, m: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }> = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m });

describe("hotkey", () => {
  it("ghép tổ hợp theo vị trí phím", () => {
    expect(captureAccelerator(k("KeyJ", { ctrlKey: true, altKey: true }))).toEqual({ ok: true, accelerator: "CommandOrControl+Alt+J" });
    expect(captureAccelerator(k("Space", { altKey: true }))).toEqual({ ok: true, accelerator: "Alt+Space" });
    expect(captureAccelerator(k("Digit5", { ctrlKey: true, shiftKey: true }))).toEqual({ ok: true, accelerator: "CommandOrControl+Shift+5" });
    expect(captureAccelerator(k("ArrowUp", { metaKey: true }))).toEqual({ ok: true, accelerator: "Super+Up" });
    expect(captureAccelerator(k("KeyM", { metaKey: true }), true)).toEqual({ ok: true, accelerator: "CommandOrControl+M" });
  });
  it("phím F dùng được một mình; chữ trơn và Shift thì không", () => {
    expect(captureAccelerator(k("F9"))).toEqual({ ok: true, accelerator: "F9" });
    expect(captureAccelerator(k("KeyA"))).toEqual({ ok: false, reason: "need-modifier" });
    expect(captureAccelerator(k("KeyA", { shiftKey: true }))).toEqual({ ok: false, reason: "need-modifier" });
  });
  it("chỉ bấm phím bổ trợ hoặc phím lạ", () => {
    expect(captureAccelerator(k("ControlLeft", { ctrlKey: true }))).toEqual({ ok: false, reason: "modifier-only" });
    expect(captureAccelerator(k("MediaPlayPause", { ctrlKey: true }))).toEqual({ ok: false, reason: "unsupported" });
  });
  it("hiển thị và so sánh", () => {
    expect(prettyAccelerator("CommandOrControl+Alt+Return")).toBe("Ctrl + Alt + Enter");
    expect(sameAccelerator("Alt+Ctrl+J", "ctrl+alt+j")).toBe(true);
    expect(sameAccelerator("Alt+Ctrl+J", "Alt+Ctrl+K")).toBe(false);
    expect(sameAccelerator("Alt+CommandOrControl+J", "commandorcontrol+alt+j")).toBe(true);
    expect(sameAccelerator("", "")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { profileOtherHotkeys } from "../../src/renderer/profiles/settings/other-hotkeys";

describe("profileOtherHotkeys (A6-09)", () => {
  it("gom đủ phím toàn cục + tập trung + ghi chú nhanh, bỏ phím trống", () => {
    const o = profileOtherHotkeys({ hotkey: "Ctrl+Alt+I", assistantHotkey: "", voiceHotkey: "Ctrl+Alt+V", launcherHotkey: "Alt+Space", features: { input: { focusHotkey: "Ctrl+Alt+F" }, notes: { quickHotkey: "Ctrl+Alt+N" } } }, true);
    expect(o.map((x) => x.v)).toEqual(["Ctrl+Alt+I", "Ctrl+Alt+V", "Alt+Space", "Ctrl+Alt+F", "Ctrl+Alt+N"]);
    expect(o[0]!.label).toBe("Mở hoặc đóng island");
  });
  it("thiếu features/kiểu sai không ném", () => {
    expect(profileOtherHotkeys({ hotkey: 5, features: null }, false)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { applyHotkeyDefaults, DEFAULT_HOTKEYS, HOTKEY_KEYS, isValidAccelerator, sameAccelerator } from "../src/core/hotkey";
import { DEFAULTS } from "../src/main/settings";

/** Phím đã bị chiếm bởi Windows / ứng dụng phổ biến (xem chú thích DEFAULT_HOTKEYS). */
const TAKEN = [
  "Alt+Space", "CommandOrControl+Shift+A", "CommandOrControl+Alt+L", "CommandOrControl+Alt+Delete", "CommandOrControl+Alt+Tab",
  "CommandOrControl+Alt+A", "CommandOrControl+Alt+S", "CommandOrControl+Alt+I", "CommandOrControl+Alt+B", "CommandOrControl+Alt+V",
  "CommandOrControl+Alt+M", "CommandOrControl+Alt+C", "CommandOrControl+Alt+R", "CommandOrControl+Alt+T", "CommandOrControl+Alt+E", "CommandOrControl+Alt+Q",
];

describe("phím tắt mặc định", () => {
  it("cài mới có phím mặc định hợp lệ, không trùng nhau, không trùng phím đã bị chiếm", () => {
    const set = HOTKEY_KEYS.map((k) => DEFAULTS[k]).filter(Boolean);
    expect(set.length).toBeGreaterThanOrEqual(4);
    for (const v of set) {
      expect(isValidAccelerator(v)).toBe(true);
      expect(v.startsWith("CommandOrControl+Alt+")).toBe(true);
      expect(TAKEN.some((t) => sameAccelerator(t, v))).toBe(false);
    }
    expect(new Set(set.map((v) => v.toLowerCase())).size).toBe(set.length);
    expect(DEFAULTS.hotkeysReset1).toBe(true);
    expect(DEFAULTS.hotkeysDefaults2).toBe(true);
  });

  it("config cũ đã bị xóa trống (người dùng chưa tự đặt) → điền mặc định một lần", () => {
    const j = applyHotkeyDefaults({ hotkeysReset1: true, hotkey: "", assistantHotkey: "", voiceHotkey: "", launcherHotkey: "", liveHotkey: "" });
    for (const k of HOTKEY_KEYS) expect(j[k]).toBe(DEFAULT_HOTKEYS[k]);
    expect(j.hotkeysDefaults2).toBe(true);
  });

  it("người dùng đã tự đặt dù một phím → giữ nguyên toàn bộ, kể cả ô trống", () => {
    const j = applyHotkeyDefaults({ hotkey: "F8", assistantHotkey: "", voiceHotkey: "", launcherHotkey: "", liveHotkey: "" });
    expect(j).toMatchObject({ hotkey: "F8", assistantHotkey: "", voiceHotkey: "", launcherHotkey: "", liveHotkey: "", hotkeysDefaults2: true });
  });

  it("đã áp rồi → không chạy lại (người dùng xóa ô sau đó vẫn giữ trống)", () => {
    const j = applyHotkeyDefaults({ hotkeysDefaults2: true, hotkey: "", assistantHotkey: "", voiceHotkey: "", launcherHotkey: "", liveHotkey: "" });
    expect(j.hotkey).toBe("");
  });
});

describe("isValidAccelerator (kiểm IPC settings:set)", () => {
  it("nhận rỗng và tổ hợp do captureAccelerator tạo", () => {
    for (const v of ["", "CommandOrControl+Alt+K", "Alt+Space", "F9", "Super+Up", "CommandOrControl+Shift+5", "CommandOrControl+Alt+/"]) expect(isValidAccelerator(v)).toBe(true);
  });
  it("từ chối giá trị lạ", () => {
    for (const v of [undefined, null, 5, "K", "Shift+K", "Ctrl+Ctrl+K", "Hyper+K", "CommandOrControl+Alt+", "x".repeat(80), "Alt+Space+K"]) expect(isValidAccelerator(v)).toBe(false);
  });
});

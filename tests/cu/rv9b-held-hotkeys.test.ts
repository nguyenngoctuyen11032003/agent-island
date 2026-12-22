import { beforeEach, describe, expect, it, vi } from "vitest";

const reg = new Map<string, () => void>();
vi.mock("electron", () => ({
  globalShortcut: {
    isRegistered: (a: string) => reg.has(a),
    register: (a: string, cb: () => void) => { reg.set(a, cb); return true; },
    unregister: (a: string) => { reg.delete(a); },
    unregisterAll: () => reg.clear(),
  },
}));

import { holdHotkey, releaseHotkey, restoreHeldHotkeys } from "../../src/main/cu/held-hotkeys";

describe("rv9b: phím dừng khẩn cấp của Điều khiển máy sống sót qua unregisterAll", () => {
  beforeEach(() => { for (const a of [...reg.keys()]) releaseHotkey(a); reg.clear(); });
  it("unregisterAll rồi restoreHeldHotkeys → phím có lại và vẫn gọi đúng hàm dừng", () => {
    const stop = vi.fn();
    expect(holdHotkey("Ctrl+Alt+Esc", stop)).toBe(true);
    reg.clear(); // = globalShortcut.unregisterAll() lúc ghi phím tắt mới
    restoreHeldHotkeys();
    expect(reg.has("Ctrl+Alt+Esc")).toBe(true);
    reg.get("Ctrl+Alt+Esc")!();
    expect(stop).toHaveBeenCalledOnce();
  });
  it("đã nhả (phiên kết thúc) thì không đăng ký lại", () => {
    holdHotkey("Ctrl+Alt+Esc", () => {});
    releaseHotkey("Ctrl+Alt+Esc");
    reg.clear();
    restoreHeldHotkeys();
    expect(reg.size).toBe(0);
  });
  it("phím đã bị người khác giữ thì không giành và không ghi sổ", () => {
    reg.set("Ctrl+Alt+Esc", () => {});
    expect(holdHotkey("Ctrl+Alt+Esc", () => {})).toBe(false);
    reg.clear();
    restoreHeldHotkeys();
    expect(reg.size).toBe(0);
  });
});

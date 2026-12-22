import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const handlers = new Map<string, (...a: unknown[]) => unknown>();
vi.mock("electron", () => ({
  globalShortcut: { unregisterAll: () => calls.push("unregisterAll") },
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn); } },
  screen: {},
}));
vi.mock("../../src/main/cu/held-hotkeys", () => ({ restoreHeldHotkeys: () => calls.push("restoreHeld") }));
vi.mock("../../src/main/app/hotkeys", () => ({
  hotkeyRegistry: { releaseAll: () => calls.push("releaseAll") },
  hotkeyReport: () => [], registerHotkeys: () => calls.push("registerHotkeys"), testHotkey: () => ({}),
}));
vi.mock("../../src/main/app/context", () => ({ ctx: { settingsWin: null, settings: {} }, inTempDir: () => false, mods: {}, store: {} }));
vi.mock("../../src/cli/hooks-config", () => ({ install: () => ({}), uninstall: () => ({}) }));
vi.mock("../../src/core/labels", () => ({ displayLabel: () => "" }));
vi.mock("../../src/main/paths", () => ({ CLAUDE_SETTINGS: "", DATA_DIR: "" }));
vi.mock("../../src/main/modules/assistant", () => ({ hasKeyCached: () => false }));
vi.mock("../../src/main/settings-fragments", () => ({ mergeFeatures: () => ({}) }));
vi.mock("../../src/main/integrate", () => ({ alive: () => false }));
vi.mock("../../src/main/app/enrich", () => ({ hooksStatus: () => ({}) }));
vi.mock("../../src/main/app/settings-apply", () => ({ applySettings: async () => false }));
vi.mock("../../src/main/app/snapshot", () => ({ snapshot: () => ({}) }));
vi.mock("../../src/main/app/windows", () => ({ hookJsSource: () => "" }));
vi.mock("../../src/core/first-run", () => ({ prefAfterUserToggle: () => "unset" }));
vi.mock("../../src/main/first-run", () => ({ markFirstRunDone: () => {} }));

import { registerSettingsIpc } from "../../src/main/app/ipc-settings";

describe("rv9b: hotkeys:pause không làm mất phím dừng khẩn cấp của Điều khiển máy", () => {
  beforeEach(() => { calls.length = 0; handlers.clear(); registerSettingsIpc(); });
  it("pause: sau unregisterAll phải khôi phục phím của Điều khiển máy ngay", () => {
    handlers.get("hotkeys:pause")!({});
    expect(calls).toEqual(["releaseAll", "unregisterAll", "restoreHeld"]);
  });
  it("resume: đăng ký lại phím của app rồi khôi phục phím Điều khiển máy", () => {
    handlers.get("hotkeys:pause")!({});
    calls.length = 0;
    handlers.get("hotkeys:resume")!({});
    expect(calls).toEqual(["registerHotkeys", "restoreHeld"]);
  });
});

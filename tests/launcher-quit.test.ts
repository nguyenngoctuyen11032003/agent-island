import { describe, expect, it, vi } from "vitest";

let created = 0;
vi.mock("electron", () => ({
  BrowserWindow: class {
    webContents = { on() {} };
    constructor() { created++; }
    setAlwaysOnTop() {} on() {} loadURL() { return Promise.resolve(); } isDestroyed() { return false; } destroy() {}
  },
  clipboard: {}, screen: {}, shell: {},
}));

describe("launcher khi thoát app", () => {
  it("không tạo sẵn cửa sổ sau before-quit (nếu tạo, app treo không thoát được)", async () => {
    const L = await import("../src/main/launcher");
    L.prewarmLauncher("file:///launcher.html");
    expect(created).toBe(1);
    L.destroyLauncher();
    L.blockPrewarm();
    L.prewarmLauncher("file:///launcher.html");
    expect(created).toBe(1);
  });
});

// Ảnh chụp đợi ổn định của một hành động dở có thể chạy sau khi người dùng đã bấm dừng: không được bật lại bảo vệ chụp.
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: {}, BrowserWindow: class {}, clipboard: {}, desktopCapturer: {}, powerMonitor: {}, screen: {}, shell: {}, globalShortcut: {} }));
vi.mock("../../src/main/app/context", () => ({ launcherIndex: { apps: [] } }));
vi.mock("../../src/main/clip/watcher", () => ({ snapshotPrivateFormats: async () => [] }));
vi.mock("../../src/main/modules/ps", () => ({ writeScript: () => "", spawnPs: () => null }));
vi.mock("../../src/main/cu/fastcap", () => ({ makeFastCapture: () => ({ capture: async () => "shot", captureRegion: async () => "region" }) }));

const { realExecutorDeps } = await import("../../src/main/cu/native");

describe("chụp ảnh sau khi phiên đã dừng", () => {
  it("phiên còn sống thì chuẩn bị (bật bảo vệ chụp) trước mỗi lần chụp; đã dừng thì chụp mà không bật lại", async () => {
    let alive = true, prepared = 0;
    const d = realExecutorDeps({} as never, () => alive, () => undefined, async () => { prepared++; });
    await d.capture({} as never, {} as never); await d.captureRegion({} as never, {} as never); expect(prepared).toBe(2);
    alive = false;
    expect(await d.capture({} as never, {} as never)).toBe("shot"); await d.captureRegion({} as never, {} as never); expect(prepared).toBe(2);
  });
});

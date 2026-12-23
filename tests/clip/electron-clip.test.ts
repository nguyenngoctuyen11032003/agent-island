import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ asked: [] as string[], items: [] as Array<{ types: string[]; getType(t: string): Promise<Blob> }> }));
vi.mock("electron", () => ({
  clipboard: { readText: async () => "", has: async (f: string) => { h.asked.push(f); return true; }, read: async () => h.items, writeText: async () => {}, write: async () => {} },
  ClipboardItem: class {}, nativeImage: {},
}));
import { electronClip } from "../../src/main/clip/electron-clip";
import { snapshotPrivateFormats } from "../../src/main/clip/watcher";
import { isPrivateClip } from "../../src/core/clip-private";

const RAW = (f: string) => `electron application/osclipboard;format="${f}"`;
describe("clipboard Electron 45", () => {
  beforeEach(() => { h.asked = []; h.items = []; });
  it("định dạng riêng của Windows được hỏi qua osclipboard (hỏi tên trần luôn trả false → lộ mật khẩu)", async () => {
    const r = await snapshotPrivateFormats(electronClip);
    expect(h.asked).toEqual(["ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore", "CanIncludeInClipboardHistory"].map(RAW));
    expect(isPrivateClip(r)).toBe(true);
  });
  it("image/png giữ nguyên tên; readRaw trả đúng byte", async () => {
    await electronClip.has("image/png");
    expect(h.asked).toEqual(["image/png"]);
    h.items = [{ types: [RAW("X")], getType: async () => new Blob([new Uint8Array([1, 0, 0, 0])]) }];
    expect([...(await electronClip.readRaw("X"))!]).toEqual([1, 0, 0, 0]);
    expect(await electronClip.readImage()).toBeUndefined();
  });
});

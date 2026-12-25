import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const events: Record<string, (() => void)[]> = {};
let destroyed = false;
vi.mock("electron", () => ({
  BrowserWindow: class {
    webContents = { on: (e: string, f: () => void) => (events[e] ??= []).push(f), send: () => {} };
    setAlwaysOnTop() {}
    setIgnoreMouseEvents() {}
    setBackgroundColor() {}
    setBounds() {}
    setOpacity(v: number) { calls.push(`opacity ${v}`); }
    showInactive() { calls.push("show"); }
    hide() { calls.push("hide"); }
    destroy() { destroyed = true; calls.push("destroy"); }
    isDestroyed() { return destroyed; }
    loadURL() { return Promise.resolve(); }
  },
}));
const { createVenomWindow, REVEAL_MS } = await import("../../src/main/venom/overlay-window");
const open = () => createVenomWindow({ url: "x", preload: "p", below: () => null, stack: "below" })!;
const load = () => { for (const f of events["did-finish-load"]!) f(); };

describe("cửa sổ phủ venom: không lóe ô trắng", () => {
  beforeEach(() => { vi.useFakeTimers(); calls.length = 0; destroyed = false; for (const k of Object.keys(events)) delete events[k]; });
  afterEach(() => vi.useRealTimers());

  it("show() trước khi trang tải: chưa hiện; tải xong mới hiện, vẽ xong mới rõ", () => {
    const w = open(); w.show(); expect(calls).toEqual(["opacity 0"]);
    load(); expect(calls).toEqual(["opacity 0", "show"]);
    vi.advanceTimersByTime(REVEAL_MS); expect(calls.at(-1)).toBe("opacity 1");
  });
  it("ẩn và hủy: làm trong suốt trước, không hẹn giờ nào bật lại", () => {
    const w = open(); w.show(); load(); w.hide(); vi.advanceTimersByTime(1000);
    expect(calls.slice(-2)).toEqual(["opacity 0", "hide"]); expect(calls).not.toContain("opacity 1");
    w.destroy(); expect(calls.slice(-3)).toEqual(["opacity 0", "hide", "destroy"]); expect(vi.getTimerCount()).toBe(0);
  });
  it("không ai gọi show() thì tải xong vẫn không hiện", () => { open(); load(); expect(calls).toEqual(["opacity 0"]); });
});

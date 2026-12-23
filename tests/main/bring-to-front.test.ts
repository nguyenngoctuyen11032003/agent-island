import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { heldRows } from "../../src/core/held-rows";

vi.mock("electron", () => ({ app: { isPackaged: true }, BrowserWindow: class {}, screen: {} }));
const { bringToFront } = await import("../../src/main/window");

function fakeWin() {
  let onTop = false;
  const listeners: Array<() => void> = [];
  const w = {
    isDestroyed: () => false, isMinimized: () => false, isVisible: () => true, isFocused: () => true,
    show() {}, moveTop() {}, restore() {}, focus() {},
    setAlwaysOnTop: (v: boolean) => { onTop = v; },
    once: (_e: string, f: () => void) => { listeners.push(f); },
  };
  return { w: w as never, onTop: () => onTop, listeners, blur: () => listeners.splice(0).forEach((f) => f()) };
}

describe("bringToFront: không được để cửa sổ tụt ra sau khi Windows từ chối focus", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("vẫn ở trên cùng dù isFocused() nói có focus; người dùng rời đi mới hạ", () => {
    const f = fakeWin(); bringToFront(f.w); vi.advanceTimersByTime(5000);
    expect(f.onTop()).toBe(true);
    f.blur();
    expect(f.onTop()).toBe(false);
  });
  it("bấm mở nhiều lần chỉ gắn một bộ nghe", () => {
    const f = fakeWin(); bringToFront(f.w); vi.advanceTimersByTime(300); bringToFront(f.w); vi.advanceTimersByTime(300);
    expect(f.listeners).toHaveLength(1);
  });
});

describe("heldRows: số hàng phiên không đổi khi trang đang mở", () => {
  it("chốt ở lần đầu có phiên, tối đa 4", () => {
    expect(heldRows(0, 0)).toBe(0);
    expect(heldRows(0, 2)).toBe(2);
    expect(heldRows(0, 9)).toBe(4);
    expect(heldRows(2, 5)).toBe(2);
    expect(heldRows(2, 0)).toBe(2);
  });
});

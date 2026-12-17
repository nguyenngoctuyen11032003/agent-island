import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPointerWatch } from "../../src/main/app/pointer-watch";

const B = { x: 100, y: 0, width: 560, height: 500 };
function setup(over: { visible?: boolean; alive?: boolean } = {}) {
  const st = { cursor: { x: 300, y: 50 }, visible: over.visible ?? true, alive: over.alive ?? true };
  const sent: string[] = [];
  const w = createPointerWatch({ isAlive: () => st.alive, isVisible: () => st.visible, cursor: () => st.cursor, bounds: () => B, sendOut: () => sent.push("out"), intervalMs: 120 });
  return { st, sent, w };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("pointer-watch: chỉ quét con trỏ khi cần", () => {
  it("nhàn rỗi (chuột không ở trên island, island không bung): KHÔNG có timer nào", () => {
    const { w } = setup();
    expect(vi.getTimerCount()).toBe(0);
    w.set({ hit: false, expanded: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("chuột ở trên island hoặc island đang bung: bật; hết cả hai: tắt hẳn", () => {
    const { w } = setup();
    w.set({ hit: true, expanded: false });
    expect(vi.getTimerCount()).toBe(1);
    w.set({ hit: false, expanded: true });
    expect(vi.getTimerCount()).toBe(1);
    w.set({ hit: false, expanded: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gọi set nhiều lần liên tiếp không tạo thêm timer", () => {
    const { w } = setup();
    for (let i = 0; i < 5; i++) w.set({ hit: true, expanded: true });
    expect(vi.getTimerCount()).toBe(1);
  });

  it("con trỏ rời cửa sổ: báo pointer-out đúng 3 lần rồi thôi (như cũ), nhịp 120 ms", () => {
    const { w, st, sent } = setup();
    w.set({ hit: true, expanded: false });
    vi.advanceTimersByTime(120 * 2);
    expect(sent).toEqual([]);
    st.cursor = { x: 5, y: 900 };
    vi.advanceTimersByTime(120);
    expect(sent.length).toBe(1);
    vi.advanceTimersByTime(120 * 10);
    expect(sent.length).toBe(3);
  });

  it("con trỏ quay lại trong cửa sổ thì đếm lại từ đầu", () => {
    const { w, st, sent } = setup();
    w.set({ hit: true, expanded: false });
    st.cursor = { x: 0, y: 0 };
    vi.advanceTimersByTime(120 * 5);
    expect(sent.length).toBe(3);
    st.cursor = { x: 300, y: 50 };
    vi.advanceTimersByTime(120);
    st.cursor = { x: 0, y: 0 };
    vi.advanceTimersByTime(120 * 5);
    expect(sent.length).toBe(6);
  });

  it("bật lại sau khi tắt thì cũng đếm lại từ đầu (không mang trạng thái cũ)", () => {
    const { w, st, sent } = setup();
    st.cursor = { x: 0, y: 0 };
    w.set({ hit: true, expanded: false });
    vi.advanceTimersByTime(120 * 5);
    w.set({ hit: false, expanded: false });
    w.set({ hit: true, expanded: false });
    vi.advanceTimersByTime(120 * 5);
    expect(sent.length).toBe(6);
  });

  it("island ẩn hoặc đã hủy: không báo gì, không ném lỗi", () => {
    const a = setup({ visible: false }); a.st.cursor = { x: 0, y: 0 };
    a.w.set({ hit: true, expanded: true }); vi.advanceTimersByTime(1000);
    expect(a.sent).toEqual([]);
    const b = setup({ alive: false }); b.st.cursor = { x: 0, y: 0 };
    b.w.set({ hit: true, expanded: true }); expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
    expect(b.sent).toEqual([]);
  });

  it("stop() gỡ timer", () => {
    const { w } = setup();
    w.set({ hit: true, expanded: true });
    w.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

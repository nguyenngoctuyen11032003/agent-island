import { afterEach, describe, expect, it, vi } from "vitest";
import { setVisibleInterval, type VisibilityLike } from "../../src/renderer/visible-interval";

function fakeDoc(): VisibilityLike & { set(h: boolean): void } {
  const ls = new Set<() => void>();
  const d = { hidden: false, addEventListener: (_t: string, f: () => void) => { ls.add(f); }, removeEventListener: (_t: string, f: () => void) => { ls.delete(f); }, set(h: boolean) { d.hidden = h; for (const f of [...ls]) f(); } };
  return d as never;
}
afterEach(() => vi.useRealTimers());

describe("setVisibleInterval (A8-08)", () => {
  it("chạy khi hiện, dừng khi ẩn, hiện lại thì chạy ngay một lần", () => {
    vi.useFakeTimers();
    const d = fakeDoc(); const fn = vi.fn();
    const off = setVisibleInterval(fn, 1000, d);
    vi.advanceTimersByTime(3000); expect(fn).toHaveBeenCalledTimes(3);
    d.set(true);
    vi.advanceTimersByTime(10_000); expect(fn).toHaveBeenCalledTimes(3);
    d.set(false); expect(fn).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(1000); expect(fn).toHaveBeenCalledTimes(5);
    off();
    vi.advanceTimersByTime(5000); expect(fn).toHaveBeenCalledTimes(5);
  });
  it("khởi đầu khi đang ẩn thì không chạy", () => {
    vi.useFakeTimers();
    const d = fakeDoc(); d.set(true); const fn = vi.fn();
    setVisibleInterval(fn, 500, d);
    vi.advanceTimersByTime(5000); expect(fn).not.toHaveBeenCalled();
  });
});

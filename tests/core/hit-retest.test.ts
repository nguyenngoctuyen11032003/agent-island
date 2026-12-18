import { afterEach, describe, expect, it, vi } from "vitest";
import { HIT_RETEST_DELAYS_MS, scheduleHitRetest } from "../../src/core/hit-retest";

afterEach(() => vi.useRealTimers());

describe("scheduleHitRetest", () => {
  it("gọi lại đúng theo từng mốc, mốc đầu là 0 ms, mốc cuối ≥ lúc lò xo kết thúc", () => {
    vi.useFakeTimers();
    const run = vi.fn();
    scheduleHitRetest(run);
    expect(HIT_RETEST_DELAYS_MS[0]).toBe(0);
    expect(HIT_RETEST_DELAYS_MS.at(-1)!).toBeGreaterThanOrEqual(800);
    expect(HIT_RETEST_DELAYS_MS.every((d, i, a) => i === 0 || d > a[i - 1]!)).toBe(true);
    vi.advanceTimersByTime(0);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(HIT_RETEST_DELAYS_MS.at(-1)!);
    expect(run).toHaveBeenCalledTimes(HIT_RETEST_DELAYS_MS.length);
  });
  it("huỷ thì không còn lần gọi nào; sau khi chạy hết không còn timer treo (0 lần đánh thức lúc rảnh)", () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const cancel = scheduleHitRetest(run, [0, 50, 100]);
    vi.advanceTimersByTime(60);
    expect(run).toHaveBeenCalledTimes(2);
    cancel();
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(2);
    const run2 = vi.fn();
    scheduleHitRetest(run2, [0, 10]);
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("đổi trạng thái liên tiếp: huỷ lượt cũ rồi hẹn lượt mới (không chồng lần gọi)", () => {
    vi.useFakeTimers();
    const run = vi.fn();
    let cancel = scheduleHitRetest(run, [0, 100]);
    vi.advanceTimersByTime(10);
    cancel(); cancel = scheduleHitRetest(run, [0, 100]);
    vi.advanceTimersByTime(500);
    expect(run).toHaveBeenCalledTimes(3);
  });
});

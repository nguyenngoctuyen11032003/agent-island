import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleTimer } from "../src/main/app/idle-timer";

describe("createIdleTimer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it("hết hạn thì gọi onIdle một lần; touch đẩy hạn ra", () => {
    const f = vi.fn();
    const t = createIdleTimer(1000, f);
    t.touch();
    vi.advanceTimersByTime(900); t.touch(); vi.advanceTimersByTime(900);
    expect(f).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(f).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("cancel hủy hạn", () => {
    const f = vi.fn();
    const t = createIdleTimer(1000, f);
    t.touch(); t.cancel(); vi.advanceTimersByTime(5000);
    expect(f).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from "vitest";
import { createLineWaiters } from "../src/main/modules/tts";

describe("createLineWaiters (A5-04)", () => {
  it("dòng tới đâu trả cho yêu cầu cũ nhất", async () => {
    const q = createLineWaiters();
    const a = q.wait(1000), b = q.wait(1000);
    q.feed("a.wav"); q.feed("b.wav");
    expect(await a).toBe("a.wav"); expect(await b).toBe("b.wav");
    expect(q.size()).toBe(0);
  });
  it("hết hạn thì tự gỡ khỏi hàng đợi, gọi onTimeout và không làm lệch âm thanh sau đó", async () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    const q = createLineWaiters(onTimeout);
    const a = q.wait(50);
    vi.advanceTimersByTime(60);
    expect(await a).toBe(null);
    expect(q.size()).toBe(0);
    expect(onTimeout).toHaveBeenCalledOnce();
    vi.useRealTimers();
    const b = q.wait(1000);
    q.feed("b.wav");
    expect(await b).toBe("b.wav");
  });
  it("flush trả null cho mọi yêu cầu đang chờ", async () => {
    const q = createLineWaiters();
    const a = q.wait(1000);
    q.flush();
    expect(await a).toBe(null);
    expect(q.size()).toBe(0);
  });
});

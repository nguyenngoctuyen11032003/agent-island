import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchJsonOk, idleAbort } from "../src/core/net-timeout";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("idleAbort (A5-08)", () => {
  it("hủy khi im lặng quá hạn; touch() gia hạn", () => {
    const g = idleAbort(undefined, 1000);
    vi.advanceTimersByTime(900); g.touch();
    vi.advanceTimersByTime(900);
    expect(g.signal.aborted).toBe(false);
    vi.advanceTimersByTime(200);
    expect(g.signal.aborted).toBe(true);
    expect(g.timedOut()).toBe(true);
  });
  it("hủy theo tín hiệu cha và không báo timedOut", () => {
    const parent = new AbortController();
    const g = idleAbort(parent.signal, 1000);
    parent.abort();
    expect(g.signal.aborted).toBe(true);
    expect(g.timedOut()).toBe(false);
  });
  it("done() dừng đồng hồ", () => {
    const g = idleAbort(undefined, 1000);
    g.done();
    vi.advanceTimersByTime(5000);
    expect(g.signal.aborted).toBe(false);
  });
});

describe("fetchJsonOk (A5-09)", () => {
  it("trả JSON khi ok", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([1]), { status: 200 }));
    await expect(fetchJsonOk("https://x", {}, 5000, f as never)).resolves.toEqual([1]);
  });
  it("ném lỗi có mã HTTP khi !ok (không đọc JSON của trang lỗi)", async () => {
    const f = vi.fn(async () => new Response("rate limit", { status: 403 }));
    await expect(fetchJsonOk("https://x", {}, 5000, f as never)).rejects.toThrow(/403/);
  });
  it("hết thời gian thì ném lỗi rõ", async () => {
    const f = vi.fn((_u: string, init: RequestInit) => new Promise((_r, rej) => { init.signal?.addEventListener("abort", () => rej(new Error("aborted"))); }));
    const p = fetchJsonOk("https://x", {}, 5000, f as never);
    const assertion = expect(p).rejects.toThrow(/quá thời gian/i);
    await vi.advanceTimersByTimeAsync(5001);
    await assertion;
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCaptureGuard, RECORD_MAX_MS, SHOT_MAX_MS } from "../../src/main/modules/controls-win/capture-guard";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Tua đồng hồ giả và để các Promise của poll chạy xong. */
async function tick(ms: number) { await vi.advanceTimersByTimeAsync(ms); }

function setup(script: Array<boolean | null> | (() => boolean | null), over: { appearMs?: number; idlePolls?: number } = {}) {
  const calls: boolean[] = [];
  let i = 0;
  const poll = vi.fn(async () => (typeof script === "function" ? script() : script[Math.min(i++, script.length - 1)]!));
  const g = createCaptureGuard({ protect: (on) => calls.push(on), poll, intervalMs: 700, ...over });
  return { g, calls, poll };
}

describe("CaptureGuard", () => {
  it("bật bảo vệ NGAY khi begin (trước cả lần dò đầu), chưa tắt khi lớp phủ còn hiện", async () => {
    const { g, calls } = setup([true]);
    g.begin();
    expect(calls).toEqual([true]);
    expect(g.active()).toBe(true);
    await tick(10_000);
    expect(calls).toEqual([true]);
    g.dispose();
    expect(calls).toEqual([true, false]);
  });

  it("thấy lớp phủ rồi biến mất (chụp xong/huỷ) → tắt bảo vệ sau vài lần dò liên tiếp", async () => {
    const { g, calls } = setup([false, true, true, false, false, false]);
    g.begin();
    await tick(700 * 5);
    expect(g.active()).toBe(true);
    await tick(700 * 3);
    expect(calls).toEqual([true, false]);
    expect(g.active()).toBe(false);
  });

  it("chống chớp: lớp phủ → thanh quay có một nhịp trống thì KHÔNG kết thúc", async () => {
    const { g, calls } = setup([true, false, true, true, true, true, false, false, false]);
    g.begin(RECORD_MAX_MS);
    await tick(700 * 6);
    expect(calls).toEqual([true]);
    await tick(700 * 4);
    expect(calls).toEqual([true, false]);
  });

  it("Snipping Tool không bao giờ hiện (mở thất bại/đóng ngay) → tắt sau appearMs", async () => {
    const { g, calls } = setup([false], { appearMs: 5000 });
    g.begin();
    await tick(4000);
    expect(calls).toEqual([true]);
    await tick(2000);
    expect(calls).toEqual([true, false]);
  });

  it("không đọc được (null) không làm kết thúc sớm, chỉ tới hạn chót", async () => {
    const { g, calls } = setup([true, null], { appearMs: 1000 });
    g.begin(60_000);
    await tick(30_000);
    expect(calls).toEqual([true]);
    await tick(31_000);
    expect(calls).toEqual([true, false]);
  });

  it("hạn chót luôn kết thúc dù lớp phủ vẫn báo hiện (không giữ bảo vệ mãi)", async () => {
    const { g, calls } = setup(() => true);
    g.begin(20_000);
    await tick(19_000);
    expect(g.active()).toBe(true);
    await tick(2_500);
    expect(calls).toEqual([true, false]);
  });

  it("poll ném lỗi được coi như không biết, không làm sập", async () => {
    const calls: boolean[] = [];
    const g = createCaptureGuard({ protect: (on) => calls.push(on), poll: async () => { throw new Error("x"); }, intervalMs: 700, appearMs: 3000 });
    g.begin();
    await tick(4000);
    expect(calls).toEqual([true, false]);
  });

  it("begin lần hai khi đang giữ: không bật chồng, gia hạn phiên", async () => {
    const { g, calls } = setup([true]);
    g.begin(10_000);
    await tick(8000);
    g.begin(10_000);
    await tick(8000);
    expect(calls).toEqual([true]);
    await tick(3000);
    expect(calls).toEqual([true, false]);
  });

  it("end()/dispose() tắt ngay một lần và không còn dò nữa", async () => {
    const { g, calls, poll } = setup([true]);
    g.begin();
    await tick(1500);
    const n = poll.mock.calls.length;
    g.end(); g.end(); g.dispose();
    expect(calls).toEqual([true, false]);
    await tick(10_000);
    expect(poll.mock.calls.length).toBe(n);
  });

  it("protect ném lỗi (cửa sổ đã đóng) không làm hỏng guard", async () => {
    const g = createCaptureGuard({ protect: () => { throw new Error("destroyed"); }, poll: async () => false, intervalMs: 700, appearMs: 1000 });
    expect(() => g.begin()).not.toThrow();
    await tick(2000);
    expect(g.active()).toBe(false);
  });

  it("hạn chót mặc định: quay lâu hơn chụp", () => {
    expect(RECORD_MAX_MS).toBeGreaterThan(SHOT_MAX_MS);
  });
});

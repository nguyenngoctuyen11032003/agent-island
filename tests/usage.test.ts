import { describe, expect, it } from "vitest";
import { claudeUsage, contextOf, fullIn, UsageTracker } from "../src/core/usage";

describe("claudeUsage / contextOf", () => {
  const status = { rate_limits: { five_hour: { used_percentage: 42.5, resets_at: 2_000_000_000 }, seven_day: { used_percentage: 10 } }, context_window: { used_percentage: 63 } };
  it("đọc 5 giờ và tuần, bỏ cái thiếu số", () => {
    expect(claudeUsage(status)).toEqual([{ minutes: 300, used: 42.5, resetsAt: 2_000_000_000 }, { minutes: 10080, used: 10 }]);
    expect(claudeUsage({ rate_limits: { five_hour: {} } })).toEqual([]);
    expect(claudeUsage(null)).toEqual([]);
    expect(claudeUsage({ rate_limits: { five_hour: { used_percentage: -5 } } })).toEqual([]);
  });
  it("giới hạn chi tiêu theo chu kỳ", () => {
    expect(claudeUsage({ rate_limits: { spend_limit: { used_percentage: 5, period: "daily" } } })[0]!.minutes).toBe(1440);
  });
  it("context", () => {
    expect(contextOf(status)).toBe(63);
    expect(contextOf({})).toBeUndefined();
  });
});

describe("fullIn", () => {
  const m = 60_000;
  it("ước tính phút còn lại theo tốc độ", () => {
    // 10% mỗi 10 phút, đang ở 50% => 50% nữa = 50 phút
    expect(fullIn([[0, 40], [10 * m, 50]], 10 * m)).toBe(50);
  });
  it("không ước tính khi chưa đủ 5 phút, không tăng, hoặc sẽ reset trước", () => {
    expect(fullIn([[0, 40], [2 * m, 50]], 2 * m)).toBeUndefined();
    expect(fullIn([[0, 50], [10 * m, 50]], 10 * m)).toBeUndefined();
    expect(fullIn([[0, 40], [10 * m, 50]], 10 * m, (10 * m + 30 * m) / 1000)).toBeUndefined();
    expect(fullIn([[0, 40], [10 * m, 100]], 10 * m)).toBeUndefined();
  });
});

describe("UsageTracker", () => {
  it("giữ tốc độ, đặt lại khi reset, bỏ giới hạn đã hết hạn", () => {
    let t = 1_000_000_000_000;
    const u = new UsageTracker(() => t);
    expect(u.set("claude", [{ minutes: 300, used: 10 }])).toBe(true);
    expect(u.set("claude", [{ minutes: 300, used: 10 }])).toBe(false);
    t += 10 * 60_000;
    u.set("claude", [{ minutes: 300, used: 20 }]);
    expect(u.list()[0]!.windows[0]!.fullIn).toBe(80);
    t += 60_000;
    u.set("claude", [{ minutes: 300, used: 2 }]); // reset
    expect(u.list()[0]!.windows[0]!.fullIn).toBeUndefined();
    u.set("claude", [{ minutes: 300, used: 5, resetsAt: t / 1000 - 10 }]); // đã hết hạn
    expect(u.list()).toEqual([]);
  });
});

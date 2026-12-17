import { describe, expect, it } from "vitest";
import { parseCodexUsageTail } from "../src/core/codex-usage";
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

// Đối chiếu với tài liệu chính thức https://code.claude.com/docs/en/statusline (xem NOTES/agents-session.md, đọc ngày 2026-12-17;
// Claude Code 2.1.348 trên máy). Mẫu JSON bên dưới là ví dụ trong tài liệu đó.
describe("khớp tài liệu status line của Claude Code", () => {
  const docSample = {
    context_window: { total_input_tokens: 15500, total_output_tokens: 1200, context_window_size: 200000, used_percentage: 8, remaining_percentage: 92 },
    rate_limits: {
      five_hour: { used_percentage: 23.5, resets_at: 1738425600 },
      seven_day: { used_percentage: 41.2, resets_at: 1738857600 },
      spend_limit: { used_percentage: 62.8, resets_at: 1740787200, used_usd: 314.12, limit_usd: 500, period: "monthly" },
    },
  };
  it("đọc đủ ba cửa sổ của mẫu trong tài liệu, reset tính bằng giây epoch", () => {
    expect(claudeUsage(docSample)).toEqual([
      { minutes: 300, used: 23.5, resetsAt: 1738425600 },
      { minutes: 10080, used: 41.2, resetsAt: 1738857600 },
      { minutes: 43200, used: 62.8, resetsAt: 1740787200 },
    ]);
    expect(contextOf(docSample)).toBe(8);
  });
  it("mỗi cửa sổ có thể vắng riêng; tài liệu: used_percentage của ngữ cảnh có thể null đầu phiên", () => {
    expect(claudeUsage({ rate_limits: { seven_day: { used_percentage: 3, resets_at: 5 } } })).toEqual([{ minutes: 10080, used: 3, resetsAt: 5 }]);
    expect(claudeUsage({ rate_limits: {} })).toEqual([]);
    expect(contextOf({ context_window: { used_percentage: null, remaining_percentage: null } })).toBeUndefined();
  });
  it("spend_limit: chu kỳ daily/weekly/monthly; vắng period (có thể vắng theo tài liệu) dùng mặc định tháng; vượt 100% vẫn đọc", () => {
    const m = (period?: string, used = 10) => claudeUsage({ rate_limits: { spend_limit: { used_percentage: used, ...(period ? { period } : {}) } } })[0]!.minutes;
    expect([m("daily"), m("weekly"), m("monthly"), m()]).toEqual([1440, 10080, 43200, 43200]);
    expect(claudeUsage({ rate_limits: { spend_limit: { used_percentage: 130 } } })[0]!.used).toBe(130);
  });
  it("trường lạ, kiểu sai (chuỗi) không làm hỏng việc đọc", () => {
    expect(claudeUsage({ rate_limits: { five_hour: { used_percentage: "50", resets_at: "x" }, mới_lạ: { used_percentage: 5 } } })).toEqual([]);
    expect(contextOf({ context_window: { used_percentage: "63" } })).toBeUndefined();
  });
});

// Bản ghi token_count thật của codex-cli 0.166.0 (đọc trên máy ngày 2026-12-17; chỉ giữ các con số, bỏ nội dung khác).
describe("khớp bản ghi rollout của Codex 0.166.0", () => {
  const rec = JSON.stringify({
    timestamp: "2026-12-17T01:40:00.000Z", type: "event_msg",
    payload: {
      type: "token_count",
      info: { total_token_usage: { total_tokens: 90000 }, last_token_usage: { input_tokens: 40000, cached_input_tokens: 30000, cache_write_input_tokens: 0, output_tokens: 700, reasoning_output_tokens: 100, total_tokens: 47500 }, last_usage_includes_reasoning: true, model_context_window: 475000 },
      rate_limits: { limit_id: "codex", limit_name: null, primary: { used_percent: 2, window_minutes: 300, resets_at: 1797450581 }, secondary: { used_percent: 32, window_minutes: 10080, resets_at: 1797988297 }, credits: { has_credits: false, unlimited: false, balance: null }, individual_limit: null, spend_control_reached: null, plan_type: "team", rate_limit_reached_type: null },
    },
  });
  it("đọc primary/secondary và % ngữ cảnh; trường mới (credits, plan_type…) không làm hỏng", () => {
    const u = parseCodexUsageTail(`{"cắt giữa dòng\n${rec}\n`)!;
    expect(u.windows).toEqual([{ minutes: 300, used: 2, resetsAt: 1797450581 }, { minutes: 10080, used: 32, resetsAt: 1797988297 }]);
    expect(u.context).toBe(10);
    expect(u.at).toBe(Date.parse("2026-12-17T01:40:00.000Z"));
  });
});

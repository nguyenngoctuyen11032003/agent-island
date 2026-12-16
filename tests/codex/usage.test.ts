import { describe, expect, it } from "vitest";
import { codexContext, codexUsageWindows, liveCodexWindows, paceFullIn, parseCodexUsageTail } from "../../src/core/codex-usage";

// Dạng thật quan sát trong ~/.codex/sessions (codex-cli 0.166.0), số đã đổi.
const tokenCount = (used5h: number, usedWeek: number, ts = "2026-12-16T07:00:00.000Z") => JSON.stringify({
  timestamp: ts, type: "event_msg",
  payload: {
    type: "token_count",
    info: { total_token_usage: { total_tokens: 90000 }, last_token_usage: { input_tokens: 50000, total_tokens: 64000 }, model_context_window: 256000 },
    rate_limits: {
      limit_id: "codex", limit_name: null,
      primary: { used_percent: used5h, window_minutes: 300, resets_at: 1_900_000_000 },
      secondary: { used_percent: usedWeek, window_minutes: 10080, resets_at: 1_900_500_000 },
      credits: { has_credits: false, unlimited: false, balance: null }, plan_type: "team",
    },
  },
});
const chat = JSON.stringify({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "BÍ MẬT rate_limits" }] } });

describe("codexUsageWindows", () => {
  it("primary/secondary → cửa sổ 5 giờ và tuần", () => {
    expect(codexUsageWindows({ primary: { used_percent: 3, window_minutes: 300, resets_at: 1793735459 }, secondary: { used_percent: 16, window_minutes: 10080, resets_at: 1794300854 } }))
      .toEqual([{ minutes: 300, used: 3, resetsAt: 1793735459 }, { minutes: 10080, used: 16, resetsAt: 1794300854 }]);
  });
  it("bỏ cửa sổ null/thiếu số/âm; không có resets_at vẫn được", () => {
    expect(codexUsageWindows({ primary: { used_percent: 7, window_minutes: 43200 }, secondary: null })).toEqual([{ minutes: 43200, used: 7 }]);
    expect(codexUsageWindows({ primary: { used_percent: "7", window_minutes: 300 } })).toEqual([]);
    expect(codexUsageWindows({ primary: { used_percent: -1, window_minutes: 300 } })).toEqual([]);
    expect(codexUsageWindows(null)).toEqual([]);
  });
});

describe("parseCodexUsageTail", () => {
  it("lấy bản ghi rate_limits MỚI NHẤT, bỏ dòng hội thoại dù có chữ rate_limits", () => {
    const text = [tokenCount(3, 16), tokenCount(5, 17, "2026-12-16T08:00:00.000Z"), chat, ""].join("\n");
    const r = parseCodexUsageTail(text)!;
    expect(r.windows.map((w) => w.used)).toEqual([5, 17]);
    expect(r.at).toBe(Date.parse("2026-12-16T08:00:00.000Z"));
    expect(r.context).toBe(25); // 64000 / 256000
    expect(JSON.stringify(r)).not.toContain("BÍ MẬT");
  });
  it("dòng đầu bị cắt dở (đọc đuôi file) và dòng hỏng thì bỏ qua", () => {
    const text = tokenCount(9, 9).slice(40) + "\n{hỏng\n" + tokenCount(4, 8);
    expect(parseCodexUsageTail(text)!.windows.map((w) => w.used)).toEqual([4, 8]);
  });
  it("không có số nào → null", () => {
    expect(parseCodexUsageTail(chat)).toBeNull();
    expect(parseCodexUsageTail("")).toBeNull();
  });
});

describe("codexContext", () => {
  it("% context từ last_token_usage / model_context_window; thiếu số → undefined", () => {
    expect(codexContext({ last_token_usage: { total_tokens: 128000 }, model_context_window: 256000 })).toBe(50);
    expect(codexContext({ last_token_usage: { total_tokens: 1 }, model_context_window: 0 })).toBeUndefined();
    expect(codexContext({})).toBeUndefined();
  });
});

describe("paceFullIn (ước tính đầy sau… từ một lần đọc)", () => {
  const now = 1_900_000_000_000;
  it("đã dùng 50% sau 1 giờ của cửa sổ 5 giờ → đầy sau ~60 phút (trước khi reset)", () => {
    const w = { minutes: 300, used: 50, resetsAt: now / 1000 + 4 * 3600 };
    expect(paceFullIn(w, now)).toBe(60);
  });
  it("sẽ reset trước khi đầy → undefined", () => {
    const w = { minutes: 300, used: 10, resetsAt: now / 1000 + 4 * 3600 };
    expect(paceFullIn(w, now)).toBeUndefined();
  });
  it("mới vào cửa sổ (<5 phút), đã đầy, hoặc thiếu resets_at → undefined (không đoán)", () => {
    expect(paceFullIn({ minutes: 300, used: 5, resetsAt: now / 1000 + 300 * 60 - 60 }, now)).toBeUndefined();
    expect(paceFullIn({ minutes: 300, used: 100, resetsAt: now / 1000 + 60 }, now)).toBeUndefined();
    expect(paceFullIn({ minutes: 300, used: 50 }, now)).toBeUndefined();
  });
});

describe("liveCodexWindows", () => {
  it("bỏ cửa sổ đã reset, thêm fullIn cho cửa sổ còn hạn", () => {
    const now = 1_900_000_000_000;
    const out = liveCodexWindows([
      { minutes: 300, used: 90, resetsAt: now / 1000 - 10 },
      { minutes: 300, used: 50, resetsAt: now / 1000 + 4 * 3600 },
    ], now);
    expect(out).toEqual([{ minutes: 300, used: 50, resetsAt: now / 1000 + 4 * 3600, fullIn: 60 }]);
  });
});

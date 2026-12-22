import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_FOCUS_SETTINGS, type FocusSessionState, type FocusStats } from "../../src/core/m8-types";
import { createFocusApi, parseState, parseStats } from "../../src/renderer/focus/api";
import { FocusSettingsView } from "../../src/renderer/focus/FocusSettings";
import { FocusView, type FocusViewProps } from "../../src/renderer/focus/FocusView";
import { dict, makeTl } from "../../src/renderer/focus/i18n";
import { appsToText, CHART, filterSuggestions, fmtClock, fmtDuration, goalProgress, msLeft, parseAppsText, weekChart, weekdayLabels } from "../../src/renderer/focus/model";

const MIN = 60_000;
const t = makeTl("vi");
const NOW = new Date(2026, 5, 10, 15, 0, 0).getTime();
const IDLE: FocusSessionState = { phase: "idle", task: "", startedAt: 0, endsAt: 0, blockedApps: [] };
const RUN: FocusSessionState = { phase: "focus", task: "Viết báo cáo", startedAt: NOW - 5 * MIN, endsAt: NOW + 20 * MIN, blockedApps: ["slack"] };
const STATS: FocusStats = { days: {}, sessionsToday: 2, todayMs: 50 * MIN, weekMs: 200 * MIN, last7: [0, 30 * MIN, 0, 60 * MIN, 20 * MIN, 40 * MIN, 50 * MIN], byTask: [{ task: "Báo cáo", ms: 90 * MIN }, { task: "", ms: 10 * MIN }] };

function view(over: Partial<FocusViewProps> = {}): string {
  const props: FocusViewProps = {
    t, lang: "vi", status: "ready", state: IDLE, stats: STATS, now: NOW, settings: { ...DEFAULT_FOCUS_SETTINGS }, suggestions: [], task: "", minutes: 25,
    onTask: vi.fn(), onTaskCommit: vi.fn(), onMinutes: vi.fn(), onStart: vi.fn(), onStop: vi.fn(), onPick: vi.fn(), onRetry: vi.fn(), ...over,
  };
  return renderToStaticMarkup(createElement(FocusView, props));
}

describe("i18n", () => {
  it("vi và en có cùng bộ khóa, không chuỗi rỗng, khóa không chứa dấu chấm", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const l of ["vi", "en"] as const) for (const [k, v] of Object.entries(dict[l])) { expect(v.trim().length, k).toBeGreaterThan(0); expect(k).not.toContain("."); }
  });
  it("mọi biến {x} ở vi cũng có ở en", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(dict.vi) as Array<keyof typeof dict.vi>) expect(vars(dict.en[k]), k).toEqual(vars(dict.vi[k]));
  });
  it("biến được thay; khóa lạ trả chính nó; en hoạt động", () => {
    expect(t("startAria", { m: 25 })).toBe("Bắt đầu phiên tập trung 25 phút");
    expect(makeTl("en")("durMin", { m: 3 })).toBe("3 min");
    expect(t("nope" as never)).toBe("nope");
  });
});

describe("model", () => {
  it("fmtClock: mm:ss, h:mm:ss, làm tròn lên giây, rác → 00:00", () => {
    expect(fmtClock(25 * MIN)).toBe("25:00");
    expect(fmtClock(1)).toBe("00:01");
    expect(fmtClock(3_725_000)).toBe("1:02:05");
    for (const v of [-5, NaN, Infinity * 0]) expect(fmtClock(v)).toBe("00:00");
  });
  it("fmtDuration", () => {
    expect(fmtDuration(30_000, t)).toBe("dưới 1 phút");
    expect(fmtDuration(25 * MIN, t)).toBe("25 phút");
    expect(fmtDuration(120 * MIN, t)).toBe("2 giờ");
    expect(fmtDuration(65 * MIN, t)).toBe("1 giờ 5 phút");
    expect(fmtDuration(NaN, t)).toBe("dưới 1 phút");
  });
  it("goalProgress: kẹp 0–100, mục tiêu 0 = không dùng", () => {
    expect(goalProgress(60 * MIN, 120)).toEqual({ hasGoal: true, pct: 50, reached: false });
    expect(goalProgress(500 * MIN, 120)).toEqual({ hasGoal: true, pct: 100, reached: true });
    expect(goalProgress(-5, 120).pct).toBe(0);
    expect(goalProgress(60 * MIN, 0).hasGoal).toBe(false);
    expect(goalProgress(60 * MIN, NaN).hasGoal).toBe(false);
  });
  it("weekChart: 7 cột trong khung, cột cao nhất đầy, ngày 0 không có cột, vạch mục tiêu nằm trong khung", () => {
    const c = weekChart(STATS.last7, 90);
    expect(c.bars).toHaveLength(7);
    for (const b of c.bars) { expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.w).toBeLessThanOrEqual(CHART.w); expect(b.y).toBeGreaterThanOrEqual(CHART.top); expect(b.y + b.h).toBeLessThanOrEqual(CHART.base + 1e-9); }
    expect(c.bars[0]!.h).toBe(0);
    expect(c.bars[3]!.h).toBeGreaterThan(c.bars[1]!.h);
    expect(c.bars[6]!.today).toBe(true);
    expect(c.goalY).toBeGreaterThanOrEqual(CHART.top);
    expect(c.goalY).toBeLessThanOrEqual(CHART.base);
    expect(weekChart(STATS.last7, 0).goalY).toBeUndefined();
  });
  it("weekChart chịu dữ liệu rác/thiếu; mục tiêu lớn hơn mọi cột vẫn nằm trong khung", () => {
    const c = weekChart([NaN, -5, 1] as number[], 1000);
    expect(c.bars).toHaveLength(7);
    expect(c.bars.every((b) => Number.isFinite(b.y) && Number.isFinite(b.h) && b.h >= 0)).toBe(true);
    expect(c.goalY).toBe(CHART.top);
    expect(c.bars[2]!.h).toBeGreaterThanOrEqual(1);
  });
  it("weekdayLabels: 7 nhãn, cũ → mới, nhãn cuối là hôm nay", () => {
    const l = weekdayLabels(NOW, "en");
    expect(l).toHaveLength(7);
    expect(l[6]).toBe(new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(NOW));
  });
  it("parseAppsText: tách dòng/phẩy/chấm phẩy, chuẩn hóa, bỏ trùng", () => {
    expect(parseAppsText("Slack.exe\n zalo ,Teams;slack\n\n")).toEqual(["slack", "zalo", "teams"]);
    expect(parseAppsText("")).toEqual([]);
    expect(parseAppsText(Array.from({ length: 80 }, (_, i) => `a${i}`).join("\n"))).toHaveLength(64);
    expect(appsToText(["a", "b"])).toBe("a\nb");
  });
  it("msLeft, filterSuggestions", () => {
    expect(msLeft(RUN, NOW)).toBe(20 * MIN);
    expect(msLeft(IDLE, NOW)).toBe(0);
    const list = [{ title: "Viết báo cáo" }, { title: "viết báo cáo" }, { title: "Gửi email" }, { title: "  " }];
    expect(filterSuggestions(list, "")).toHaveLength(2);
    expect(filterSuggestions(list, "EMAIL")).toEqual([{ title: "Gửi email" }]);
    expect(filterSuggestions(Array.from({ length: 20 }, (_, i) => ({ title: `v${i}` })), "")).toHaveLength(5);
  });
});

describe("FocusView", () => {
  it("rảnh: có ô tên việc có nhãn, nút Bắt đầu có aria-label, ô số phút có nhãn; chưa có nút Dừng", () => {
    const h = view();
    expect(h).toContain('for="fcs-task-input"');
    expect(h).toContain('aria-label="Bắt đầu phiên tập trung 25 phút"');
    expect(h).toContain('aria-label="Thời lượng (phút)"');
    expect(h).not.toContain("Dừng phiên hiện tại");
    expect(h).toContain("25:00");
    expect(h).toContain("Sẵn sàng");
  });
  it("đang tập trung: đồng hồ đếm ngược, tên việc, nút Dừng, danh sách ứng dụng đang chặn thông báo", () => {
    const h = view({ state: RUN, task: RUN.task });
    expect(h).toContain("20:00");
    expect(h).toContain('role="timer"');
    expect(h).toContain("Viết báo cáo");
    expect(h).toContain('aria-label="Dừng phiên hiện tại"');
    expect(h).toContain("Đang chặn thông báo từ: slack");
    expect(h).toContain("Đang tập trung");
  });
  it("giờ nghỉ: ô tên việc bị khóa, không hiện danh sách chặn", () => {
    const h = view({ state: { ...RUN, phase: "break", blockedApps: [] } });
    expect(h).toMatch(/<input[^>]*id="fcs-task-input"[^>]*disabled/);
    expect(h).not.toContain("Đang chặn thông báo");
  });
  it("mục tiêu ngày: thanh tiến độ có aria; vượt mục tiêu hiện thông báo đạt", () => {
    const h = view();
    expect(h).toContain('role="progressbar"');
    expect(h).toContain('aria-valuenow="42"'); // 50/120
    expect(h.match(/class="on( head)?"/g)).toHaveLength(20); // 42 % của 48 vạch
    const done = view({ stats: { ...STATS, todayMs: 130 * MIN } });
    expect(done).toContain("Đã đạt mục tiêu hôm nay");
    const none = view({ settings: { ...DEFAULT_FOCUS_SETTINGS, dailyGoalMin: 0 } });
    expect(none).not.toContain('role="progressbar"');
    expect(none).toContain("Chưa đặt mục tiêu");
  });
  it("thống kê tuần: SVG có role img + aria-label liệt kê 7 ngày, có vạch mục tiêu, danh sách việc; tắt weeklyStats thì ẩn", () => {
    const h = view();
    expect(h).toContain("fcs-chart");
    expect(h).toMatch(/role="img"[^>]*aria-label="Thời gian tập trung 7 ngày gần nhất:/);
    expect(h).toContain("fcs-goal-line");
    expect(h).toContain("Báo cáo");
    expect(h).toContain("(chưa đặt tên)");
    expect(h).toContain("Tổng cộng 3 giờ 20 phút");
    const off = view({ settings: { ...DEFAULT_FOCUS_SETTINGS, weeklyStats: false } });
    expect(off).not.toContain("fcs-chart");
  });
  it("gợi ý từ việc cần làm: chỉ hiện khi askTask; mỗi gợi ý là nút có nhãn", () => {
    const sug = [{ id: "t1", title: "Gửi email" }];
    const h = view({ suggestions: sug });
    expect(h).toContain("Gợi ý từ việc cần làm");
    expect(h).toContain('title="Chọn việc: Gửi email"');
    expect(view({ suggestions: sug, settings: { ...DEFAULT_FOCUS_SETTINGS, askTask: false } })).not.toContain("Gửi email");
    expect(view()).not.toContain("Gợi ý từ việc cần làm");
  });
  it("tắt trong cài đặt: báo và khóa nút Bắt đầu", () => {
    const h = view({ settings: { ...DEFAULT_FOCUS_SETTINGS, enabled: false } });
    expect(h).toContain("Tập trung đang tắt trong Cài đặt.");
    expect(h).toMatch(/<button[^>]*aria-label="Bắt đầu[^"]*"[^>]*disabled|<button[^>]*disabled[^>]*aria-label="Bắt đầu/);
  });
  it("loading / lỗi có thể thử lại; lỗi hiển thị cho người dùng", () => {
    expect(view({ status: "loading" })).toContain('aria-busy="true"');
    const e = view({ status: "error" });
    expect(e).toContain('role="alert"');
    expect(e).toContain("Thử lại");
    expect(view({ error: "Không bắt đầu được phiên tập trung." })).toContain("Không bắt đầu được");
  });
  it("tiếng Anh", () => {
    const h = view({ t: makeTl("en"), lang: "en", state: RUN, task: RUN.task });
    expect(h).toContain("Focusing");
    expect(h).toContain("Stop the current session");
  });
  it("không dùng emoji hay ký tự mũi tên/hình học làm icon", () => {
    expect(view({ state: RUN, task: "x", suggestions: [{ title: "y" }] })).not.toMatch(/[\u{1F000}-\u{1FFFF}\uFE0F\u2190-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF]/u);
  });
});

describe("FocusSettingsView", () => {
  const render = (s = DEFAULT_FOCUS_SETTINGS, tl = t) => renderToStaticMarkup(createElement(FocusSettingsView, { t: tl, settings: s, onSettings: vi.fn() }));
  it("có đủ điều khiển: bật/tắt, Không làm phiền, tự nghỉ, gợi ý, thống kê tuần, mục tiêu, ứng dụng chặn", () => {
    const h = render();
    for (const k of ["sEnabled", "sMute", "sAuto", "sAsk", "sWeekly"] as const) expect(h).toContain(`aria-label="${t(k)}"`);
    expect(h).toContain('id="fcs-goal"');
    expect(h).toContain('id="fcs-block"');
    expect(h).toContain("0 trên 64 ứng dụng");
    expect(h).toContain("Chỉ chặn thông báo");
  });
  it("hiện danh sách ứng dụng đã lưu và đếm đúng", () => {
    const h = render({ ...DEFAULT_FOCUS_SETTINGS, blockApps: ["slack", "zalo"] });
    expect(h).toContain("slack\nzalo");
    expect(h).toContain("2 trên 64 ứng dụng");
  });
  it("tắt tính năng khóa các điều khiển phụ", () => {
    const h = render({ ...DEFAULT_FOCUS_SETTINGS, enabled: false });
    expect(h).toMatch(/<textarea[^>]*disabled/);
  });
  it("tiếng Anh", () => { expect(render(DEFAULT_FOCUS_SETTINGS, makeTl("en"))).toContain("Block notifications from apps"); });
});

describe("api", () => {
  it("parseState / parseStats kiểm chặt và chuẩn hóa", () => {
    expect(parseState({ phase: "focus", task: "a", startedAt: 1, endsAt: 2, blockedApps: ["x", 5] })).toEqual({ phase: "focus", task: "a", startedAt: 1, endsAt: 2, blockedApps: ["x"] });
    for (const bad of [null, {}, { phase: "x", task: "", startedAt: 0, endsAt: 0 }, { phase: "idle", task: 5, startedAt: 0, endsAt: 0 }, { phase: "idle", task: "", startedAt: NaN, endsAt: 0 }]) expect(() => parseState(bad)).toThrow();
    expect(parseStats({ todayMs: 1, weekMs: 2, sessionsToday: 1, last7: [1, 2], byTask: [{ task: "a", ms: 1 }, { task: 3, ms: 1 }], days: { a: 1, b: "x" } })).toEqual({ days: { a: 1 }, sessionsToday: 1, todayMs: 1, weekMs: 2, last7: [1, 2, 0, 0, 0, 0, 0], byTask: [{ task: "a", ms: 1 }] });
    expect(() => parseStats({})).toThrow();
  });
  it("gọi đúng kênh/đối số; start trả ok hoặc lỗi; stop nhận {ok,state}", async () => {
    const calls: unknown[][] = [];
    const reply: Record<string, unknown> = {
      state: IDLE, stats: STATS, stop: { ok: true, state: IDLE },
      start: { ok: true, state: RUN }, setTask: { ok: true, state: RUN }, setBlocked: { ok: true, apps: ["slack"] },
    };
    const api = createFocusApi({ invoke: async (n, ...a) => { calls.push([n, ...a]); return reply[n]; } });
    expect(await api.state()).toMatchObject({ phase: "idle" });
    expect(await api.start({ task: "a", minutes: 25 })).toMatchObject({ ok: true });
    expect(await api.stop()).toMatchObject({ phase: "idle" });
    expect(await api.setTask("b", "t1")).toMatchObject({ phase: "focus" });
    expect(await api.stats()).toMatchObject({ todayMs: 50 * MIN });
    expect(await api.setBlocked(["slack"])).toEqual(["slack"]);
    expect(calls.map((c) => c[0])).toEqual(["state", "start", "stop", "setTask", "stats", "setBlocked"]);
    reply.start = { ok: false, error: "disabled" };
    expect(await api.start({})).toEqual({ ok: false, error: "disabled" });
  });
  it("thiếu cầu → reject, không ném đồng bộ; sự kiện hỏng bị bỏ", async () => {
    const api = createFocusApi(null);
    await expect(api.state()).rejects.toThrow();
    expect(() => api.onState(() => {})()).not.toThrow();
    let push: (d: unknown) => void = () => {};
    const seen: FocusSessionState[] = [];
    createFocusApi({ invoke: async () => null, on: (_e, cb) => { push = cb; return () => {}; } }).onState((s) => seen.push(s));
    push({ junk: true }); push(RUN);
    expect(seen).toEqual([RUN]);
  });
});

describe("focus.css", () => {
  const css = readFileSync("src/renderer/styles/focus.css", "utf8");
  it("không màu viết cứng, mọi lớp có tiền tố fcs-", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    const classes = [...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!);
    expect(classes.length).toBeGreaterThan(10);
    for (const c of classes) expect(c === "fcs" || c.startsWith("fcs-") || /^is-/.test(c), c).toBe(true);
  });
  it("chỉ animate transform/opacity", () => {
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) expect(/^(none|transform|opacity)/.test(m[1]!.trim())).toBe(true);
    expect(css).not.toMatch(/transition:[^;]*\b(width|height|left|top|margin|padding)\b/);
  });
  it("khoảng cách/cỡ chữ qua token (không px ngoài đường viền 1 px và vùng ẩn)", () => {
    const rest = css.split("\n").filter((l) => !l.includes(".fcs-sr") && !/border[^:]*:\s*1px/.test(l)).join("\n");
    expect(rest).not.toMatch(/\d(px|rem|em)\b(?!\))/);
  });
});

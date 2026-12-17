import { describe, expect, it } from "vitest";
import { DEFAULT_AGENTS_SETTINGS } from "../../src/core/agent-types";
import { agentOf, detectInsights, LONG_TOOL_FLOOR_MIN, turnSummary, USAGE_STALE_MS } from "../../src/core/session-insight";
import { MAX_TIMELINE } from "../../src/core/types";
import { edit, failing, item, MIN, NOW, open, passing, prompt, sess, settingsInsight, stopEvent, usageInfo } from "./fixtures";

const ctx = (over: Partial<Parameters<typeof detectInsights>[1]> = {}) => ({ now: NOW, usage: [], settings: settingsInsight(), ...over });
const kinds = (list: { kind: string }[]) => list.map((i) => i.kind);

describe("agentOf", () => {
  it("lấy trường agent, thiếu thì suy từ nguồn", () => {
    expect(agentOf({ agent: "gemini", source: "cli" })).toBe("gemini");
    expect(agentOf({ source: "codex" })).toBe("codex");
    expect(agentOf({ source: "vscode" })).toBe("claude");
  });
});

describe("detectInsights: context-high", () => {
  it("chỉ báo khi ≥ ngưỡng, ghi nguồn status line và độ trễ (contextAt)", () => {
    expect(detectInsights(sess(), ctx({ contextPct: 79.9 }))).toEqual([]);
    const [i] = detectInsights(sess(), ctx({ contextPct: 82.4, contextAt: NOW - 7 * MIN }));
    expect(i).toMatchObject({ id: "context-high:s1", kind: "context-high", sessionId: "s1", value: 82, source: "statusline", ts: NOW - 7 * MIN });
  });
  it("không có số ngữ cảnh thì không báo (không bịa)", () => {
    expect(detectInsights(sess(), ctx())).toEqual([]);
    expect(detectInsights(sess(), ctx({ contextPct: Number.NaN }))).toEqual([]);
  });
  it("ngưỡng người dùng đặt; giá trị hỏng bị kẹp vào 50–99 (không nổ liên tục)", () => {
    expect(detectInsights(sess(), ctx({ contextPct: 85, settings: settingsInsight({ contextWarnPct: 90 }) }))).toEqual([]);
    expect(kinds(detectInsights(sess(), ctx({ contextPct: 91, settings: settingsInsight({ contextWarnPct: 90 }) })))).toEqual(["context-high"]);
    expect(detectInsights(sess(), ctx({ contextPct: 45, settings: settingsInsight({ contextWarnPct: 1 }) }))).toEqual([]); // kẹp lên 50
    expect(detectInsights(sess(), ctx({ contextPct: 60, settings: settingsInsight({ contextWarnPct: Number.NaN }) }))).toEqual([]); // mặc định 80
  });
  it("phiên đã kết thúc không có cảnh báo", () => {
    expect(detectInsights(sess({ state: "ended" }), ctx({ contextPct: 99 }))).toEqual([]);
  });
});

describe("detectInsights: hạn mức", () => {
  const win = (used: number, extra: object = {}) => ({ minutes: 300, used, ...extra });
  it("usage-high từ 80%, khóa ổn định theo agent+cửa sổ (không theo phiên), nguồn status line", () => {
    const u = [usageInfo("claude", [win(86, { resetsAt: NOW / 1000 + 3600 })])];
    const [i] = detectInsights(sess(), ctx({ usage: u }));
    expect(i).toMatchObject({ id: "usage-high:claude:300", kind: "usage-high", value: 86, detail: "claude:300", source: "statusline", ts: NOW - MIN });
    expect(detectInsights(sess({ id: "s2" }), ctx({ usage: u }))[0]!.id).toBe(i!.id);
    expect(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(79)])] }))).toEqual([]);
  });
  it("phiên Codex dùng số liệu Codex (nguồn transcript), không lẫn số của Claude", () => {
    const u = [usageInfo("claude", [win(95)]), usageInfo("codex", [win(10)])];
    expect(detectInsights(sess({ source: "codex" }), ctx({ usage: u }))).toEqual([]);
    const [i] = detectInsights(sess({ agent: "codex" }), ctx({ usage: [usageInfo("codex", [win(91)])] }));
    expect(i).toMatchObject({ kind: "usage-high", source: "transcript", detail: "codex:300" });
  });
  it("số liệu cũ quá 30 phút hoặc cửa sổ đã qua giờ reset không được dùng để cảnh báo", () => {
    expect(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(95)], NOW - USAGE_STALE_MS - MIN)] }))).toEqual([]);
    expect(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(95, { resetsAt: NOW / 1000 - 10 })])] }))).toEqual([]);
  });
  it("tắt usageWarn thì không báo hạn mức", () => {
    expect(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(95)])], settings: settingsInsight({ usageWarn: false }) }))).toEqual([]);
  });
  it("usage-fast: sắp đầy trong ≤ 30 phút dù chưa tới 80%; value = số phút", () => {
    const [i] = detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(50, { fullIn: 20 })])] }));
    expect(i).toMatchObject({ id: "usage-fast:claude:300", kind: "usage-fast", value: 20 });
  });
  it("usage-fast không báo nhầm: fullIn dài, mới dùng ít, không có fullIn, tắt bất thường", () => {
    expect(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(50, { fullIn: 90 })])] }))).toEqual([]);
    expect(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(5, { fullIn: 10 })])] }))).toEqual([]);
    expect(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(50)])] }))).toEqual([]);
    const off = settingsInsight({ anomaly: { enabled: false, repeatFail: 3, longRunMin: 20 } });
    expect(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(50, { fullIn: 10 })])], settings: off }))).toEqual([]);
  });
  it("đã ≥ 80% chỉ có usage-high (không báo trùng hai cảnh báo cho một cửa sổ)", () => {
    expect(kinds(detectInsights(sess(), ctx({ usage: [usageInfo("claude", [win(85, { fullIn: 10 })])] })))).toEqual(["usage-high"]);
  });
  it("nhiều cửa sổ: mỗi cửa sổ một khóa riêng", () => {
    const u = [usageInfo("claude", [win(85), { minutes: 10080, used: 90 }])];
    expect(detectInsights(sess(), ctx({ usage: u })).map((i) => i.id)).toEqual(["usage-high:claude:300", "usage-high:claude:10080"]);
  });
});

describe("detectInsights: repeat-fail", () => {
  it("cùng lệnh lỗi ≥ 3 lần liên tiếp", () => {
    const tl = [failing(NOW - 5 * MIN), failing(NOW - 4 * MIN), failing(NOW - 3 * MIN)];
    const [i] = detectInsights(sess({ timeline: tl }), ctx());
    expect(i).toMatchObject({ id: `repeat-fail:s1:${NOW - 5 * MIN}`, kind: "repeat-fail", value: 3, detail: "Bash: npm test", source: "hook" });
  });
  it("khóa không đổi khi chuỗi dài thêm (không báo lặp); chuỗi mới sau thành công là khóa mới", () => {
    const base = [failing(NOW - 9 * MIN), failing(NOW - 8 * MIN), failing(NOW - 7 * MIN)];
    const a = detectInsights(sess({ timeline: base }), ctx())[0]!;
    const b = detectInsights(sess({ timeline: [...base, failing(NOW - 6 * MIN)] }), ctx())[0]!;
    expect(b.id).toBe(a.id);
    expect(b.value).toBe(4);
    const again = [...base, passing(NOW - 5 * MIN), failing(NOW - 4 * MIN), failing(NOW - 3 * MIN), failing(NOW - 2 * MIN)];
    expect(detectInsights(sess({ timeline: again }), ctx())[0]!.id).not.toBe(a.id);
  });
  it("chống báo nhầm: ít hơn ngưỡng, có thành công xen vào, khác lệnh, qua prompt mới, kết quả không rõ", () => {
    expect(detectInsights(sess({ timeline: [failing(1), failing(2)] }), ctx())).toEqual([]);
    expect(detectInsights(sess({ timeline: [failing(1), failing(2), passing(3), failing(4), failing(5)] }), ctx())).toEqual([]);
    expect(detectInsights(sess({ timeline: [failing(1, "Bash: a"), failing(2, "Bash: b"), failing(3, "Bash: a")] }), ctx())).toEqual([]);
    expect(detectInsights(sess({ timeline: [failing(1), failing(2), failing(3), prompt(4)] }), ctx())).toEqual([]);
    expect(detectInsights(sess({ timeline: [failing(1), failing(2), item({ ts: 3, ok: undefined }), failing(4)] }), ctx())).toEqual([]);
  });
  it("lệnh đang chạy (chưa có kết quả) không cắt chuỗi lỗi và không tính là lỗi", () => {
    const tl = [failing(1), failing(2), failing(3), open(4, "Bash: npm test")];
    expect(detectInsights(sess({ timeline: tl }), ctx())[0]).toMatchObject({ kind: "repeat-fail", value: 3 });
  });
  it("ngưỡng theo cài đặt và tắt được; ngưỡng < 2 bị kẹp lên 2", () => {
    const tl = [failing(1), failing(2)];
    expect(kinds(detectInsights(sess({ timeline: tl }), ctx({ settings: settingsInsight({ anomaly: { enabled: true, repeatFail: 2, longRunMin: 20 } }) })))).toEqual(["repeat-fail"]);
    expect(detectInsights(sess({ timeline: [failing(1)] }), ctx({ settings: settingsInsight({ anomaly: { enabled: true, repeatFail: 0, longRunMin: 20 } }) }))).toEqual([]);
    const off = settingsInsight({ anomaly: { enabled: false, repeatFail: 3, longRunMin: 20 } });
    expect(detectInsights(sess({ timeline: [failing(1), failing(2), failing(3)] }), ctx({ settings: off }))).toEqual([]);
  });
  it("chi tiết đã che bí mật và không dài quá 60 ký tự", () => {
    const label = "Bash: curl -H API_KEY=sk-abcdefghijklmnopqrstuvwxyz123456 https://example.com/rat-dai-" + "x".repeat(80);
    const tl = [failing(1, label), failing(2, label), failing(3, label)];
    const d = detectInsights(sess({ timeline: tl }), ctx())[0]!.detail!;
    expect(d.length).toBeLessThanOrEqual(60);
    expect(d).not.toContain("sk-abcdefghij");
  });
});

describe("detectInsights: long-run (chống báo nhầm)", () => {
  const long = (over = {}) => detectInsights(sess({ lastEventAt: NOW - 25 * MIN, ...over }), ctx());
  it("đang chạy, không sự kiện mới và không tool mở quá ngưỡng 20 phút", () => {
    expect(long()[0]).toMatchObject({ id: `long-run:s1:${NOW - 10 * MIN}`, kind: "long-run", value: 25, source: "hook", ts: NOW - 25 * MIN });
    expect(long()[0]!.detail).toBeUndefined();
  });
  it("dưới ngưỡng thì im", () => {
    expect(long({ lastEventAt: NOW - 19 * MIN })).toEqual([]);
  });
  it("còn sự kiện mới (tiến triển) thì không báo dù lượt chạy rất lâu", () => {
    expect(detectInsights(sess({ turnStartedAt: NOW - 300 * MIN, lastEventAt: NOW - 30_000 }), ctx())).toEqual([]);
  });
  it("lệnh build dài ĐANG mở không bị coi là bất thường ở ngưỡng thường", () => {
    const tl = [open(NOW - 25 * MIN)];
    expect(long({ timeline: tl })).toEqual([]);
    expect(long({ timeline: [open(NOW - 59 * MIN)], lastEventAt: NOW - 59 * MIN })).toEqual([]);
  });
  it(`công cụ mở quá max(3×ngưỡng, ${LONG_TOOL_FLOOR_MIN} phút) và im lặng: báo kèm tên công cụ đang chạy`, () => {
    const r = detectInsights(sess({ lastEventAt: NOW - 70 * MIN, timeline: [open(NOW - 70 * MIN, "Bash: npm run build")] }), ctx())[0]!;
    expect(r).toMatchObject({ kind: "long-run", value: 70, detail: "Bash: npm run build" });
  });
  it("công cụ mở lâu nhưng vẫn có sự kiện gần đây (subagent làm việc) thì không báo", () => {
    expect(detectInsights(sess({ lastEventAt: NOW - 2 * MIN, timeline: [open(NOW - 120 * MIN)] }), ctx())).toEqual([]);
  });
  it("chờ bạn duyệt / đã xong / rảnh không phải 'chạy mãi'", () => {
    for (const state of ["waiting", "done", "idle"] as const) expect(long({ state })).toEqual([]);
  });
  it("im lặng (state stale) vẫn báo; ngưỡng theo cài đặt; tắt được", () => {
    expect(long({ state: "stale" })).toHaveLength(1);
    expect(detectInsights(sess({ lastEventAt: NOW - 8 * MIN }), ctx({ settings: settingsInsight({ anomaly: { enabled: true, repeatFail: 3, longRunMin: 5 } }) }))).toHaveLength(1);
    expect(long({}).length).toBe(1);
    expect(detectInsights(sess({ lastEventAt: NOW - 25 * MIN }), ctx({ settings: settingsInsight({ anomaly: { enabled: false, repeatFail: 3, longRunMin: 20 } }) }))).toEqual([]);
  });
  it("đồng hồ lùi (sự kiện ở tương lai) không báo", () => {
    expect(long({ lastEventAt: NOW + 5 * MIN })).toEqual([]);
  });
  it("khóa theo lượt: lượt mới là cảnh báo mới", () => {
    expect(long({ turnStartedAt: NOW - 50 * MIN })[0]!.id).not.toBe(long()[0]!.id);
    expect(long()[0]!.id).toBe(long()[0]!.id);
  });
});

describe("turnSummary", () => {
  const T0 = NOW - 6 * MIN;
  const turn = (tl: ReturnType<typeof edit>[], over = {}) => sess({ state: "done", turnStartedAt: T0, doneAt: NOW, timeline: [prompt(T0), ...tl], ...over });

  it("sự kiện khác turn_stop → null", () => {
    expect(turnSummary(undefined, sess(), stopEvent({ type: "tool_end" }))).toBeNull();
  });
  it("thành công: đếm file khác nhau, thao tác, thời gian và dòng kết quả từ hook", () => {
    const next = turn([edit(T0 + 1, "a.ts"), edit(T0 + 2, "a.ts"), edit(T0 + 3, "b.ts", "Write"), passing(T0 + 4)]);
    expect(turnSummary(sess(), next, stopEvent())).toEqual({ sessionId: "s1", at: NOW, outcome: "success", filesChanged: 2, toolCalls: 4, durationMs: 6 * MIN, line: "Đã sửa xong lỗi đăng nhập" });
  });
  it("chỉ đếm công cụ của lượt này, không đếm lượt trước", () => {
    const next = sess({ state: "done", turnStartedAt: T0, doneAt: NOW, timeline: [edit(T0 - 50 * MIN, "old.ts"), passing(T0 - 49 * MIN), prompt(T0), edit(T0 + 1, "new.ts")] });
    const s = turnSummary(sess(), next, stopEvent())!;
    expect(s.filesChanged).toBe(1);
    expect(s.toolCalls).toBe(1);
  });
  it("lần sửa không có đường dẫn tính riêng (như reducer)", () => {
    expect(turnSummary(sess(), turn([edit(T0 + 1), edit(T0 + 2)]), stopEvent())!.filesChanged).toBe(2);
  });
  it("lỗi: StopFailure ('Lỗi: …'), ev.ok=false, hoặc công cụ cuối lượt báo lỗi", () => {
    expect(turnSummary(sess(), turn([passing(T0 + 1)]), stopEvent({ message: "Lỗi: rate_limit" }))).toMatchObject({ outcome: "error", line: "Lỗi: rate_limit" });
    expect(turnSummary(sess(), turn([passing(T0 + 1)]), stopEvent({ ok: false }))!.outcome).toBe("error");
    expect(turnSummary(sess(), turn([passing(T0 + 1), failing(T0 + 2)]), stopEvent())!.outcome).toBe("error");
  });
  it("lỗi giữa chừng nhưng công cụ cuối thành công thì vẫn thành công", () => {
    expect(turnSummary(sess(), turn([failing(T0 + 1), passing(T0 + 2)]), stopEvent())!.outcome).toBe("success");
  });
  it("cần bạn: phiên đang chờ lúc dừng, hoặc còn yêu cầu quyền đang chờ", () => {
    expect(turnSummary(sess({ state: "waiting" }), turn([passing(T0 + 1)]), stopEvent())!.outcome).toBe("needs-you");
    expect(turnSummary(sess(), turn([passing(T0 + 1)]), stopEvent(), { pendingPermissions: 1 })!.outcome).toBe("needs-you");
  });
  it("lỗi ưu tiên hơn 'cần bạn'", () => {
    expect(turnSummary(sess({ state: "waiting" }), turn([failing(T0 + 1)]), stopEvent())!.outcome).toBe("error");
  });
  it("không có bằng chứng (không công cụ, không câu trả lời cuối) → unknown, không khẳng định thành công", () => {
    const s = turnSummary(sess(), turn([]), stopEvent({ message: undefined }))!;
    expect(s.outcome).toBe("unknown");
    expect(s.line).toBeUndefined();
    expect(s.toolCalls).toBe(0);
  });
  it("thiếu turnStartedAt: không đếm, không có thời gian (không bịa)", () => {
    const s = turnSummary(sess(), sess({ state: "done", turnStartedAt: undefined, timeline: [edit(1, "a.ts")] }), stopEvent())!;
    expect(s).not.toHaveProperty("durationMs");
    expect(s).not.toHaveProperty("filesChanged");
    expect(s).not.toHaveProperty("toolCalls");
  });
  it("dòng thời gian đã bị cắt đầu (≥ 200 mục, đầu lượt đã mất): không đếm vì chỉ là cận dưới", () => {
    const tl = Array.from({ length: MAX_TIMELINE }, (_, i) => passing(T0 + 1000 + i));
    const s = turnSummary(sess(), sess({ state: "done", turnStartedAt: T0, doneAt: NOW, timeline: tl }), stopEvent())!;
    expect(s).not.toHaveProperty("toolCalls");
    expect(s.durationMs).toBe(6 * MIN);
  });
  it("dòng kết quả đã che bí mật và cắt ≤ 120 ký tự", () => {
    const line = turnSummary(sess(), turn([passing(T0 + 1)]), stopEvent({ message: "xong password=hunter2hunter2 " + "y".repeat(300) }))!.line!;
    expect(line).not.toContain("hunter2");
    expect(line.length).toBeLessThanOrEqual(120);
  });
  it("mặc định cài đặt có completionSummary bật", () => { expect(DEFAULT_AGENTS_SETTINGS.insight.completionSummary).toBe(true); });
});

// Dựng thử bằng react-dom/server (repo không có jsdom): kiểm HTML, thuộc tính truy cập và gọi thẳng hàm xử lý của các view thuần.
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SessionInsight, TurnSummary } from "../../src/core/agent-types";
import type { PermissionView, Snapshot } from "../../src/core/types";
import { AgentsTabView } from "../../src/renderer/AgentsTab";
import { agentxApi, sanitizeInsight, sanitizeState, sanitizeSummary } from "../../src/renderer/agents/client";
import { focusMessage } from "../../src/renderer/agents/focus";
import { makeTe } from "../../src/renderer/agents/i18n";
import { InsightBannerView } from "../../src/renderer/agents/InsightBanner";
import { describeInsight, resetText, usageWindowOf } from "../../src/renderer/agents/insight-model";
import { buildList, prefsKey, readPrefs, renameChanged, renameKeyAction, rowKeyAction } from "../../src/renderer/agents/session-model";
import { AgentRow, SessionToolbarView } from "../../src/renderer/agents/SessionList";
import { TurnSummaryLineView } from "../../src/renderer/agents/TurnSummaryLine";
import { LangContext, type Lang } from "../../src/renderer/i18n";
import { Timeline } from "../../src/renderer/Timeline";
import { MIN, NOW, usageInfo, view } from "./fixtures";

const inLang = (lang: Lang, el: ReactElement) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

/** Duyệt cây phần tử React (không mở rộng component con). */
function walk(node: unknown, fn: (el: { type: unknown; props: Record<string, unknown> }) => void): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return; }
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (el.props) { fn(el as never); walk(el.props.children, fn); }
}
const find = (root: unknown, pred: (p: Record<string, unknown>, type: unknown) => boolean) => { const out: Array<{ type: unknown; props: Record<string, unknown> }> = []; walk(root, (e) => { if (pred(e.props, e.type)) out.push(e); }); return out; };
const teVi = makeTe("vi"), teEn = makeTe("en");

const ins = (over: Partial<SessionInsight> = {}): SessionInsight => ({ id: "context-high:s1", kind: "context-high", sessionId: "s1", ts: NOW - 7 * MIN, value: 86, source: "statusline", ...over });
const bannerProps = (insights: SessionInsight[], over = {}) => ({ insights, usage: [], now: NOW, lang: "vi" as Lang, te: teVi, nameOf: () => "proj", onDismiss: vi.fn(), onOpen: vi.fn(), ...over });

describe("describeInsight: nêu rõ số liệu, nguồn và độ trễ", () => {
  const c = { te: teVi, lang: "vi" as Lang, now: NOW, usage: [], nameOf: () => "proj" };
  it("ngữ cảnh: phần trăm + nguồn status line + giờ cập nhật + độ trễ", () => {
    const v = describeInsight(ins(), c);
    expect(v.title).toBe("Cửa sổ ngữ cảnh đã đầy 86%");
    expect(v.source).toMatch(/^Từ status line của Claude Code, cập nhật lúc \d\d:\d\d \(7 phút trước\)$/);
    expect(v.tone).toBe("warn");
    expect(describeInsight(ins({ value: 97 }), c).tone).toBe("crit");
  });
  it("độ trễ dưới 2 phút thì không ghi 'trước'", () => {
    expect(describeInsight(ins({ ts: NOW - 30_000 }), c).source).not.toContain("trước");
  });
  it("hạn mức: nhãn cửa sổ, % và giờ đặt lại lấy từ snap.usage (có reset thì mới nói)", () => {
    const usage = [usageInfo("claude", [{ minutes: 300, used: 88, resetsAt: NOW / 1000 + 2 * 3600 }])];
    const v = describeInsight(ins({ id: "usage-high:claude:300", kind: "usage-high", value: 88, detail: "claude:300" }), { ...c, usage });
    expect(v.title).toBe("Hạn mức 5h đã dùng 88%");
    expect(v.hint).toMatch(/^Đặt lại lúc \d\d(:|\/)/);
    const noReset = describeInsight(ins({ id: "usage-high:claude:300", kind: "usage-high", value: 88, detail: "claude:300" }), { ...c, usage: [usageInfo("claude", [{ minutes: 300, used: 88 }])] });
    expect(noReset.hint).toBe("");
  });
  it("tiêu nhanh: số phút còn lại; nguồn Codex là bản ghi phiên", () => {
    const usage = [usageInfo("codex", [{ minutes: 10080, used: 45, fullIn: 75 }])];
    const v = describeInsight(ins({ kind: "usage-fast", id: "usage-fast:codex:10080", value: 75, detail: "codex:10080", source: "transcript" }), { ...c, usage });
    expect(v.title).toContain("7d");
    expect(v.title).toContain("1h15");
    expect(v.hint).toContain("45%");
    expect(v.source).toContain("Codex");
  });
  it("lặp lệnh lỗi: số lần và lệnh; chạy lâu: có/không tên công cụ", () => {
    expect(describeInsight(ins({ kind: "repeat-fail", id: "r", value: 4, detail: "Bash: npm test", source: "hook" }), c).title).toBe("Cùng một thao tác lỗi 4 lần liên tiếp: Bash: npm test");
    expect(describeInsight(ins({ kind: "repeat-fail", id: "r", value: 3, source: "hook" }), c).title).toBe("Cùng một thao tác lỗi 3 lần liên tiếp");
    expect(describeInsight(ins({ kind: "long-run", id: "l", value: 25, source: "hook" }), c).title).toBe("Chưa có tiến triển mới trong 25 phút");
    const tool = describeInsight(ins({ kind: "long-run", id: "l", value: 70, detail: "Bash: npm run build", source: "hook" }), c);
    expect(tool.title).toContain("Công cụ đã chạy 70 phút");
    expect(tool.hint).toMatch(/build/);
  });
  it("tiếng Anh có đủ chữ", () => {
    const v = describeInsight(ins(), { ...c, te: teEn, lang: "en" });
    expect(v.title).toBe("Context window is 86% full");
    expect(v.source).toMatch(/^From Claude Code's status line, updated at/);
  });
  it("usageWindowOf / resetText", () => {
    expect(usageWindowOf("claude:300", [])).toEqual({ agent: "claude", minutes: 300, w: undefined });
    expect(usageWindowOf("bậy", [])).toBeNull();
    expect(resetText(NOW / 1000 + 600, NOW, "vi")).toMatch(/^\d\d:\d\d$/);
    expect(resetText(NOW / 1000 + 3 * 86400, NOW, "vi")).toMatch(/^\d\d\/\d\d \d\d:\d\d$/);
  });
});

describe("InsightBanner", () => {
  it("không có cảnh báo → không dựng gì", () => { expect(InsightBannerView(bannerProps([]))).toBeNull(); });
  it("dựng vùng có nhãn aria, nút mở phiên + nút bỏ qua có nhãn đọc được", () => {
    const html = inLang("vi", InsightBannerView(bannerProps([ins()]))!);
    expect(html).toContain('aria-label="Cảnh báo phiên"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Mở phiên proj");
    expect(html).toContain("Bỏ qua cảnh báo: Cửa sổ ngữ cảnh đã đầy 86%");
    expect(text(html)).toContain("Từ status line của Claude Code");
    expect(text(html)).toContain("Phiên: proj");
  });
  it("tương tác: bấm cảnh báo mở đúng phiên, bấm 'Bỏ qua' bỏ đúng khóa", () => {
    const p = bannerProps([ins(), ins({ id: "long-run:s2:1", kind: "long-run", sessionId: "s2", value: 30, source: "hook" })]);
    const tree = InsightBannerView(p);
    const mains = find(tree, (pr) => String(pr.className) === "ax-ins-main");
    const xs = find(tree, (pr) => String(pr.className) === "ax-ins-x");
    expect(mains).toHaveLength(2);
    (mains[1]!.props.onClick as () => void)();
    expect(p.onOpen).toHaveBeenCalledWith("s2");
    (xs[0]!.props.onClick as () => void)();
    expect(p.onDismiss).toHaveBeenCalledWith("context-high:s1");
    expect(p.onOpen).toHaveBeenCalledTimes(1);
  });
  it("nhiều cảnh báo: chỉ hiện tối đa max, phần dư thành '+n'", () => {
    const many = Array.from({ length: 6 }, (_, i) => ins({ id: `c${i}`, sessionId: `s${i}` }));
    const html = inLang("vi", InsightBannerView(bannerProps(many, { max: 4 }))!);
    expect((html.match(/ax-ins-item/g) ?? []).length).toBe(4);
    expect(html).toContain("+2");
  });
  it("cảnh báo nghiêm trọng có lớp crit (không chỉ phân biệt bằng màu: vẫn có chữ nêu số liệu)", () => {
    const html = inLang("vi", InsightBannerView(bannerProps([ins({ value: 98 })]))!);
    expect(html).toContain("ax-ins-item crit");
    expect(text(html)).toContain("98%");
  });
});

describe("TurnSummaryLine: chỉ điều có thật", () => {
  const base: TurnSummary = { sessionId: "s1", at: NOW, outcome: "success" };
  it("đủ dữ liệu: kết quả, số file, thao tác, thời gian, dòng kết quả (che khi riêng tư qua lớp sens)", () => {
    const html = inLang("vi", h(TurnSummaryLineView, { te: teVi, summary: { ...base, filesChanged: 3, toolCalls: 12, durationMs: 187_000, line: "Đã sửa lỗi" } }));
    const t = text(html);
    expect(t).toContain("Hoàn tất");
    expect(t).toContain("3 file đổi");
    expect(t).toContain("12 thao tác");
    expect(t).toContain("3m 07s");
    expect(html).toContain('class="ax-sum-line sens"');
    expect(html).toContain('aria-label="Tóm tắt lượt vừa xong: Hoàn tất"');
  });
  it("thiếu trường nào thì không hiện trường đó (không số 0, không 'N/A', không dòng rỗng)", () => {
    const html = inLang("vi", h(TurnSummaryLineView, { te: teVi, summary: { ...base, filesChanged: 0, toolCalls: 0 } }));
    const t = text(html);
    expect(t.trim()).toBe("Hoàn tất");
    expect(html).not.toContain("ax-sum-bit");
    expect(html).not.toContain("ax-sum-line");
  });
  it("bốn kết quả có nhãn chữ riêng, lớp riêng", () => {
    const labels = { success: "Hoàn tất", error: "Gặp lỗi", "needs-you": "Cần bạn quyết định", unknown: "Đã dừng" } as const;
    for (const [k, label] of Object.entries(labels)) {
      const html = inLang("vi", h(TurnSummaryLineView, { te: teVi, summary: { ...base, outcome: k as TurnSummary["outcome"] } }));
      expect(html).toContain(`ax-sum ${k}`);
      expect(text(html)).toContain(label);
    }
  });
  it("tiếng Anh", () => {
    expect(text(inLang("en", h(TurnSummaryLineView, { te: teEn, summary: { ...base, outcome: "error", filesChanged: 1 } })))).toContain("Hit an error 1 files changed");
  });
});

describe("session-model", () => {
  const pend = (sessionId: string): PermissionView => ({ id: 1, sessionId, tool: "Bash", target: "", detail: "", danger: false, createdAt: NOW });
  const A = view({ id: "a", displayName: "alpha", projectName: "alpha", cwd: "C:\\alpha", state: "running", startedAt: NOW - 5 * MIN });
  const B = view({ id: "b", displayName: "beta", projectName: "beta", cwd: "C:\\beta", state: "waiting", startedAt: NOW - 9 * MIN });
  const C = view({ id: "c", displayName: "alpha · c", projectName: "alpha", cwd: "C:\\alpha", state: "idle", startedAt: NOW - 20 * MIN, source: "codex", agent: "codex", envLabel: "WSL: Ubuntu" });
  const prefs = (o = {}) => ({ ...readPrefs(undefined), ...o });

  it("nhóm theo dự án: cùng cwd chung một nhóm; nhóm sắp theo phiên cần chú ý nhất", () => {
    const m = buildList([A, B, C], prefs(), [], NOW);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => r.s.id)])).toEqual([["beta", ["b"]], ["alpha", ["a", "c"]]]);
  });
  it("tắt nhóm: danh sách phẳng; ghim luôn lên đầu ở cả hai chế độ", () => {
    const flat = buildList([A, B, C], prefs({ groupByProject: false, pinned: ["c"] }), [], NOW);
    expect(flat.groups).toHaveLength(1);
    expect(flat.groups[0]!.rows.map((r) => r.s.id)).toEqual(["c", "b", "a"]);
    const grouped = buildList([A, B, C], prefs({ pinned: ["c"] }), [], NOW);
    expect(grouped.groups[0]).toMatchObject({ pinnedGroup: true, title: null });
    expect(grouped.groups[0]!.rows.map((r) => r.s.id)).toEqual(["c"]);
    expect(grouped.groups.flatMap((g) => g.rows).filter((r) => r.s.id === "c")).toHaveLength(1); // không lặp
  });
  it("tên người dùng đặt thắng tên gốc; chip agent theo agent/nguồn; chip môi trường từ xa", () => {
    const m = buildList([A, C], prefs({ aliases: { a: "Việc chính" } }), [], NOW);
    const rows = m.groups.flatMap((g) => g.rows);
    expect(rows.find((r) => r.s.id === "a")).toMatchObject({ name: "Việc chính", renamed: true, agent: "claude" });
    expect(rows.find((r) => r.s.id === "c")).toMatchObject({ name: "alpha · c", renamed: false, agent: "codex", agentName: "Codex", env: "WSL: Ubuntu" });
    expect(m.mixedAgents).toBe(true);
    expect(buildList([A], prefs(), [], NOW).mixedAgents).toBe(false);
  });
  it("lọc 'Cần tôi': phiên chờ hoặc có yêu cầu quyền; vẫn đếm đúng khi lọc bật", () => {
    const m = buildList([A, B, C], prefs({ onlyNeedsMe: true }), [pend("a")], NOW);
    expect(m.groups.flatMap((g) => g.rows.map((r) => r.s.id)).sort()).toEqual(["a", "b"]);
    expect(m.needsCount).toBe(2);
    expect(m.liveCount).toBe(3);
    expect(buildList([C], prefs({ onlyNeedsMe: true }), [], NOW).groups).toEqual([]);
  });
  it("ẩn phiên cũ: chỉ phiên đã kết thúc quá số giờ; phiên đã ghim không bị ẩn; đếm số bị ẩn", () => {
    const old = view({ id: "o1", state: "ended", endedAt: NOW - 8 * 3_600_000 });
    const old2 = view({ id: "o2", state: "ended", endedAt: NOW - 9 * 3_600_000 });
    const fresh = view({ id: "f", state: "ended", endedAt: NOW - 1 * 3_600_000 });
    const m = buildList([old, old2, fresh], prefs({ hideOlderHours: 6, pinned: ["o2"] }), [], NOW);
    expect(m.ended.map((r) => r.s.id)).toEqual(["f", "o2"]);
    expect(m.hiddenOld).toBe(1);
    expect(buildList([old, fresh], prefs({ hideOlderHours: 0 }), [], NOW).ended).toHaveLength(2);
  });
  it("phiên bị người dùng ẩn không có trong danh sách", () => {
    expect(buildList([view({ hidden: true })], prefs(), [], NOW).liveCount).toBe(0);
  });
  it("readPrefs: thiếu/hỏng → mặc định, bỏ tên rỗng và phần tử sai kiểu", () => {
    expect(readPrefs(undefined)).toMatchObject({ pinned: [], aliases: {}, groupByProject: true, hideOlderHours: 0, onlyNeedsMe: false });
    const p = readPrefs({ agents: { sessions: { pinned: ["a", 5, null], aliases: { x: "Tên", y: "  ", z: 3 }, groupByProject: "no", hideOlderHours: -4, onlyNeedsMe: true } } });
    expect(p).toMatchObject({ pinned: ["a"], aliases: { x: "Tên" }, groupByProject: true, hideOlderHours: 0, onlyNeedsMe: true });
    expect(prefsKey(p)).toBe(JSON.stringify([true, true, 0]));
  });
  it("phím tắt: Enter/Space mở hàng, F2 đổi tên; ô nhập: Enter lưu, Esc hủy, IME đang gõ thì không lưu", () => {
    expect(rowKeyAction("Enter", true)).toBe("open");
    expect(rowKeyAction(" ", true)).toBe("open");
    expect(rowKeyAction("Enter", false)).toBeNull();
    expect(rowKeyAction("F2", false)).toBe("rename");
    expect(rowKeyAction("a", true)).toBeNull();
    expect(renameKeyAction("Enter")).toBe("commit");
    expect(renameKeyAction("Escape")).toBe("cancel");
    expect(renameKeyAction("Enter", true)).toBeNull();
    expect(renameKeyAction("x")).toBeNull();
  });
  it("renameChanged: chỉ lưu khi đổi thật; để trống khi đang có tên = xóa tên", () => {
    expect(renameChanged("  Mới  ", "alpha", false)).toBe(true);
    expect(renameChanged("alpha", "alpha", false)).toBe(false);
    expect(renameChanged("", "alpha", false)).toBe(false);
    expect(renameChanged("", "Tên cũ", true)).toBe(true);
    expect(renameChanged("Tên cũ", "Tên cũ", true)).toBe(false);
  });
});

describe("SessionToolbar (bàn phím + aria)", () => {
  const props = () => ({ te: teVi, groupByProject: true, onlyNeedsMe: false, needsCount: 2, hideOlderHours: 6, hiddenOld: 3, onGroup: vi.fn(), onNeeds: vi.fn(), onHideOld: vi.fn() });
  it("nút bật/tắt có aria-pressed, thanh công cụ có nhãn, đếm 'cần tôi', ghi số phiên đã ẩn", () => {
    const html = inLang("vi", SessionToolbarView(props()));
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('aria-label="Bộ lọc phiên"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Nhóm theo dự án/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Cần tôi/);
    expect(text(html)).toContain("Cần tôi 2");
    expect(text(html)).toContain("Đã ẩn 3 phiên cũ");
    expect(html).toContain('<option value="6" selected="">Sau 6 giờ</option>');
  });
  it("tương tác: bấm đảo giá trị; chọn số giờ gửi số", () => {
    const p = props();
    const tree = SessionToolbarView(p);
    const [group, needs] = find(tree, (pr) => String(pr.className).startsWith("ax-toggle"));
    (group!.props.onClick as () => void)();
    (needs!.props.onClick as () => void)();
    expect(p.onGroup).toHaveBeenCalledWith(false);
    expect(p.onNeeds).toHaveBeenCalledWith(true);
    const [sel] = find(tree, (pr, type) => type === "select" && "value" in pr);
    (sel!.props.onChange as (e: unknown) => void)({ target: { value: "12" } });
    expect(p.onHideOld).toHaveBeenCalledWith(12);
  });
  it("giá trị giờ ngoài danh sách (đặt tay) vẫn hiện đúng", () => {
    expect(inLang("vi", SessionToolbarView({ ...props(), hideOlderHours: 48 }))).toContain('<option value="48" selected="">Sau 48 giờ</option>');
  });
});

describe("AgentRow", () => {
  const model = (o = {}) => buildList([view({ id: "a", displayName: "alpha", source: "codex", agent: "codex", envLabel: "WSL: Ubuntu", state: "done", ...o })], readPrefs(undefined), [], NOW).groups[0]!.rows[0]!;
  const actions = () => ({ open: vi.fn(), focus: vi.fn(), hide: vi.fn(), pin: vi.fn(), rename: vi.fn(async () => true) });
  const render = (row = model(), extra = {}, lang: Lang = "vi") => inLang(lang, h(AgentRow, { row, now: NOW, showAgent: false, actions: actions(), ...extra }));

  it("hiện tên, chip agent, chip môi trường từ xa với nhãn truy cập", () => {
    const html = render();
    expect(html).toContain('aria-label="Agent: Codex"');
    expect(html).toContain('aria-label="Môi trường: WSL: Ubuntu"');
    expect(text(html)).toContain("alpha");
  });
  it("Claude không gắn chip khi chỉ có Claude; có nhiều loại agent thì gắn", () => {
    expect(render(model({ source: "cli", agent: undefined, envLabel: undefined }))).not.toContain("ax-agent");
    expect(render(model({ source: "cli", agent: undefined, envLabel: undefined }), { showAgent: true })).toContain('aria-label="Agent: Claude"');
  });
  it("hàng là một nút bàn phím được (role=button, tabindex=0, có tên đọc được) và có nút ghim/đổi tên/ẩn/focus", () => {
    const html = render();
    expect(html).toMatch(/class="ax-row-main" role="button" tabindex="0" aria-label="alpha: Đã xong\./);
    expect(html).toContain('aria-label="Ghim phiên alpha lên đầu"');
    expect(html).toContain('aria-label="Đổi tên phiên alpha"');
    expect(html).toContain('aria-pressed="false"');
  });
  it("phiên đã ghim: thẻ 'Đã ghim', nút bỏ ghim luôn hiện (không ẩn đợi hover)", () => {
    const row = { ...model(), pinned: true };
    const html = render(row);
    expect(html).toContain("Đã ghim");
    expect(html).toContain('aria-label="Bỏ ghim phiên alpha"');
    expect(html).toContain("ax-pin-btn on");
    expect(html).toContain('aria-pressed="true"');
  });
  it("đang đổi tên: ô nhập có nhãn, giới hạn 60 ký tự, gợi ý phím cho trình đọc màn hình", () => {
    const html = render(model(), { defaultEditing: true });
    expect(html).toMatch(/<input[^>]*class="ax-rename"/);
    expect(html).toContain('maxLength="60"');
    expect(html).toContain('aria-label="Tên mới của phiên"');
    expect(html).toContain("Enter để lưu, Esc để hủy");
  });
  it("tóm tắt chỉ hiện ở phiên đã xong lượt", () => {
    const summary: TurnSummary = { sessionId: "a", at: NOW, outcome: "success", filesChanged: 2 };
    expect(render(model(), { summary })).toContain("2 file đổi");
    expect(render(model({ state: "running" }), { summary })).not.toContain("2 file đổi");
  });
  it("tiếng Anh", () => { expect(render(model(), {}, "en")).toContain('aria-label="Pin session alpha to the top"'); });
});

const snapOf = (o: Record<string, unknown> = {}, sessions = [view({ id: "a", displayName: "alpha", state: "done" }), view({ id: "b", displayName: "beta", projectName: "beta", cwd: "C:\\beta", state: "waiting" })]): Snapshot => ({
  sessions, permissions: [], usage: [], now: NOW, shelf: [], data: {}, moduleInfo: {}, layout: { marginTop: 0, floating: false, notchWidth: 0 }, desktop: { running: null },
  settings: { features: { agents: { sessions: { pinned: [], aliases: {}, groupByProject: true, hideOlderHours: 0, onlyNeedsMe: false, ...o } } } },
} as unknown as Snapshot);
const tab = (snap: Snapshot, over = {}, lang: Lang = "vi") => inLang(lang, h(AgentsTabView, { snap, now: NOW, setToast: () => {}, detailId: null, setDetailId: () => {}, ...over }));

describe("AgentsTabView (giữ chức năng cũ + thêm M6)", () => {
  it("mọi phiên đang mở đều bị ẩn: có nút hiện lại, không báo 'không có agent' và không bảo kiểm tra hook", () => {
    const hidden = [view({ id: "a", displayName: "alpha", state: "running", hidden: true }), view({ id: "b", displayName: "beta", state: "done", hidden: true })];
    const vi_ = text(tab(snapOf({}, hidden)));
    expect(vi_).toContain("Đã ẩn (2) - hiện lại");
    expect(vi_).not.toContain("Không có agent nào đang hoạt động");
    expect(vi_).not.toContain("Kiểm tra hook");
    const en = text(tab(snapOf({}, hidden), {}, "en"));
    expect(en).toContain("Hidden (2) - show");
    expect(en).not.toContain("No active agents");
    // Thật sự không có phiên nào thì vẫn báo như cũ.
    expect(text(tab(snapOf({}, [])))).toContain("Không có agent nào đang hoạt động");
  });
  it("vẫn có LaunchBar, bảng phiên có thanh lọc; không cảnh báo khi chưa có dữ liệu", () => {
    const html = tab(snapOf());
    expect(html).toContain('class="lb glow-field"');
    // Hai phiên chưa cần hàng lọc; từ ba phiên thì có.
    expect(html).not.toContain("ab-filter");
    const three = [["a", "alpha"], ["b", "beta"], ["c", "gamma"]].map(([id, displayName]) => view({ id, displayName, state: "running" }));
    expect(tab(snapOf({}, three))).toContain("ab-filter");
    expect(html).toContain("alpha");
    expect(html).toContain("beta");
    expect(html).not.toContain("ax-ins");
  });
  it("vẽ hàng đợi quyền bằng PermQueue (khối perm-block, có tên phiên và công cụ)", () => {
    const perm: PermissionView = { id: 7, sessionId: "a", tool: "Bash", target: "ls", detail: "ls -la", danger: false, createdAt: NOW };
    const snap = { ...snapOf(), permissions: [perm] } as Snapshot;
    const html = tab(snap);
    expect(html).toContain('class="pq"');
    expect(html).toContain('class="pq-who pq-clip" title="alpha"');
    expect(html).toContain("ls -la");
  });
  it("hiện cảnh báo + tóm tắt từ dữ liệu IPC; cảnh báo của phiên đã ẩn/không có thì bỏ", () => {
    const agentx = { insights: [ins({ sessionId: "a" }), ins({ id: "x", sessionId: "khong-co" })], summaries: [{ sessionId: "a", at: NOW, outcome: "success" as const, filesChanged: 4 }] };
    const html = tab(snapOf(), { agentx });
    expect((html.match(/ax-ins-item/g) ?? []).length).toBe(1);
    expect(text(html)).toContain("4 file đổi");
    expect(text(html)).toContain("Phiên: alpha");
  });
  it("tên người dùng đặt hiện ở danh sách và trong cảnh báo", () => {
    const html = tab(snapOf({ aliases: { a: "Việc gấp" } }), { agentx: { insights: [ins({ sessionId: "a" })], summaries: [] } });
    expect(text(html)).toContain("Việc gấp");
    expect(text(html)).toContain("Phiên: Việc gấp");
  });
  it("lọc 'Cần bạn' (cài đặt onlyNeedsMe): chỉ phiên chờ; không có phiên cần thì có thông báo + nút 'Xem tất cả'", () => {
    const only = tab(snapOf({ onlyNeedsMe: true }));
    expect(only).toContain("beta");
    expect(only).not.toMatch(/class="ab-name">alpha</);
    const none = tab(snapOf({ onlyNeedsMe: true }, [view({ id: "a", displayName: "alpha", state: "running" })]));
    expect(text(none)).toContain("Không có phiên nào ở mục này.");
    expect(none).toContain("Xem tất cả");
  });
  it("không có phiên: giữ thông báo cũ, không thanh lọc", () => {
    const html = tab(snapOf({}, []));
    expect(html).toContain("Không có agent nào đang hoạt động.");
    expect(html).not.toContain("ab-filter");
  });
  it("chia mục theo trạng thái (Cần bạn trước Xong), mỗi phiên đúng một dòng", () => {
    const html = tab(snapOf());
    expect(html.indexOf("ab-sec-needs")).toBeLessThan(html.indexOf("ab-sec-done"));
    expect((html.match(/class="ab-row /g) ?? []).length).toBe(2);
  });
  it("lịch sử: dùng tên đặt và chip; đếm số phiên", () => {
    const ended = view({ id: "e", displayName: "cũ", state: "ended", endedAt: NOW - MIN });
    const html = tab(snapOf({ aliases: { e: "Phiên xưa" } }, [view({ id: "a", displayName: "alpha" }), ended]));
    expect(html).toContain("hist-toggle");
    expect(html).toContain('<span class="count">1</span>');
  });
  it("chi tiết phiên: Timeline có tóm tắt lượt vừa xong và cảnh báo của riêng phiên", () => {
    const agentx = { insights: [ins({ sessionId: "a" }), ins({ id: "other", sessionId: "b" })], summaries: [{ sessionId: "a", at: NOW, outcome: "error" as const, line: "Lỗi: rate_limit" }] };
    const html = tab(snapOf(), { detailId: "a", agentx });
    expect(html).toContain('class="timeline"');
    expect(text(html)).toContain("Lượt vừa xong");
    expect(text(html)).toContain("Gặp lỗi");
    expect(text(html)).toContain("Lỗi: rate_limit");
    expect((html.match(/ax-ins-item/g) ?? []).length).toBe(1);
  });
  it("Timeline độc lập: không có summary/banner thì như cũ", () => {
    const html = inLang("vi", h(Timeline, { s: view({ displayName: "proj" }), now: NOW, onFocus: () => {} }));
    expect(html).not.toContain("ax-sum");
    expect(html).toContain("Chưa có bước nào.");
  });
});

describe("client: làm sạch dữ liệu từ main và IPC", () => {
  it("sanitizeInsight bỏ bản ghi hỏng, cắt chuỗi dài", () => {
    expect(sanitizeInsight(null)).toBeNull();
    expect(sanitizeInsight({ id: "a", kind: "bậy", sessionId: "s", ts: 1 })).toBeNull();
    expect(sanitizeInsight({ id: "a", kind: "long-run", sessionId: "s", ts: Number.NaN })).toBeNull();
    const ok = sanitizeInsight({ id: "a", kind: "long-run", sessionId: "s", ts: 5, value: 3, detail: "x".repeat(500), source: "hook", thua: 1 })!;
    expect(ok.detail).toHaveLength(120);
    expect(ok).not.toHaveProperty("thua");
    expect(sanitizeInsight({ id: "a", kind: "long-run", sessionId: "s", ts: 5, source: "la" })).not.toHaveProperty("source");
  });
  it("sanitizeSummary giữ trường hợp lệ, bỏ trường sai (không bịa)", () => {
    expect(sanitizeSummary({ sessionId: "s", at: 1, outcome: "success", filesChanged: -2, durationMs: "x", toolCalls: 3.4, line: "" })).toEqual({ sessionId: "s", at: 1, outcome: "success", toolCalls: 3 });
    expect(sanitizeSummary({ sessionId: "s", at: 1, outcome: "tuyệt vời" })).toBeNull();
  });
  it("sanitizeState: nhận object hoặc mảng trần; rác → null", () => {
    expect(sanitizeState([{ id: "a", kind: "long-run", sessionId: "s", ts: 1 }])!.insights).toHaveLength(1);
    expect(sanitizeState({ insights: [1, { id: "a", kind: "long-run", sessionId: "s", ts: 1 }], summaries: "x" })).toMatchObject({ insights: [{ id: "a" }], summaries: [] });
    expect(sanitizeState("x")).toBeNull();
    expect(sanitizeState(null)).toBeNull();
  });
  it("agentxApi gọi đúng kênh qua window.island.agentx (cầu giả); thiếu cầu thì reject", async () => {
    const calls: unknown[][] = [];
    (globalThis as Record<string, unknown>).window = { island: { agentx: { invoke: async (...a: unknown[]) => { calls.push(a); return true; }, on: () => () => {} } } };
    await agentxApi.pin("s1", true); await agentxApi.rename("s1", "x"); await agentxApi.hideOld(6); await agentxApi.dismissInsight("i"); await agentxApi.insights();
    expect(calls).toEqual([["pin", "s1", true], ["rename", "s1", "x"], ["hideOld", 6], ["dismissInsight", "i"], ["insights"]]);
    delete (globalThis as Record<string, unknown>).window;
    await expect(agentxApi.insights()).rejects.toThrow(/bridge/);
  });
});

describe("focusMessage", () => {
  it("dịch theo mã lý do (vi/en); thiếu mã thì dùng message của main", () => {
    expect(focusMessage({ ok: false, message: "m", reason: "closed" }, "vi")).toMatch(/đã đóng/);
    expect(focusMessage({ ok: false, message: "m", reason: "not-found" }, "en")).toMatch(/Could not find/);
    expect(focusMessage({ ok: false, message: "m", reason: "remote" }, "en")).toMatch(/WSL/);
    expect(focusMessage({ ok: false, message: "chưa rõ" }, "vi")).toBe("chưa rõ");
    expect(focusMessage({ ok: false, message: "giữ nguyên", reason: "la-hoac" }, "vi")).toBe("giữ nguyên");
    expect(focusMessage({ ok: true, message: "" }, "vi")).toBe("");
    expect(focusMessage({ ok: true, message: "x", reason: "ambiguous" }, "en")).toBe("");
    expect(focusMessage(null, "vi")).toBe("");
  });
});

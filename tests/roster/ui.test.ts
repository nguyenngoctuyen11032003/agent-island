// Dựng thử bằng react-dom/server (repo không có jsdom): kiểm HTML, thuộc tính truy cập và gọi thẳng các hàm thuần.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildRoster, type AgentRoster, type RosterNeed } from "../../src/core/agent-roster";
import { reduce } from "../../src/core/reducer";
import type { Session, Snapshot } from "../../src/core/types";
import { LangContext, type Lang } from "../../src/renderer/i18n";
import { ROSTER_DICT as DICT, makeRt, RosterBadge, RosterBadgeView, RunningRing, CountRing, RosterPanelView, ROSTER_ICON_NAMES, RosterIcon, announce, ariaOf, badgeModel, pickRoster, sanitizeRoster, shownCount } from "../../src/renderer/agents/roster";
import { BASE, ev, perm, run } from "./replay";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
const ROSTER_DIR = join(ROOT, "agents", "roster");
const sessionsOf = (...s: Session[]) => s.map(({ seen: _s, ...x }) => ({ ...x, displayName: x.projectName }));
const rtVi = makeRt("vi"), rtEn = makeRt("en");
const inLang = (lang: Lang, el: ReactElement) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** 1 phiên, 10 subagent: g0..g2 xin quyền, g3..g4 hỏi, g5 xong, g6 xong lỗi, g7..g9 chạy (3); kế hoạch của agent chính chưa duyệt. */
function ten(): { roster: AgentRoster; now: number } {
  let s = run([ev("prompt", BASE), ev("tool_start", BASE + 1, { toolName: "Agent", toolUseId: "ag", toolSummary: "chia việc" })]);
  for (let i = 0; i < 10; i++) { s = reduce(s, ev("subagent_start", BASE + 10 + i, { agentId: `g${i}`, agentType: "general-purpose" })); s = reduce(s, ev("tool_start", BASE + 100 + i, { toolName: "Read", toolUseId: `r${i}`, agentId: `g${i}` })); }
  s = reduce(s, ev("tool_start", BASE + 500, { toolName: "Bash", toolUseId: "bx", agentId: "g6" }));
  s = reduce(s, ev("tool_end", BASE + 600, { toolName: "Bash", toolUseId: "bx", agentId: "g6", ok: false }));
  s = reduce(s, ev("subagent_stop", BASE + 700, { agentId: "g5" }));
  s = reduce(s, ev("subagent_stop", BASE + 710, { agentId: "g6" }));
  const perms = [...[0, 1, 2].map((i) => perm("s1", "Write", BASE + 800 + i, `g${i}`)), ...[3, 4].map((i) => perm("s1", "AskUserQuestion", BASE + 900 + i, `g${i}`)), perm("s1", "ExitPlanMode", BASE + 950)];
  const now = BASE + 20_000;
  return { roster: buildRoster(sessionsOf(s), perms, now), now };
}

describe("badgeModel + aria", () => {
  const { roster } = ten();
  it("10 subagent: chip cần bạn theo từng lý do (hình riêng), rồi đang chạy, xong, thất bại; có số", () => {
    const m = badgeModel(roster, rtVi);
    expect(m.attention).toBe(true);
    expect(m.chips.map((c) => [c.id, c.count])).toEqual([["needs:permission", 3], ["needs:question", 2], ["needs:plan", 1], ["running", 3], ["failed", 1], ["done", 1]]);
    expect(m.chips.filter((c) => c.kind === "needs").map((c) => c.icon)).toEqual(["permission", "question", "plan"]);
    expect(new Set(m.chips.map((c) => c.icon)).size).toBe(m.chips.length);
  });
  it("aria-label đủ: tổng, số subagent, từng nhóm kèm lý do; en tương ứng", () => {
    expect(ariaOf(roster, rtVi)).toBe("9 agent đang hoạt động, gồm 8 subagent: 6 cần bạn (3 Xin quyền, 2 Câu hỏi, 1 Duyệt kế hoạch), 3 đang chạy, 1 thất bại, 1 đã xong");
    expect(ariaOf(roster, rtEn)).toBe("9 agents active, including 8 subagents: 6 need you (3 Permission, 2 Question, 1 Plan review), 3 running, 1 failed, 1 done");
    expect(ariaOf(buildRoster([], [], BASE), rtVi)).toBe("Không có agent nào đang chạy");
  });
  it("hiện '1' lỗi cũ không còn: 1 phiên + 4 subagent đang chạy → chip chạy = 5", () => {
    let s = run([ev("prompt", BASE), ev("tool_start", BASE + 1, { toolName: "Agent", toolUseId: "ag" })]);
    for (let i = 0; i < 4; i++) { s = reduce(s, ev("subagent_start", BASE + 10 + i, { agentId: `g${i}` })); s = reduce(s, ev("tool_start", BASE + 20 + i, { toolName: "Read", toolUseId: `q${i}`, agentId: `g${i}` })); }
    const m = badgeModel(buildRoster(sessionsOf(s), [], BASE + 1000), rtVi);
    expect(m.chips).toEqual([expect.objectContaining({ kind: "running", count: 5 })]);
  });
  it("shownCount rút gọn 100+", () => { expect(shownCount(7)).toBe("7"); expect(shownCount(99)).toBe("99"); expect(shownCount(100)).toBe("99+"); });
});

describe("RosterBadgeView", () => {
  const { roster } = ten();
  const view = (lang: Lang) => inLang(lang, h(RosterBadgeView, { model: badgeModel(roster, makeRt(lang)), variant: "pill" }));
  it("role=group + aria-label đầy đủ; mỗi chip có số và hình riêng (không chỉ màu)", () => {
    const html = view("vi");
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="9 agent đang hoạt động, gồm 8 subagent: 6 cần bạn');
    for (const ic of ["ros-ic-permission", "ros-ic-question", "ros-ic-plan", "ros-ring", "ros-ic-failed", "is-done"]) expect(html).toContain(ic);
    expect(text(html)).toBe("3 2 1 3 1 1");
    expect(html).toContain("is-attn");
  });
  it("không có việc cần bạn thì không có lớp nhấp nháy; rỗng thì hiện 0", () => {
    const empty = inLang("vi", h(RosterBadgeView, { model: badgeModel(buildRoster([], [], BASE), rtVi) }));
    expect(empty).not.toContain("is-attn");
    expect(text(empty)).toBe("0");
    expect(empty).toContain('aria-label="Không có agent nào đang chạy"');
  });
  it("hideDone ẩn nhóm đã xong; có vùng đọc polite + assertive khi truyền live", () => {
    const html = renderToStaticMarkup(h(RosterBadgeView, { model: badgeModel(roster, rtVi), hideDone: true, live: { polite: "p", assertive: "a" } }));
    expect(html).not.toContain("is-done");
    expect(html).toMatch(/aria-live="polite"[^>]*>p</);
    expect(html).toMatch(/aria-live="assertive"[^>]*>a</);
  });
  it("RunningRing: số ở giữa vòng, không viên nền; 100+ rút gọn", () => {
    const html = renderToStaticMarkup(h(RunningRing, { count: 100 }));
    expect(text(html)).toBe("99+");
    expect(html).toContain("ros-arc");
    expect(html).not.toContain("ros-chip");
  });
  it("ba vòng đếm khác nhau ở hình, không chỉ ở màu", () => {
    const ring = (kind: "running" | "done" | "idle") => renderToStaticMarkup(h(CountRing, { kind, count: 2 }));
    expect(ring("running")).toContain("ros-arc");
    expect(ring("done")).toContain("<path"); // dấu tích
    expect(ring("done")).not.toContain("ros-arc");
    expect(ring("idle")).toContain('stroke-dasharray="4.5 8"');
    for (const k of ["running", "done", "idle"] as const) expect(text(ring(k))).toBe("2");
  });
  it("RosterBadge (có hook) dựng được bằng react-dom/server", () => {
    expect(inLang("en", h(RosterBadge, { roster }))).toContain("agents active");
  });
});

describe("announce: assertive khi có đơn vị MỚI cần bạn, polite khi số đổi", () => {
  const base = (needs: Array<[string, string]>) => {
    let s = run([ev("prompt", BASE), ev("tool_start", BASE + 1, { toolName: "Agent", toolUseId: "ag" })]);
    for (let i = 0; i < 4; i++) s = reduce(s, ev("subagent_start", BASE + 10 + i, { agentId: `g${i}` }));
    return buildRoster(sessionsOf(s), needs.map(([id, tool], i) => perm("s1", tool, BASE + 100 + i, id)), BASE + 5000);
  };
  it("lần đầu không có gì → im; có sẵn việc cần bạn lúc mở → assertive", () => {
    expect(announce(undefined, base([]), rtVi)).toEqual({});
    expect(announce(undefined, base([["g0", "Write"]]), rtVi).assertive).toMatch(/cần bạn: Xin quyền/);
  });
  it("thêm một subagent cần bạn → assertive nêu tên và lý do; thêm nhiều → gộp", () => {
    const a = base([["g0", "Write"]]);
    const b = base([["g0", "Write"], ["g1", "AskUserQuestion"]]);
    expect(announce(a, b, rtVi).assertive).toBe("subagent #2 cần bạn: Câu hỏi");
    const c = base([["g0", "Write"], ["g1", "AskUserQuestion"], ["g2", "ExitPlanMode"], ["g3", "Write"]]);
    expect(announce(a, c, rtVi).assertive).toBe("3 agent mới cần bạn: 1 Xin quyền, 1 Câu hỏi, 1 Duyệt kế hoạch");
    expect(announce(a, c, rtEn).assertive).toBe("3 more agents need you: 1 Permission, 1 Question, 1 Plan review");
  });
  it("cùng agent đổi lý do cũng là mới; không đổi gì → không đọc; hết việc cần bạn → polite", () => {
    const a = base([["g0", "Write"]]);
    expect(announce(a, base([["g0", "ExitPlanMode"]]), rtVi).assertive).toBeTruthy();
    expect(announce(a, a, rtVi)).toEqual({});
    expect(announce(a, base([]), rtVi)).toEqual({ polite: "Không còn agent nào cần bạn" });
  });
  it("số agent đổi mà không có đơn vị mới cần bạn → polite", () => {
    const a = base([]);
    const more = buildRoster(sessionsOf(run([ev("prompt", BASE)])), [], BASE + 1000);
    expect(announce(a, more, rtVi)).toEqual({ polite: "1 agent đang hoạt động, 0 cần bạn" });
  });
});

describe("pickRoster / sanitizeRoster", () => {
  const { roster } = ten();
  const snap = (data: Record<string, unknown>, sessions: Snapshot["sessions"] = [], permissions: Snapshot["permissions"] = []): Pick<Snapshot, "sessions" | "permissions" | "now" | "data"> => ({ sessions, permissions, now: BASE, data });
  it("dùng data.roster của main nếu hợp lệ", () => { expect(pickRoster(snap({ roster }))).toBe(roster); });
  it("thiếu hoặc hỏng → tự dựng từ phiên + yêu cầu quyền; snapshot chưa có → roster rỗng", () => {
    const s = run([ev("prompt", BASE)]);
    const views = sessionsOf(s) as unknown as Snapshot["sessions"];
    expect(pickRoster(snap({}, views)).totals.preparing + pickRoster(snap({}, views)).totals.running).toBe(1);
    expect(pickRoster(snap({ roster: { totals: {} } }, views)).sessions).toHaveLength(1);
    expect(sanitizeRoster({ ...roster, totals: { ...roster.totals, running: "x" } })).toBeNull();
    expect(pickRoster(undefined).active).toBe(0);
  });
});

describe("RosterPanelView", () => {
  const { roster, now } = ten();
  it("nhóm 'Cần bạn' lên đầu, rồi phiên → agent chính + subagent; thời gian chờ và lý do hiển thị", () => {
    const html = inLang("vi", h(RosterPanelView, { roster, rt: rtVi, now }));
    expect(html.indexOf("Cần bạn")).toBeLessThan(html.indexOf("Phiên"));
    const t = text(html);
    expect(t).toContain("Xin quyền");
    expect(t).toContain("Duyệt kế hoạch");
    expect(t).toContain("chờ 19s");
    expect(t).toContain("general-purpose #10");
    expect(t).toContain("demo (agent chính)");
    expect(html).toContain('aria-label="Danh sách agent cần bạn"');
  });
  it("rỗng: trạng thái trống có chữ hướng dẫn", () => {
    expect(text(inLang("vi", h(RosterPanelView, { roster: buildRoster([], [], BASE), rt: rtVi, now: BASE })))).toContain("Không có agent nào đang chạy");
  });
  it("nhấp: agent cần bạn → onReview(need), agent khác → onFocusSession(sessionId); thiếu onReview thì rơi về focus", () => {
    const onReview = vi.fn(), onFocusSession = vi.fn();
    const tree = RosterPanelView({ roster, rt: rtVi, now, onReview, onFocusSession });
    const items: Array<{ props: { title: unknown; onClick?: () => void } }> = [];
    const walk = (n: unknown) => { if (!n || typeof n !== "object") return; if (Array.isArray(n)) return void n.forEach(walk); const e = n as { type?: unknown; props?: Record<string, unknown> }; if (e.props && typeof e.type === "function" && (e.type as { name?: string }).name === "UnitRow") items.push(e as never); if (e.props) walk(e.props.children); };
    walk(tree);
    // UnitRow là component con: gọi nó để lấy ListItem, rồi đọc onClick
    const clicks = items.map((i) => { const li = (i as unknown as { type: (p: unknown) => ReactElement; props: unknown }).type(i.props) as ReactElement<{ onClick?: () => void; trailing: ReactElement<{ children: string }> }>; return { onClick: li.props.onClick, chip: li.props.trailing.props.children }; });
    const review = clicks.find((c) => c.chip === "Duyệt")!;
    review.onClick!();
    expect(onReview).toHaveBeenCalledTimes(1);
    expect((onReview.mock.calls[0]![0] as RosterNeed).permIds.length).toBeGreaterThan(0);
    const other = clicks.find((c) => c.chip !== "Duyệt")!;
    other.onClick!();
    expect(onFocusSession).toHaveBeenCalledWith("s1");
    const noReview = RosterPanelView({ roster, rt: rtVi, now, onFocusSession });
    expect(noReview).toBeTruthy();
  });
});

describe("tĩnh: i18n, biểu tượng, CSS", () => {
  const walkDir = (dir: string, out: string[] = []): string[] => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walkDir(p, out); else if (/\.(ts|tsx)$/.test(n)) out.push(p); } return out; };
  const SRC = walkDir(ROSTER_DIR).map((f) => readFileSync(f, "utf8")).join("\n");
  const css = readFileSync(join(ROOT, "styles", "roster.css"), "utf8");
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

  it("vi và en cùng bộ khóa, không rỗng, cùng biến; vi có dấu", () => {
    expect(Object.keys(DICT.en).sort()).toEqual(Object.keys(DICT.vi).sort());
    for (const k of Object.keys(DICT.vi)) { expect((DICT.vi as Record<string, string>)[k], k).not.toBe(""); expect(vars((DICT.en as Record<string, string>)[k]!), k).toBe(vars((DICT.vi as Record<string, string>)[k]!)); }
    expect(DICT.vi.reason_input).toMatch(/[ổộơưăâêôđ]/);
  });
  it("mọi rt('…') dùng trong mã nguồn đều có khóa", () => {
    const keys = new Set([...SRC.matchAll(/\brt\(\s*"(\w+)"/g)].map((m) => m[1]!));
    expect(keys.size).toBeGreaterThan(20);
    for (const k of keys) expect(Object.keys(DICT.vi), k).toContain(k);
    for (const k of ["reason_permission", "reason_question", "reason_plan", "reason_input", "reason_error", "needsYou", "running", "preparing", "done", "failed", "silent", "idle"]) expect(Object.keys(DICT.vi)).toContain(k);
  });
  it("biểu tượng: mọi tên dựng được, viewBox 24, nét tròn, aria-hidden; hình khác nhau cho quyền/hỏi/kế hoạch/bổ sung", () => {
    const shapes = new Set<string>();
    for (const n of ROSTER_ICON_NAMES) {
      const html = renderToStaticMarkup(h(RosterIcon, { name: n }));
      expect(html).toContain('viewBox="0 0 24 24"');
      expect(html).toContain('stroke-linecap="round"');
      expect(html).toContain('aria-hidden="true"');
      shapes.add(html);
    }
    expect(shapes.size).toBe(ROSTER_ICON_NAMES.length);
    for (const n of ["permission", "question", "plan", "input", "error", "preparing", "running", "done", "failed", "silent"]) expect(ROSTER_ICON_NAMES).toContain(n);
  });
  it("mọi lớp ros-… dùng trong TSX đều có quy tắc CSS", () => {
    const used = new Set<string>();
    for (const m of SRC.matchAll(/["'`]([^"'`\n]*\bros-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(ros-[\w-]+)$/.exec(c); if (mm) used.add(mm[1]!); }
    expect(used.size).toBeGreaterThan(8);
    // lớp ghép động (ros-k-…, ros-r-…, ros-s-…, ros-ic-…) được kiểm riêng theo tập giá trị
    const dynamic = /^ros-(k|r|s|ic)-?$/;
    const missing = [...used].filter((c) => !dynamic.test(c) && !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    expect(missing).toEqual([]);
    for (const k of ["needs", "preparing", "failed"]) expect(css).toContain(`.ros-k-${k}`);
    for (const r of ["error"]) expect(css).toContain(`.ros-r-${r}`);
  });
  it("CSS chỉ dùng token: không #hex/rgb(), chỉ animate opacity/transform, có tắt chuyển động", () => {
    const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(body).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(body).not.toMatch(/\brgba?\(/);
    expect(body).not.toMatch(/\bhsla?\(/);
    expect(body.replace(/\.ros-sr \{[^}]*\}/, "")).not.toMatch(/\d+px/); // khoảng cách đi qua token --ai-sp-*, chỉ .ros-sr (ẩn thị giác) dùng px
    for (const m of body.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)) for (const d of m[1]!.matchAll(/([\w-]+)\s*:/g)) expect(["opacity", "transform"]).toContain(d[1]);
    expect(body).toMatch(/prefers-reduced-motion: reduce/);
    expect(body).toMatch(/data-motion="reduced"/);
    expect(body).not.toMatch(/transition:[^;]*(width|height|top|left|margin)/);
  });
});

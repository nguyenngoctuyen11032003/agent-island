// Việc nền (shell, workflow, monitor…) còn chạy sau hook Stop: phiên CHƯA xong.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { normalizeHook } from "../../src/adapters/hooks";
import { buildBoard, type BoardSessionInput } from "../../src/core/agent-board";
import { agentContext } from "../../src/core/agent-context";
import { buildRoster, sessionsAwaitingChildren } from "../../src/core/agent-roster";
import { reduce, shiftClock, tick } from "../../src/core/reducer";
import type { AgentEvent, Session, Snapshot } from "../../src/core/types";
import { createAgentxService } from "../../src/main/agentx/service";
import { DEFAULT_AGENTS_SETTINGS } from "../../src/core/agent-types";
import { makeBt } from "../../src/renderer/agents/board/i18n";
import { statusLine } from "../../src/renderer/agents/board/model";
import { makeRt } from "../../src/renderer/agents/roster/i18n";
import { RosterPanelView } from "../../src/renderer/agents/roster/RosterPanel";
import { needsSeconds } from "../../src/renderer/Tick";
import { ev, perm, run } from "./replay";

const T = 1_700_000_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const shell = { id: "b1", type: "shell", status: "running", description: "Lay out Word report" };
const stop = (ts: number, tasks: AgentEvent["backgroundTasks"], x: Partial<AgentEvent> = {}) => ev("turn_stop", ts, { backgroundTasks: tasks, ...x });
const withShell = (extra: Partial<AgentEvent> = {}) => run([ev("prompt", T, { message: "việc" }), stop(T + 4000, [shell], extra)]);
const ids = (s: Session) => (s.background ?? []).filter((x) => !x.expired).map((x) => x.id);
const alive = (s: Session, now: number, pidAlive: boolean | "unknown" = true, awakeSince?: number) => tick(s, { now, staleMs: 120_000, ...(pidAlive === "unknown" ? {} : { pidAlive }), ...(awakeSince ? { awakeSince } : {}) });

const view = (s: Session, extra: Partial<BoardSessionInput> = {}): BoardSessionInput => { const { seen: _seen, ...x } = s; return { ...x, displayName: x.projectName, ...extra }; };
const item = (s: Session, extra: Partial<BoardSessionInput> = {}, now = T + 10_000) => { const v = view(s, extra); return buildBoard([v], buildRoster([v as never], [], now), now).items[0]!; };

const hook = (dt: number, payload: Record<string, unknown>) => normalizeHook({ v: 1, ts: T + dt, claudePid: 1, env: { entrypoint: "claude-vscode" }, payload: { session_id: "s1", cwd: "d:\\x", ...payload } })!;
const note = (id: string, status?: string) => `<task-notification>\n<task-id>${id}</task-id>\n${status ? `<status>${status}</status>\n` : "<event>tick</event>\n"}<summary>x</summary>\n</task-notification>`;

describe("reducer: danh sách việc nền", () => {
  it("Stop giữ việc không phải subagent còn running/pending/không rõ; bỏ subagent, teammate, dream, đã xong", () => {
    const s = run([ev("prompt", T), stop(T + 4000, [
      shell,
      { id: "w1", type: "workflow", status: "pending" },
      { id: "m1", type: "monitor" },
      { id: "c1", type: "cloud session", status: "running" },
      { id: "a1", type: "subagent", status: "running" },
      { id: "a2", status: "running" },
      { id: "tm", type: "teammate", status: "running" },
      { id: "dr", type: "dream", status: "running" },
      { id: "old", type: "shell", status: "completed" },
    ])]);
    expect(ids(s)).toEqual(["b1", "w1", "m1", "c1"]);
    expect(s.background![0]).toEqual({ id: "b1", type: "shell", description: "Lay out Word report", since: T + 4000 });
  });
  it("Stop sau thay cả danh sách, giữ mốc lần đầu của id cũ; [] xóa hết; Stop không có mảng thì giữ nguyên", () => {
    let s = withShell();
    s = run([ev("prompt", T + 10_000), stop(T + 20_000, [shell, { id: "b2", type: "shell", status: "running" }])], s);
    expect(s.background!.map((x) => [x.id, x.since])).toEqual([["b1", T + 4000], ["b2", T + 20_000]]);
    s = run([ev("turn_stop", T + 30_000, { ok: false, message: "Lỗi: api" })], s);
    expect(ids(s)).toEqual(["b1", "b2"]);
    s = run([ev("prompt", T + 40_000), stop(T + 50_000, [])], s);
    expect(ids(s)).toEqual([]);
  });
  it("kết thúc phiên, PID chết, mở lại (startup/resume) thì xóa; compact thì không", () => {
    expect(ids(run([ev("session_end", T + 9000)], withShell()))).toEqual([]);
    expect(ids(alive(withShell(), T + 9000, false))).toEqual([]);
    expect(ids(run([ev("session_start", T + 9000, { message: "resume" })], withShell()))).toEqual([]);
    expect(ids(run([ev("session_start", T + 9000, { message: "startup" })], withShell()))).toEqual([]);
    expect(ids(run([ev("session_start", T + 9000, { message: "compact" })], withShell()))).toEqual(["b1"]);
    // Nạp lại sau khi tắt app đánh "ended" mà không qua reducer: phiên sống lại không mang theo việc nền cũ.
    const restored: Session = { ...withShell(), state: "ended", endedBy: "probe", endedAt: T + 5000, probedAt: T + 6000 };
    expect(ids(reduce(restored, ev("tool_start", T + 9000, { toolName: "Bash", toolUseId: "t" })))).toEqual([]);
  });
});

describe("tick: không kẹt mãi", () => {
  it("PID sống: shell 60 phút, workflow 4 giờ, tính từ lần thấy ĐẦU TIÊN", () => {
    const s = run([ev("prompt", T), stop(T, [shell, { id: "w", type: "workflow", status: "running" }])]);
    expect(ids(alive(s, T + 59 * MIN))).toEqual(["b1", "w"]);
    expect(ids(alive(s, T + 61 * MIN))).toEqual(["w"]);
    expect(ids(alive(s, T + 4 * HOUR + MIN))).toEqual([]);
    // Stop lặp lại không đặt lại mốc.
    const again = run([ev("prompt", T + 50 * MIN), stop(T + 55 * MIN, [shell])], s);
    expect(ids(alive(again, T + 61 * MIN))).toEqual([]);
  });
  it("việc đã hết hạn mà Stop sau vẫn liệt kê thì không sống lại", () => {
    let s = alive(withShell(), T + 62 * MIN);
    s = run([ev("prompt", T + 63 * MIN), stop(T + 64 * MIN, [shell])], s);
    expect(ids(s)).toEqual([]);
    expect(s.state).toBe("done");
  });
  it("không rõ PID: 20 phút; thời gian máy ngủ không tính", () => {
    expect(ids(alive(withShell(), T + 19 * MIN, "unknown"))).toEqual(["b1"]);
    expect(ids(alive(withShell(), T + 21 * MIN, "unknown"))).toEqual([]);
    expect(ids(alive(withShell(), T + 3 * HOUR, true, T + 3 * HOUR - MIN))).toEqual(["b1"]);
  });
  it("đổi giờ máy (tới hoặc lùi) thì mốc của việc nền dời theo", () => {
    expect(shiftClock(withShell(), 2 * HOUR).background![0]!.since).toBe(T + 4000 + 2 * HOUR);
    expect(shiftClock(withShell(), -HOUR).background![0]!.since).toBe(T + 4000 - HOUR);
    // Đầu của cả việc (ngưỡng tiếng "xong") dời cùng.
    expect(shiftClock(withShell(), 2 * HOUR).jobStartedAt).toBe(T + 2 * HOUR);
    expect(shiftClock(withShell(), -HOUR).jobStartedAt).toBe(T - HOUR);
  });
});

describe("tín hiệu xong việc nền", () => {
  it("prompt task-notification có status kết thúc (mọi khối) → finishedTasks; chỉ <event> thì không", () => {
    const e = hook(0, { hook_event_name: "UserPromptSubmit", prompt: `<system-reminder>x</system-reminder>\n${note("b1", "completed")}\n${note("b2", "failed")}\n${note("b3", "stopped")}\n${note("b4", "killed")}\n${note("b5")}\n${note("b6", "running")}` });
    expect(e.finishedTasks).toEqual(["b1", "b2", "b3", "b4"]);
    expect(hook(0, { hook_event_name: "UserPromptSubmit", prompt: note("b1") }).finishedTasks).toBeUndefined();
  });
  it("người dùng tự gõ/dán thẻ giữa câu thì không tính", () => {
    expect(hook(0, { hook_event_name: "UserPromptSubmit", prompt: `xem đoạn này: ${note("b1", "completed")}` }).finishedTasks).toBeUndefined();
  });
  it("TaskStop chạy được → finishedTasks; TaskStop lỗi thì không", () => {
    const base = { tool_name: "TaskStop", tool_use_id: "t9", tool_input: { task_id: "b1" } };
    expect(hook(0, { ...base, hook_event_name: "PostToolUse" }).finishedTasks).toEqual(["b1"]);
    expect(hook(0, { ...base, hook_event_name: "PostToolUseFailure" }).finishedTasks).toBeUndefined();
    expect(hook(0, { ...base, hook_event_name: "PreToolUse" }).finishedTasks).toBeUndefined();
  });
  it("reducer bỏ đúng id đã xong", () => {
    const s = run([ev("prompt", T), stop(T + 1000, [shell, { id: "b2", type: "shell", status: "running" }]), ev("prompt", T + 2000, { synthetic: true, finishedTasks: ["b1"] })]);
    expect(ids(s)).toEqual(["b2"]);
    expect(ids(run([ev("tool_end", T + 3000, { toolName: "TaskStop", toolUseId: "t", finishedTasks: ["b2"] })], s))).toEqual([]);
  });
});

describe("workflow và subagent pending", () => {
  const start = [ev("prompt", T), ev("subagent_start", T + 10, { agentId: "wa", agentType: "workflow-subagent" }), ev("subagent_start", T + 20, { agentId: "x", agentType: "general-purpose" })];
  it("Stop còn workflow đang chạy: không đóng agent của workflow (agent khác vẫn đối chiếu)", () => {
    const s = run([...start, stop(T + 5000, [{ id: "wf", type: "workflow", status: "running" }])]);
    expect(s.subagents.find((x) => x.id === "wa")!.endedAt).toBeUndefined();
    expect(s.subagents.find((x) => x.id === "x")!.endReason).toBe("reconciled");
    expect(item(s).status).toBe("running");
    const later = run([ev("prompt", T + 9000), stop(T + 12_000, [])], s);
    expect(later.subagents.find((x) => x.id === "wa")!.endReason).toBe("reconciled");
  });
  it("subagent 'pending' trong danh sách tính là còn sống", () => {
    const s = run([...start, stop(T + 5000, [{ id: "x", type: "subagent", status: "pending" }])]);
    expect(s.subagents.find((x) => x.id === "x")!.endedAt).toBeUndefined();
  });
});

describe("bảng và roster", () => {
  it("phiên xong hay rảnh mà còn việc nền → đang chạy, chờ việc nền (không phải agent phụ)", () => {
    const done = withShell();
    for (const s of [done, { ...done, state: "idle" as const }]) {
      expect(item(s)).toMatchObject({ status: "running", helpers: 0, background: { count: 1, description: "Lay out Word report" } });
      expect(item(s).awaitingChildren).toBeUndefined();
      const r = buildRoster([view(s) as never], [], T + 10_000);
      expect(r.sessions[0]!.units[0]).toMatchObject({ kind: "main", state: "running", background: { count: 1 } });
      expect([...sessionsAwaitingChildren(r)]).toEqual(["s1"]);
    }
    expect(item(alive(done, T + 61 * MIN), {}, T + 61 * MIN).status).toBe("done");
  });
  it("câu hỏi, lỗi, yêu cầu quyền vẫn là Cần bạn; đã xem thì về đang chạy", () => {
    const asked = withShell({ followUp: { kind: "question", excerpt: "Commit không?" } });
    expect(item(asked)).toMatchObject({ status: "needs", need: "reply" });
    expect(item(asked, { seenAt: T + 9000 }).status).toBe("running");
    const failed = run([ev("turn_stop", T + 8000, { ok: false, message: "Lỗi: api" })], withShell());
    expect(item(failed)).toMatchObject({ status: "needs", need: "error" });
    const v = view(withShell());
    expect(buildBoard([v], buildRoster([v as never], [perm("s1", "Bash", T + 9000)], T + 10_000), T + 10_000).items[0]).toMatchObject({ status: "needs", need: "permission" });
  });
  it("đang làm lượt mới thì hiện việc đang làm, không hiện chờ việc nền", () => {
    const s = run([ev("prompt", T + 5000)], withShell());
    expect(item(s).background).toBeUndefined();
  });
  it("nhãn riêng vi/en, không nói là đợi agent phụ", () => {
    const it0 = item(withShell());
    expect(statusLine(it0, makeBt("vi")).head).toBe("Đợi việc nền: Lay out Word report");
    expect(statusLine(it0, makeBt("en")).head).toBe("Waiting for background work: Lay out Word report");
    const two = item(run([ev("prompt", T), stop(T + 4000, [{ id: "b1", type: "shell" }, { id: "b2", type: "shell" }])]));
    expect(statusLine(two, makeBt("en")).head).toBe("Waiting for background work");
    const r = buildRoster([view(withShell()) as never], [], T + 10_000);
    const html = (lang: "vi" | "en") => renderToStaticMarkup(createElement(RosterPanelView, { roster: r, rt: makeRt(lang), now: T + 10_000 }));
    expect(html("vi")).toContain("đang đợi việc nền: Lay out Word report");
    expect(html("en")).toContain("waiting for background work: Lay out Word report");
  });
  it("ngữ cảnh trợ lý nói rõ đang đợi việc nền, không kết luận là kẹt", () => {
    const text = agentContext([withShell()], { now: T + 30 * MIN });
    expect(text).toContain("đợi việc nền: Lay out Word report");
    expect(text).not.toContain("chưa có hoạt động mới");
  });
  it("đồng hồ vẫn đếm giây khi còn việc nền", () => {
    const snap = (s: Session) => ({ sessions: [view(s)], data: {} }) as unknown as Snapshot;
    expect(needsSeconds(snap(withShell()))).toBe(true);
    expect(needsSeconds(snap(run([stop(T + 9000, [])], withShell())))).toBe(false);
  });
});

describe("tóm tắt khi xong lượt", () => {
  it("giữ lại tới khi việc nền hết; câu hỏi thì hiện ngay", () => {
    let current = withShell();
    const svc = createAgentxService({
      settings: () => DEFAULT_AGENTS_SETTINGS, sessions: () => [current], contextOf: () => undefined, usage: () => [],
      notify: () => {}, setSettings: () => {}, now: () => T + 10_000,
    });
    svc.onTurnStop(current, stop(T + 4000, [shell]), undefined);
    expect(svc.summaries()).toEqual([]);
    current = { ...current, followUp: { at: T + 4000, kind: "question", excerpt: "?" } };
    expect(svc.summaries()).toHaveLength(1);
    current = { ...current, followUp: undefined, background: undefined };
    expect(svc.summaries()).toHaveLength(1);
  });
});

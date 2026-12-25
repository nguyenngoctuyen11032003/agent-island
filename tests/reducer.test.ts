import { describe, expect, it } from "vitest";
import { reduce, resolvePermissionWait, tick } from "../src/core/reducer";
import type { AgentEvent, Session } from "../src/core/types";

const ev = (type: AgentEvent["type"], ts: number, extra: Partial<AgentEvent> = {}): AgentEvent => ({ sessionId: "s1", type, ts, source: "cli", cwd: "C:\\work\\demo", ...extra });
const run = (events: AgentEvent[]) => events.reduce<Session | undefined>((s, e) => reduce(s, e), undefined)!;

describe("reducer: bảng chuyển trạng thái", () => {
  it("SessionStart -> idle, lấy tên project từ cwd", () => {
    const s = run([ev("session_start", 1, { pid: 99 })]);
    expect(s.state).toBe("idle");
    expect(s.projectName).toBe("demo");
    expect(s.pid).toBe(99);
  });
  it("prompt -> running, lưu tiêu đề và turnStartedAt", () => {
    const s = run([ev("session_start", 1), ev("prompt", 2, { message: "Sửa lỗi" })]);
    expect(s.state).toBe("running");
    expect(s.turnStartedAt).toBe(2);
    expect(s.taskTitle).toBe("Sửa lỗi");
  });
  it("tool_start/tool_end ghi thời lượng và kết quả; lỗi chỉ đánh dấu bước đó", () => {
    const s = run([
      ev("prompt", 1), ev("tool_start", 2, { toolName: "Bash", toolSummary: "npm test", toolUseId: "a" }),
      ev("tool_end", 5, { toolName: "Bash", toolUseId: "a", ok: false, durationMs: 3000 }),
    ]);
    const item = s.timeline.find((t) => t.toolUseId === "a")!;
    expect(item.ok).toBe(false);
    expect(item.endTs! - item.ts).toBe(3000);
    expect(s.state).toBe("running");
    expect(s.currentAction).toBe("Bash: npm test");
  });
  it("notification xin quyền -> waiting; PreToolUse tiếp theo -> running", () => {
    let s = run([ev("prompt", 1), ev("notification", 2, { notificationType: "permission_prompt", message: "cần quyền" })]);
    expect(s.state).toBe("waiting");
    s = reduce(s, ev("tool_start", 3, { toolName: "Bash", toolUseId: "b" }));
    expect(s.state).toBe("running");
  });
  it("đã duyệt quyền: tool đó chạy xong thì hết 'chờ'; tool khác xong khi tool đang chờ còn mở thì vẫn chờ", () => {
    let s = run([ev("prompt", 1), ev("tool_start", 2, { toolName: "Bash", toolUseId: "x" }), ev("tool_start", 2, { toolName: "Task", toolUseId: "y", agentId: "sub" }),
      ev("notification", 3, { notificationType: "permission_prompt", message: "cần quyền" })]);
    expect(s.state).toBe("waiting");
    s = reduce(s, ev("tool_end", 4, { toolName: "Task", toolUseId: "y", ok: true, agentId: "sub" }));
    expect(s.state).toBe("waiting");
    s = reduce(s, ev("tool_end", 9, { toolName: "Bash", toolUseId: "x", ok: true }));
    expect(s.state).toBe("running");
    expect(s.waitingMessage).toBeUndefined();
  });
  it("idle_prompt sau khi done KHÔNG kéo về waiting", () => {
    const s = run([ev("prompt", 1), ev("turn_stop", 2), ev("notification", 3, { notificationType: "idle_prompt" })]);
    expect(s.state).toBe("done");
  });
  it("xin quyền ở phiên mới thấy lần đầu (chưa có prompt) vẫn -> waiting", () => {
    expect(run([ev("notification", 1, { notificationType: "permission_prompt" })]).state).toBe("waiting");
  });
  it("Stop -> done; prompt mới -> running", () => {
    let s = run([ev("prompt", 1), ev("turn_stop", 2)]);
    expect(s.state).toBe("done");
    s = reduce(s, ev("prompt", 3));
    expect(s.state).toBe("running");
    expect(s.doneAt).toBeUndefined();
  });
  it("interrupt -> idle (không bịa done)", () => {
    const s = run([ev("prompt", 1), ev("tool_start", 2, { toolName: "Bash", toolUseId: "x" }), ev("interrupt", 3)]);
    expect(s.state).toBe("idle");
    expect(s.timeline.find((t) => t.toolUseId === "x")!.open).toBe(false);
  });
  it("subagent_stop giữ nguyên trạng thái phiên và đánh dấu subagent", () => {
    const s = run([ev("prompt", 1), ev("subagent_start", 2, { agentId: "g", agentType: "Explore" }), ev("subagent_stop", 3, { agentId: "g", agentType: "Explore" })]);
    expect(s.state).toBe("running");
    expect(s.subagents[0]!.endedAt).toBe(3);
  });
  it("tool trong subagent thụt lề depth=1", () => {
    const s = run([ev("prompt", 1), ev("tool_start", 2, { toolName: "Read", toolUseId: "q", agentId: "g" })]);
    expect(s.timeline.at(-1)!.depth).toBe(1);
  });
  it("SessionEnd -> ended", () => {
    expect(run([ev("prompt", 1), ev("session_end", 2)]).state).toBe("ended");
  });
});

describe("reducer: idempotent, sai thứ tự, thiếu trường", () => {
  it("sự kiện trùng (spool đọc lại) không đổi gì", () => {
    const a = run([ev("prompt", 1), ev("tool_start", 2, { toolName: "Read", toolUseId: "z" })]);
    const b = reduce(a, ev("tool_start", 2, { toolName: "Read", toolUseId: "z" }));
    expect(b).toBe(a);
    expect(b.stats.toolCalls).toBe(1);
  });
  it("sự kiện cũ hơn lastEventAt không đổi trạng thái nhưng vẫn vào timeline đúng chỗ", () => {
    const a = run([ev("prompt", 10), ev("turn_stop", 20)]);
    const b = reduce(a, ev("tool_start", 15, { toolName: "Edit", toolUseId: "old" }));
    expect(b.state).toBe("done");
    expect(b.timeline.map((t) => t.ts)).toEqual([10, 15, 20]);
  });
  it("thiếu trường (không cwd, không tên tool) không làm sập", () => {
    const s = reduce(undefined, { sessionId: "x", type: "tool_start", ts: 1, source: "unknown" });
    expect(s.projectName).toBe("(không rõ)");
    expect(s.state).toBe("running");
  });
  it("cwd đến muộn thì bổ sung tên project", () => {
    let s = reduce(undefined, { sessionId: "x", type: "prompt", ts: 1, source: "unknown" });
    s = reduce(s, ev("tool_start", 2, { sessionId: "x", cwd: "/home/u/proj", toolName: "Read" }));
    expect(s.projectName).toBe("proj");
  });
  it("timeline giới hạn 200 mục", () => {
    let s: Session | undefined;
    for (let i = 1; i <= 300; i++) s = reduce(s, ev("tool_start", i, { toolName: "Read", toolUseId: `t${i}` }));
    expect(s!.timeline.length).toBe(200);
  });
});

describe("tick: stale / ended", () => {
  const base = run([ev("prompt", 1_000)]);
  it("running im lặng quá ngưỡng -> stale", () => {
    expect(tick(base, { now: 1_000 + 121_000, staleMs: 120_000 }).state).toBe("stale");
  });
  it("transcript mới ghi thì chưa stale", () => {
    expect(tick(base, { now: 1_000 + 121_000, staleMs: 120_000, transcriptMtime: 1_000 + 100_000 }).state).toBe("running");
  });
  it("stale tự về running khi có dấu hiệu mới", () => {
    const st = tick(base, { now: 200_000, staleMs: 120_000 });
    expect(tick(st, { now: 201_000, staleMs: 120_000, transcriptMtime: 200_500 }).state).toBe("running");
  });
  it("PID đã chết -> ended", () => {
    expect(tick(base, { now: 5_000, staleMs: 120_000, pidAlive: false }).state).toBe("ended");
  });
  it("done/idle không bị stale", () => {
    const d = run([ev("prompt", 1), ev("turn_stop", 2)]);
    expect(tick(d, { now: 10_000_000, staleMs: 120_000 }).state).toBe("done");
  });
  it("tool còn mở: PID sống không stale, không rõ PID thì ngưỡng x10", () => {
    const o = run([ev("prompt", 1_000), ev("tool_start", 1_000, { toolName: "Bash", toolUseId: "b" })]);
    expect(tick(o, { now: 1_000 + 3_600_000, staleMs: 120_000, pidAlive: true }).state).toBe("running");
    expect(tick(o, { now: 1_000 + 121_000, staleMs: 120_000 }).state).toBe("running");
    expect(tick(o, { now: 1_000 + 1_201_000, staleMs: 120_000 }).state).toBe("stale");
    expect(tick(o, { now: 5_000, staleMs: 120_000, pidAlive: false }).state).toBe("ended");
  });
});

describe("tick: ngưỡng lệnh dài (M6-queue)", () => {
  const o = run([ev("prompt", 1_000), ev("tool_start", 1_000, { toolName: "Bash", toolUseId: "b" })]);
  it("không rõ PID: ngưỡng x10 nhưng có trần 4 giờ", () => {
    expect(tick(o, { now: 1_000 + 3_600_000 * 4 - 1, staleMs: 3_600_000 }).state).toBe("running");
    expect(tick(o, { now: 1_000 + 3_600_000 * 4 + 1, staleMs: 3_600_000 }).state).toBe("stale");
  });
  it("PostToolUse không kèm tool_use_id vẫn đóng mục mở cùng tên tool", () => {
    const s = run([ev("prompt", 1), ev("tool_start", 2, { toolName: "Bash" }), ev("tool_end", 3, { toolName: "Bash", ok: true })]);
    expect(s.timeline.filter((t) => t.kind === "tool")).toHaveLength(1);
    expect(s.timeline.some((t) => t.open)).toBe(false);
  });
  it("timeline đầy: cắt mục ĐÃ ĐÓNG trước, giữ mục đang mở", () => {
    let s: Session | undefined = reduce(undefined, ev("tool_start", 1, { toolName: "Bash", toolUseId: "long" }));
    for (let i = 2; i <= 260; i++) { s = reduce(s, ev("tool_start", i, { toolName: "Read", toolUseId: `t${i}` })); s = reduce(s, ev("tool_end", i, { toolName: "Read", toolUseId: `t${i}`, ok: true })); }
    expect(s!.timeline.length).toBe(200);
    expect(s!.timeline.find((t) => t.toolUseId === "long")!.open).toBe(true);
  });
});

describe("E2E-06: trả lời thẻ quyền thì phiên hết chờ ngay", () => {
  it("đang chờ vì quyền (tool còn mở, chưa có PostToolUse) -> running, xóa thông tin chờ", () => {
    const s = run([ev("prompt", 1), ev("tool_start", 2, { toolName: "Bash", toolUseId: "a" }), ev("notification", 3, { notificationType: "permission_prompt", message: "cần quyền" })]);
    expect(s.state).toBe("waiting");
    const r = resolvePermissionWait(s);
    expect(r.state).toBe("running");
    expect(r.waitingReason).toBeUndefined();
    expect(r.waitingSince).toBeUndefined();
    expect(r.waitingMessage).toBeUndefined();
  });
  it("không đổi gì khi không chờ, hoặc chờ vì lý do khác (hỏi người dùng)", () => {
    const run1 = run([ev("prompt", 1)]);
    expect(resolvePermissionWait(run1)).toBe(run1);
    const ask = run([ev("prompt", 1), ev("notification", 2, { notificationType: "elicitation_dialog", message: "chọn" })]);
    expect(resolvePermissionWait(ask)).toBe(ask);
  });
});

describe("công cụ chỉ để chờ bạn", () => {
  const ev = (type: "prompt" | "tool_start" | "tool_end" | "turn_stop", ts: number, over: Record<string, unknown> = {}) => ({ sessionId: "w", source: "vscode" as const, type, ts, ...over });
  it("AskUserQuestion / ExitPlanMode của agent chính: cần bạn ngay, trả lời xong thì chạy tiếp", () => {
    for (const [toolName, reason] of [["AskUserQuestion", "question"], ["ExitPlanMode", "plan"]] as const) {
      let s = reduce(undefined, ev("prompt", 1));
      s = reduce(s, ev("tool_start", 2, { toolName, toolUseId: "t" }));
      expect([s.state, s.waitingReason, s.waitingSince]).toEqual(["waiting", reason, 2]);
      s = reduce(s, ev("tool_end", 3, { toolName, toolUseId: "t" }));
      expect([s.state, s.waitingReason]).toEqual(["running", undefined]);
    }
  });
  it("Stop cũng xóa chờ; PostToolUse tới trước PreToolUse thì không dựng lại chờ", () => {
    let s = reduce(reduce(undefined, ev("prompt", 1)), ev("tool_start", 2, { toolName: "ExitPlanMode", toolUseId: "t" }));
    expect(reduce(s, ev("turn_stop", 3)).state).toBe("done");
    s = reduce(reduce(undefined, ev("prompt", 1)), ev("tool_end", 3, { toolName: "AskUserQuestion", toolUseId: "u" }));
    expect(reduce(s, ev("tool_start", 4, { toolName: "AskUserQuestion", toolUseId: "u" })).state).toBe("running");
  });
});

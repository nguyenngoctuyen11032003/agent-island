// Rà sâu 2026-12-23: trạng thái phiên không được sai/kẹt khi sự kiện hook mất, đến muộn hoặc đến từ agent phụ. Mỗi ca = đầu vào thật → trạng thái đúng.
import { describe, expect, it } from "vitest";
import { normalizeHook } from "../../src/adapters/hooks";
import { buildBoard } from "../../src/core/agent-board";
import { buildRoster } from "../../src/core/agent-roster";
import { reduce, tick } from "../../src/core/reducer";
import type { Session, SessionView } from "../../src/core/types";
import { ev, run } from "../roster/replay";

const T0 = 1_700_000_000_000;
const STALE = 120_000;
const view = (s: Session): SessionView => ({ ...s, displayName: s.projectName });
const board = (s: Session, now: number) => buildBoard([view(s)], buildRoster([view(s)], [], now), now).items[0]!;

describe("agent phụ chạy nền sau khi agent chính đã dừng (A4)", () => {
  const asked = () => run([
    ev("prompt", T0), ev("subagent_start", T0 + 10, { agentId: "a" }),
    ev("turn_stop", T0 + 5000, { followUp: { kind: "question", excerpt: "Bạn có muốn tôi commit không?" }, backgroundTasks: [{ id: "a", type: "subagent", status: "running" }] }),
  ]);
  it("công cụ của agent phụ KHÔNG lật phiên đang hỏi bạn về 'đang chạy'", () => {
    let s = asked();
    expect(board(s, T0 + 5100)).toMatchObject({ status: "needs", need: "reply" });
    s = reduce(s, ev("tool_start", T0 + 6000, { agentId: "a", toolName: "Bash", toolUseId: "t1", toolSummary: "npm test" }));
    expect(s.state).toBe("done");
    expect(s.doneAt).toBe(T0 + 5000);
    expect(board(s, T0 + 6100)).toMatchObject({ status: "needs", need: "reply", detail: "Bạn có muốn tôi commit không?" });
    s = reduce(s, ev("tool_end", T0 + 7000, { agentId: "a", toolName: "Bash", toolUseId: "t1", ok: true }));
    s = reduce(s, ev("subagent_stop", T0 + 7100, { agentId: "a" }));
    expect(s.state).toBe("done"); // không kẹt "đang chạy" khi agent phụ cuối cùng đã xong mà không có Stop nào nữa
  });
  it("lượt lỗi cũng vậy; agent chính làm tiếp thì mới hết", () => {
    let s = run([ev("prompt", T0), ev("subagent_start", T0 + 10, { agentId: "a" }), ev("turn_stop", T0 + 5000, { ok: false, message: "Lỗi: overloaded" })]);
    s = reduce(s, ev("tool_start", T0 + 6000, { agentId: "a", toolName: "Read", toolUseId: "t1" }));
    expect(board(s, T0 + 6100)).toMatchObject({ status: "needs", need: "error" });
    s = reduce(s, ev("tool_start", T0 + 7000, { toolName: "Read", toolUseId: "m1" }));
    expect(s.state).toBe("running");
    expect(s.doneAt).toBeUndefined();
  });
  it("agent phụ xin quyền sau khi agent chính xong rồi được duyệt: phiên trở lại 'xong', không thành 'đang chạy' mãi", () => {
    let s = run([ev("prompt", T0), ev("subagent_start", T0 + 10, { agentId: "a" }), ev("turn_stop", T0 + 5000),
      ev("notification", T0 + 6000, { agentId: "a", notificationType: "permission_prompt", message: "Xin quyền: Bash" })]);
    expect(s.state).toBe("waiting");
    s = reduce(s, ev("tool_start", T0 + 9000, { agentId: "a", toolName: "Read", toolUseId: "t2" }));
    expect(s.state).toBe("done");
    s = reduce(s, ev("subagent_stop", T0 + 9500, { agentId: "a" }));
    expect(s.state).toBe("done");
  });
  it("ngắt (Esc) rồi agent phụ nền chạy tiếp: agent chính vẫn rảnh", () => {
    let s = run([ev("prompt", T0), ev("subagent_start", T0 + 10, { agentId: "a" }), ev("interrupt", T0 + 5000)]);
    s = reduce(s, ev("tool_start", T0 + 6000, { agentId: "a", toolName: "Read", toolUseId: "t1" }));
    s = reduce(s, ev("tool_end", T0 + 6100, { agentId: "a", toolName: "Read", toolUseId: "t1", ok: true }));
    expect(s.state).toBe("idle");
    expect(s.subagents[0]!.endedAt).toBeUndefined();
    s = reduce(s, ev("subagent_stop", T0 + 7000, { agentId: "a" }));
    expect(s.state).toBe("idle");
  });
  it("chỉ thấy phiên lần đầu qua công cụ của agent phụ: vẫn là đang chạy", () => {
    expect(run([ev("tool_start", T0, { agentId: "a", toolName: "Read", toolUseId: "t1" })]).state).toBe("running");
  });
});

describe("agent phụ được gọi lại bằng cùng agent_id", () => {
  const stopped = () => run([ev("prompt", T0), ev("subagent_start", T0 + 10, { agentId: "a", agentType: "Explore" }), ev("tool_start", T0 + 20, { agentId: "a", toolName: "Bash", toolUseId: "x" }),
    ev("tool_end", T0 + 30, { agentId: "a", toolName: "Bash", toolUseId: "x", ok: false }), ev("subagent_stop", T0 + 1000, { agentId: "a" })]);
  it("SubagentStart mới sau khi đã xong: lại đang chạy, không mang kết quả cũ", () => {
    let s = reduce(stopped(), ev("subagent_start", T0 + 60_000, { agentId: "a" }));
    const a = s.subagents[0]!;
    expect(s.subagents).toHaveLength(1);
    expect(a.endedAt).toBeUndefined();
    expect(a.endReason).toBeUndefined();
    expect(a.lastToolFailed).toBeUndefined();
    expect(a.startedAt).toBe(T0 + 60_000);
    s = reduce(s, ev("subagent_stop", T0 + 70_000, { agentId: "a" }));
    expect(s.subagents[0]!.endedAt).toBe(T0 + 70_000);
  });
  it("SubagentStart cũ tới muộn (trước lúc xong) không mở lại", () => {
    expect(reduce(stopped(), ev("subagent_start", T0 + 500, { agentId: "a" })).subagents[0]!.endedAt).toBe(T0 + 1000);
  });
  it("bị đóng do SUY ĐOÁN (đối chiếu/hết hạn) mà vẫn chạy công cụ: mở lại", () => {
    let s = run([ev("prompt", T0), ev("subagent_start", T0 + 10, { agentId: "a" }), ev("turn_stop", T0 + 20_000, { backgroundTasks: [] })]);
    expect(s.subagents[0]!.endReason).toBe("reconciled");
    s = reduce(s, ev("tool_start", T0 + 21_000, { agentId: "a", toolName: "Bash", toolUseId: "z" }));
    expect(s.subagents[0]!.endedAt).toBeUndefined();
    expect(s.subagents[0]!.openTools).toBe(1);
  });
});

describe("phiên bị kết thúc do suy đoán (quét PID / Codex im lặng) mà còn sống", () => {
  const probed = () => tick(run([ev("session_start", T0, { pid: 1 }), ev("prompt", T0 + 1000, { pid: 1 }), ev("tool_start", T0 + 2000, { toolName: "Bash", toolUseId: "b", pid: 1 })]), { now: T0 + 20_000, staleMs: STALE, pidAlive: false });
  it("Stop tới sau đó: phiên sống lại và báo 'xong' (kèm câu hỏi), không bị nuốt", () => {
    expect(probed().state).toBe("ended");
    const s = reduce(probed(), ev("turn_stop", T0 + 30_000, { pid: 1, followUp: { kind: "question", excerpt: "Tiếp không?" } }));
    expect(s.state).toBe("done");
    expect(s.endedAt).toBeUndefined();
    expect(s.followUp?.excerpt).toBe("Tiếp không?");
  });
  it("xin quyền tới sau đó: phiên cần bạn", () => {
    expect(reduce(probed(), ev("notification", T0 + 30_000, { pid: 1, notificationType: "permission_prompt", message: "Xin quyền: Bash" })).state).toBe("waiting");
  });
  it("PostToolUse tới sau đó: đang chạy", () => {
    expect(reduce(probed(), ev("tool_end", T0 + 30_000, { pid: 1, toolName: "Bash", toolUseId: "b", ok: true })).state).toBe("running");
  });
  it("sự kiện có mốc TRƯỚC lúc kết thúc không làm sống lại; SessionEnd thật thì sau đó không gì làm sống lại trừ khởi động/prompt/công cụ mới", () => {
    expect(reduce(probed(), ev("turn_stop", T0 + 19_000, { pid: 1 })).state).toBe("ended");
    const real = run([ev("prompt", T0), ev("session_end", T0 + 5000)]);
    expect(reduce(real, ev("tool_end", T0 + 5100, { toolName: "Bash", toolUseId: "b" })).state).toBe("ended");
    expect(reduce(real, ev("turn_stop", T0 + 5100)).state).toBe("ended");
    expect(reduce(real, ev("notification", T0 + 5100, { notificationType: "permission_prompt" })).state).toBe("ended");
  });
  it("cùng PID đã bị coi là chết mà vẫn gửi sự kiện: PID đó không phải tiến trình agent, thôi dùng nó để kết thúc phiên", () => {
    const s = reduce(probed(), ev("tool_end", T0 + 30_000, { pid: 1, toolName: "Bash", toolUseId: "b", ok: true }));
    expect(s.pidSuspect).toBe(true);
    // PID không tin được thì SessionEnd (mang PID khác vì mỗi hook một shell) vẫn phải kết thúc phiên.
    expect(reduce(s, ev("session_end", T0 + 40_000, { pid: 77 })).state).toBe("ended");
  });
  it("tiến trình mới thật (SessionStart, PID khác) thì vẫn tin PID mới", () => {
    const s = reduce(probed(), ev("session_start", T0 + 30_000, { pid: 2 }));
    expect(s).toMatchObject({ state: "idle", pid: 2 });
    expect(s.pidSuspect).toBeUndefined();
  });
});

describe("SessionEnd cũ tới muộn (đọc lại từ spool)", () => {
  it("phiên đã được mở lại sau mốc đó (cùng PID): không kết thúc oan", () => {
    const s = run([ev("session_start", T0, { pid: 5 }), ev("prompt", T0 + 1000, { pid: 5 }), ev("session_start", T0 + 60_000, { pid: 5 }), ev("prompt", T0 + 61_000, { pid: 5 })]);
    const n = reduce(s, ev("session_end", T0 + 30_000, { pid: 5 }));
    expect(n.state).toBe("running");
    expect(n.endedAt).toBeUndefined();
  });
  it("SessionEnd đúng lúc nhưng một sự kiện phụ mốc mới hơn đã tới trước: vẫn kết thúc", () => {
    const s = run([ev("prompt", T0), ev("turn_stop", T0 + 5000), ev("notification", T0 + 9000, { notificationType: "idle_prompt" })]);
    expect(reduce(s, ev("session_end", T0 + 8900)).state).toBe("ended");
  });
});

describe("Esc / từ chối ở terminal: Claude Code không bắn Stop (A11)", () => {
  const idle = (ts: number, x = {}) => ev("notification", ts, { notificationType: "idle_prompt", message: "Claude is waiting for your input", ...x });
  it("idle_prompt (chỉ có khi Claude đứng ở dấu nhắc) đưa phiên kẹt 'đang chạy' về rảnh và đóng lệnh còn mở", () => {
    let s = run([ev("prompt", T0), ev("tool_start", T0 + 1000, { toolName: "Bash", toolUseId: "b" })]);
    s = reduce(s, idle(T0 + 70_000));
    expect(s.state).toBe("idle");
    expect(s.currentAction).toBeUndefined();
    expect(s.timeline.some((t) => t.open)).toBe(false);
  });
  it("từ chối quyền ở terminal rồi thôi: hết 'Cần bạn'", () => {
    let s = run([ev("prompt", T0), ev("tool_start", T0 + 1000, { toolName: "Bash", toolUseId: "b" }), ev("notification", T0 + 2000, { notificationType: "permission_prompt", message: "Claude needs your permission to use Bash" })]);
    expect(s.state).toBe("waiting");
    s = reduce(s, idle(T0 + 90_000));
    expect(s.state).toBe("idle");
    expect(s.waitingMessage).toBeUndefined();
  });
  it("phiên 'im lặng' (stale) cũng được đưa về rảnh", () => {
    const s = tick(run([ev("prompt", T0)]), { now: T0 + STALE + 1, staleMs: STALE, pidAlive: true });
    expect(s.state).toBe("stale");
    expect(reduce(s, idle(T0 + STALE + 5000)).state).toBe("idle");
  });
  it("KHÔNG động tới lượt vừa bắt đầu (thông báo chậm chen sau prompt mới), phiên đã xong, hay agent phụ đang chờ quyền", () => {
    expect(reduce(run([ev("prompt", T0), ev("turn_stop", T0 + 10), ev("prompt", T0 + 60_000)]), idle(T0 + 60_040)).state).toBe("running");
    expect(reduce(run([ev("prompt", T0), ev("prompt", T0 + 60_000)]), idle(T0 + 59_990)).state).toBe("running");
    const done = run([ev("prompt", T0), ev("turn_stop", T0 + 10, { followUp: { kind: "question", excerpt: "?" } })]);
    expect(reduce(done, idle(T0 + 60_000))).toMatchObject({ state: "done", followUp: { excerpt: "?" } });
    const sub = run([ev("prompt", T0), ev("subagent_start", T0 + 1, { agentId: "a" }), ev("notification", T0 + 5, { agentId: "a", notificationType: "permission_prompt", message: "Xin quyền: Bash" })]);
    expect(reduce(sub, idle(T0 + 90_000)).state).toBe("waiting");
  });
  it("PostToolUseFailure với is_interrupt=true (công cụ bị Esc cắt ngang) = ngắt lượt; lỗi thường thì vẫn đang chạy", () => {
    const fail = (is_interrupt: unknown, agent_id?: string) => normalizeHook({ v: 1, ts: T0 + 5000, payload: { hook_event_name: "PostToolUseFailure", session_id: "s1", tool_name: "Bash", tool_use_id: "b", tool_input: { command: "npm test" }, error: "x", is_interrupt, ...(agent_id ? { agent_id } : {}) } })!;
    const s = run([ev("prompt", T0), ev("tool_start", T0 + 1000, { toolName: "Bash", toolUseId: "b" })]);
    expect(reduce(s, fail(true)).state).toBe("idle");
    expect(reduce(s, fail(false)).state).toBe("running");
    expect(reduce(s, fail(true, "sub")).state).toBe("running"); // chỉ agent phụ bị cắt
  });
});

describe("thông báo xin quyền của Claude Code không kèm agent_id", () => {
  const msg = "Claude needs your permission to use Bash";
  it("người đang mở đúng công cụ đó là agent phụ: xong công cụ ấy là hết chờ, dù lệnh Agent của agent chính còn mở", () => {
    let s = run([ev("prompt", T0), ev("tool_start", T0 + 10, { toolName: "Agent", toolUseId: "ag" }), ev("subagent_start", T0 + 20, { agentId: "a" }),
      ev("tool_start", T0 + 30, { agentId: "a", toolName: "Bash", toolUseId: "b" }), ev("notification", T0 + 6000, { notificationType: "permission_prompt", message: msg })]);
    expect(s).toMatchObject({ state: "waiting", waitingAgentId: "a" });
    s = reduce(s, ev("tool_end", T0 + 9000, { agentId: "a", toolName: "Bash", toolUseId: "b", ok: true }));
    expect(s.state).toBe("running");
    expect(s.waitingMessage).toBeUndefined();
  });
  it("agent chính vừa xin quyền Bash vừa có lệnh Agent chạy song song: Bash xong là hết chờ", () => {
    let s = run([ev("prompt", T0), ev("tool_start", T0 + 10, { toolName: "Agent", toolUseId: "ag" }), ev("tool_start", T0 + 12, { toolName: "Bash", toolUseId: "b" }),
      ev("notification", T0 + 6000, { notificationType: "permission_prompt", message: msg })]);
    expect(s.waitingAgentId).toBeUndefined();
    s = reduce(s, ev("tool_end", T0 + 9000, { toolName: "Bash", toolUseId: "b", ok: true }));
    expect(s.state).toBe("running");
  });
  it("hai agent phụ cùng mở Bash: không đoán bừa, chờ tới khi cả hai xong", () => {
    let s = run([ev("prompt", T0), ev("tool_start", T0 + 30, { agentId: "a", toolName: "Bash", toolUseId: "ba" }), ev("tool_start", T0 + 31, { agentId: "b", toolName: "Bash", toolUseId: "bb" }),
      ev("notification", T0 + 6000, { notificationType: "permission_prompt", message: msg })]);
    expect(s.waitingAgentId).toBeUndefined();
    s = reduce(s, ev("tool_end", T0 + 9000, { agentId: "a", toolName: "Bash", toolUseId: "ba", ok: true }));
    expect(s.state).toBe("waiting");
    s = reduce(s, ev("tool_end", T0 + 9100, { agentId: "b", toolName: "Bash", toolUseId: "bb", ok: true }));
    expect(s.state).toBe("running");
  });
  it("thông báo thật tới sau thông báo của island (đã biết agent phụ): vẫn là CÙNG một lần chờ, không nhảy thẻ", () => {
    const s = run([ev("prompt", T0), ev("tool_start", T0 + 30, { agentId: "a", toolName: "Bash", toolUseId: "ba" }),
      ev("notification", T0 + 40, { agentId: "a", notificationType: "permission_prompt", message: "Xin quyền: Bash" }), ev("notification", T0 + 6000, { notificationType: "permission_prompt", message: msg })]);
    expect(s).toMatchObject({ state: "waiting", waitingAgentId: "a", waitingSince: T0 + 40 });
  });
});

describe("nhãn việc đang làm và mốc bắt đầu", () => {
  it("công cụ xong mà công cụ khác còn mở: nhãn là công cụ CÒN chạy", () => {
    let s = run([ev("prompt", T0), ev("tool_start", T0 + 1, { toolName: "Bash", toolSummary: "npm run build", toolUseId: "b" }), ev("tool_start", T0 + 2, { toolName: "Read", toolSummary: "src/a.ts", toolUseId: "r" })]);
    expect(s.currentAction).toBe("Read: src/a.ts");
    s = reduce(s, ev("tool_end", T0 + 50, { toolName: "Read", toolUseId: "r", ok: true }));
    expect(s.currentAction).toBe("Bash: npm run build");
  });
  it("tác vụ nền báo kết quả (<task-notification>) không ghi đè tên việc bạn giao", () => {
    const s = run([ev("prompt", T0, { message: "Sửa lỗi đăng nhập" }), ev("turn_stop", T0 + 10), ev("prompt", T0 + 5000, { message: "Tác vụ nền báo kết quả", synthetic: true })]);
    expect(s.state).toBe("running");
    expect(s.taskTitle).toBe("Sửa lỗi đăng nhập");
    expect(s.timeline.some((t) => t.label === "Tác vụ nền báo kết quả")).toBe(true);
  });
  it("sự kiện sớm hơn tới sau: mốc mở phiên là mốc sớm nhất", () => {
    expect(run([ev("prompt", T0 + 80), ev("session_start", T0)]).startedAt).toBe(T0);
  });
});

describe("Pre/PostToolUse đảo thứ tự hoặc tới muộn (hook chậm nằm trong spool, hook chạy nền)", () => {
  const open = (s: Session) => s.timeline.filter((t) => t.open).length;
  const pre = (ts: number, x = {}) => ev("tool_start", ts, { toolName: "Read", toolUseId: "r", toolSummary: "a.ts", ...x });
  const post = (ts: number, x = {}) => ev("tool_end", ts, { toolName: "Read", toolUseId: "r", ok: true, ...x });
  it("PostToolUse tới trước PreToolUse: công cụ đã xong không hiện 'đang chạy' mãi, đếm đúng một lần", () => {
    for (const [a, b] of [[100, 105], [105, 100]] as const) {
      const s = run([ev("prompt", T0), post(T0 + b), pre(T0 + a)]);
      expect(open(s)).toBe(0); expect(s.stats.toolCalls).toBe(1); expect(s.timeline.filter((t) => t.kind === "tool")).toHaveLength(1);
    }
  });
  it("như vậy trong agent phụ: số công cụ đang mở của nó về 0", () => {
    const s = run([ev("prompt", T0), ev("subagent_start", T0 + 1, { agentId: "a" }), post(T0 + 105, { agentId: "a" }), pre(T0 + 100, { agentId: "a" })]);
    expect(s.subagents[0]!.openTools ?? 0).toBe(0); expect(s.subagents[0]!.currentAction).toBeUndefined();
  });
  it("PreToolUse của agent phụ tới sau SubagentStop: không mở mục nào", () => {
    const s = run([ev("prompt", T0), ev("subagent_start", T0 + 1, { agentId: "a" }), ev("subagent_stop", T0 + 900, { agentId: "a" }), pre(T0 + 800, { agentId: "a" })]);
    expect(open(s)).toBe(0); expect(s.subagents[0]!.endedAt).toBe(T0 + 900);
  });
  it("PreToolUse của lượt đã xong tới sau Stop: không mở mục nào; lượt sau vẫn hết 'cần bạn' đúng lúc", () => {
    let s = run([ev("prompt", T0), ev("turn_stop", T0 + 5000), pre(T0 + 4000)]);
    expect(s.state).toBe("done"); expect(open(s)).toBe(0);
    s = [ev("prompt", T0 + 9000), pre(T0 + 9100, { toolUseId: "n" }), ev("notification", T0 + 9200, { notificationType: "permission_prompt", message: "x" }), post(T0 + 9900, { toolUseId: "n" })].reduce(reduce, s);
    expect(s.state).toBe("running");
  });
  it("PostToolUse tới sau khi lượt bị ngắt: phiên không quay lại 'đang chạy'", () => {
    const s = run([ev("prompt", T0), pre(T0 + 100), ev("interrupt", T0 + 200), post(T0 + 230)]);
    expect(s.state).toBe("idle");
  });
});

describe("máy ngủ khi agent phụ đang chạy", () => {
  it("ngủ 5 tiếng: dậy không coi agent phụ là im lặng quá lâu", () => {
    const s = run([ev("prompt", T0), ev("subagent_start", T0 + 1000, { agentId: "a" })]), wake = T0 + 5 * 3_600_000;
    const n = tick(s, { now: wake + 1000, staleMs: STALE, pidAlive: true, awakeSince: wake });
    expect(n.subagents[0]!.endedAt).toBeUndefined();
    expect(tick(s, { now: wake + 5 * 3_600_000, staleMs: STALE, pidAlive: true, awakeSince: wake }).subagents[0]!.endReason).toBe("expired");
  });
});

describe("agent phụ nền xin quyền ở terminal (island không giữ thẻ) khi agent chính xong lượt", () => {
  const asking = () => run([ev("prompt", T0), ev("subagent_start", T0 + 10, { agentId: "a" }), ev("tool_start", T0 + 500, { agentId: "a", toolName: "Bash", toolUseId: "t" }), ev("notification", T0 + 900, { agentId: "a", notificationType: "permission_prompt", message: "Xin quyền: Bash" })]);
  const tasks = [{ id: "a", type: "subagent", status: "running" }];
  it("vẫn 'cần bạn' sau Stop và sau tin tác vụ nền khác; trả lời xong thì về 'xong'", () => {
    let s = reduce(asking(), ev("turn_stop", T0 + 5000, { backgroundTasks: tasks }));
    expect(board(s, T0 + 5100)).toMatchObject({ status: "needs", need: "permission" });
    s = reduce(s, ev("tool_end", T0 + 9000, { agentId: "a", toolName: "Bash", toolUseId: "t", ok: true }));
    expect(s.state).toBe("done"); expect(s.doneAt).toBe(T0 + 5000);
    expect(reduce(asking(), ev("prompt", T0 + 5000, { synthetic: true })).state).toBe("waiting");
    expect(reduce(asking(), ev("prompt", T0 + 5000)).state).toBe("running");
  });
  it("Stop cho biết agent phụ đó không còn chạy: không kẹt 'cần bạn'", () => {
    expect(reduce(asking(), ev("turn_stop", T0 + 5000, { backgroundTasks: [] })).state).toBe("done");
  });
});

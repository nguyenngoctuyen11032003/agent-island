// Nhiều phiên chạy cùng lúc (7 phiên), mỗi phiên một kiểu sự cố hook: Esc giữa lượt, mất SessionEnd, sự kiện đảo thứ tự / lặp đôi,
// lệnh im lặng rất lâu, resume. Reducer + quét PID (tick) + bảng Agent phải nói đúng từng phiên, không phiên nào lây sang phiên khác.
import { describe, expect, it } from "vitest";
import { buildBoard, type BoardSessionInput } from "../../src/core/agent-board";
import { buildRoster } from "../../src/core/agent-roster";
import { reduce, tick } from "../../src/core/reducer";
import type { AgentEvent, Session } from "../../src/core/types";

const T0 = 1_700_000_000_000;
const MIN = 60_000;

class Fleet {
  s = new Map<string, Session>();
  send(id: string, type: AgentEvent["type"], at: number, x: Partial<AgentEvent> = {}) {
    this.s.set(id, reduce(this.s.get(id), { sessionId: id, type, ts: T0 + at, source: "cli", cwd: `C:\\work\\${id}`, ...x }));
    return this.s.get(id)!;
  }
  /** Lượt quét của app: `alive` = PID nào còn sống. */
  sweep(at: number, alive: number[]) {
    for (const [id, x] of this.s) this.s.set(id, tick(x, { now: T0 + at, staleMs: 2 * MIN, ...(x.pid ? { pidAlive: alive.includes(x.pid) } : {}) }));
  }
  board(at: number) {
    const list = [...this.s.values()].map(({ seen: _seen, ...x }) => ({ ...x, displayName: x.projectName })) as BoardSessionInput[];
    return buildBoard(list, buildRoster(list as never, [], T0 + at), T0 + at);
  }
  status(at: number) { return Object.fromEntries(this.board(at).items.map((i) => [i.sessionId, i.status])); }
}

const bash = (id: string, summary = "npm test") => ({ toolName: "Bash", toolUseId: id, toolSummary: summary });

describe("7 phiên cùng lúc với sự kiện lỗi", () => {
  it("mỗi phiên đúng trạng thái của nó sau ngắt, mất SessionEnd, đảo thứ tự, lặp đôi, lệnh dài và resume", () => {
    const f = new Fleet();
    const ids = ["esc", "killed", "reorder", "dup", "long", "resume", "fine"];
    ids.forEach((id, i) => {
      f.send(id, "session_start", i, { pid: 100 + i, message: "startup" });
      f.send(id, "prompt", 1000 + i, { pid: 100 + i, message: `việc ${id}` });
    });
    // Esc giữa lúc công cụ chạy: chỉ có PostToolUseFailure is_interrupt, không có Stop.
    f.send("esc", "tool_start", 2000, bash("e1"));
    f.send("esc", "tool_end", 2500, { ...bash("e1"), ok: false, interrupted: true });
    // Đóng cửa sổ: không có SessionEnd, PID biến mất.
    f.send("killed", "tool_start", 2000, bash("k1"));
    // Stop của agent chính tới SAU một sự kiện agent phụ nền có mốc mới hơn (hai tiến trình hook khởi động chen nhau).
    f.send("reorder", "subagent_start", 2000, { agentId: "bg", agentType: "Explore" });
    f.send("reorder", "tool_start", 3050, { agentId: "bg", toolName: "Read", toolUseId: "r1" });
    f.send("reorder", "turn_stop", 3000);
    // Lặp đôi (hook cài hai nơi): mốc lệch vài ms.
    for (const d of [0, 7]) f.send("dup", "tool_start", 2000 + d, bash("d1"));
    for (const d of [0, 7]) f.send("dup", "tool_end", 2100 + d, bash("d1"));
    for (const d of [0, 7]) f.send("dup", "turn_stop", 2200 + d);
    // Lệnh build im lặng 40 phút.
    f.send("long", "tool_start", 2000, bash("l1", "npm run build"));
    // Terminal bị tắt giữa lượt rồi `claude --resume` ngay (trước lượt quét PID): tiến trình mới đứng ở dấu nhắc.
    f.send("resume", "tool_start", 2000, bash("z1"));
    f.send("resume", "session_start", 9000, { pid: 999, message: "resume" });
    f.send("fine", "turn_stop", 4000);

    f.sweep(40 * MIN, [100, 102, 103, 104, 999, 106]);
    const at = 40 * MIN;
    expect(f.status(at)).toEqual({ esc: "idle", reorder: "running", dup: "done", long: "running", resume: "idle", fine: "done" });
    expect(f.s.get("killed")!.state).toBe("ended");
    expect(f.s.get("reorder")!.state).toBe("done"); // agent chính xong; bảng còn "đang chạy" vì agent phụ nền
    expect(f.s.get("dup")!.stats.toolCalls).toBe(1);
    expect(f.s.get("long")!.state).toBe("running");
    expect(f.s.get("resume")!.timeline.some((t) => t.open)).toBe(false);
    // Agent phụ nền xong: phiên đảo thứ tự hiện "xong", không kẹt "đang chạy".
    f.send("reorder", "subagent_stop", at + 100, { agentId: "bg" });
    expect(f.status(at + 200).reorder).toBe("done");
    expect(f.board(at + 200).counts).toMatchObject({ needs: 0, running: 1, done: 3, idle: 2 });
  });
});

describe("resume", () => {
  it("resume khi phiên còn ghi 'cần bạn' từ tiến trình cũ: về rảnh, agent phụ cũ không còn chạy", () => {
    const f = new Fleet();
    f.send("a", "prompt", 0, { pid: 1 });
    f.send("a", "subagent_start", 10, { agentId: "x" });
    f.send("a", "notification", 20, { notificationType: "permission_prompt", message: "cần quyền" });
    const s = f.send("a", "session_start", 5000, { pid: 2, message: "resume" });
    expect(s.state).toBe("idle");
    expect(s.waitingSince).toBeUndefined();
    expect(s.subagents.every((x) => x.endedAt !== undefined)).toBe(true);
    expect(f.status(6000)).toEqual({ a: "idle" });
  });
  it("kết quả chưa xem vẫn còn sau khi resume", () => {
    const f = new Fleet();
    f.send("a", "prompt", 0, { pid: 1 });
    f.send("a", "turn_stop", 100, { followUp: { kind: "question", excerpt: "Commit nhé?" } });
    const s = f.send("a", "session_start", 5000, { pid: 2, message: "resume" });
    expect(s.state).toBe("done");
    expect(f.status(6000)).toEqual({ a: "needs" });
  });
  it("SessionStart do compact giữa lượt không đổi trạng thái; SessionStart cũ tới muộn cũng không", () => {
    const f = new Fleet();
    f.send("a", "prompt", 1000, { pid: 1 });
    f.send("a", "tool_start", 1100, bash("t"));
    expect(f.send("a", "session_start", 2000, { pid: 1, message: "compact" }).state).toBe("running");
    expect(f.send("a", "session_start", 500, { pid: 1, message: "startup" }).state).toBe("running");
  });
});

describe("đảo thứ tự và lặp đôi", () => {
  it("Stop cũ tới sau lượt MỚI (đọc lại từ spool) không kết thúc lượt mới", () => {
    const f = new Fleet();
    f.send("a", "prompt", 0);
    f.send("a", "prompt", 5000);
    expect(f.send("a", "turn_stop", 4000).state).toBe("running");
    f.send("b", "prompt", 0);
    f.send("b", "tool_start", 5000, bash("n"));
    expect(f.send("b", "turn_stop", 4000).state).toBe("running"); // công cụ chính chạy sau đó = lượt vẫn tiếp
  });
  it("Esc (interrupt) tới sau sự kiện agent phụ có mốc mới hơn vẫn đưa agent chính về rảnh", () => {
    const f = new Fleet();
    f.send("a", "prompt", 0);
    f.send("a", "tool_start", 3050, { agentId: "bg", toolName: "Read", toolUseId: "r" });
    expect(f.send("a", "interrupt", 3000).state).toBe("idle");
  });
  it("PostToolUse tới trước PreToolUse rồi PreToolUse lặp: đếm đúng một lần", () => {
    const f = new Fleet();
    f.send("a", "prompt", 0);
    f.send("a", "tool_end", 300, { toolName: "Edit", toolUseId: "e", toolSummary: "src/a.ts" });
    f.send("a", "tool_start", 200, { toolName: "Edit", toolUseId: "e", toolSummary: "src/a.ts" });
    const s = f.send("a", "tool_start", 210, { toolName: "Edit", toolUseId: "e", toolSummary: "src/a.ts" });
    expect(s.stats).toMatchObject({ toolCalls: 1, filesEdited: 1 });
    expect(s.timeline.filter((t) => t.kind === "tool")).toHaveLength(1);
  });
  it("PreToolUse lặp đôi trong agent phụ: nó vẫn chỉ có một công cụ, xong là hết mở", () => {
    const f = new Fleet();
    f.send("a", "prompt", 0);
    for (const at of [100, 108]) f.send("a", "tool_start", at, { agentId: "x", toolName: "Read", toolUseId: "r" });
    const s = f.send("a", "tool_end", 200, { agentId: "x", toolName: "Read", toolUseId: "r" });
    expect(s.subagents[0]).toMatchObject({ toolCalls: 1, openTools: 0 });
  });
});

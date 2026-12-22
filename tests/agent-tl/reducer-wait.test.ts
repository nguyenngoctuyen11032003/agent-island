import { describe, expect, it } from "vitest";
import { reduce } from "../../src/core/reducer";
import type { AgentEvent, Session } from "../../src/core/types";

const ev = (type: AgentEvent["type"], ts: number, extra: Partial<AgentEvent> = {}): AgentEvent => ({ sessionId: "s1", type, ts, source: "cli", cwd: "C:\\work\\demo", ...extra });
const run = (events: AgentEvent[]) => events.reduce<Session | undefined>((s, e) => reduce(s, e), undefined)!;

describe("reducer: 'chờ bạn' của agent chính không bị agent phụ xóa (audit A #1)", () => {
  const waitingMain = () => run([
    ev("prompt", 1),
    ev("tool_start", 2, { toolName: "Bash", toolUseId: "main-1" }),
    ev("notification", 3, { notificationType: "permission_prompt", message: "cần quyền chạy Bash" }),
  ]);

  it("công cụ của subagent bắt đầu KHÔNG xóa chờ của agent chính", () => {
    const s = reduce(waitingMain(), ev("tool_start", 4, { toolName: "Read", toolUseId: "sub-1", agentId: "A", agentType: "general-purpose" }));
    expect(s.state).toBe("waiting");
    expect(s.waitingReason).toBe("permission");
  });

  it("công cụ của subagent kết thúc cũng không xóa chờ khi công cụ chính còn mở", () => {
    let s = reduce(waitingMain(), ev("tool_start", 4, { toolName: "Read", toolUseId: "sub-1", agentId: "A" }));
    s = reduce(s, ev("tool_end", 5, { toolName: "Read", toolUseId: "sub-1", agentId: "A", ok: true }));
    expect(s.state).toBe("waiting");
  });

  it("agent chính làm tiếp (đã được duyệt) thì hết chờ", () => {
    const s = reduce(waitingMain(), ev("tool_start", 4, { toolName: "Edit", toolUseId: "main-2" }));
    expect(s.state).toBe("running");
    expect(s.waitingReason).toBeUndefined();
  });

  it("subagent đang chờ + công cụ của chính subagent đó bắt đầu thì hết chờ (đã được duyệt)", () => {
    let s = run([ev("prompt", 1), ev("tool_start", 2, { toolName: "Bash", toolUseId: "x", agentId: "A" }),
      ev("notification", 3, { notificationType: "permission_prompt", message: "q", agentId: "A" })]);
    expect(s.state).toBe("waiting");
    s = reduce(s, ev("tool_start", 4, { toolName: "Read", toolUseId: "y", agentId: "A" }));
    expect(s.state).toBe("running");
  });
});

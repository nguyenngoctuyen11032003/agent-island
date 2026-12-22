import { describe, expect, it } from "vitest";
import { tick } from "../../src/core/reducer";
import { SUBAGENT_EXPIRE_MS } from "../../src/core/roster-timing";
import { reduce } from "../../src/core/reducer";
import { ev, run } from "./replay";

const T0 = 1_700_000_000_000;

describe("rv9c: subagent đang chờ duyệt bị hết hạn", () => {
  it("phiên không kẹt 'waiting' không còn thông tin chờ: về running, xóa waitingAgentId/Message", () => {
    let s = run([ev("prompt", T0, { pid: 1 }), ev("subagent_start", T0 + 10, { agentId: "a1", agentType: "Explore" })]);
    s = reduce(s, ev("notification", T0 + 20, { notificationType: "permission_prompt", message: "Cho phép chạy Bash?", agentId: "a1", agentType: "Explore" }));
    expect(s.state).toBe("waiting");
    expect(s.waitingAgentId).toBe("a1");
    const n = tick(s, { now: T0 + 20 + SUBAGENT_EXPIRE_MS + 1000, staleMs: 10 * 60 * 60_000 }); // không biết PID
    expect(n.subagents.find((x) => x.id === "a1")?.endReason).toBe("expired");
    expect(n.state).not.toBe("waiting");
    expect(n.waitingAgentId).toBeUndefined();
    expect(n.waitingMessage).toBeUndefined();
  });
});

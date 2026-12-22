import { describe, expect, it } from "vitest";
import type { AgentRoster } from "../../src/core/agent-roster";
import { subagentRoster } from "../../src/renderer/AgentsTab";

const s = (id: string, units: number) => ({ sessionId: id, name: id, units: Array.from({ length: units }, (_, i) => ({ key: `${id}:${i}` })) });

describe("bảng agent con ở tab Agent", () => {
  it("chỉ giữ phiên có agent con và yêu cầu của chúng (phiên một agent đã có trong danh sách phiên)", () => {
    const r = { sessions: [s("a", 1), s("b", 3)], needs: [{ key: "a:0", sessionId: "a" }, { key: "b:1", sessionId: "b" }], totals: {}, active: 2, now: 0 } as unknown as AgentRoster;
    const out = subagentRoster(r);
    expect(out.sessions.map((x) => x.sessionId)).toEqual(["b"]);
    expect(out.needs.map((x) => x.sessionId)).toEqual(["b"]);
  });
});

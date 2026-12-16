import { describe, expect, it } from "vitest";
import { reduce } from "../src/core/reducer";
import type { AgentEvent, Session, SessionView } from "../src/core/types";
import { elapsed } from "../src/renderer/format";

const ev = (type: AgentEvent["type"], ts: number, extra: Partial<AgentEvent> = {}): AgentEvent => ({ sessionId: "s1", type, ts, source: "cli", cwd: "C:\\work\\demo", ...extra });
const view = (events: AgentEvent[]): SessionView => ({ ...events.reduce<Session | undefined>((s, e) => reduce(s, e), undefined)!, displayName: "demo" });

/** Nhịp giống `npm run simulate`: prompt → Read → Edit → Bash → chờ duyệt 6 s → Bash → Stop (~11 s). */
function simulated(t0: number): AgentEvent[] {
  let t = t0;
  const at = (ms: number) => (t += ms);
  return [
    ev("session_start", at(0)), ev("prompt", at(600), { message: "Sửa lỗi đăng nhập" }),
    ev("tool_start", at(800), { toolName: "Read", toolUseId: "t1" }), ev("tool_end", at(700), { toolUseId: "t1", ok: true }),
    ev("tool_start", at(1), { toolName: "Edit", toolUseId: "t2" }), ev("tool_end", at(900), { toolUseId: "t2", ok: true }),
    ev("tool_start", at(1), { toolName: "Bash", toolUseId: "t3" }), ev("notification", at(800), { notificationType: "permission_prompt" }),
    ev("tool_start", at(6000), { toolName: "Bash", toolUseId: "t4" }), ev("tool_end", at(900), { toolUseId: "t4", ok: false }),
    ev("turn_stop", at(1)),
  ];
}

describe("tab Agent: cột thời gian", () => {
  it("phiên xong: hiện THỜI LƯỢNG lượt (prompt → Stop), không phải thời gian từ lúc xong", () => {
    const s = view(simulated(1_000_000));
    expect(s.state).toBe("done");
    expect(elapsed(s, s.doneAt!)).toBe("10s");
    // Một phút sau vẫn là 10 s: con số không trôi theo đồng hồ.
    expect(elapsed(s, s.doneAt! + 60_000)).toBe("10s");
  });
  it("đang chạy: đếm từ đầu lượt", () => {
    const s = view([ev("prompt", 5000), ev("tool_start", 6000, { toolName: "Read", toolUseId: "a" })]);
    expect(elapsed(s, 47_000)).toBe("42s");
  });
  it("đã đóng: hiện 'bao lâu trước' (lịch sử)", () => {
    const s = view([ev("prompt", 0), ev("session_end", 1000)]);
    expect(s.state).toBe("ended");
    expect(elapsed(s, 1000 + 5 * 60_000)).toBe("5 phút trước");
  });
});

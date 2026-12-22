import { describe, expect, it } from "vitest";
import { reduce, tick } from "../../src/core/reducer";
import type { AgentEvent } from "../../src/core/types";
import { ev, run } from "./replay";

const T0 = 1_700_000_000_000;
const STALE = 120_000;

/** `claude --resume <id>` dùng LẠI session_id: tiến trình mới (PID mới) tiếp tục phiên đã `session_end`. */
describe("rv1: phiên đã kết thúc được tiếp tục (resume) bằng tiến trình mới", () => {
  const ended = () => run([ev("session_start", T0, { pid: 111 }), ev("prompt", T0 + 1000, { pid: 111, message: "a" }), ev("session_end", T0 + 5000, { pid: 111 })]);

  it("prompt mới từ PID mới: phiên sống lại và theo PID MỚI (không bị tick kết thúc vì PID cũ đã chết)", () => {
    const s = reduce(ended(), ev("prompt", T0 + 60_000, { pid: 222, message: "tiếp tục" }));
    expect(s.state).toBe("running");
    expect(s.endedAt).toBeUndefined();
    expect(s.pid).toBe(222);
    // PID cũ (111) đã chết, PID mới còn sống: chỉ xét PID hiện tại của phiên.
    const alive = (pid: number) => pid === 222;
    const n = tick(s, { now: T0 + 61_000, staleMs: STALE, pidAlive: s.pid ? alive(s.pid) : undefined });
    expect(n.state).toBe("running");
  });

  it("session_start của tiến trình mới đưa phiên đã kết thúc về rảnh (idle), không để ended", () => {
    const s = reduce(ended(), ev("session_start", T0 + 60_000, { pid: 222 }));
    expect(s.state).toBe("idle");
    expect(s.endedAt).toBeUndefined();
    expect(s.pid).toBe(222);
  });

  it("sự kiện muộn (ts cũ hơn lúc kết thúc) KHÔNG làm phiên sống lại", () => {
    const s = reduce(ended(), ev("tool_start", T0 + 3000, { pid: 111, toolName: "Read", toolUseId: "t1" }));
    expect(s.state).toBe("ended");
    expect(s.pid).toBe(111);
  });

  it("phiên chưa kết thúc: PID giữ nguyên (không bị đổi bởi sự kiện có ppid thoáng qua)", () => {
    const base: AgentEvent[] = [ev("session_start", T0, { pid: 111 }), ev("prompt", T0 + 1000, { pid: 999, message: "a" })];
    expect(run(base).pid).toBe(111);
  });
});

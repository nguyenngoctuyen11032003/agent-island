import { describe, expect, it } from "vitest";
import { diffProcesses, matchAgentProcesses, parseTasklistCsv, processEvents, processSessionId, type ProcessRule } from "../../src/adapters/process-watch";
import { reduce } from "../../src/core/reducer";

const rules: ProcessRule[] = [{ id: "aider", names: ["aider.exe"] }, { id: "opencode", names: ["OpenCode.exe"] }];

describe("process-watch (thuần: không gọi tasklist, không đọc màn hình/phím)", () => {
  it("parseTasklistCsv: đọc đầu ra tasklist /FO CSV /NH, bỏ dòng hỏng", () => {
    const out = [
      '"System Idle Process","0","Services","0","8 K"',
      '"aider.exe","1234","Console","1","50,000 K"',
      '"Tên có, dấu phẩy.exe","77","Console","1","1 K"',
      "INFO: No tasks are running which match the specified criteria.",
      '"hỏng","abc"',
      "",
    ].join("\r\n");
    expect(parseTasklistCsv(out)).toEqual([{ name: "System Idle Process", pid: 0 }, { name: "aider.exe", pid: 1234 }, { name: "Tên có, dấu phẩy.exe", pid: 77 }]);
    expect(parseTasklistCsv(undefined as never)).toEqual([]);
    expect(parseTasklistCsv("x".repeat(100000))).toEqual([]);
  });

  it("matchAgentProcesses: khớp tên không phân biệt hoa thường, mỗi (agent,pid) một lần; tên lạ bị bỏ", () => {
    const list = [{ name: "AIDER.EXE", pid: 1 }, { name: "aider.exe", pid: 1 }, { name: "opencode.exe", pid: 2 }, { name: "python.exe", pid: 3 }, { name: "notaider.exe", pid: 4 }];
    expect(matchAgentProcesses(list, rules)).toEqual([{ id: "aider", pid: 1, name: "AIDER.EXE" }, { id: "opencode", pid: 2, name: "opencode.exe" }]);
    expect(matchAgentProcesses([], rules)).toEqual([]);
    expect(matchAgentProcesses(list, [])).toEqual([]);
  });

  it("diffProcesses: lần đầu (null) mọi tiến trình là started; sau đó chỉ phần đổi", () => {
    const a = { id: "aider" as const, pid: 1, name: "aider.exe" };
    const b = { id: "opencode" as const, pid: 2, name: "opencode.exe" };
    expect(diffProcesses(null, [a, b]).map((c) => c.kind)).toEqual(["started", "started"]);
    expect(diffProcesses([a], [a, b])).toEqual([{ kind: "started", proc: b }]);
    expect(diffProcesses([a, b], [b])).toEqual([{ kind: "ended", proc: a }]);
    expect(diffProcesses([a], [a])).toEqual([]);
    // PID tái sử dụng bởi agent khác không bị coi là cùng tiến trình
    expect(diffProcesses([a], [{ id: "opencode", pid: 1, name: "opencode.exe" }]).map((c) => c.kind).sort()).toEqual(["ended", "started"]);
  });

  it("processEvents → reducer: bắt đầu = rảnh; kết thúc = 'xong' rồi phiên kết thúc, mang agent và pid", () => {
    const a = { id: "aider" as const, pid: 99, name: "aider.exe" };
    const [start] = processEvents([{ kind: "started", proc: a }], 1000);
    expect(start).toMatchObject({ type: "session_start", agent: "aider", pid: 99, sessionId: processSessionId(a), source: "cli" });
    expect(start!.cwd).toBeUndefined(); // không biết thư mục → không bịa
    let s = reduce(undefined, start!)!;
    expect(s.state).toBe("idle");
    const end = processEvents([{ kind: "ended", proc: a }], 2000);
    expect(end.map((e) => e.type)).toEqual(["turn_stop", "session_end"]);
    s = reduce(s, end[0]!)!;
    expect(s.state).toBe("done");
    s = reduce(s, end[1]!)!;
    expect(s.state).toBe("ended");
    expect(s.agent).toBe("aider");
  });
});

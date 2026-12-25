import { describe, expect, it } from "vitest";
import { agentGate, gateLevel } from "../../src/core/agent-mode";

const cwd = "C:/work/proj";
const g = (tool: string, input: Record<string, unknown>, user: "ask" | "edits" | "full" = "full") =>
  agentGate(gateLevel("ask", true, user, tool), tool, input, cwd, { cuActive: true, readAuto: true });

describe("việc thao tác máy theo đúng mức quyền người dùng đã chọn", () => {
  it("Toàn quyền: lệnh và ghi tệp vô hại chạy luôn", () => {
    expect(g("Bash", { command: "dir" })).toBe("allow");
    expect(g("Write", { file_path: "C:/work/proj/a.txt", content: "x" })).toBe("allow");
  });
  it("Toàn quyền: việc nguy hiểm vẫn hỏi", () => {
    expect(g("Bash", { command: "rm -rf /" })).toBe("ask");
    expect(g("PowerShell", { command: "Remove-Item -Recurse -Force C:/Users" })).toBe("ask");
    expect(g("Write", { file_path: "C:/Windows/System32/x.dll", content: "x" })).toBe("ask");
  });
  it("tra web vẫn hỏi vì chữ trên màn hình có thể dụ gửi dữ liệu ra ngoài", () => {
    expect(g("WebSearch", { query: "x" })).toBe("ask");
    expect(g("WebFetch", { url: "https://example.com/a" })).toBe("ask");
  });
  it("mức hỏi / sửa tệp không đổi; việc thường không đụng tới", () => {
    expect(g("Bash", { command: "dir" }, "ask")).toBe("ask");
    expect(g("Bash", { command: "dir" }, "edits")).toBe("ask");
    expect(gateLevel("edits", false, "full", "Bash")).toBe("edits");
  });
});

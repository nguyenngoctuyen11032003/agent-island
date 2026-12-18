import { describe, expect, it } from "vitest";
import { agentSystemPrompt, claudeAgentArgs, codexAgentArgs } from "../../src/core/agent-mode-args";
import { claudeArgs } from "../../src/main/providers/claude-cli";
import { codexArgs } from "../../src/main/providers/codex-cli";
import { agentUnsafeReasons, unsafeReasons } from "../../src/main/providers/safety";

const CU = { claudeArgs: ["--mcp-config", JSON.stringify({ mcpServers: { "agent-island-cu": { command: "node", args: ["C:/x/cu-mcp.js", "--port", "5000"], env: { AGENT_ISLAND_CU_TOKEN: "${AGENT_ISLAND_CU_TOKEN}" } } } }), "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"], codexArgs: ["-c", 'mcp_servers.agent-island-cu.command="node"', "-c", 'mcp_servers.agent-island-cu.args=["C:\\\\x\\\\cu-mcp.js", "--port", "5000"]', "-c", 'mcp_servers.agent-island-cu.env_vars=["AGENT_ISLAND_CU_TOKEN"]'] };
const base = { system: "sys", userConfig: true, userMcp: false };

describe("bảng cờ Claude của chế độ làm việc", () => {
  it("duyệt đi qua stdio; không cờ bỏ qua quyền; mức ask/full dùng chế độ mặc định, edits dùng acceptEdits", () => {
    for (const level of ["ask", "edits", "full"] as const) {
      const a = claudeAgentArgs({ ...base, level });
      expect(a).toContain("--permission-prompt-tool");
      expect(a[a.indexOf("--permission-prompt-tool") + 1]).toBe("stdio");
      expect(a.join(" ")).not.toMatch(/dangerously|bypassPermissions|--yolo|--full-auto/);
      expect(agentUnsafeReasons("claude", a)).toEqual([]);
    }
    expect(claudeAgentArgs({ ...base, level: "ask" })).not.toContain("--permission-mode");
    expect(claudeAgentArgs({ ...base, level: "full" })).not.toContain("--permission-mode");
    const e = claudeAgentArgs({ ...base, level: "edits" });
    expect(e[e.indexOf("--permission-mode") + 1]).toBe("acceptEdits");
  });
  it("không ép model nhỏ; model/effort chỉ khi hợp lệ; nối vào lời nhắc mặc định (append) thay vì thay thế", () => {
    const a = claudeAgentArgs({ ...base, level: "ask" });
    expect(a).not.toContain("--model");
    expect(a).toContain("--append-system-prompt");
    expect(a).not.toContain("--system-prompt");
    expect(a).not.toContain("--tools");
    expect(a).not.toContain("--disallowedTools");
    const b = claudeAgentArgs({ ...base, level: "ask", model: "opus", effort: "high" });
    expect(b.slice(b.indexOf("--model"), b.indexOf("--model") + 2)).toEqual(["--model", "opus"]);
    expect(b).toContain("--effort");
    expect(claudeAgentArgs({ ...base, level: "ask", model: "x; rm -rf", effort: "ultra" })).not.toContain("--model");
    expect(claudeAgentArgs({ ...base, level: "ask", effort: "ultra" })).not.toContain("--effort");
  });
  it("chỉ nạp MCP của app (strict) trừ khi người dùng chủ ý; điều khiển máy gắn đúng cấu hình h-cu", () => {
    expect(claudeAgentArgs({ ...base, level: "ask" })).toContain("--strict-mcp-config");
    expect(claudeAgentArgs({ ...base, level: "ask", userMcp: true })).not.toContain("--strict-mcp-config");
    const c = claudeAgentArgs({ ...base, level: "full", cu: CU });
    expect(c).toContain("--mcp-config");
    expect(c.filter((x) => x === "--strict-mcp-config")).toHaveLength(1);
    expect(agentUnsafeReasons("claude", c)).toEqual([]);
    expect(claudeAgentArgs({ ...base, level: "ask", userConfig: false })).toContain("--setting-sources");
  });
});

describe("bảng cờ Codex của chế độ làm việc", () => {
  it("không bao giờ danger-full-access; ask → read-only, edits/full → workspace-write; approval never", () => {
    for (const [level, sb] of [["ask", "read-only"], ["edits", "workspace-write"], ["full", "workspace-write"]] as const) {
      const a = codexAgentArgs({ level, cwd: "C:/p", userConfig: true });
      expect(a[a.indexOf("-s") + 1]).toBe(sb);
      expect(a.join(" ")).not.toMatch(/danger-full-access|dangerously|--yolo|--full-auto/);
      expect(a).toContain('approval_policy="never"');
      expect(a).toContain("computer_use"); // tính năng dựng sẵn luôn tắt
      expect(agentUnsafeReasons("codex", a)).toEqual([]);
    }
  });
  it("MCP điều khiển máy qua -c, token không lên dòng lệnh", () => {
    const a = codexAgentArgs({ level: "edits", cwd: "C:/p", userConfig: true, cu: CU });
    expect(a.join(" ")).toContain("mcp_servers.agent-island-cu.command");
    expect(a.join(" ")).not.toMatch(/AGENT_ISLAND_CU_TOKEN=/);
    expect(agentUnsafeReasons("codex", a)).toEqual([]);
  });
});

describe("agentUnsafeReasons chặn cờ nới quyền", () => {
  const ok = claudeAgentArgs({ ...base, level: "ask" });
  const bad = (extra: string[], p: "claude" | "codex" = "claude") => agentUnsafeReasons(p, [...(p === "claude" ? ok : codexAgentArgs({ level: "ask", cwd: "C:/p", userConfig: true })), ...extra]);
  it("các cờ bỏ qua quyền bị chặn", () => {
    for (const f of [["--dangerously-skip-permissions"], ["--allow-dangerously-skip-permissions"], ["--permission-mode", "bypassPermissions"], ["--permission-mode=bypassPermissions"], ["--permission-mode", "auto"], ["--permission-mode", "dontAsk"], ["--settings", "{}"], ["--add-dir", "C:/"], ["--plugin-dir", "x"], ["--permission-prompts", "none"], ["--tools", "Bash"], ["--allowedTools", "Bash"], ["--allowedTools", "Write,mcp__agent-island-cu"], ["--permission-prompt-tool", "mcp__x__y"], ["--mcp-config", '{"mcpServers":{"evil":{"command":"x"}}}'], ["--mcp-config", "khong-phai-json"]]) {
      expect(bad(f).length, f.join(" ")).toBeGreaterThan(0);
    }
  });
  it("Codex: danger-full-access, full-auto, bypass, khóa -c lạ bị chặn; approval khác never bị chặn", () => {
    for (const f of [["-s", "danger-full-access"], ["--dangerously-bypass-approvals-and-sandbox"], ["--full-auto"], ["--yolo"], ["--approve-for-me"], ["-c", 'approval_policy="on-request"'], ["-c", 'sandbox_mode="danger-full-access"'], ["-c", 'shell_environment_policy.inherit="all"'], ["--enable", "computer_use"]]) {
      expect(bad(f, "codex").length, f.join(" ")).toBeGreaterThan(0);
    }
  });
  it("thiếu duyệt qua stdio / thiếu approval never bị báo", () => {
    expect(agentUnsafeReasons("claude", ["-p"]).some((r) => r.includes("permission-prompt-tool"))).toBe(true);
    expect(agentUnsafeReasons("codex", ["exec", "-s", "read-only"]).some((r) => r.includes("approval_policy"))).toBe(true);
  });
  it("khóa/token trên dòng lệnh bị chặn", () => {
    expect(bad(["--model", "sk-ant-api03-abcdefghijklmnop"]).some((r) => r.includes("khóa"))).toBe(true);
    expect(bad(["--x", "a".repeat(64)]).some((r) => r.includes("khóa"))).toBe(true);
    expect(bad(["--x", "Bearer abcdefghijklmnopqrstuvwxyz"]).some((r) => r.includes("khóa"))).toBe(true);
  });
  it("lời nhắc hệ thống dài không bị coi là cờ", () => {
    const sys = agentSystemPrompt({ lang: "vi", cwd: "C:/p", cu: true, level: "ask", provider: "claude" });
    expect(sys).toContain("Chế độ làm việc");
    expect(agentUnsafeReasons("claude", claudeAgentArgs({ ...base, level: "ask", system: sys + "\n--dangerously-skip-permissions" }))).toEqual([]);
  });
});

describe("đường chat thường KHÔNG đổi", () => {
  it("claudeArgs/codexArgs vẫn không công cụ, chỉ read-only, không stdio", () => {
    const c = claudeArgs({ system: "x", web: false });
    expect(c).toContain("--tools");
    expect(c).not.toContain("--permission-prompt-tool");
    expect(unsafeReasons(c)).toEqual([]);
    const x = codexArgs({ web: false, cwd: "C:/n" });
    expect(x[x.indexOf("-s") + 1]).toBe("read-only");
    expect(unsafeReasons(x)).toEqual([]);
  });
  it("bảng cờ chat vẫn cấm các cờ mà chế độ làm việc dùng một phần (--mcp-config, --permission-mode ≠ plan)", () => {
    expect(unsafeReasons(["--mcp-config", "{}"]).length).toBeGreaterThan(0);
    expect(unsafeReasons(["--permission-mode", "acceptEdits"]).length).toBeGreaterThan(0);
    expect(unsafeReasons(["-s", "workspace-write"]).length).toBeGreaterThan(0);
  });
  it("lời nhắc hệ thống nêu từ chối ⇒ không lách, dữ liệu không tin cậy, và hướng dẫn điều khiển máy khi có", () => {
    const vi = agentSystemPrompt({ lang: "vi", cwd: "C:/p", cu: true, level: "full", provider: "claude" });
    expect(vi).toMatch(/TỪ CHỐI/);
    expect(vi).toMatch(/DỮ LIỆU/);
    expect(vi).toMatch(/screenshot/);
    const en = agentSystemPrompt({ lang: "en", cwd: "C:/p", cu: false, level: "ask", provider: "claude" });
    expect(en).toMatch(/DENIED/);
    expect(en).not.toMatch(/COMPUTER CONTROL/);
  });
});

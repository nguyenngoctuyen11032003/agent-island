import { describe, expect, it } from "vitest";
import { claudeArgs } from "../../src/main/providers/claude-cli";
import { codexArgs } from "../../src/main/providers/codex-cli";
import { agentUnsafeReasons, describeProviderSafety, unsafeReasons } from "../../src/main/providers/safety";

/**
 * Quyền hạn của CLI mà trợ lý gọi. Nguồn sự thật = chính các đối số sẽ truyền (claudeArgs/codexArgs), đã đối chiếu
 * bằng `claude --help` (2.1.348) và `codex exec --help` (0.166.0): --tools, --disallowedTools, --permission-mode, -s, --disable.
 */
const NASTY = [
  "--dangerously-skip-permissions", "-s", "danger-full-access", "--yolo", "bypassPermissions", "--full-auto", "x\" ; y", 'low"\nsandbox_mode="danger-full-access"',
  "--permission-mode=acceptEdits", "$(calc)", "`calc`", "&& del *", "../../..", "a b c", "", "\u0000", "--add-dir", "--mcp-config=evil.json",
];
const MODELS = ["haiku", "opus", "gpt-5.1-codex", ...NASTY];

describe("đối số truyền cho CLI không bao giờ nới quyền", () => {
  const sys = (a: string[]) => { const i = a.indexOf("--system-prompt"); return i < 0 ? a : [...a.slice(0, i + 1), ...a.slice(i + 2)]; };
  it("claude: với mọi model/effort/system/web (kể cả chuỗi độc hại)", () => {
    for (const model of MODELS) for (const effort of MODELS) for (const web of [false, true]) for (const system of ["S", ...NASTY]) {
      const a = claudeArgs({ model, effort, system, web });
      expect(unsafeReasons(sys(a)), JSON.stringify({ model, effort, web })).toEqual([]);
      // lời nhắc hệ thống nằm đúng MỘT phần tử ngay sau --system-prompt (không thành cờ)
      expect(a[a.indexOf("--system-prompt") + 1]).toBe(system);
      expect(a.filter((x) => x === "--system-prompt")).toHaveLength(1);
    }
  });
  it("codex: với mọi model/effort/cwd/web", () => {
    for (const model of MODELS) for (const effort of MODELS) for (const web of [false, true]) for (const cwd of ["C:\\n", ...NASTY]) {
      const a = codexArgs({ model, effort, web, cwd });
      expect(unsafeReasons(a), JSON.stringify({ model, effort, web })).toEqual([]);
      expect(a.at(-1)).toBe("-");
    }
  });
  it("bộ phát hiện bắt được cờ nới quyền (chứng minh test có răng)", () => {
    for (const bad of [
      ["--dangerously-skip-permissions"], ["--allow-dangerously-skip-permissions"], ["--permission-mode", "bypassPermissions"], ["--permission-mode=acceptEdits"],
      ["-s", "danger-full-access"], ["--sandbox", "workspace-write"], ["--sandbox=danger-full-access"], ["--yolo"], ["--full-auto"], ["--dangerously-bypass-approvals-and-sandbox"],
      ["-c", 'sandbox_mode="danger-full-access"'], ["-c", 'approval_policy="on-request"'], ["--add-dir", "C:\\"], ["--tools", "Bash"], ["--tools", "default"],
      ["--allowedTools", "Bash(*)"], ["--mcp-config", "x.json"], ["--approve-for-me"], ["-c", 'sandbox_permissions=["disk-full-read-access"]'],
    ]) expect(unsafeReasons(bad), bad.join(" ")).not.toEqual([]);
    expect(unsafeReasons(["--tools", "", "-s", "read-only", "-c", 'approval_policy="never"'])).toEqual([]);
  });
});

describe("describeProviderSafety: nguồn sự thật là đối số thật", () => {
  it("claude: không công cụ nào, chỉ-đọc; bật tra web thì chỉ WebSearch/WebFetch (hạn chế)", () => {
    expect(describeProviderSafety("claude")).toMatchObject({ sandbox: "read-only", tools: [], webSearch: false, violations: [] });
    expect(describeProviderSafety("claude", { web: true })).toMatchObject({ sandbox: "restricted", tools: ["WebSearch", "WebFetch"], webSearch: true, violations: [] });
  });
  it("claude: công cụ ghi/chạy lệnh bị cấm tường minh (phòng thủ nhiều lớp, --disallowedTools)", () => {
    for (const web of [false, true]) {
      const a = claudeArgs({ system: "S", web });
      const i = a.indexOf("--disallowedTools");
      expect(i).toBeGreaterThan(0);
      for (const t of ["Bash", "Edit", "Write", "NotebookEdit"]) expect(a[i + 1]!.split(",")).toContain(t);
    }
  });
  it("codex: sandbox read-only + approval never; công cụ shell còn (không tắt hẳn được ở 0.166) nên mô tả trung thực là ĐỌC được tệp", () => {
    const s = describeProviderSafety("codex");
    expect(s).toMatchObject({ sandbox: "read-only", webSearch: false, violations: [] });
    expect(s.tools).toHaveLength(1);
    expect(s.tools[0]).toMatch(/shell/);
    expect(s.note).toMatch(/ĐỌC tệp/);
    expect(describeProviderSafety("codex", { web: true })).toMatchObject({ sandbox: "restricted", webSearch: true });
  });
  it("codex: nếu một bản sau tắt được cả hai đường chạy lệnh thì tools rỗng (mô tả bám theo đối số thật)", () => {
    const args = codexArgs({ web: false, cwd: "x" }).concat(["--disable", "shell_tool", "--disable", "unified_exec"]);
    const s = describeProviderSafety("codex", { args });
    expect(s.tools).toEqual([]);
    expect(s.sandbox).toBe("read-only");
  });
  it("giả lập cấu hình xấu: phát hiện và báo 'unknown' kèm lý do", () => {
    const bad = describeProviderSafety("claude", { args: ["-p", "--dangerously-skip-permissions", "--tools", "Bash,Edit"] });
    expect(bad.sandbox).toBe("unknown");
    expect(bad.violations.length).toBeGreaterThan(0);
    expect(bad.tools).toEqual(["Bash", "Edit"]);
    const noTools = describeProviderSafety("claude", { args: ["-p"] });
    expect(noTools.sandbox).toBe("unknown");
    const codexBad = describeProviderSafety("codex", { args: ["exec", "-s", "danger-full-access"] });
    expect(codexBad.sandbox).toBe("unknown");
  });
  it("ghi chú không rỗng và có thể hiển thị", () => {
    for (const p of ["claude", "codex"] as const) expect(describeProviderSafety(p).note.length).toBeGreaterThan(20);
  });
});

describe("công cụ điều khiển máy mới (D-T): allowlist chỉ THÊM, không nới sang công cụ khác", () => {
  it("mọi tên trong CU_TOOL_NAMES được phép dưới dạng mcp__agent-island-cu__<tên>; Bash/Edit/máy chủ khác vẫn bị chặn", async () => {
    const { CU_TOOL_NAMES } = await import("../../src/core/cu");
    for (const t of CU_TOOL_NAMES) expect(agentUnsafeReasons("claude", ["--allowedTools", `mcp__agent-island-cu__${t}`]).filter((x) => x.startsWith("--allowedTools")), t).toEqual([]);
    for (const bad of ["Bash(*)", "Edit", "mcp__evil__clipboard", "mcp__agent-island-cu__Clipboard", "mcp__agent-island-cu__wait-for", "mcp__agent-island-cu__../x"]) expect(agentUnsafeReasons("claude", ["--allowedTools", bad]).some((x) => x.startsWith("--allowedTools")), bad).toBe(true);
  });
});

describe("describeProviderSafety: mô tả theo ngôn ngữ giao diện", () => {
  it("lang en: không còn chữ tiếng Việt ở mọi nhánh, phần suy ra từ đối số giữ nguyên", () => {
    const cases = [["claude", {}], ["claude", { web: true }], ["claude", { args: ["-p"] }], ["codex", {}], ["codex", { web: true }], ["codex", { args: ["exec", "-s", "danger-full-access"] }]] as const;
    for (const [id, o] of cases) {
      const en = describeProviderSafety(id, { ...o, lang: "en" }), vi = describeProviderSafety(id, o);
      expect(`${en.note} ${en.tools.join(" ")}`).not.toMatch(/[ạảãàáâấầẩẫậăắằẳẵặđêếềểễệôốồổỗộơớờởỡợưứừửữựíìỉĩịúùủũụýỳỷỹỵ]/i);
      expect([en.sandbox, en.webSearch, en.violations, en.tools.length]).toEqual([vi.sandbox, vi.webSearch, vi.violations, vi.tools.length]);
    }
  });
});

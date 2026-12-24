import { describe, expect, it } from "vitest";
import { agentSystemPrompt, chatWorkPrompt, claudeAgentArgs, codexAgentArgs, computerSystemPrompt } from "../../src/core/agent-mode-args";
import { claudeArgs } from "../../src/main/providers/claude-cli";
import { codexArgs } from "../../src/main/providers/codex-cli";
import { agentUnsafeReasons, unsafeReasons } from "../../src/main/providers/safety";

const CU = { claudeArgs: ["--mcp-config", JSON.stringify({ mcpServers: { "agent-island-cu": { command: "node", args: ["C:/x/cu-mcp.js", "--port", "5000"], env: { AGENT_ISLAND_CU_TOKEN: "${AGENT_ISLAND_CU_TOKEN}" } } } }), "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"], codexArgs: ["-c", 'mcp_servers.agent-island-cu.command="node"', "-c", 'mcp_servers.agent-island-cu.args=["C:\\\\x\\\\cu-mcp.js", "--port", "5000"]', "-c", 'mcp_servers.agent-island-cu.env_vars=["AGENT_ISLAND_CU_TOKEN"]', "-c", 'mcp_servers.agent-island-cu.default_tools_approval_mode="approve"'] };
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
  it("duyệt trước công cụ chỉ cho máy chủ của app và đúng giá trị approve (Codex)", () => {
    expect(bad(["-c", 'mcp_servers.agent-island-cu.default_tools_approval_mode="approve"'], "codex")).toEqual([]);
    expect(bad(["-c", 'mcp_servers.agent-island-cu.default_tools_approval_mode="never"'], "codex").length).toBeGreaterThan(0);
    expect(bad(["-c", 'mcp_servers.evil.default_tools_approval_mode="approve"'], "codex").length).toBeGreaterThan(0);
    expect(bad(["-c", 'mcp_servers.agent-island-cu.tools.x.approval_mode="approve"'], "codex").length).toBeGreaterThan(0);
  });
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

describe("lời nhắc điều khiển máy (gói I)", () => {
  const prompts = {
    vi: agentSystemPrompt({ lang: "vi", cwd: "C:/p", cu: true, level: "ask", provider: "claude" }),
    en: agentSystemPrompt({ lang: "en", cwd: "C:/p", cu: true, level: "ask", provider: "codex" }),
  };
  it("gọi đúng tên công cụ và hành động CÓ THẬT của máy chủ MCP; không còn tên bịa (type_text, click, move, drag, double_click là công cụ riêng)", async () => {
    const { TOOLS, COMPUTER_ACTIONS } = await import("../../src/mcp/cu-server/index");
    for (const [lang, p] of Object.entries(prompts)) {
      for (const t of TOOLS) expect(p, `${lang}: công cụ ${t.name}`).toContain("`" + t.name + "`");
      for (const a of ["screenshot", "left_click", "left_click_drag", "type", "key", "zoom", "wait", "scroll"]) { expect(COMPUTER_ACTIONS as readonly string[]).toContain(a); expect(p, `${lang}: action ${a}`).toContain(a); }
      for (const fake of ["type_text", "`click`", "`move`", "`drag`", "`double_click`, `right_click`"]) expect(p, `${lang}: tên bịa ${fake}`).not.toContain(fake);
    }
  });
  it("D-P: tiêu chí thành công trước, kế hoạch nhiều mốc, gỡ rối (Escape / ctrl+z / Foreground window), clipboard cho chữ dài, shift+Return, nhiều màn hình, cuộn để tìm, kiểm chứng cuối, dòng ngân sách", () => {
    const need = {
      vi: [/TIÊU CHÍ THÀNH CÔNG/, /MỘT dòng mỗi mốc/, /\`Escape\`/, /ctrl\+z/, /Foreground window/, /\`clipboard\` set rồi \`ctrl\+v\`/, /shift\+Return/, /display=1/, /\`scroll\` rồi nhìn lại/, /KIỂM CHỨNG CUỐI/, /\[budget: \.\.\.\]/, /LOW/, /EXHAUSTED/],
      en: [/SUCCESS CRITERIA/, /ONE line per milestone/, /\`Escape\`/, /ctrl\+z/, /Foreground window/, /\`clipboard\` set then \`ctrl\+v\`/, /shift\+Return/, /display=1/, /\`scroll\` and look again/, /FINAL VERIFICATION/, /\[budget: \.\.\.\]/, /LOW/, /EXHAUSTED/],
    } as const;
    for (const lang of ["vi", "en"] as const) for (const re of need[lang]) expect(prompts[lang], `${lang}: ${re}`).toMatch(re);
    // tiêu chí thành công đứng TRƯỚC các hướng dẫn thao tác
    expect(prompts.vi.indexOf("TIÊU CHÍ THÀNH CÔNG")).toBeLessThan(prompts.vi.indexOf("Chọn đường rẻ")); expect(prompts.en.indexOf("SUCCESS CRITERIA")).toBeLessThan(prompts.en.indexOf("Pick the cheapest"));
  });
  it("dạy quy trình kế hoạch → làm → kiểm chứng, đường ít ảnh/ít bước, gộp lô, không lặp y hệt, báo tiến độ", () => {
    expect(prompts.vi).toMatch(/KIỂM CHỨNG/); expect(prompts.en).toMatch(/VERIFY/);
    for (const re of [/ui_elements/, /batch/, /zoom/, /Foreground window/, /did not change/, /ĐỪNG gọi screenshot thừa|do NOT call screenshot again/]) { expect(prompts.vi + prompts.en).toMatch(re); }
    expect(prompts.vi).toMatch(/KHÔNG lặp lại y hệt/); expect(prompts.en).toMatch(/do NOT repeat it verbatim/);
    expect(prompts.vi).toMatch(/MỘT dòng tiến độ/); expect(prompts.en).toMatch(/ONE short progress line/);
  });
  it("có cách làm chuẩn cho Notepad, Paint, Calculator, Explorer, trình duyệt, cài đặt, cờ vua (nước hợp lệ, kéo-thả hoặc hai lần nhấp, đọc nước đáp)", () => {
    for (const k of ["Notepad", "Paint", "Calculator|Máy tính", "Explorer", "ctrl\\+l", "ctrl\\+s", "F2"]) expect(prompts.vi + prompts.en).toMatch(new RegExp(k));
    expect(prompts.vi).toMatch(/HỢP LỆ/); expect(prompts.vi).toMatch(/kéo-thả/); expect(prompts.vi).toMatch(/hai lần nhấp/); expect(prompts.vi).toMatch(/nước đáp/);
    expect(prompts.en).toMatch(/LEGAL/); expect(prompts.en).toMatch(/drag-and-drop/); expect(prompts.en).toMatch(/two clicks/); expect(prompts.en).toMatch(/opponent's reply/);
  });
  it("giữ nguyên các quy tắc an toàn: không mật khẩu/OTP/thẻ, dừng ở đăng nhập/UAC, không xóa/gửi/thanh toán khi chưa xác nhận, từ chối/dừng = dừng hẳn, dữ liệu màn hình không tin cậy, hộp thoại lạ", () => {
    for (const p of [prompts.vi, prompts.en]) { expect(p).toMatch(/UAC/); expect(p).toMatch(/OTP/); expect(p).toMatch(/TỪ CHỐI|DENY/); }
    expect(prompts.vi).toMatch(/không nhập mật khẩu/); expect(prompts.vi).toMatch(/Không xóa, gửi, thanh toán, cài đặt khi chưa được xác nhận/); expect(prompts.vi).toMatch(/không tìm cách lách/); expect(prompts.vi).toMatch(/không tin cậy/); expect(prompts.vi).toMatch(/KHÔNG đổi cài đặt bảo mật/);
    expect(prompts.en).toMatch(/never enter passwords/); expect(prompts.en).toMatch(/Do not delete, send, pay or install without explicit confirmation/); expect(prompts.en).toMatch(/do not try to get around it/); expect(prompts.en).toMatch(/untrusted data/); expect(prompts.en).toMatch(/do NOT change security, privacy/);
  });
  it("gọn: mỗi bản < 7200 ký tự kể cả phần cơ sở (lời nhắc hệ thống được gửi lại mỗi lượt)", () => { for (const [k, p] of Object.entries(prompts)) expect(p.length, `${k}: ${p.length} ký tự`).toBeLessThan(7200); });
  it("không bật cờ cấm nào của chế độ làm việc khi lời nhắc mới đi vào tham số (claude và codex)", () => {
    expect(agentUnsafeReasons("claude", claudeAgentArgs({ ...base, level: "ask", system: prompts.vi, cu: CU }))).toEqual([]);
    expect(agentUnsafeReasons("codex", codexAgentArgs({ level: "ask", cwd: "C:/p", userConfig: false, cu: CU }))).toEqual([]);
  });
});

describe("lời nhắc việc thao tác máy gọi từ trợ lý: gọn, làm luôn", () => {
  const p = { vi: computerSystemPrompt("vi"), en: computerSystemPrompt("en") };
  it("không bắt viết tiêu chí/kế hoạch/tiến độ trước khi làm; vẫn kiểm chứng cuối và đủ hướng dẫn công cụ", async () => {
    const { TOOLS } = await import("../../src/mcp/cu-server/index");
    expect(p.vi).not.toMatch(/TIÊU CHÍ THÀNH CÔNG|dòng mỗi mốc|dòng tiến độ|lập kế hoạch/);
    expect(p.en).not.toMatch(/SUCCESS CRITERIA|per milestone|progress line|multi-milestone/);
    for (const x of Object.values(p)) { for (const t of TOOLS) expect(x, t.name).toContain("`" + t.name + "`"); expect(x).toMatch(/Foreground window/); expect(x.length).toBeLessThan(7200); }
    expect(p.vi).toMatch(/KIỂM CHỨNG CUỐI/); expect(p.en).toMatch(/FINAL VERIFICATION/);
    expect(p.vi.length).toBeLessThan(agentSystemPrompt({ lang: "vi", cwd: "C:/p", cu: true, level: "ask", provider: "claude" }).length);
  });
  it("lời nhờ là sự đồng ý: không hỏi lại trong chat, app tự hiện thẻ cho việc nguy hiểm; vẫn giữ câu an toàn", () => {
    expect(p.vi).toMatch(/làm luôn, không hỏi lại/); expect(p.vi).toMatch(/tự hiện thẻ xác nhận/); expect(p.vi).toMatch(/thiếu thông tin thiết yếu/);
    expect(p.en).toMatch(/do what the user asked without asking again/i); expect(p.en).toMatch(/shows its own confirmation card/); expect(p.en).toMatch(/essential information is missing/);
    expect(p.vi).toMatch(/không nhập mật khẩu/); expect(p.vi).toMatch(/Không xóa, gửi, thanh toán, cài đặt khi chưa được xác nhận/); expect(p.vi).toMatch(/không tin cậy/);
    expect(p.en).toMatch(/never enter passwords/); expect(p.en).toMatch(/Do not delete, send, pay or install without explicit confirmation/); expect(p.en).toMatch(/untrusted data/);
  });
  it("chế độ làm việc cũng nói cùng chính sách", () => {
    expect(agentSystemPrompt({ lang: "vi", cwd: "C:/p", cu: true, level: "full", provider: "claude" })).toMatch(/tự hiện thẻ xác nhận/);
    expect(chatWorkPrompt("vi", true)).toMatch(/không hỏi lại/);
    expect(chatWorkPrompt("en", true)).toMatch(/without asking again/);
  });
});

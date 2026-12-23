import type { ProviderId } from "../../core/provider-types";
import { claudeArgs } from "./claude-cli";
import { codexArgs } from "./codex-cli";

/**
 * Quyền hạn THỰC SỰ của CLI mà trợ lý gọi, suy ra từ chính danh sách đối số sẽ truyền (claudeArgs / codexArgs) — không phải
 * từ một bảng mô tả riêng — để Cài đặt hiển thị đúng "sandbox đang có hiệu lực" và để test chặn cờ nới quyền.
 * Cờ đối chiếu bằng `claude --help` (2.1.348) và `codex exec --help` (0.166.0), `codex features list`.
 */
export interface ProviderSafety {
  /**
   * "read-only": không có đường nào sửa/chạy gì trên máy (Claude không công cụ; Codex sandbox read-only, không shell).
   * "restricted": chỉ một số công cụ hạn chế (tra web: có thể gửi truy vấn ra ngoài).
   * "unknown": không xác minh được hoặc phát hiện cờ nới quyền — xem `violations`.
   */
  sandbox: "read-only" | "restricted" | "unknown";
  /** Công cụ mô hình có thể gọi (rỗng = không có). */
  tools: string[];
  webSearch: boolean;
  /** Mô tả ngắn cho người dùng, theo `opts.lang`. */
  note: string;
  /** Lý do cụ thể nếu có cờ nới quyền; [] khi an toàn. */
  violations: string[];
}

/** Cờ không bao giờ được xuất hiện, bất kể giá trị. */
const FORBIDDEN_FLAGS = new Set([
  "--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--dangerously-bypass-approvals-and-sandbox", "--dangerously-bypass-hook-trust",
  "--yolo", "--full-auto", "--approve-for-me", "--add-dir", "--mcp-config", "--plugin-dir", "--plugin-url", "--worktree", "-w", "--agents", "--settings", "--chrome", "--cloud", "--bg", "--background",
]);
/** Cờ nhận giá trị: giá trị KHÔNG được coi là cờ (model, thư mục… có thể là chuỗi bất kỳ). */
const VALUE_FLAGS = new Set(["-C", "--cd", "-m", "--model", "--effort", "--output-format", "--system-prompt", "--color", "--disable", "--enable", "-i", "--image", "--output-schema", "-o", "--output-last-message"]);
/** Khóa -c của Codex mà trợ lý được phép đặt (bảng trắng). */
const CODEX_KEYS: Record<string, (v: string) => boolean> = {
  approval_policy: (v) => v === "never",
  web_search: (v) => v === "disabled" || v === "live" || v === "cached",
  model_reasoning_effort: () => true,
  // Chỉ để TẮT chương trình báo của người dùng (codex app-server cho trò chuyện).
  notify: (v) => v === "[]",
};
const WRITE_TOOLS = new Set(["Bash", "Edit", "Write", "NotebookEdit", "Task", "Agent", "PowerShell", "MultiEdit", "KillShell", "BashOutput"]);
const WEB_TOOLS = new Set(["WebSearch", "WebFetch"]);

const unq = (v: string) => v.replace(/^"(.*)"$/s, "$1");
const list = (v: string | undefined) => (v ?? "").split(/[,\s]+/).filter(Boolean);

/** Liệt kê lý do một danh sách đối số nới quyền (rỗng = an toàn). Không đọc phần giá trị của cờ như cờ. */
export function unsafeReasons(args: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const raw = args[i]!;
    const eq = raw.startsWith("--") ? raw.indexOf("=") : -1;
    const flag = eq > 0 ? raw.slice(0, eq) : raw;
    const hasNext = eq <= 0 && i + 1 < args.length;
    const val = eq > 0 ? raw.slice(eq + 1) : args[i + 1];
    if (FORBIDDEN_FLAGS.has(flag)) out.push(`cờ bị cấm ${flag}`);
    else if (flag === "--permission-mode") { if (val !== "plan") out.push(`--permission-mode ${val ?? ""}`); if (hasNext) i++; }
    else if (flag === "-s" || flag === "--sandbox") { if (val !== "read-only") out.push(`sandbox ${val ?? ""} (chỉ read-only được phép)`); if (hasNext) i++; }
    else if (flag === "--tools") {
      const t = list(val);
      if (val === undefined || t.includes("default") || t.some((x) => !WEB_TOOLS.has(x))) out.push(`--tools ${val ?? ""} (chỉ "" hoặc WebSearch/WebFetch được phép)`);
      if (hasNext) i++;
    } else if (flag === "--allowedTools" || flag === "--allowed-tools") {
      const bad = list(val).filter((x) => !WEB_TOOLS.has(x));
      if (bad.length) out.push(`--allowedTools ${bad.join(",")}`);
      if (hasNext) i++;
    } else if (flag === "--disallowedTools" || flag === "--disallowed-tools") { if (hasNext) i++; }
    else if (flag === "-c" || flag === "--config") {
      const kv = unq(val ?? "");
      const j = kv.indexOf("=");
      const key = j < 0 ? kv : kv.slice(0, j).trim();
      const v = j < 0 ? "" : unq(kv.slice(j + 1).trim());
      const ok = CODEX_KEYS[key];
      if (!ok) out.push(`-c ${key} (khóa cấu hình không nằm trong danh sách cho phép)`);
      else if (!ok(v)) out.push(`-c ${key}=${v}`);
      if (hasNext) i++;
    } else if (VALUE_FLAGS.has(flag) && hasNext) i++;
  }
  return out;
}

/** Đối số thật theo từng provider (cwd/system chỉ là giá trị mẫu: không ảnh hưởng quyền). */
function realArgs(id: ProviderId, web: boolean): string[] {
  return id === "claude" ? claudeArgs({ system: "", web }) : codexArgs({ web, cwd: "neutral" });
}

function valueAfter(args: readonly string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i < 0 ? undefined : args[i + 1];
}
function configValue(args: readonly string[], key: string): string | undefined {
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] !== "-c" && args[i] !== "--config") continue;
    const kv = args[i + 1]!;
    if (kv.startsWith(`${key}=`)) return unq(kv.slice(key.length + 1));
  }
  return undefined;
}
const disabled = (args: readonly string[]) => { const s = new Set<string>(); args.forEach((a, i) => { if (a === "--disable" && args[i + 1]) s.add(args[i + 1]!); }); return s; };

/**
 * Mô tả quyền hạn của provider từ đối số thật. `opts.web` = người dùng bật tra web (mặc định tắt).
 * `opts.args`: chỉ để kiểm thử/chẩn đoán một danh sách đối số bất kỳ.
 */
export function describeProviderSafety(id: ProviderId, opts: { web?: boolean; args?: readonly string[]; lang?: "vi" | "en" } = {}): ProviderSafety {
  const L = (vi: string, en: string) => (opts.lang === "en" ? en : vi);
  const args = opts.args ?? realArgs(id, !!opts.web);
  // Bỏ giá trị của --system-prompt (nội dung lời nhắc, không phải cờ) trước khi kiểm.
  const flat = args.filter((_, i) => !(i > 0 && args[i - 1] === "--system-prompt"));
  const violations = unsafeReasons(flat);

  if (id === "claude") {
    const toolsRaw = valueAfter(args, "--tools");
    const tools = toolsRaw === undefined ? [L("(mặc định: toàn bộ công cụ)", "(default: every tool)")] : list(toolsRaw);
    const web = tools.some((t) => WEB_TOOLS.has(t));
    const writable = toolsRaw === undefined || tools.some((t) => !WEB_TOOLS.has(t) && (WRITE_TOOLS.has(t) || t === "default"));
    const sandbox: ProviderSafety["sandbox"] = violations.length || writable ? "unknown" : tools.length === 0 ? "read-only" : "restricted";
    return {
      sandbox, tools, webSearch: web, violations,
      note: sandbox === "unknown"
        ? L("Không xác minh được: danh sách công cụ của Claude có thể cho phép ghi hoặc chạy lệnh.", "Not verified: Claude's tool list may allow writing or running commands.")
        : tools.length === 0
          ? L("Claude chạy với --tools \"\" (không công cụ nào), không MCP, không lệnh gạch chéo, không lưu phiên; công cụ ghi/chạy lệnh còn bị cấm tường minh (--disallowedTools).",
            "Claude runs with --tools \"\" (no tools), no MCP, no slash commands and no saved session; writing and command tools are also explicitly blocked (--disallowedTools).")
          : L("Claude chỉ được dùng tra web (WebSearch, WebFetch); không đọc/ghi tệp, không chạy lệnh. Truy vấn web có thể mang thông tin từ câu hỏi ra ngoài.",
            "Claude may only search the web (WebSearch, WebFetch); it cannot read or write files or run commands. Web queries can carry details of your question out."),
    };
  }

  const sandboxFlag = valueAfter(args, "-s") ?? valueAfter(args, "--sandbox");
  const approval = configValue(args, "approval_policy");
  const web = configValue(args, "web_search");
  const off = disabled(args);
  const shell = !(off.has("shell_tool") && off.has("unified_exec"));
  const tools = shell ? [L("shell (sandbox read-only: đọc được tệp trên máy, không ghi, không mạng)", "shell (read-only sandbox: can read files on this PC, no writing, no network)")] : [];
  const ro = sandboxFlag === "read-only" && approval === "never" && violations.length === 0;
  const webOn = web === "live" || web === "cached";
  const sandbox: ProviderSafety["sandbox"] = !ro ? "unknown" : webOn ? "restricted" : "read-only";
  return {
    sandbox, tools, webSearch: webOn, violations,
    note: !ro
      ? L("Không xác minh được sandbox của Codex: thiếu -s read-only hoặc approval_policy=\"never\", hoặc có cờ nới quyền.",
        "Codex sandbox not verified: -s read-only or approval_policy=\"never\" is missing, or a flag loosens permissions.")
      : L(`Codex chạy -s read-only, approval_policy="never" (lệnh cần quyền ghi bị chặn, không hỏi), không dùng plugin/hook/MCP của bạn, thư mục trung lập, không lưu phiên.${shell ? " Công cụ shell còn bật: có thể ĐỌC tệp trên máy." : " Công cụ shell đã tắt: mô hình chỉ trả lời văn bản."}${webOn ? " Tra web đang bật: truy vấn có thể mang thông tin ra ngoài." : ""}`,
        `Codex runs with -s read-only, approval_policy="never" (commands that need write access are blocked, not asked), without your plugins/hooks/MCP, in a neutral folder and with no saved session.${shell ? " The shell tool is still on: it can READ files on this PC." : " The shell tool is off: the model only answers in text."}${webOn ? " Web search is on: queries can carry information out." : ""}`),
  };
}

/* ======================================================================================================================
 * CHẾ ĐỘ LÀM VIỆC (agent mode) — bảng cờ RIÊNG, tách hẳn đường chat ở trên (đường chat KHÔNG đổi, tests/providers/safety.test.ts giữ nguyên).
 * Chế độ làm việc CHO PHÉP công cụ ghi/chạy lệnh (đó là mục đích của nó) nhưng không bao giờ cho phép bỏ qua duyệt quyền:
 * mọi cờ bỏ-qua-quyền/nới sandbox vẫn bị cấm; token/khóa không được lên dòng lệnh. Dùng để kiểm lại đối số TRƯỚC KHI spawn (phòng thủ nhiều lớp).
 * ==================================================================================================================== */

/** Cờ cấm tuyệt đối trong chế độ làm việc (Claude + Codex). */
const AGENT_FORBIDDEN = new Set([
  "--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--dangerously-bypass-approvals-and-sandbox", "--dangerously-bypass-hook-trust",
  "--yolo", "--full-auto", "--approve-for-me", "--add-dir", "--plugin-dir", "--plugin-url", "--worktree", "-w", "--agents", "--settings", "--chrome",
  "--cloud", "--bg", "--background", "--remote-control", "--betas", "--permission-prompts", "--allow-account-switch", "--teleport", "--tmux",
]);
const AGENT_VALUE_FLAGS = new Set(["--model", "-m", "--effort", "--output-format", "--input-format", "--append-system-prompt", "--system-prompt", "--permission-prompt-tool", "--permission-mode", "--setting-sources", "--mcp-config", "-C", "--cd", "--color", "--disable", "--enable", "--allowedTools", "--allowed-tools", "-c", "--config", "-s", "--sandbox"]);
/** Khóa -c của Codex mà chế độ làm việc được đặt. */
const AGENT_CODEX_KEYS: Array<[RegExp, (v: string) => boolean]> = [
  [/^approval_policy$/, (v) => v === "never"],
  [/^model_reasoning_effort$/, (v) => /^[a-z]{2,12}$/.test(v)],
  [/^mcp_servers\.agent-island-cu\.(command|args|env_vars)$/, () => true],
  // Duyệt trước công cụ của RIÊNG máy chủ của app (Codex "never" từ chối mọi MCP nếu không có); chỉ đúng giá trị "approve", guard của app vẫn chặn từng hành động.
  [/^mcp_servers\.agent-island-cu\.default_tools_approval_mode$/, (v) => v === "approve"],
  [/^mcp_servers\.agent-island-cu\.tool_timeout_sec$/, (v) => /^\d{2,3}$/.test(v)],
];
/** Công cụ được cho phép trước (--allowedTools): chỉ MCP điều khiển máy của app, KHÔNG BAO GIỜ Bash/Edit/Write. */
const CU_ALLOW = /^mcp__agent-island-cu(__[a-z_]+)?$/;
/** Chuỗi trông như khóa/token trên dòng lệnh (kể cả trong JSON cấu hình MCP). */
const SECRET_ARG = /sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{12,}|(?<![A-Za-z0-9])[A-Fa-f0-9]{40,}(?![A-Za-z0-9])/;

/**
 * Lý do một danh sách đối số của CHẾ ĐỘ LÀM VIỆC nới quyền (rỗng = chấp nhận được).
 * `provider` quyết định bảng cờ: claude (stream-json hai chiều, duyệt qua `--permission-prompt-tool stdio`) hoặc codex (`exec --json`).
 */
export function agentUnsafeReasons(provider: ProviderId, args: readonly string[]): string[] {
  const out: string[] = [];
  let sawPrompt = false, sawApproval = false;
  let sandboxOk = provider === "claude";
  for (let i = 0; i < args.length; i++) {
    const raw = args[i]!;
    const eq = raw.startsWith("--") ? raw.indexOf("=") : -1;
    const flag = eq > 0 ? raw.slice(0, eq) : raw;
    const hasNext = eq <= 0 && i + 1 < args.length;
    const val = eq > 0 ? raw.slice(eq + 1) : args[i + 1];
    if (AGENT_FORBIDDEN.has(flag)) { out.push(`cờ bị cấm ${flag}`); if (hasNext && AGENT_VALUE_FLAGS.has(flag)) i++; continue; }
    if (flag === "--permission-mode") {
      // Chỉ acceptEdits (hoặc mặc định/manual). bypassPermissions/auto/dontAsk/plan bị chặn: auto/dontAsk tự quyết thay người dùng.
      if (val !== "acceptEdits" && val !== "default" && val !== "manual") out.push(`--permission-mode ${val ?? ""}`);
      if (hasNext) i++;
    } else if (flag === "--permission-prompt-tool") {
      if (val !== "stdio") out.push(`--permission-prompt-tool ${val ?? ""} (chỉ stdio)`); else sawPrompt = true;
      if (hasNext) i++;
    } else if (flag === "-s" || flag === "--sandbox") {
      if (val !== "read-only" && val !== "workspace-write") out.push(`sandbox ${val ?? ""} (chỉ read-only/workspace-write)`); else sandboxOk = true;
      if (hasNext) i++;
    } else if (flag === "--allowedTools" || flag === "--allowed-tools") {
      for (const x of list(val)) if (!CU_ALLOW.test(x)) out.push(`--allowedTools ${x} (chỉ công cụ điều khiển máy của app)`);
      if (hasNext) i++;
    } else if (flag === "--tools") {
      out.push("--tools (chế độ làm việc dùng bộ công cụ mặc định của Claude Code)");
      if (hasNext) i++;
    } else if (flag === "--mcp-config") {
      try {
        const j = JSON.parse(val ?? "") as { mcpServers?: Record<string, unknown> };
        const names = Object.keys(j.mcpServers ?? {});
        if (names.length === 0 || names.some((n) => n !== "agent-island-cu")) out.push(`--mcp-config chứa máy chủ lạ (${names.join(",")})`);
      } catch { out.push("--mcp-config không phải JSON do app dựng"); }
      if (hasNext) i++;
    } else if (flag === "-c" || flag === "--config") {
      const kv = unq(val ?? "");
      const j = kv.indexOf("=");
      const key = j < 0 ? kv : kv.slice(0, j).trim();
      const v = j < 0 ? "" : unq(kv.slice(j + 1).trim());
      const rule = AGENT_CODEX_KEYS.find(([re]) => re.test(key));
      if (!rule) out.push(`-c ${key} (khóa cấu hình không nằm trong danh sách cho phép)`);
      else if (!rule[1](v)) out.push(`-c ${key}=${v}`);
      else if (key === "approval_policy") sawApproval = true;
      if (hasNext) i++;
    } else if (/^--(?:disable|enable)$/.test(flag)) {
      if (flag === "--enable" && val === "computer_use") out.push("--enable computer_use");
      if (hasNext) i++;
    } else if (AGENT_VALUE_FLAGS.has(flag) && hasNext) i++;
  }
  if (provider === "claude" && !sawPrompt) out.push("thiếu --permission-prompt-tool stdio (duyệt quyền phải đi qua app)");
  if (provider === "codex" && !sawApproval) out.push('thiếu -c approval_policy="never"');
  if (provider === "codex" && !sandboxOk) out.push("thiếu -s read-only|workspace-write");
  // Lời nhắc hệ thống dài và cấu hình MCP (đã kiểm riêng) không phải nơi chứa khóa: quét phần còn lại + cả hai.
  const flat = args.filter((_, i) => !(i > 0 && args[i - 1] === "--append-system-prompt"));
  if (flat.some((a) => SECRET_ARG.test(a))) out.push("có chuỗi giống khóa/token trên dòng lệnh");
  return out;
}

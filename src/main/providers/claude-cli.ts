import type { ChatProvider, ModelInfo, RunRequest, StreamEvent } from "../../core/provider-types";
import type { AssistantSettings } from "../settings-fragments/assistant";
import { Detector, streamCli, transcript, type CliDeps, type ExecResult } from "./cli-base";
import { LOGIN_HINT } from "./errors";
import { buildModelList, CLAUDE_EFFORTS, DEFAULT_MODELS, isModelId } from "./models";
import { ClaudeStreamParser } from "./parse-claude";

/**
 * Provider Claude Code CLI (`claude -p`). Cờ kiểm chứng bằng `claude --help` (2.1.348).
 * An toàn: thư mục trung lập, TẮT mọi công cụ (`--tools ""`; chỉ bật WebSearch/WebFetch khi người dùng bật tra web),
 * không nạp MCP (`--strict-mcp-config` không kèm --mcp-config), tắt skill/lệnh gạch chéo, không lưu phiên,
 * AGENT_ISLAND_INTERNAL=1 để hook của Agent Island bỏ qua tiến trình này.
 * Phòng thủ nhiều lớp: ngoài `--tools ""`, công cụ ghi/chạy lệnh còn bị cấm tường minh (`--disallowedTools`, cờ có trong `claude --help` 2.1.348),
 * nên dù một bản CLI sau này đổi nghĩa của `--tools` thì Bash/Edit/Write… vẫn bị từ chối.
 * KHÔNG dùng: --permission-mode, --dangerously-skip-permissions, --add-dir, --mcp-config (xem providers/safety.ts, có test chặn).
 */
export const CLAUDE_DENY_TOOLS = "Bash,Edit,Write,NotebookEdit,Task,Agent,PowerShell,MultiEdit";
export interface ClaudeRunCfg { model?: string; effort?: string; system: string; web: boolean }

export function claudeArgs(c: ClaudeRunCfg): string[] {
  const web = "WebSearch,WebFetch";
  const args = ["-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose",
    "--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config",
    "--tools", c.web ? web : "", "--disallowedTools", CLAUDE_DENY_TOOLS, "--system-prompt", c.system];
  if (c.web) args.push("--allowedTools", web);
  if (c.model && isModelId(c.model)) args.push("--model", c.model);
  if (c.effort && (CLAUDE_EFFORTS as readonly string[]).includes(c.effort)) args.push("--effort", c.effort);
  return args;
}

/** `claude auth status --json` → {"loggedIn": bool, …} (thoát 1 khi chưa đăng nhập). Không gọi model, không tốn token. */
export function parseClaudeLogin(r: ExecResult): boolean | "unknown" {
  const i = r.out.indexOf("{");
  if (i < 0) return "unknown";
  const j = JSON.parse(r.out.slice(i, r.out.lastIndexOf("}") + 1)) as { loggedIn?: unknown };
  return typeof j.loggedIn === "boolean" ? j.loggedIn : "unknown";
}

export interface ProviderCtx {
  settings(): AssistantSettings & { web: boolean; legacyClaudeModel?: string };
  cwd(): string;
}

export function createClaudeProvider(ctx: ProviderCtx, deps: CliDeps = {}): ChatProvider & { refresh(): void } {
  const det = new Detector("claude", "claude", () => ctx.settings().claudePath, ["auth", "status", "--json"], parseClaudeLogin, deps);
  return {
    id: "claude",
    refresh: () => det.refresh(),
    detect: async () => (await det.get()).status,
    listModels: async (): Promise<ModelInfo[]> => {
      const s = ctx.settings();
      return buildModelList("claude", DEFAULT_MODELS.claude, s.modelOverrides.claude, s.customModels.filter((m) => m.provider === "claude"));
    },
    async *run(req: RunRequest): AsyncIterable<StreamEvent> {
      const s = ctx.settings();
      const { status, bin } = await det.getFast();
      if (!bin) { yield { t: "error", code: "not_installed", message: status.error ?? "Chưa cài Claude Code." }; return; }
      if (status.loggedIn === false) { yield { t: "error", code: "not_logged_in", message: "Claude Code chưa đăng nhập.", hint: LOGIN_HINT.claude }; return; }
      yield* streamCli({
        provider: "claude", bin, cwd: ctx.cwd(), timeoutMs: s.timeoutSec * 1000, signal: req.signal, deps,
        args: claudeArgs({ model: req.model, effort: req.effort, system: req.system ?? "", web: s.web }),
        stdin: transcript(req.messages),
        parser: new ClaudeStreamParser(),
      });
    },
  };
}

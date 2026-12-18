import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ChatProvider, ModelInfo, RunRequest, StreamEvent } from "../../core/provider-types";
import { Detector, streamCli, transcript, type CliDeps, type ExecResult } from "./cli-base";
import type { ProviderCtx } from "./claude-cli";
import { LOGIN_HINT } from "./errors";
import { buildModelList, isModelId, parseCodexCache, type ModelSpec } from "./models";
import { CodexStreamParser } from "./parse-codex";

/**
 * Provider Codex CLI (`codex exec`). Cờ kiểm chứng bằng `codex exec --help` (codex-cli 0.166.0) +
 * learn.chatgpt.com/docs/non-interactive-mode, learn.chatgpt.com/docs/config-file/config-reference.
 * An toàn: sandbox read-only, không hỏi duyệt (approval_policy="never" → lệnh bị sandbox chặn ghi), không tra web
 * (trừ khi bật), không nạp config/plugin/MCP/hook/rules của người dùng (--ignore-user-config, --ignore-rules, --disable …),
 * thư mục trung lập, không lưu phiên (--ephemeral), prompt qua stdin ("-").
 * Codex không có cờ system prompt: lời dặn hệ thống đi đầu stdin trong khối <instructions>.
 */
export interface CodexRunCfg { model?: string; effort?: string; web: boolean; cwd: string }

/**
 * Tính năng bị khóa (`codex features list`, 0.166.0). LƯU Ý đã kiểm: KHÔNG tắt được hẳn công cụ chạy lệnh —
 * `--disable shell_tool` chạy được nhưng `unified_exec` (đường chạy lệnh thứ hai) vẫn "true" dù `--disable unified_exec`.
 * Vì vậy an toàn của Codex dựa vào `-s read-only` + `approval_policy="never"` (không ghi, không mạng, không hỏi duyệt); xem providers/safety.ts.
 */
export const LOCKED_FEATURES = ["hooks", "plugins", "apps", "browser_use", "computer_use", "memories"];
const LEVEL = /^[a-z]{2,12}$/;

export function codexArgs(c: CodexRunCfg): string[] {
  const args = ["exec", "--json", "--color", "never", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules",
    "-s", "read-only", "-C", c.cwd, "-c", 'approval_policy="never"', "-c", `web_search="${c.web ? "live" : "disabled"}"`];
  for (const f of LOCKED_FEATURES) args.push("--disable", f);
  if (c.model && isModelId(c.model)) args.push("-m", c.model);
  if (c.effort && LEVEL.test(c.effort)) args.push("-c", `model_reasoning_effort="${c.effort}"`);
  args.push("-");
  return args;
}

export function codexStdin(system: string | undefined, messages: RunRequest["messages"]): string {
  const body = transcript(messages);
  return system ? `<instructions>\n${system}\n</instructions>\n\n${body}` : body;
}

/** `codex login status` → "Logged in using …" (thoát 0) / "Not logged in" (thoát 1). */
export function parseCodexLogin(r: ExecResult): boolean | "unknown" {
  if (/not logged in/i.test(r.out)) return false;
  if (r.code === 0 && /logged in/i.test(r.out)) return true;
  return "unknown";
}

const codexHome = () => process.env.CODEX_HOME || join(homedir(), ".codex");

export function readCodexCache(file = join(codexHome(), "models_cache.json")): ModelSpec[] {
  try {
    if (statSync(file).size > 8 * 1024 * 1024) return [];
    return parseCodexCache(JSON.parse(readFileSync(file, "utf8")));
  } catch { return []; }
}

export function createCodexProvider(ctx: ProviderCtx, deps: CliDeps & { readCache?: () => ModelSpec[] } = {}): ChatProvider & { refresh(): void } {
  const det = new Detector("codex", "codex", () => ctx.settings().codexPath, ["login", "status"], parseCodexLogin, deps);
  const models = async (): Promise<ModelInfo[]> => {
    const s = ctx.settings();
    return buildModelList("codex", (deps.readCache ?? readCodexCache)(), s.modelOverrides.codex, s.customModels.filter((m) => m.provider === "codex"));
  };
  return {
    id: "codex",
    refresh: () => det.refresh(),
    detect: async () => (await det.get()).status,
    listModels: models,
    /** `codex exec` không có chế độ bền vững: khởi động trước chỉ là dò CLI/đăng nhập (không tốn token) để lượt đầu không phải chờ hai lần chạy lệnh. */
    async warm() { await det.get(); },
    async *run(req: RunRequest): AsyncIterable<StreamEvent> {
      const s = ctx.settings();
      const { status, bin } = await det.getFast();
      if (!bin) { yield { t: "error", code: "not_installed", message: status.error ?? "Chưa cài Codex." }; return; }
      // Codex chưa đăng nhập sẽ thử kết nối lại ~10 lần rồi mới báo lỗi: chặn sớm.
      if (status.loggedIn === false) { yield { t: "error", code: "not_logged_in", message: "Codex chưa đăng nhập.", hint: LOGIN_HINT.codex }; return; }
      // Effort chỉ gửi khi model hỗ trợ (nếu biết danh sách mức của model đó).
      let effort = req.effort;
      if (effort) {
        const m = (await models()).find((x) => x.id === req.model);
        if (m?.effortLevels && !m.effortLevels.includes(effort)) effort = undefined;
      }
      req.trace?.("sent", { warm: false, fresh: true });
      yield* streamCli({
        provider: "codex", bin, cwd: ctx.cwd(), timeoutMs: s.timeoutSec * 1000, signal: req.signal, deps,
        args: codexArgs({ model: req.model, effort, web: s.web, cwd: ctx.cwd() }),
        stdin: codexStdin(req.system, req.messages),
        parser: new CodexStreamParser(),
      });
    },
  };
}

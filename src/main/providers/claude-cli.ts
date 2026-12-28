import type { ChatProvider, ModelInfo, RunRequest, StreamEvent, WarmRequest } from "../../core/provider-types";
import type { AssistantSettings } from "../settings-fragments/assistant";
import { Detector, childEnv, streamCli, transcript, type CliDeps, type ExecResult } from "./cli-base";
import { LiveSession, type LiveSpec } from "./claude-live";
import { LOGIN_HINT } from "./errors";
import { claudeEffortFor } from "../../core/model-effort";
import { buildModelList, DEFAULT_CLAUDE_MODEL, DEFAULT_EFFORT, DEFAULT_MODELS, isModelId } from "./models";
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
  const effort = claudeEffortFor(c.model, c.effort);
  if (effort) args.push("--effort", effort);
  return args;
}

/**
 * Đối số cho tiến trình bền vững của chế độ nói trực tiếp: Y HỆT claudeArgs (cùng rào an toàn: không công cụ, không MCP, không lưu phiên)
 * cộng `--input-format stream-json` (đã kiểm `claude --help` 2.1.348). Model KHÔNG nằm ở đây: LiveSession thêm `--model` lúc dựng và đổi bằng set_model.
 */
export function claudeLiveArgs(c: ClaudeRunCfg): string[] {
  return [...claudeArgs({ ...c, model: undefined }), "--input-format", "stream-json"];
}

/** `claude auth status --json` → {"loggedIn": bool, …} (thoát 1 khi chưa đăng nhập). Không gọi model, không tốn token. */
export function parseClaudeLogin(r: ExecResult): boolean | "unknown" {
  const i = r.out.indexOf("{");
  if (i < 0) return "unknown";
  const j = JSON.parse(r.out.slice(i, r.out.lastIndexOf("}") + 1)) as { loggedIn?: unknown };
  return typeof j.loggedIn === "boolean" ? j.loggedIn : "unknown";
}

type LiveSessionDeps = NonNullable<ConstructorParameters<typeof LiveSession>[0]>;

export interface ProviderCtx {
  settings(): AssistantSettings & { web: boolean; legacyClaudeModel?: string };
  cwd(): string;
}

/** Tắt tiến trình bền vững (về lại mỗi lượt một `claude -p`): AGENT_ISLAND_LIVE_PERSIST=0. */
const livePersistOn = () => process.env.AGENT_ISLAND_LIVE_PERSIST !== "0";
const BROKEN_MS = 10 * 60_000;

export function createClaudeProvider(ctx: ProviderCtx, deps: CliDeps & { liveSpawn?: LiveSessionDeps["spawn"]; liveIdleMs?: number; liveStallMs?: number } = {}): ChatProvider & { refresh(): void } {
  const det = new Detector("claude", "claude", () => ctx.settings().claudePath, ["auth", "status", "--json"], parseClaudeLogin, deps);
  // Mỗi kiểu trò chuyện một tiến trình giữ sống: lời nhắc của gõ chữ và giọng nói khác nhau, dùng chung thì đổi qua lại là phải dựng lại.
  const session = (stallMs?: number) => new LiveSession({ spawn: deps.liveSpawn, idleMs: deps.liveIdleMs, stallMs, log: deps.log });
  // Gõ chữ chỉ có hạn chung (timeoutSec): nghĩ lâu hoặc tra web có thể im hơn 60 giây mà không hỏng. Giọng nói thì im lâu là treo.
  const lives = { voice: session(deps.liveStallMs), text: session(deps.liveStallMs ?? Number.POSITIVE_INFINITY) };
  // CLI quá cũ không hiểu --input-format (hoặc bản lỗi): lần đầu thất bại → dùng lại cách cũ một lúc, không thử đi thử lại.
  let brokenUntil = 0;
  const now = () => (deps.now ?? Date.now)();
  /** Model/effort thật sự gửi cho CLI: trống → mặc định tiết kiệm của trợ lý (claudeEffortFor bỏ effort với Haiku). */
  const chosen = (r: { model?: string; effort?: string }) => ({ model: r.model || DEFAULT_CLAUDE_MODEL, effort: r.effort || DEFAULT_EFFORT });
  const liveSpec = (bin: NonNullable<Awaited<ReturnType<Detector["getFast"]>>["bin"]>, s: ReturnType<ProviderCtx["settings"]>, r: { model?: string; effort?: string; system: string }): LiveSpec => {
    const c = chosen(r);
    const cfg = { effort: claudeEffortFor(c.model, c.effort), system: r.system, web: s.web };
    return {
      key: JSON.stringify([bin.exe, bin.prefixArgs ?? [], ctx.cwd(), cfg.effort ?? "", r.system, s.web]),
      exe: bin.exe, args: [...(bin.prefixArgs ?? []), ...claudeLiveArgs(cfg)], cwd: ctx.cwd(), env: childEnv(bin),
      model: isModelId(c.model) ? c.model : "",
    };
  };
  const oneShot = (req: RunRequest, s: ReturnType<ProviderCtx["settings"]>, bin: NonNullable<Awaited<ReturnType<Detector["getFast"]>>["bin"]>) => (req.trace?.("sent", { warm: false, fresh: true }), streamCli({
    provider: "claude", bin, cwd: ctx.cwd(), timeoutMs: s.timeoutSec * 1000, signal: req.signal, deps,
    args: claudeArgs({ ...chosen(req), system: req.system ?? "", web: s.web }),
    stdin: transcript(req.messages),
    parser: new ClaudeStreamParser(),
  }));
  return {
    id: "claude",
    refresh: () => det.refresh(),
    async warm(w: WarmRequest) {
      if (!livePersistOn() || now() < brokenUntil) { await det.get(); return; }
      const { status, bin } = await det.getFast();
      if (!bin || status.loggedIn === false) return;
      lives[w.live ?? "voice"].warm(liveSpec(bin, ctx.settings(), w), w.convId);
    },
    // Hết nói chuyện: chỉ tắt tiến trình giọng nói; thoát app (force): tắt cả hai.
    endLive: (force?: boolean) => { lives.voice.close(force); if (force) lives.text.close(true); },
    detect: async () => (await det.get()).status,
    detectFast: async () => (await det.getFast()).status,
    listModels: async (): Promise<ModelInfo[]> => {
      const s = ctx.settings();
      return buildModelList("claude", DEFAULT_MODELS.claude, s.modelOverrides.claude, s.customModels.filter((m) => m.provider === "claude"));
    },
    async *run(req: RunRequest): AsyncIterable<StreamEvent> {
      const s = ctx.settings();
      const { status, bin } = await det.getFast();
      if (!bin) { yield { t: "error", code: "not_installed", message: status.error ?? "Chưa cài Claude Code." }; return; }
      if (status.loggedIn === false) { yield { t: "error", code: "not_logged_in", message: "Claude Code chưa đăng nhập.", hint: LOGIN_HINT.claude }; return; }
      if (req.live && livePersistOn() && now() >= brokenUntil) {
        const msgs = req.messages.filter((m) => m.content.trim());
        const last = msgs.at(-1);
        if (last) {
          let sawDelta = false;
          const t = req.trace;
          for await (const ev of lives[req.live].run(liveSpec(bin, s, { model: req.model, effort: req.effort, system: req.system ?? "" }), {
            convId: req.convId, messages: msgs, fullText: transcript(msgs), deltaText: last.content,
            signal: req.signal, timeoutMs: s.timeoutSec * 1000, trace: t,
          })) {
            if (ev.t === "delta") sawDelta = true;
            // Chết ngay từ đầu cả hai lần (cờ không được hỗ trợ…): quay về cách cũ cho lượt này và một lúc sau đó.
            if (ev.t === "error" && ev.code === "failed" && !sawDelta && !req.signal.aborted) {
              brokenUntil = now() + BROKEN_MS;
              deps.log?.(`[claude] tiến trình bền vững lỗi (${ev.message}); dùng chế độ mỗi lượt một tiến trình trong 10 phút`);
              for await (const e2 of oneShot(req, s, bin)) if (e2.t !== "start") yield e2;
              return;
            }
            yield ev;
          }
          return;
        }
      }
      yield* oneShot(req, s, bin);
    },
  };
}

import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ChatProvider, ModelInfo, RunRequest, StreamEvent, WarmRequest } from "../../core/provider-types";
import { childEnv, Detector, streamCli, transcript, type CliDeps, type ExecResult } from "./cli-base";
import { CodexLive, CodexLiveDown, type CodexLiveDeps, type CodexLiveSpec } from "./codex-live";
import type { ProviderCtx } from "./claude-cli";
import { LOGIN_HINT } from "./errors";
import { balancedCodexModel, buildModelList, DEFAULT_EFFORT, isModelId, parseCodexCache, type ModelSpec } from "./models";
import { CodexStreamParser } from "./parse-codex";

/**
 * Provider Codex CLI (`codex exec`). Cờ kiểm chứng bằng `codex exec --help` (codex-cli 0.166.0) +
 * learn.chatgpt.com/docs/non-interactive-mode, learn.chatgpt.com/docs/config-file/config-reference.
 * An toàn: sandbox read-only, không hỏi duyệt (approval_policy="never" → lệnh bị sandbox chặn ghi), không tra web
 * (trừ khi bật), không nạp config/plugin/MCP/hook/rules của người dùng (--ignore-user-config, --ignore-rules, --disable …),
 * thư mục trung lập, không lưu phiên (--ephemeral), prompt qua stdin ("-").
 * Trò chuyện (gõ và nói) đi qua phiên giữ sống ở codex-live.ts, cùng quyền; `exec` là đường lùi và dùng cho việc một lần.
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
/** Phiên giữ sống không khởi động được: dùng `codex exec` chừng này rồi mới thử lại. */
const BROKEN_MS = 10 * 60_000;

export function codexArgs(c: CodexRunCfg): string[] {
  const args = ["exec", "--json", "--color", "never", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules",
    "-s", "read-only", "-C", c.cwd, "-c", 'approval_policy="never"', "-c", `web_search="${c.web ? "live" : "disabled"}"`];
  for (const f of LOCKED_FEATURES) args.push("--disable", f);
  if (c.model && isModelId(c.model)) args.push("-m", c.model);
  if (c.effort && LEVEL.test(c.effort)) args.push("-c", `model_reasoning_effort="${c.effort}"`);
  args.push("-");
  return args;
}

/**
 * Đối số của `codex app-server` cho trò chuyện: cùng tính năng bị khóa và cùng cách tra web như `exec`; sandbox/approval đặt trong thread/start
 * (providers/codex-live.ts). `notify` của người dùng tắt để câu chat không gọi chương trình báo của họ.
 */
export function codexServerChatArgs(web: boolean): string[] {
  return ["app-server", ...LOCKED_FEATURES.flatMap((f) => ["--disable", f]), "-c", `web_search="${web ? "live" : "disabled"}"`, "-c", "notify=[]"];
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

/**
 * Người dùng có luật chạy lệnh riêng (`~/.codex/rules/*.rules`, vd từ "always allow")? Codex cho lệnh khớp luật "allow" chạy NGOÀI sandbox; `exec` có
 * `--ignore-rules` nhưng `app-server` (0.166.0) không có cờ tương đương → có luật thì trò chuyện dùng `exec`. Không đọc được thư mục (khác "không có") cũng coi là có.
 */
export function hasCodexRules(dir = join(codexHome(), "rules")): boolean {
  try { return readdirSync(dir, { recursive: true }).some((f) => /\.rules$/i.test(String(f))); } catch (e) { return (e as NodeJS.ErrnoException).code !== "ENOENT"; }
}

export function readCodexCache(file = join(codexHome(), "models_cache.json")): ModelSpec[] {
  try {
    if (statSync(file).size > 8 * 1024 * 1024) return [];
    return parseCodexCache(JSON.parse(readFileSync(file, "utf8")));
  } catch { return []; }
}

/** Model Codex cân bằng theo cache của CLI trên máy này ("" nếu chưa có cache). Dùng cho chế độ làm việc (giao việc thật). */
export const defaultCodexModel = (): string => balancedCodexModel(readCodexCache());
/** Model Codex tầng sâu (lựa chọn "Model mạnh" của việc làm thật); "" = để CLI tự chọn. */
export const deepCodexModel = (): string => readCodexCache().find((m) => m.tier === "deep")?.id ?? "";

export function createCodexProvider(ctx: ProviderCtx, deps: CliDeps & { readCache?: () => ModelSpec[]; live?: CodexLiveDeps; hasRules?: () => boolean } = {}): ChatProvider & { refresh(): void } {
  const det = new Detector("codex", "codex", () => ctx.settings().codexPath, ["login", "status"], parseCodexLogin, deps);
  const models = async (): Promise<ModelInfo[]> => {
    const s = ctx.settings();
    return buildModelList("codex", (deps.readCache ?? readCodexCache)(), s.modelOverrides.codex, s.customModels.filter((m) => m.provider === "codex"));
  };
  // Như Claude: mỗi kiểu trò chuyện một phiên giữ sống (lời nhắc khác nhau).
  const session = () => new CodexLive({ log: deps.log, ...deps.live });
  const lives = { voice: session(), text: session() };
  let brokenUntil = 0;
  const now = () => (deps.now ?? Date.now)();
  const liveOn = () => process.env.AGENT_ISLAND_LIVE_PERSIST !== "0" && now() >= brokenUntil && !(deps.hasRules ?? hasCodexRules)();
  /** Mức suy nghĩ chỉ gửi khi model hỗ trợ (nếu biết danh sách mức của model đó). */
  const effortFor = async (model: string | undefined, effort: string | undefined): Promise<string | undefined> => {
    if (!effort || !LEVEL.test(effort)) return undefined;
    const m = (await models()).find((x) => x.id === model);
    return m?.effortLevels && !m.effortLevels.includes(effort) ? undefined : effort;
  };
  /** Model/effort thật sự gửi cho CLI: trống → dòng model cân bằng ở mức medium (xem models.ts). */
  const chosen = async (model: string | undefined, effort: string | undefined) => {
    const m = model || balancedCodexModel(await models());
    return { model: m, effort: await effortFor(m, effort || DEFAULT_EFFORT) };
  };
  const liveSpec = (bin: NonNullable<Awaited<ReturnType<Detector["getFast"]>>["bin"]>, r: { model?: string; effort?: string; system: string }): CodexLiveSpec => ({
    exe: bin.exe, args: [...(bin.prefixArgs ?? []), ...codexServerChatArgs(ctx.settings().web)], cwd: ctx.cwd(), env: childEnv(bin),
    system: r.system, model: r.model && isModelId(r.model) ? r.model : "", effort: r.effort ?? "",
  });
  return {
    id: "codex",
    refresh: () => det.refresh(),
    detect: async () => (await det.get()).status,
    detectFast: async () => (await det.getFast()).status,
    listModels: models,
    /** Dựng tiến trình và mở thread trước; không gửi câu nào nên không tốn token. */
    async warm(w: WarmRequest) {
      const { status, bin } = await det.getFast();
      if (!bin || status.loggedIn === false || !liveOn()) return;
      await lives[w.live ?? "voice"].warm(liveSpec(bin, { ...w, ...(await chosen(w.model, w.effort)) }), w.convId);
    },
    endLive: (force?: boolean) => { lives.voice.close(force); if (force) lives.text.close(true); },
    async *run(req: RunRequest): AsyncIterable<StreamEvent> {
      const s = ctx.settings();
      const { status, bin } = await det.getFast();
      if (!bin) { yield { t: "error", code: "not_installed", message: status.error ?? "Chưa cài Codex." }; return; }
      // Codex chưa đăng nhập sẽ thử kết nối lại ~10 lần rồi mới báo lỗi: chặn sớm.
      if (status.loggedIn === false) { yield { t: "error", code: "not_logged_in", message: "Codex chưa đăng nhập.", hint: LOGIN_HINT.codex }; return; }
      const { model, effort } = await chosen(req.model, req.effort);
      const msgs = req.messages.filter((m) => m.content.trim());
      const last = msgs.at(-1);
      let started = false;
      if (req.live && last && liveOn()) {
        try {
          for await (const ev of lives[req.live].run(liveSpec(bin, { model, effort, system: req.system ?? "" }), {
            convId: req.convId, messages: msgs, fullText: transcript(msgs), deltaText: last.content, signal: req.signal, timeoutMs: s.timeoutSec * 1000, trace: req.trace,
          })) { started = true; yield ev; }
          return;
        } catch (e) {
          if (!(e instanceof CodexLiveDown)) throw e;
          if (e.broken) brokenUntil = now() + BROKEN_MS;
          deps.log?.(`[codex] phiên giữ sống không dùng được (${e.message}); trả lời bằng codex exec`);
        }
      }
      req.trace?.("sent", { warm: false, fresh: true });
      for await (const ev of streamCli({
        provider: "codex", bin, cwd: ctx.cwd(), timeoutMs: s.timeoutSec * 1000, signal: req.signal, deps,
        args: codexArgs({ model: req.model, effort, web: s.web, cwd: ctx.cwd() }),
        stdin: codexStdin(req.system, req.messages),
        parser: new CodexStreamParser(),
      })) if (!(started && ev.t === "start")) yield ev;
    },
  };
}

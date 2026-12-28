import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FeatureContext } from "../ipc-registry";
import type { MainModule } from "../modules/host";
import { fragmentOf } from "../settings-fragments";
import codexSettings from "../settings-fragments/codex";
import { SPOOL_FILE } from "../paths";
import { codexDeadSessions, codexRunning, readCodexUsage } from "../../adapters/codex-sessions";
import { codexHookSource, codexStatus, defaultPaths, installCodex, installedHook, NoCodexError, syncHookFile, uninstallCodex } from "../../cli/codex-cli";
import { CodexHooksError, type CodexHooksStatus } from "../../cli/codex-hooks-config";
import { findNode } from "../../cli/node-detect";
import { deployPsHook, PS_HOOK_NAME, psHookPath, psQuotable } from "../../cli/ps-hook";
import { liveCodexWindows } from "../../core/codex-usage";
import type { UsageWindow } from "../../core/usage";

/**
 * Feature "codex" — Agent C. Kênh IPC (tiền tố codex:, KHÔNG dùng lại codex:install/codex:uninstall cũ trong index.ts):
 *   codex:status          → CodexStatusView
 *   codex:hooks-install   (permissions: boolean) → CodexActionResult
 *   codex:hooks-uninstall → CodexActionResult
 *   codex:test            → CodexTestResult  (mô phỏng một phiên qua hook thật → server của app)
 *   codex:usage           → CodexUsageView
 * Sự kiện: codex:changed (gửi mọi cửa sổ sau khi cài/gỡ).
 */

export interface CodexStatusView {
  platform: NodeJS.Platform;
  codexDir: string;
  dirExists: boolean;
  /** Phiên bản `codex --version`; null = không tìm thấy lệnh codex trên PATH. */
  cliVersion: string | null;
  hooks: CodexHooksStatus;
  hookFile: boolean;
  node: boolean;
  /** Không có Node.js (Windows): hook chạy bằng hook.ps1 (PowerShell có sẵn của Windows). */
  psHook?: boolean;
  /** Hook đã cài đang gọi `node` mà không có Node.js: hiện KHÔNG chạy được, cần cài lại (hoặc cài Node.js). */
  needsNode?: boolean;
  /** Không có Node.js nhưng bấm Cài/Cài lại là hook chạy được bằng hook.ps1. */
  psAvailable?: boolean;
  approveFromIsland: boolean;
}
export type CodexActionResult =
  | { ok: true; changed: boolean; backup: string | null; nodeMissing?: boolean }
  | { ok: false; error: "no-codex" | "bad-json" | "busy" | "failed"; message: string };
export interface CodexTestStep { id: "codex" | "hooks" | "node" | "deliver"; ok: boolean; detail?: string }
export interface CodexTestResult { ok: boolean; steps: CodexTestStep[]; sessionId?: string }
export interface CodexUsageView { windows: UsageWindow[]; at?: number; context?: number; codexRunning?: boolean; disabled?: boolean; readAt: number }

const VERSION_TTL = 5 * 60_000;
let versionCache: { at: number; v: string | null } | null = null;
let nodeCache: { at: number; cmd: string | null } | null = null;
let lastUsage: CodexUsageView | null = null;
let busy = false;

/** `codex --version` (lệnh cố định, không có dữ liệu người dùng; Windows cần shell vì codex là .cmd của npm). */
function cliVersion(): Promise<string | null> {
  if (versionCache && Date.now() - versionCache.at < VERSION_TTL) return Promise.resolve(versionCache.v);
  return new Promise((done) => {
    execFile("codex", ["--version"], { timeout: 8000, windowsHide: true, shell: process.platform === "win32" }, (err, stdout) => {
      const m = /codex(?:-cli)?\s+v?([\w.-]+)/i.exec(String(stdout ?? ""));
      const v = err ? null : m?.[1] ?? (String(stdout).trim().slice(0, 40) || null);
      versionCache = { at: Date.now(), v };
      done(v);
    });
  });
}

function nodeCommandPath(): string | null {
  if (!nodeCache || Date.now() - nodeCache.at > VERSION_TTL) nodeCache = { at: Date.now(), cmd: findNode() };
  return nodeCache.cmd;
}
const nodeOk = (): boolean => nodeCommandPath() !== null;

/**
 * Trạng thái hook kèm thực tế chạy được: hook gọi `node` mà không có Node.js thì coi như cần cài lại (needsNode). psHook = đang dùng hook.ps1,
 * hoặc chưa cài hook và khi cài sẽ dùng nó; psAvailable = không có Node.js nhưng hook.ps1 dùng được.
 */
function hookHealth(p: ReturnType<typeof defaultPaths>): { hooks: CodexHooksStatus; node: boolean; psHook: boolean; needsNode: boolean; psAvailable: boolean } {
  const hooks = codexStatus(p);
  const node = nodeOk();
  const installed = hooks.state === "on" || hooks.state === "partial";
  const psAvailable = !node && process.platform === "win32" && psQuotable(join(p.dataDir, PS_HOOK_NAME));
  if (installed && !node && !hooks.powershell) return { hooks: { ...hooks, outdated: true }, node, psHook: false, needsNode: true, psAvailable };
  return { hooks, node, psHook: !!hooks.powershell || psAvailable, needsNode: false, psAvailable };
}

export async function status(approveFromIsland: boolean): Promise<CodexStatusView> {
  const p = defaultPaths();
  const { hooks, node, psHook, needsNode, psAvailable } = hookHealth(p);
  return {
    platform: process.platform,
    codexDir: p.codexDir,
    dirExists: existsSync(p.codexDir),
    cliVersion: await cliVersion(),
    hooks,
    hookFile: existsSync(installedHook(p)),
    node,
    ...(psHook && !node ? { psHook: true } : {}),
    ...(needsNode ? { needsNode: true } : {}),
    ...(psAvailable ? { psAvailable: true } : {}),
    approveFromIsland,
  };
}

function action(fn: () => CodexActionResult): CodexActionResult {
  if (busy) return { ok: false, error: "busy", message: "busy" };
  busy = true;
  try { return fn(); }
  catch (e) {
    const message = (e as Error).message;
    if (e instanceof NoCodexError) return { ok: false, error: "no-codex", message };
    if (e instanceof CodexHooksError) return { ok: false, error: "bad-json", message };
    return { ok: false, error: "failed", message };
  } finally { busy = false; }
}

/* ------------------------------------------------------------ Kiểm tra kết nối */

/** Chạy hook với một payload; luôn kết thúc (hook tự thoát; phòng hờ 6 s, 15 s với PowerShell). Spawn bằng mảng tham số, không qua shell. */
export function runHookOnce(hook: string, payload: Record<string, unknown>, nodeCmd = "node"): Promise<number | null> {
  return new Promise((done) => {
    let finished = false;
    const end = (c: number | null) => { if (!finished) { finished = true; done(c); } };
    try {
      const ps = /\.ps1$/i.test(hook);
      const [cmd, args] = ps ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", hook]] : [nodeCmd, [hook]];
      const p = spawn(cmd as string, [...(args as string[]), "--source", "codex"], { windowsHide: true, stdio: ["pipe", "ignore", "ignore"], env: { ...process.env, AGENT_ISLAND_INTERNAL: "" } });
      const t = setTimeout(() => { p.kill(); end(null); }, ps ? 15_000 : 6000);
      p.on("error", () => { clearTimeout(t); end(null); });
      p.on("close", (c) => { clearTimeout(t); end(c); });
      p.stdin.on("error", () => { /* hook đã thoát */ });
      p.stdin.end(JSON.stringify(payload));
    } catch { end(null); }
  });
}

/** Chuỗi sự kiện giả một phiên Codex ngắn, đủ các trường bắt buộc của schema Codex. */
export function testPayloads(sessionId: string, cwd: string): Record<string, unknown>[] {
  const b = { session_id: sessionId, cwd, transcript_path: null, model: "agent-island-test", permission_mode: "default", turn_id: "test-turn" };
  return [
    { ...b, hook_event_name: "SessionStart", source: "startup" },
    { ...b, hook_event_name: "UserPromptSubmit", prompt: "Agent Island: kiểm tra kết nối Codex" },
    { ...b, hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "test-1", tool_input: { command: "echo agent-island" } },
    { ...b, hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "test-1", tool_input: { command: "echo agent-island" }, tool_response: { exit_code: 0 } },
    { ...b, hook_event_name: "Stop", last_assistant_message: "OK", stop_hook_active: false },
  ];
}

export async function connectionTest(deps: { spoolFile?: string; endDelayMs?: number; received?: (sessionId: string) => boolean | Promise<boolean> } = {}): Promise<CodexTestResult> {
  const p = defaultPaths();
  const steps: CodexTestStep[] = [];
  const version = await cliVersion();
  steps.push({ id: "codex", ok: existsSync(p.codexDir) || !!version, ...(version ? { detail: version } : {}) });
  const { hooks: st, node, psHook } = hookHealth(p);
  steps.push({ id: "hooks", ok: st.state === "on" && !st.outdated, detail: st.outdated ? "outdated" : st.state });
  steps.push({ id: "node", ok: node || psHook, ...(psHook ? { detail: "powershell" } : {}) });
  if (!node && !psHook) return { ok: false, steps };

  // Ưu tiên bản hook đã cài (đúng thứ Codex sẽ chạy); chưa cài thì dùng bản trong app.
  let hook: string;
  try {
    const ps1 = join(p.dataDir, PS_HOOK_NAME);
    if (psHook) hook = existsSync(ps1) ? ps1 : psHookPath(codexHookSource());
    else hook = existsSync(installedHook(p)) ? installedHook(p) : codexHookSource();
  }
  catch (e) { steps.push({ id: "deliver", ok: false, detail: (e as Error).message }); return { ok: false, steps }; }
  const sessionId = `agent-island-test-${randomBytes(4).toString("hex")}`;
  const payloads = testPayloads(sessionId, join(p.dataDir, "codex-test"));
  for (const pl of payloads) {
    const code = await runHookOnce(hook, pl, nodeCommandPath() ?? "node");
    if (code !== 0) { steps.push({ id: "deliver", ok: false, detail: `exit ${code}` }); return { ok: false, steps, sessionId }; }
  }
  // Hook ghi spool khi không gửi được tới app → id thử nằm trong spool = app không nhận.
  let spooled = false;
  try { spooled = readFileSync(deps.spoolFile ?? SPOOL_FILE, "utf8").includes(sessionId); } catch { /* không có spool = đã gửi được */ }
  // hook.ps1/hook.js luôn thoát 0: không có trong spool chưa chắc đã tới nơi (vd. PowerShell bị chính sách chặn ngầm) → hỏi kho phiên của app.
  const missing = !spooled && !!deps.received && !(await deps.received(sessionId));
  const failure = spooled ? "spool" : missing ? "not-received" : undefined;
  steps.push({ id: "deliver", ok: !failure, ...(failure ? { detail: failure } : {}) });
  // Đóng phiên giả sau vài giây (để kịp thấy trên island).
  if (!failure) setTimeout(() => { void runHookOnce(hook, { ...payloads[0], hook_event_name: "SessionEnd", reason: "other" }, nodeCommandPath() ?? "node"); }, deps.endDelayMs ?? 6000).unref?.();
  return { ok: steps.every((s) => s.ok || s.id === "hooks"), steps, sessionId };
}

/* ------------------------------------------------------------------ IPC */

async function readUsageNow(): Promise<CodexUsageView> {
  const now = Date.now();
  const u = readCodexUsage();
  lastUsage = { windows: u ? liveCodexWindows(u.windows, now) : [], ...(u?.at ? { at: u.at } : {}), ...(u?.context !== undefined ? { context: u.context } : {}), codexRunning: await codexRunning(), readAt: now };
  return lastUsage;
}

export function register(ctx: FeatureContext): void {
  // Giữ bản hook đã cài luôn là bản mới nhất của app (nội dung đổi không làm đổi lệnh → không phải tin cậy lại).
  try {
    const p = defaultPaths();
    if (existsSync(installedHook(p))) syncHookFile(codexHookSource(), installedHook(p));
    // hook.ps1 (máy không có Node.js) cũng được cập nhật theo app; dùng chung cho Claude Code và Codex.
    if (existsSync(join(p.dataDir, PS_HOOK_NAME))) deployPsHook(codexHookSource(), p.dataDir);
  }
  catch (e) { ctx.log(`không cập nhật được codex-hook.js: ${(e as Error).message}`); }

  const changed = () => ctx.broadcast("codex:changed");
  ctx.handle("codex:status", () => status(!!ctx.settings().approveFromIsland));
  ctx.handle("codex:hooks-install", (_e, permissions: unknown): CodexActionResult => {
    if (typeof permissions !== "boolean") return { ok: false, error: "failed", message: "invalid" };
    const r = action(() => { const x = installCodex({ permissions }); return { ok: true, changed: x.changed, backup: x.backup, ...(x.nodeMissing ? { nodeMissing: true } : {}) }; });
    if (r.ok) changed();
    return r;
  });
  ctx.handle("codex:hooks-uninstall", (): CodexActionResult => {
    const r = action(() => ({ ok: true, ...uninstallCodex() }));
    if (r.ok) changed();
    return r;
  });
  ctx.handle("codex:test", async (): Promise<CodexTestResult> => {
    if (busy) return { ok: false, steps: [] };
    busy = true;
    try { return await connectionTest({ received: async (id) => (await import("../app/context")).store.get(id) !== undefined }); } finally { busy = false; }
  });
  ctx.handle("codex:usage", async (): Promise<CodexUsageView> => {
    if (!fragmentOf(ctx.settings(), codexSettings).readUsage) return { windows: [], disabled: true, readAt: Date.now() };
    return lastUsage && Date.now() - lastUsage.readAt < 30_000 ? lastUsage : readUsageNow();
  });
}

/** Cho người tích hợp: id phiên Codex nên kết thúc (gọi trong vòng quét định kỳ của index.ts). */
export async function codexSessionsToEnd(sessions: Parameters<typeof codexDeadSessions>[0], quietMin: number, now = Date.now()): Promise<string[]> {
  if (!sessions.some((s) => s.source === "codex" && s.state !== "ended")) return [];
  const running = lastUsage && now - lastUsage.readAt < 90_000 ? lastUsage.codexRunning : await codexRunning();
  return codexDeadSessions(sessions, { now, codexRunning: running, quietMs: quietMin * 60_000 });
}

/* ------------------------------------------------------------- Module nền */

const USAGE_EVERY = 60_000;
let timer: ReturnType<typeof setInterval> | null = null;

/** Module "codex": đọc giới hạn dùng (chỉ số) mỗi 60 s, đưa vào snapshot.data.codex cho island. */
export const mainModule: MainModule = {
  id: "codex",
  requiredPermissions: [],
  start(ctx) {
    let failures = 0;
    const tick = async () => {
      try {
        if (!fragmentOf(ctx.settings(), codexSettings).readUsage) { ctx.setData({ usage: null }); return; }
        ctx.setData({ usage: await readUsageNow() });
        failures = 0;
      } catch (e) {
        if (++failures === 3) ctx.log(`không đọc được giới hạn dùng Codex: ${(e as Error).message}`);
      }
    };
    void tick();
    timer = setInterval(() => void tick(), USAGE_EVERY);
  },
  stop() {
    if (timer) clearInterval(timer);
    timer = null;
  },
};

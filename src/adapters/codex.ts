import { normalizeHook, summarizeTool, type HookEnvelope, type NormalizeOptions } from "./hooks";
import { permissionExtras, redactLines, type DiffLine, type PermissionExtras, MAX_DIFF_LINES } from "../core/permission-info";
import { redact, shorten } from "../core/redact";
import type { AgentEvent, HostInfo } from "../core/types";

/**
 * Adapter Codex: payload hook của Codex (cùng khung với Claude Code, kiểm trên codex-cli 0.166.0) → AgentEvent nội bộ.
 * Không đổi reducer: chỉ dùng các kiểu sự kiện đã có. Tên tool của Codex (shell/exec_command/apply_patch…) CHƯA quan sát
 * trực tiếp trong hook thật → nhận nhiều tên, tên lạ thì tóm tắt chung như Claude.
 */

export type CodexOrigin = "cli" | "exec" | "vscode" | "app" | "unknown";

const SHELL_TOOLS = new Set(["bash", "powershell", "shell", "local_shell", "exec_command", "container.exec", "unified_exec", "shell_command"]);
const PATCH_TOOLS = new Set(["apply_patch", "applypatch"]);
const isShell = (n?: string) => !!n && SHELL_TOOLS.has(n.toLowerCase());
const isPatch = (n?: string) => !!n && PATCH_TOOLS.has(n.toLowerCase());

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const tail = (p: string) => p.split(/[\\/]/).slice(-2).join("/");
const isAbs = (p: string) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("/") || p.startsWith("\\\\");

/** Nguồn Codex: `originator` trong bản ghi phiên (codex_vscode, codex_exec, codex_cli_rs…) rồi tới môi trường của hook. */
export function codexOrigin(originator?: string, env?: HookEnvelope["env"]): CodexOrigin {
  const o = (originator ?? "").toLowerCase();
  if (o.includes("vscode")) return "vscode";
  if (o.includes("desktop") || o.includes("_app") || o === "codex app") return "app";
  if (o.includes("exec")) return "exec";
  if (o.includes("cli") || o.includes("tui")) return "cli";
  if (env?.vscode) return "vscode";
  if (env?.wtSession || env?.termProgram) return "cli";
  return "unknown";
}

/** Lệnh shell thật từ tool_input: chuỗi, hoặc argv (`bash -lc "…"`, `powershell -Command "…"`). */
export function codexToolCommand(input: Record<string, unknown>): string | undefined {
  const c = input.command ?? input.cmd;
  if (typeof c === "string") return c || undefined;
  if (!Array.isArray(c)) return undefined;
  const argv = c.filter((x): x is string => typeof x === "string");
  if (!argv.length) return undefined;
  const flag = argv.findIndex((a, i) => i > 0 && /^-(l?c|command)$/i.test(a));
  if (flag > 0 && flag < argv.length - 1) return argv.slice(flag + 1).join(" ");
  return argv.join(" ");
}

/** Nội dung patch từ tool_input (command/patch/input), nếu có. */
function patchText(input: Record<string, unknown>): string | undefined {
  const c = input.command;
  if (Array.isArray(c)) return c.find((x): x is string => typeof x === "string" && x.includes("*** Begin Patch"));
  return str(input.patch) ?? str(input.input) ?? str(c);
}

const FILE_LINE = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/;
export function patchFiles(patch: string): string[] {
  const out: string[] = [];
  for (const l of patch.replace(/\r\n/g, "\n").split("\n")) {
    const m = FILE_LINE.exec(l.trim());
    if (m && !out.includes(m[1]!.trim())) out.push(m[1]!.trim());
  }
  return out;
}

/** Diff từ patch dạng Codex: dòng bắt đầu bằng +, -, hoặc dấu cách trong các khối @@. */
export function patchDiff(patch: string): DiffLine[] {
  const raws: Array<{ kind: DiffLine["kind"]; text: string }> = [];
  for (const raw of patch.replace(/\r\n/g, "\n").split("\n")) {
    if (raw.startsWith("***") || raw.startsWith("@@")) continue;
    const k = raw[0];
    if (k !== "+" && k !== "-" && k !== " ") continue;
    raws.push({ kind: k, text: raw.slice(1) });
  }
  // Che từng đoạn liên tiếp cùng loại như một khối (khóa PEM nhiều dòng), rồi mới chuẩn hóa và cắt từng dòng.
  const out: DiffLine[] = [];
  for (let i = 0; i < raws.length; ) {
    let j = i;
    while (j < raws.length && raws[j]!.kind === raws[i]!.kind) j++;
    for (const t of redactLines(raws.slice(i, j).map((r) => r.text))) out.push({ kind: raws[i]!.kind, text: redact(t.replace(/\s+$/, "").replace(/\t/g, "    ")).slice(0, 200) });
    i = j;
  }
  return out;
}

function codexSummary(name: string | undefined, input: Record<string, unknown>): { summary: string; link?: string } {
  if (isShell(name)) return { summary: shorten(codexToolCommand(input)) };
  if (isPatch(name)) {
    const files = patchFiles(patchText(input) ?? "");
    const first = files[0];
    return { summary: shorten(files.map(tail).join(", ")), ...(first && isAbs(first) && first.length <= 1000 ? { link: first } : {}) };
  }
  if (name?.startsWith("mcp__")) {
    const [, server, tool] = name.split("__");
    return { summary: shorten([server, tool].filter(Boolean).join(" › ")) };
  }
  return { summary: summarizeTool(name, input) };
}

/** Lỗi chỉ khi payload nói rõ: exit_code ≠ 0, is_error, success:false, error. Không đoán. */
function codexFailed(resp: unknown): boolean {
  const r = obj(resp);
  const code = r.exit_code ?? r.exitCode;
  if (typeof code === "number" && code !== 0) return true;
  if (r.is_error === true || r.success === false) return true;
  return typeof r.error === "string" && r.error.length > 0;
}

/** Phong bì hook Codex → AgentEvent. `originator` lấy từ dòng đầu rollout (codex-sessions.readOriginator). */
export function normalizeCodex(env: HookEnvelope, opts: Partial<NormalizeOptions> = {}, originator?: string): AgentEvent | null {
  const ev = normalizeHook({ ...env, agent: "codex" }, { storePrompt: opts.storePrompt !== false });
  if (!ev) return null;
  const p = obj(env.payload);
  const origin = codexOrigin(originator, env.env);
  const host: HostInfo = { ...(ev.host ?? {}), entrypoint: `codex-${origin}`, vscode: origin === "vscode" || !!env.env?.vscode };
  ev.host = host;
  ev.pid = undefined;
  if (ev.type === "tool_start" || ev.type === "tool_end") {
    const s = codexSummary(ev.toolName, obj(p.tool_input));
    ev.toolSummary = s.summary;
    if (ev.type === "tool_start") { if (s.link) ev.toolLink = s.link; }
    else ev.ok = !codexFailed(p.tool_response);
  }
  return ev;
}

/** Thông tin để hiện yêu cầu quyền Codex: lệnh/diff, cờ nguy hiểm (core/danger.ts). Codex không có "luôn cho phép" hay trả lời câu hỏi. */
export function codexPermissionExtras(payload: Record<string, unknown>): PermissionExtras {
  const name = str(payload.tool_name);
  const input = obj(payload.tool_input);
  let x: PermissionExtras;
  if (isShell(name)) {
    x = permissionExtras({ tool_name: "Bash", tool_input: { command: codexToolCommand(input) ?? "" } });
  } else if (isPatch(name)) {
    const patch = patchText(input) ?? "";
    const files = patchFiles(patch);
    const d = patchDiff(patch);
    x = {
      danger: false, always: false,
      detail: shorten(files.join(", "), 200),
      added: d.filter((l) => l.kind === "+").length,
      removed: d.filter((l) => l.kind === "-").length,
      ...(d.length ? { diff: d.length <= MAX_DIFF_LINES ? d : [...d.slice(0, MAX_DIFF_LINES - 1), { kind: " " as const, text: "…" }] } : {}),
      ...(files[0] && isAbs(files[0]) ? { link: files[0] } : {}),
    };
  } else {
    x = permissionExtras({ tool_name: name, tool_input: input });
  }
  x.always = false;
  x.questions = undefined;
  return x;
}

const DENY_MESSAGE = "Người dùng đã từ chối từ Agent Island.";

/** Câu trả lời PermissionRequest đúng schema Codex. "terminal" = không in gì → Codex tự hỏi ở terminal. */
export function codexDecisionOutput(decision: "allow" | "deny" | "terminal", message = DENY_MESSAGE): string {
  if (decision === "terminal") return "";
  const d: Record<string, unknown> = { behavior: decision };
  if (decision === "deny") d.message = shorten(message, 300) || DENY_MESSAGE;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: d } });
}

/**
 * Lọc trả lời của app trước khi đưa cho Codex: chỉ giữ behavior allow/deny (+message chuỗi).
 * updatedInput/updatedPermissions/interrupt làm Codex "fail closed" nên bị bỏ. Không hợp lệ → "" (trả về terminal).
 * Bản JS tương đương nằm trong hook/codex-hook.js (hook chạy ngoài app, không import được TS).
 */
export function sanitizeCodexDecision(raw: string): string {
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return ""; }
  const h = obj(obj(j).hookSpecificOutput);
  if (h.hookEventName !== "PermissionRequest") return "";
  const d = obj(h.decision);
  if (d.behavior !== "allow" && d.behavior !== "deny") return "";
  return codexDecisionOutput(d.behavior, typeof d.message === "string" ? d.message : undefined);
}

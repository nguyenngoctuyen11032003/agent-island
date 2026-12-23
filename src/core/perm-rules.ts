/**
 * Quy tắc "Luôn cho phép" do island quản lý (M6, Prompt 10.2) — LOGIC THUẦN (không fs, không đồng hồ, không electron).
 *
 * Nguyên tắc an toàn (có test):
 *  - Lệnh/yêu cầu thuộc BẤT KỲ nhóm nguy hiểm nào (classifyToolDanger), bị cắt (>400 ký tự), có câu hỏi, hoặc chứa bí mật
 *    thì KHÔNG bao giờ tạo được quy tắc và LUÔN phải hỏi (kể cả khi có quy tắc rộng hay danh sách an toàn).
 *  - Phạm vi hẹp nhất có thể: kind "command" khớp tiền tố (theo ranh giới từ) CHỈ khi lệnh đơn giản (không ; & | < > ` $ ( ) { } xuống dòng)
 *    và đầu lệnh không thuộc nhóm nhạy cảm; còn lại "exact".
 *  - Quy tắc rộng (tool-project/tool-dir) cho công cụ shell bị chặn nếu đầu lệnh thuộc nhóm nhạy cảm đã biết (tải/xóa/cài/chạy mã…), cả lúc tạo lẫn lúc khớp.
 *  - So sánh thư mục kiểu Windows (không phân biệt hoa thường, \ và /, ổ đĩa, UNC, `..`); thư mục anh em có tiền tố chung không khớp.
 *  - Danh sách lệnh an toàn: mặc định TẮT; mỗi đoạn của lệnh ghép phải bắt đầu bằng lệnh an toàn; không chuyển hướng ghi, không thay thế lệnh.
 */
import {
  DEFAULT_SAFE_COMMANDS, FOREVER_REMIND_DAYS, MAX_PERM_RULES, RULE_EXPIRIES, isAgentId,
  type AgentId, type AlwaysChoice, type DangerReport, type PermRule, type PermRuleScope, type RuleExpiry, type RuleScopeKind, type SafeListSettings,
} from "./agent-types";
import { classifyDanger, classifyToolDanger, isInsidePath, isShellTool, normalizeFsPath, shellCommandOf } from "./danger";
import { redact } from "./redact";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Giới hạn độ dài lệnh lưu trong quy tắc / hiển thị (khớp permission-info). */
export const MAX_RULE_COMMAND = 400;

/** Một yêu cầu quyền ở dạng thô (từ payload hook), đủ để phân loại, khớp và tạo quy tắc. KHÔNG lưu xuống đĩa. */
export interface RuleRequest {
  tool: string;
  /** `tool_input` nguyên văn (chứa lệnh/đường dẫn thật, có thể có bí mật: chỉ dùng trong bộ nhớ). */
  input: Record<string, unknown>;
  /** Thư mục dự án của phiên (tuyệt đối). */
  cwd: string;
  agent: AgentId;
  sessionId: string;
}

export interface RuleContext {
  now: number;
  /** Số quy tắc hiện có (để chặn ở MAX_PERM_RULES). */
  count: number;
  newId?: () => string;
  by?: "island" | "phone";
  /** Thư mục cho kind "tool-dir" (mặc định = cwd). Phải chứa cwd và không được là gốc ổ đĩa / home. */
  dir?: string;
  /** Thư mục home của người dùng (để từ chối quy tắc cho cả thư mục home). */
  home?: string;
}

export type RuleError =
  | "danger" | "question" | "truncated" | "secret" | "tool-not-allowed" | "limit" | "no-target" | "no-cwd" | "no-session"
  | "bad-choice" | "broad-sensitive" | "dir-too-broad" | "bad-dir" | "scope-unsupported";

export type RuleResult = { ok: true; rule: PermRule } | { ok: false; error: RuleError };

/** Công cụ được phép có quy tắc. Task/Agent, MCP, ExitPlanMode, AskUserQuestion… không bao giờ. */
export const RULE_TOOLS: ReadonlySet<string> = new Set(["Bash", "PowerShell", "Edit", "Write", "MultiEdit", "NotebookEdit", "WebFetch", "WebSearch", "Read", "Grep", "Glob", "LS"]);
export const ruleToolAllowed = (tool: string): boolean => RULE_TOOLS.has(tool);
/** Công cụ mà đích của kind "command" là đường dẫn tệp. */
const FILE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit", "Read", "Grep", "Glob", "LS"]);
/** Công cụ không được có quy tắc rộng (mọi URL / mọi truy vấn). */
const NO_BROAD_TOOLS = new Set(["WebFetch", "WebSearch"]);

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** Gộp khoảng trắng (kể cả xuống dòng) và cắt hai đầu. Không che bí mật (xem `ruleFromRequest`). */
export function normalizeCommand(command: string): string {
  return command.replace(/\s+/g, " ").trim();
}

/**
 * Lệnh shell để so khớp và phân loại: gộp khoảng trắng TRONG dòng nhưng GIỮ xuống dòng, vì xuống dòng là dấu tách lệnh như `;`.
 * Gộp nó thành khoảng trắng thì "git status⏎node x.js" trông như một lệnh `git status` có tham số và lọt qua tự duyệt.
 */
export function normalizeShellCommand(command: string): string {
  return command.replace(/[^\S\r\n]+/g, " ").replace(/\s*[\r\n]\s*/g, "\n").trim();
}

/** Đích để khớp quy tắc kind "command": lệnh (shell), đường dẫn (công cụ tệp), URL, truy vấn. Chuỗi rỗng = không có. */
export function requestTarget(tool: string, input: Record<string, unknown>): string {
  if (isShellTool(tool)) return normalizeShellCommand(shellCommandOf(input));
  if (tool === "NotebookEdit") return normalizeCommand(str(input.notebook_path) ?? str(input.file_path) ?? "");
  if (FILE_TOOLS.has(tool)) return normalizeCommand(str(input.file_path) ?? str(input.path) ?? "");
  if (tool === "WebFetch") return normalizeCommand(str(input.url) ?? "");
  if (tool === "WebSearch") return normalizeCommand(str(input.query) ?? "");
  return "";
}

/** Yêu cầu có câu hỏi (AskUserQuestion hoặc `questions` trong input). */
export const hasQuestions = (req: Pick<RuleRequest, "tool" | "input">): boolean => req.tool === "AskUserQuestion" || Array.isArray(req.input.questions);

/** Lệnh shell dài hơn 400 ký tự sau khi che (UI không hiển thị đủ → chỉ duyệt ở terminal). */
export const isTruncatedCommand = (command: string): boolean => redact(normalizeCommand(command)).length > MAX_RULE_COMMAND;

const CTRL = /[;&|<>`$(){}\r\n]/;
/** Lệnh "đơn giản": không toán tử shell, không thay thế lệnh, không chuyển hướng. */
export const isSimpleCommand = (command: string): boolean => !CTRL.test(command);

// ---- đầu lệnh nhạy cảm: không prefix, không quy tắc rộng
const SENSITIVE_HEADS = new Set([
  "rm", "del", "erase", "rd", "rmdir", "remove-item", "ri", "mv", "move", "move-item", "cp", "copy", "copy-item", "xcopy", "robocopy",
  "curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod", "ssh", "scp", "sftp", "rsync", "nc", "ncat", "netcat", "socat", "telnet", "ftp",
  "docker", "podman", "kubectl", "helm", "terraform", "tofu", "pulumi", "ansible", "ansible-playbook", "gh", "aws", "az", "gcloud", "gsutil", "rclone",
  "reg", "regedit", "sc", "schtasks", "net", "netsh", "chmod", "chown", "icacls", "takeown", "cacls", "attrib",
  "bash", "sh", "zsh", "dash", "ksh", "fish", "cmd", "powershell", "pwsh", "wsl", "python", "python3", "py", "node", "ruby", "perl", "php", "deno", "bun", "lua",
  "eval", "iex", "invoke-expression", "start-process", "saps", "start", "xargs", "env", "sudo", "su", "doas", "runas", "source", ".",
  "pip", "pip3", "pipx", "npx", "pnpx", "bunx", "uvx", "uv", "conda", "brew", "choco", "winget", "scoop", "apt", "apt-get", "yum", "dnf", "pacman", "dotnet-tool",
]);
const INSTALLERS = new Set(["npm", "pnpm", "yarn", "bun", "cargo", "gem", "go", "dotnet", "composer", "bundle", "mvn", "gradle"]);
const INSTALL_SUBS = new Set(["install", "i", "add", "ci", "publish", "unpublish", "exec", "dlx", "x", "link", "get", "tool", "push", "yank", "login", "adduser", "remove", "uninstall", "update", "upgrade"]);
const GIT_SENSITIVE = new Set(["push", "remote", "clone", "pull", "fetch", "submodule", "config", "credential", "filter-branch", "gc", "clean", "reset", "rm", "update-ref"]);

/** Đầu lệnh (mỗi đoạn của lệnh ghép) thuộc nhóm nhạy cảm đã biết. */
export function sensitiveHead(command: string): boolean {
  for (const seg of command.split(/&&|\|\||[;|\n\r&]/)) {
    const ws = seg.trim().split(/\s+/).filter(Boolean);
    let i = 0;
    while (i < ws.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(ws[i]!) || /^\$/.test(ws[i]!))) i++;
    const cmd = (ws[i] ?? "").toLowerCase().replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat|com)$/, "");
    if (!cmd) continue;
    if (SENSITIVE_HEADS.has(cmd)) return true;
    const sub = (ws[i + 1] ?? "").toLowerCase();
    if (INSTALLERS.has(cmd) && INSTALL_SUBS.has(sub)) return true;
    if (cmd === "git" && GIT_SENSITIVE.has(gitSub(ws.slice(i + 1)))) return true;
    if (cmd.startsWith("python") || cmd.startsWith("pip") || /^\.{0,2}[\\/]/.test(ws[i] ?? "")) return true;
  }
  return false;
}
function gitSub(args: string[]): string {
  let i = 0;
  while (i < args.length && args[i]!.startsWith("-")) i += ["-c", "-C", "--git-dir", "--work-tree", "--namespace", "--exec-path"].includes(args[i]!) ? 2 : 1;
  return (args[i] ?? "").toLowerCase();
}

// ---- thư mục

const ABS_REAL = /^(?:[a-z]:\/|\/)/;
function dirNorm(dir: string, home?: string): string | null {
  const n = normalizeFsPath(dir, undefined, home);
  return n !== null && ABS_REAL.test(n) ? n : null;
}
/** Gốc ổ đĩa, "/", "//", hoặc chính thư mục home. */
function tooBroad(n: string, home?: string): boolean {
  if (/^(?:[a-z]:\/?|\/{1,2})$/.test(n)) return true;
  const h = home ? dirNorm(home) : null;
  return h !== null && n === h;
}

// ---- yêu cầu → phán quyết

interface Verdict { danger: DangerReport; blocked: boolean; reason?: RuleError }

function verdictOf(req: RuleRequest): Verdict {
  const danger = classifyToolDanger(req.tool, req.input, req.cwd || undefined);
  if (danger.dangerous) return { danger, blocked: true, reason: "danger" };
  if (hasQuestions(req)) return { danger, blocked: true, reason: "question" };
  const target = requestTarget(req.tool, req.input);
  if (isShellTool(req.tool) ? isTruncatedCommand(target) : target.length > MAX_RULE_COMMAND) return { danger, blocked: true, reason: "truncated" };
  return { danger, blocked: false };
}

/** Phân loại nguy hiểm của yêu cầu (dùng cho nhật ký/giao diện). */
export const requestDanger = (req: RuleRequest): DangerReport => verdictOf(req).danger;

let idCounter = 0;
const defaultId = (): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `r-${Date.now().toString(36)}-${(++idCounter).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
};

const KINDS: readonly RuleScopeKind[] = ["command", "tool-project", "tool-dir"];

/** Tạo quy tắc từ một yêu cầu và lựa chọn của người dùng. Không bao giờ ném. */
export function ruleFromRequest(req: RuleRequest, choice: AlwaysChoice, ctx: RuleContext): RuleResult {
  const fail = (error: RuleError): RuleResult => ({ ok: false, error });
  if (!choice || !KINDS.includes(choice.scope) || !RULE_EXPIRIES.includes(choice.expiry)) return fail("bad-choice");
  if (!ruleToolAllowed(req.tool)) return fail("tool-not-allowed");
  const cwdN = dirNorm(req.cwd ?? "", ctx.home);
  if (!req.cwd || cwdN === null) return fail("no-cwd");
  const v = verdictOf(req);
  if (v.blocked) return fail(v.reason!);
  if (ctx.count >= MAX_PERM_RULES) return fail("limit");
  if (choice.expiry === "session" && !req.sessionId) return fail("no-session");

  const shell = isShellTool(req.tool);
  const target = requestTarget(req.tool, req.input);
  const scope: PermRuleScope = { kind: choice.scope, tool: req.tool, dir: req.cwd };

  if (choice.scope === "command") {
    if (!target) return fail("no-target");
    if (redact(target) !== target) return fail("secret");
    scope.command = target;
    scope.match = shell && isSimpleCommand(target) && !sensitiveHead(target) ? "prefix" : "exact";
  } else {
    if (NO_BROAD_TOOLS.has(req.tool)) return fail("broad-sensitive");
    if (shell && (!target || sensitiveHead(target))) return fail(target ? "broad-sensitive" : "no-target");
    if (choice.scope === "tool-dir" && ctx.dir !== undefined) {
      const dn = dirNorm(ctx.dir, ctx.home);
      if (dn === null) return fail("bad-dir");
      if (tooBroad(dn, ctx.home)) return fail("dir-too-broad");
      if (!isInsidePath(cwdN, dn)) return fail("bad-dir");
      scope.dir = ctx.dir;
    }
  }
  if (tooBroad(cwdN, ctx.home) && choice.scope !== "command") return fail("dir-too-broad");

  const rule: PermRule = {
    id: (ctx.newId ?? defaultId)(), createdAt: ctx.now, scope, expiry: choice.expiry, agent: req.agent, uses: 0, by: ctx.by ?? "island",
  };
  if (choice.expiry === "1h") rule.expiresAt = ctx.now + HOUR;
  else if (choice.expiry === "1d") rule.expiresAt = ctx.now + DAY;
  else if (choice.expiry === "session") rule.sessionId = req.sessionId;
  else rule.remindAt = ctx.now + FOREVER_REMIND_DAYS * DAY;
  return { ok: true, rule };
}

/** Đổi hạn (không đổi phạm vi). null nếu không thể (session mà quy tắc không có phiên, hạn lạ). */
export function withExpiry(rule: PermRule, expiry: RuleExpiry, now: number): PermRule | null {
  if (!RULE_EXPIRIES.includes(expiry)) return null;
  if (expiry === "session" && !rule.sessionId) return null;
  const { expiresAt: _e, remindAt: _r, sessionId, ...rest } = rule;
  void _e; void _r;
  const next: PermRule = { ...rest, expiry };
  if (expiry === "1h") next.expiresAt = now + HOUR;
  else if (expiry === "1d") next.expiresAt = now + DAY;
  else if (expiry === "session") next.sessionId = sessionId;
  else next.remindAt = now + FOREVER_REMIND_DAYS * DAY;
  return next;
}

type Live = ReadonlySet<string> | readonly string[] | null | undefined;
const liveHas = (live: Live, id: string): boolean => (live instanceof Set ? live.has(id) : (live as readonly string[]).includes(id));

/** Quy tắc còn hiệu lực ở thời điểm `now`. `live` (tùy chọn): các phiên đang sống — quy tắc "session" chỉ hiệu lực khi phiên còn sống. */
export function ruleActive(rule: PermRule, now: number, live?: Live): boolean {
  switch (rule.expiry) {
    case "session": return !!rule.sessionId && (live == null || liveHas(live, rule.sessionId));
    case "1h": case "1d": return typeof rule.expiresAt === "number" && now < rule.expiresAt;
    case "forever": return true;
    default: return false;
  }
}

/** Quy tắc vĩnh viễn đã đến hạn nhắc xem lại. */
export const needsReview = (r: PermRule, now: number): boolean => r.expiry === "forever" && typeof r.remindAt === "number" && r.remindAt <= now;
export const dueForReview = (rules: readonly PermRule[], now: number): PermRule[] => rules.filter((r) => needsReview(r, now));

function matchChecked(rule: PermRule, req: RuleRequest, now: number, live: Live): boolean {
  if (!ruleActive(rule, now, live)) return false;
  if (rule.agent !== "any" && rule.agent !== req.agent) return false;
  if (rule.scope.tool !== req.tool || !ruleToolAllowed(req.tool)) return false;
  if (rule.expiry === "session" && rule.sessionId !== req.sessionId) return false;
  const dirN = dirNorm(rule.scope.dir ?? "");
  const cwdN = dirNorm(req.cwd ?? "");
  if (dirN === null || cwdN === null || tooBroad(dirN) || !isInsidePath(cwdN, dirN)) return false;
  const shell = isShellTool(req.tool);
  const target = requestTarget(req.tool, req.input);
  switch (rule.scope.kind) {
    case "tool-project": case "tool-dir":
      if (NO_BROAD_TOOLS.has(req.tool)) return false;
      return !(shell && (!target || sensitiveHead(target)));
    case "command": {
      const cmd = rule.scope.command;
      if (!cmd || !target) return false;
      if (shell || req.tool === "WebFetch" || req.tool === "WebSearch") {
        if (rule.scope.match === "prefix") {
          return shell && target.startsWith(cmd) && (target.length === cmd.length || target[cmd.length] === " ") && isSimpleCommand(target) && !sensitiveHead(target);
        }
        return target === cmd;
      }
      const a = normalizeFsPath(target, req.cwd);
      const b = normalizeFsPath(cmd, rule.scope.dir);
      return a !== null && a === b;
    }
    default: return false;
  }
}

/** Quy tắc có áp dụng cho yêu cầu này không. Yêu cầu nguy hiểm/bị cắt/có câu hỏi KHÔNG BAO GIỜ khớp (phòng thủ nhiều lớp). */
export function matchRule(rule: PermRule, req: RuleRequest, now: number, live?: Live): boolean {
  if (verdictOf(req).blocked) return false;
  return matchChecked(rule, req, now, live);
}

// ---- danh sách lệnh an toàn

export const effectiveSafeCommands = (list: SafeListSettings): string[] => {
  const own = list.commands.map(normalizeCommand).filter(Boolean);
  return own.length > 0 ? own : [...DEFAULT_SAFE_COMMANDS];
};

const MAX_SAFE_CHARS = 2000;

/**
 * Lệnh có hoàn toàn nằm trong danh sách an toàn? Mỗi đoạn (tách bởi && || ; | & xuống dòng) phải bắt đầu bằng một mục của danh sách
 * (so từng từ, không phân biệt hoa thường, đúng ranh giới từ). Không bao giờ an toàn: chuyển hướng `>` `<`, `$(…)`, `${…}`, backtick,
 * `--output`, hoặc lệnh bị classifyDanger đánh dấu nguy hiểm. Danh sách trống + enabled → DEFAULT_SAFE_COMMANDS.
 */
export function isSafeCommand(command: string, list: SafeListSettings, opts: { cwd?: string } = {}): boolean {
  if (!list.enabled) return false;
  if (!command.trim() || command.length > MAX_SAFE_CHARS) return false;
  if (/[`<>\r]|\$\(|\$\{|<\(|>\(/.test(command) || /(?:^|\s)--output\b/.test(command)) return false;
  if (classifyDanger(command, { cwd: opts.cwd }).dangerous) return false;
  const entries = effectiveSafeCommands(list).map((e) => e.toLowerCase().split(" "));
  const segs = command.split(/&&|\|\||[;|\n&]/).map((s) => s.trim()).filter(Boolean);
  if (segs.length === 0) return false;
  return segs.every((seg) => {
    const ws = seg.toLowerCase().split(/\s+/);
    return entries.some((e) => e.length <= ws.length && e.every((w, i) => ws[i] === w));
  });
}

// ---- quyết định

export type EvalDecision =
  | { action: "ask"; danger: DangerReport }
  | { action: "allow"; by: "rule" | "safe-list"; ruleId?: string; danger: DangerReport };

export interface EvalInput {
  req: RuleRequest;
  rules: readonly PermRule[];
  now: number;
  /** Phiên còn sống (tùy chọn; để quy tắc "session" chỉ hiệu lực khi phiên còn). */
  live?: Live;
  safeList: SafeListSettings;
}

/** Nơi DUY NHẤT quyết định tự duyệt. Nguy hiểm/bị cắt/có câu hỏi → luôn "ask". Quy tắc trước, rồi danh sách an toàn (chỉ lệnh shell). */
export function evaluate(i: EvalInput): EvalDecision {
  const v = verdictOf(i.req);
  if (v.blocked) return { action: "ask", danger: v.danger };
  for (const rule of i.rules) {
    if (matchChecked(rule, i.req, i.now, i.live)) return { action: "allow", by: "rule", ruleId: rule.id, danger: v.danger };
  }
  if (isShellTool(i.req.tool) && isSafeCommand(requestTarget(i.req.tool, i.req.input), i.safeList, { cwd: i.req.cwd || undefined })) {
    return { action: "allow", by: "safe-list", danger: v.danger };
  }
  return { action: "ask", danger: v.danger };
}

// ---- kiểm hình dạng (dùng khi đọc file)

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function isPermRule(v: unknown): v is PermRule {
  if (!isRec(v) || typeof v.id !== "string" || v.id === "" || v.id.length > 100) return false;
  if (!isNum(v.createdAt) || !isNum(v.uses) || v.uses < 0 || !Number.isInteger(v.uses)) return false;
  if (typeof v.expiry !== "string" || !RULE_EXPIRIES.includes(v.expiry as RuleExpiry)) return false;
  if (v.agent !== "any" && !isAgentId(v.agent)) return false;
  if (v.by !== "island" && v.by !== "phone") return false;
  for (const k of ["expiresAt", "remindAt", "lastUsedAt"] as const) if (v[k] !== undefined && !isNum(v[k])) return false;
  if (v.sessionId !== undefined && typeof v.sessionId !== "string") return false;
  const s = v.scope;
  if (!isRec(s) || !KINDS.includes(s.kind as RuleScopeKind) || typeof s.tool !== "string" || s.tool === "" || typeof s.dir !== "string") return false;
  if (s.command !== undefined && typeof s.command !== "string") return false;
  if (s.match !== undefined && s.match !== "exact" && s.match !== "prefix") return false;
  return true;
}

/**
 * Codex ở CHẾ ĐỘ LÀM VIỆC qua `codex app-server` (JSON-RPC trên stdio; thuần, không import electron/fs). Thay cho `codex exec`:
 *  - một thread sống suốt phiên → Codex NHỚ việc các lượt trước;
 *  - `turn/steer` chen yêu cầu vào lượt đang chạy; `turn/interrupt` dừng lượt (kể cả lệnh đang chạy trong sandbox);
 *  - lệnh/sửa tệp cần vượt sandbox được gửi về app để HỎI người dùng (cùng bộ duyệt với Claude) thay vì bị từ chối âm thầm.
 * Đã KIỂM THẬT trên codex-cli 0.166.0 (kiểu sinh bằng `codex app-server generate-ts`).
 *
 * Quy tắc cứng: sandbox chỉ read-only | workspace-write, approvalPolicy luôn "on-request", người duyệt luôn là "user" (app). Đường điều khiển máy
 * riêng của Codex (plugin computer-use/browser, MCP cua_repl/node_repl) luôn tắt: chạm máy chỉ qua MCP của app có người gác.
 */
import { codexSandboxFor, CU_SERVER, type AgentLevel } from "./agent-mode";
import type { CuMcp } from "./agent-mode-args";
import { resultContent, type AgentWire } from "./agent-mode-parse";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const MAX_TEXT = 20_000;

/* ------------------------------------------------------------------ lệnh shell bọc sẵn */

/** Tách chuỗi kiểu POSIX (shlex) thành từ. null = không tách chắc chắn được (nháy hở, toán tử ngoài nháy). */
export function posixWords(s: string): string[] | null {
  const out: string[] = [];
  let cur = "", has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      if (j < 0) return null;
      cur += s.slice(i + 1, j); has = true; i = j;
    } else if (c === '"') {
      has = true;
      let closed = false;
      for (i++; i < s.length; i++) {
        const d = s[i]!;
        if (d === '"') { closed = true; break; }
        if (d === "\\" && i + 1 < s.length && '"\\$`\n'.includes(s[i + 1]!)) { cur += s[++i]!; continue; }
        cur += d;
      }
      if (!closed) return null;
    } else if (c === "\\") {
      if (i + 1 >= s.length) return null;
      cur += s[++i]!; has = true;
    } else if (/\s/.test(c)) {
      if (has) { out.push(cur); cur = ""; has = false; }
    } else if (/[;&|<>()`$\n]/.test(c)) return null;
    else { cur += c; has = true; }
  }
  if (has) out.push(cur);
  return out;
}

/**
 * Codex bọc mọi lệnh trong `"…\powershell.exe" -Command '…'`; để nguyên lớp bọc thì bộ phân loại nguy hiểm (core/danger.ts) KHÔNG nhìn thấy nội dung.
 * Chỉ khi bóc CHẮC CHẮN được mới trả tên công cụ được bộ duyệt tự cho phép ("PowerShell"/"Bash"); còn lại trả "shell" — bộ duyệt luôn hỏi người dùng.
 */
export function codexShell(raw: string): { tool: "PowerShell" | "Bash" | "shell"; command: string } {
  const w = posixWords(raw);
  if (!w || w.length < 3) return { tool: "shell", command: raw };
  const exe = w[0]!.replace(/\\/g, "/").split("/").pop()!.toLowerCase().replace(/\.exe$/, "");
  const script = w[w.length - 1]!;
  const flags = w.slice(1, -1).map((x) => x.toLowerCase());
  if ((exe === "powershell" || exe === "pwsh") && flags.at(-1) === "-command" && flags.slice(0, -1).every((f) => f === "-noprofile" || f === "-nologo" || f === "-noninteractive")) return { tool: "PowerShell", command: script };
  if ((exe === "bash" || exe === "sh" || exe === "zsh") && flags.length === 1 && (flags[0] === "-c" || flags[0] === "-lc")) return { tool: "Bash", command: script };
  return { tool: "shell", command: raw };
}

/* ------------------------------------------------------------------ đối số + cấu hình thread */

/** Đối số dòng lệnh của app-server: không có token, không có cờ nới quyền (quyền đặt trong thread/start). */
export function codexServerArgs(c: { cu?: Pick<CuMcp, "codexArgs"> | null; userMcp: boolean }): string[] {
  const a = ["app-server"];
  for (const f of ["computer_use", "browser_use", "in_app_browser", ...(c.userMcp ? [] : ["apps"])]) a.push("--disable", f);
  if (c.cu) a.push(...c.cu.codexArgs);
  return a;
}

/** Máy chủ MCP / plugin cho Codex tự chạm vào máy hoặc trình duyệt: luôn tắt (người gác của app là đường duy nhất). */
const CONTROL = /cua|node_repl|computer|browser|chrome|codex[-_]app|\bsky\b/i;

/**
 * Phần `config` của thread/start, dựng từ cấu hình đang hiệu lực (config/read): tắt mọi đường điều khiển máy riêng; tắt MCP của người dùng trừ khi họ bật
 * `userMcp`; giữ plugin tài liệu/kỹ năng của họ khi `userConfig`.
 */
export function codexIsolation(config: unknown, o: { userConfig: boolean; userMcp: boolean }): Record<string, unknown> {
  const c = rec(config);
  const out: Record<string, unknown> = {};
  for (const name of Object.keys(rec(c.mcp_servers))) {
    if (name === CU_SERVER) continue;
    if (!o.userMcp || !o.userConfig || CONTROL.test(name)) out[`mcp_servers.${name}.enabled`] = false;
  }
  const plugins = rec(c.plugins);
  const names = Object.keys(plugins);
  if (names.length) out.plugins = Object.fromEntries(names.map((n) => [n, { enabled: o.userConfig && !CONTROL.test(n) && rec(plugins[n]).enabled !== false }]));
  return out;
}

export interface CodexServerCfg {
  level: AgentLevel;
  cwd: string;
  model?: string;
  effort?: string;
  /** Lời nhắc bổ sung của app (developerInstructions: giữ nguyên lời nhắc gốc của Codex). */
  system: string;
  userConfig: boolean;
  userMcp: boolean;
}

export function codexThreadParams(c: CodexServerCfg, config: unknown): Record<string, unknown> {
  const iso = codexIsolation(config, c);
  return {
    cwd: c.cwd, sandbox: codexSandboxFor(c.level), approvalPolicy: "on-request", approvalsReviewer: "user", ephemeral: true, developerInstructions: c.system,
    ...(c.model ? { model: c.model } : {}), ...(Object.keys(iso).length ? { config: iso } : {}),
  };
}

/** Phòng thủ nhiều lớp: kiểm lại tham số quyền ngay trước khi gửi. Rỗng = chấp nhận được. */
export function threadUnsafeReasons(p: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (p.sandbox !== "read-only" && p.sandbox !== "workspace-write") out.push(`sandbox ${String(p.sandbox)}`);
  if (p.approvalPolicy !== "on-request") out.push(`approvalPolicy ${String(p.approvalPolicy)}`);
  if (p.approvalsReviewer !== "user") out.push(`approvalsReviewer ${String(p.approvalsReviewer)}`);
  return out;
}

/** Codex không có mức "max" như Claude: dùng mức cao nhất nó nhận. */
export const codexEffort = (e: string | undefined): string | undefined => (!e ? undefined : e === "max" ? "xhigh" : e);

/* ------------------------------------------------------------------ phiên JSON-RPC */

type Reply = (r: { ok: true; result: Record<string, unknown> } | { ok: false; message: string }) => AgentWire[];

/** Phiên app-server: nhận từng dòng stdout, gửi JSON qua `send`, trả sự kiện "wire" như parser của Claude. */
export class CodexServerSession {
  private id = 0;
  private wait = new Map<number, Reply>();
  private thread = "";
  private turn = "";
  /** Đã gửi turn/start mà chưa thấy turn/started. */
  private starting = false;
  /** Yêu cầu chen thêm đến khi lượt chưa có id: gửi ngay khi có. */
  private held: string[] = [];
  private steering = 0;
  private files = new Map<string, string[]>();
  private seen = new Set<string>();
  /** Yêu cầu của máy chủ đang chờ app trả lời (id JSON-RPC gốc theo khóa chuỗi). */
  private asks = new Map<string, { id: unknown; kind: "decision" | "elicit" }>();
  private lastText = "";
  private lastErr = "";
  private tokens = 0;
  private counted = 0;
  private task = "";

  constructor(private cfg: CodexServerCfg, private send: (o: unknown) => boolean) {}

  /** Thread đã mở: từ đây lỗi là lỗi thật của lượt, không lùi về `codex exec` nữa. */
  get ready(): boolean { return !!this.thread; }
  get active(): boolean { return this.starting || !!this.turn; }
  lastErrorText(): string { return this.lastErr; }

  private rpc(method: string, params: unknown, cb: Reply): boolean {
    const id = ++this.id;
    this.wait.set(id, cb);
    return this.send({ id, method, params });
  }

  begin(task: string): boolean {
    this.task = task;
    return this.rpc("initialize", { clientInfo: { name: "agent-island", title: "Agent Island", version: "1" }, capabilities: { experimentalApi: false, requestAttestation: false } }, (r) => {
      if (!r.ok) return [{ w: "server_failed", text: r.message }];
      this.send({ method: "initialized" });
      this.rpc("config/read", { includeLayers: false, cwd: this.cfg.cwd }, (c) => {
        // Không đọc được cấu hình thì không biết phải tắt đường điều khiển máy nào: lùi về `codex exec` (approval never) cho chắc.
        if (!c.ok) return [{ w: "server_failed", text: c.message }];
        const params = codexThreadParams(this.cfg, c.result.config);
        const bad = threadUnsafeReasons(params);
        if (bad.length) return [{ w: "server_failed", text: bad.join("; ") }];
        this.rpc("thread/start", params, (t) => {
          const id = t.ok ? str(rec(t.result.thread).id) : "";
          if (!id) return [{ w: "server_failed", text: t.ok ? "thread/start: thiếu id" : t.message }];
          this.thread = id;
          this.startTurn(this.task);
          return [{ w: "init", sessionId: id, ...(t.ok && str(t.result.model) ? { model: str(t.result.model) } : {}) }];
        });
        return [];
      });
      return [];
    });
  }

  private input = (text: string) => [{ type: "text", text, text_elements: [] }];

  private startTurn(text: string): boolean {
    this.starting = true;
    this.lastText = "";
    const effort = codexEffort(this.cfg.effort);
    return this.rpc("turn/start", { threadId: this.thread, input: this.input(text), ...(effort ? { effort } : {}) }, (r) => {
      if (r.ok) return [];
      this.starting = false;
      return [{ w: "turn_end", ok: false, text: r.message }];
    });
  }

  /** Lượt mới trong cùng thread (Codex còn nhớ). */
  followUp(text: string): boolean { return !!this.thread && !this.active && this.startTurn(text); }

  /** Chen yêu cầu vào lượt đang chạy. Lượt vừa kịp xong thì tự thành lượt nối tiếp: không yêu cầu nào bị rơi. */
  steer(text: string): boolean {
    if (!this.thread || !this.turn) { this.held.push(text); return true; }
    this.steering++;
    return this.rpc("turn/steer", { threadId: this.thread, expectedTurnId: this.turn, input: this.input(text) }, (r) => {
      this.steering--;
      if (r.ok && this.active) return [];
      if (this.active) this.held.push(text); else this.startTurn(text);
      return [];
    });
  }

  interrupt(): void { if (this.thread && this.turn) this.rpc("turn/interrupt", { threadId: this.thread, turnId: this.turn }, () => []); }

  /** Trả lời một yêu cầu duyệt. false = không còn chờ. */
  answer(requestId: string, allow: boolean): boolean {
    const a = this.asks.get(requestId);
    if (!a) return false;
    this.asks.delete(requestId);
    return this.send({ id: a.id, result: a.kind === "elicit" ? { action: allow ? "accept" : "decline", content: allow ? {} : null, _meta: null } : { decision: allow ? "accept" : "decline" } });
  }

  feed(line: string): AgentWire[] {
    const l = line.trim();
    if (!l.startsWith("{")) return [];
    let j: Record<string, unknown>;
    try { j = rec(JSON.parse(l)); } catch { return []; }
    const method = str(j.method);
    if (!method) {
      const cb = typeof j.id === "number" ? this.wait.get(j.id) : undefined;
      if (!cb) return [];
      this.wait.delete(j.id as number);
      return cb(j.error !== undefined ? { ok: false, message: str(rec(j.error).message) || "lỗi app-server" } : { ok: true, result: rec(j.result) });
    }
    const p = rec(j.params);
    return j.id !== undefined ? this.request(j.id, method, p) : this.notice(method, p);
  }

  private request(id: unknown, method: string, p: Record<string, unknown>): AgentWire[] {
    const key = String(id);
    const toolUseId = str(p.itemId) || undefined;
    const ask = (tool: string, input: Record<string, unknown>, kind: "decision" | "elicit" = "decision"): AgentWire[] => {
      this.asks.set(key, { id, kind });
      return [{ w: "perm", requestId: key, tool, input: { ...input, ...(str(p.reason) ? { description: str(p.reason) } : {}) }, ...(toolUseId ? { toolUseId } : {}) }];
    };
    switch (method) {
      case "item/commandExecution/requestApproval": {
        const raw = str(p.command);
        // Mở mạng cho một máy chủ, hoặc gõ vào tiến trình đang chạy: không phải lệnh thường → công cụ lạ, bộ duyệt luôn hỏi.
        if (p.networkApprovalContext) return ask("codex-network", { command: raw, url: str(rec(p.networkApprovalContext).host) });
        if ((str(p.kind) && str(p.kind) !== "command") || !raw) return ask("codex-stdin", { command: raw });
        const c = codexShell(raw);
        // Chạy ở thư mục khác: đường dẫn tương đối không còn nằm trong thư mục làm việc → không tự cho phép.
        const other = str(p.cwd) && norm(str(p.cwd)) !== norm(this.cfg.cwd);
        return ask(other ? "shell" : c.tool, { command: c.command, ...(other ? { cwd: str(p.cwd) } : {}) });
      }
      case "item/fileChange/requestApproval": {
        const files = this.files.get(str(p.itemId)) ?? [];
        // Một tệp: phân loại được như Edit. Nhiều tệp hoặc không rõ: luôn hỏi.
        return files.length === 1 && !str(p.grantRoot) ? ask("Edit", { file_path: files[0] }) : ask("apply_patch", { file_path: files.join(", ") || str(p.grantRoot) || "?" });
      }
      case "mcpServer/elicitation/request": {
        const needsForm = Object.keys(rec(rec(p.requestedSchema).properties)).length > 0;
        if (p.mode !== "form" || needsForm) { this.send({ id, result: { action: "decline", content: null, _meta: null } }); return []; }
        return ask(`mcp__${str(p.serverName) || "mcp"}`, { description: str(p.message) }, "elicit");
      }
      case "item/permissions/requestApproval":
        // Nới quyền cho cả lượt: không cấp (từng lệnh vẫn xin riêng được).
        this.send({ id, result: { permissions: {}, scope: "turn" } });
        return [];
      case "item/tool/requestUserInput":
        this.send({ id, result: { answers: {} } });
        return [];
      default:
        this.send({ id, error: { code: -32601, message: "not supported" } });
        return [];
    }
  }

  private notice(method: string, p: Record<string, unknown>): AgentWire[] {
    if (method === "serverRequest/resolved") {
      const key = String(p.requestId);
      return this.asks.delete(key) ? [{ w: "perm_cancel", requestId: key }] : [];
    }
    // Agent phụ chạy trong thread khác: chỉ yêu cầu duyệt của nó (ở trên) mới liên quan tới app.
    if (str(p.threadId) && this.thread && str(p.threadId) !== this.thread) return [];
    switch (method) {
      case "turn/started": {
        this.turn = str(rec(p.turn).id);
        this.starting = false;
        for (const t of this.held.splice(0)) this.steer(t);
        return [];
      }
      case "item/started": return this.item(rec(p.item), false);
      case "item/completed": return this.item(rec(p.item), true);
      case "thread/tokenUsage/updated": this.tokens = num(rec(rec(p.tokenUsage).total).totalTokens) ?? this.tokens; return [];
      case "error": {
        this.lastErr = str(rec(p.error).message) || this.lastErr;
        return [];
      }
      case "turn/completed": {
        const t = rec(p.turn);
        this.turn = ""; this.starting = false;
        const tokens = this.tokens - this.counted;
        this.counted = this.tokens;
        const ok = str(t.status) === "completed";
        const held = this.held.splice(0);
        // Yêu cầu chen đến sát lúc xong: còn đang chờ phản hồi, hoặc chưa kịp gửi → còn một lượt nữa, chưa báo kết quả cuối.
        const more = ok && (this.steering > 0 || held.length > 0);
        if (ok && held.length) this.startTurn(held.join("\n"));
        const err = rec(t.error);
        return [{
          w: "turn_end", ok, text: ok ? this.lastText : str(err.message) || this.lastErr || str(t.status), ...(tokens > 0 ? { tokens } : {}), ...(more ? { more: true } : {}),
          ...(ok ? {} : { errorTag: ERROR_TAG[str(err.codexErrorInfo)] }),
        }];
      }
      default: return [];
    }
  }

  private item(it: Record<string, unknown>, finished: boolean): AgentWire[] {
    const id = str(it.id);
    const type = str(it.type);
    if (type === "agentMessage") {
      const text = str(it.text).slice(0, MAX_TEXT);
      if (!finished || !text) return [];
      this.lastText = text;
      return [{ w: "text", text, delta: false, sub: false }];
    }
    let call: { tool: string; input: Record<string, unknown> } | null = null;
    if (type === "commandExecution") call = { tool: "shell", input: { command: codexShell(str(it.command)).command } };
    else if (type === "fileChange") {
      const files = (Array.isArray(it.changes) ? it.changes : []).map((c) => str(rec(c).path)).filter(Boolean);
      this.files.set(id, files);
      call = { tool: "edit", input: { file_path: files.join(", ") } };
    } else if (type === "mcpToolCall") call = { tool: `mcp__${str(it.server) || "mcp"}__${str(it.tool) || "tool"}`, input: rec(it.arguments) };
    else if (type === "webSearch") call = { tool: "WebSearch", input: { query: str(it.query) } };
    else if (type === "collabAgentToolCall") call = { tool: "Task", input: { description: str(it.prompt) } };
    if (!call || !id) return [];
    const out: AgentWire[] = [];
    if (!this.seen.has(id)) { this.seen.add(id); out.push({ w: "tool", id, ...call, sub: false }); }
    if (finished) {
      const status = str(it.status);
      const code = num(it.exitCode);
      const mcp = type === "mcpToolCall" ? resultContent(rec(it.result).content) : null;
      const failed = status === "failed" || status === "declined" || (code !== undefined && code !== 0);
      out.push({ w: "tool_result", id, error: failed, text: mcp ? mcp.text || str(rec(it.error).message) : str(it.aggregatedOutput).slice(-MAX_TEXT), images: mcp?.images ?? [] });
      this.files.delete(id);
    }
    return out;
  }
}

const norm = (s: string) => s.replace(/^\\\\\?\\/, "").replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
const ERROR_TAG: Record<string, string | undefined> = { unauthorized: "authentication_failed", usageLimitExceeded: "rate_limit", rateLimitExceeded: "rate_limit" };

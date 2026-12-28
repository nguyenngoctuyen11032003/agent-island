import type { AdapterCaps, AgentId } from "../core/agent-types";
import type { PermissionExtras } from "../core/permission-info";
import { shorten } from "../core/redact";
import type { AgentEvent } from "../core/types";
import type { HookEnvelope, NormalizeOptions } from "./hooks";

/**
 * Giao diện chung của một agent (Prompt mục 10.3). Thêm agent mới = thêm MỘT file adapter + `registerAdapter`,
 * không sửa reducer. Mọi thứ ở đây thuần (không import electron); IO (chạy lệnh dò phiên bản, đọc/ghi cấu hình)
 * nhận qua tham số để thử được bằng thư mục tạm.
 */

export type { HookEnvelope, NormalizeOptions };
export type { AdapterActionResult, AdapterStatusEx } from "./adapter-ui-types";

/** Tùy chọn chuẩn hóa. `resolveOriginator` chỉ Codex dùng (đọc dòng đầu rollout theo transcript_path; có nhớ đệm do người tích hợp cấp). */
export interface AdapterNormalizeOptions extends Partial<NormalizeOptions> {
  resolveOriginator?: (transcriptPath: unknown) => string | undefined;
}

/** Quyết định island trả cho hook. "terminal" = không quyết định, để agent tự hỏi ở terminal. */
export type PermissionDecision = "allow" | "deny" | "terminal";

export interface RespondOptions {
  /** Lời nhắn khi từ chối (đã che bí mật khi dựng đầu ra). */
  message?: string;
  /** Chỉ Claude: nhận gợi ý "luôn cho phép" của chính Claude Code. */
  always?: boolean;
  /** Chỉ Claude: lựa chọn cho AskUserQuestion. */
  picked?: Array<number[] | string>;
}

/** Phần của ServerResponse mà bộ giữ quyền (PermissionBroker) dùng; khớp `ResLike` trong main/integrate.ts. */
export interface ResponseLike {
  writeHead(status: number, headers?: Record<string, string>): unknown;
  end(body?: string): unknown;
  on(ev: "close", fn: () => void): unknown;
  readonly destroyed?: boolean;
  readonly writableEnded?: boolean;
  readonly socket?: { destroyed?: boolean } | null;
}

export interface AdapterPermission {
  /** Thông tin hiển thị yêu cầu quyền (lệnh/diff, cờ nguy hiểm). */
  extras(payload: Record<string, unknown>): PermissionExtras;
  /** Đầu ra hook đúng schema của agent này; "terminal" → chuỗi rỗng hoặc "{}" tùy agent (xem từng adapter). */
  respond(decision: PermissionDecision, payload: Record<string, unknown>, opts?: RespondOptions): string;
  /**
   * Bọc kết nối của hook: bộ giữ quyền luôn viết câu trả lời kiểu Claude Code; hàm này dịch sang schema của agent.
   * Thiếu = agent dùng đúng schema Claude (không cần bọc).
   */
  wrapResponse?<T extends ResponseLike>(res: T): T;
}

/** Môi trường chạy lệnh dò. `run` do người tích hợp cấp (execFile với danh sách lệnh cố định), test truyền giả. */
export interface RunResult { code: number | null; stdout: string; stderr?: string; error?: string }
export type RunFn = (cmd: string, args: readonly string[], opts?: { timeoutMs?: number }) => Promise<RunResult>;

export interface AdapterIO {
  run: RunFn;
  homeDir: string;
  env?: NodeJS.ProcessEnv;
}

export interface AdapterDetectResult { found: boolean | null; version: string | null }

/** Đường dẫn dùng để cài/gỡ; tính từ `homeDir` truyền vào (không đọc ~ thật). Xem adapters/paths.ts. */
export interface AdapterPaths {
  homeDir: string;
  /** Thư mục dữ liệu của Agent Island (nơi chép hook/<id>-hook.js). */
  dataDir: string;
  claudeDir: string;
  codexDir: string;
  geminiDir: string;
  cursorDir: string;
  copilotDir: string;
}

export interface AdapterInstallOptions {
  paths: AdapterPaths;
  /** Cài thêm hook xin quyền (khi bật "duyệt từ island"). */
  permissions: boolean;
  platform?: NodeJS.Platform;
  /** Đường dẫn file hook nguồn (mặc định tự tìm trong dự án/resources). */
  hookSource?: string;
  hasNode?: () => boolean;
}

export interface AdapterInstallResult {
  changed: boolean;
  backup: string | null;
  warning?: string;
}

export interface AdapterHookState {
  installed: boolean;
  /** Đã cài hook xin quyền. */
  permissions: boolean;
  /** Lệnh đã cài khác lệnh hiện tại (đổi đường dẫn): nên cài lại. */
  outdated?: boolean;
  /** Claude Code/Codex: hook đã cài chạy bằng hook.ps1 (không cần Node.js). */
  powershell?: boolean;
  /** Cấu hình của công cụ hỏng/không đọc được. */
  error?: string;
}

export interface AdapterHooks {
  install(opts: AdapterInstallOptions): AdapterInstallResult;
  uninstall(paths: AdapterPaths): { changed: boolean; backup: string | null };
  state(paths: AdapterPaths, platform?: NodeJS.Platform): AdapterHookState;
}

export interface AdapterUsage {
  /** Nguồn dữ liệu (hiện cạnh số liệu để người dùng biết độ trễ). */
  source: "statusline" | "rollout";
  /** Đọc mức dùng mới nhất nếu nguồn là tệp (statusline do hook đẩy nên không có hàm đọc). */
  read?(paths: AdapterPaths): unknown;
}

/** Lệnh cố định để dò công cụ (không chứa dữ liệu người dùng). Thử lần lượt, lệnh đầu tiên chạy được thì dừng. */
export interface DetectCommand { cmd: string; args: readonly string[] }

export interface AgentAdapter {
  readonly id: AgentId;
  /** Tên hiển thị, không dịch. */
  readonly name: string;
  /** Tài liệu chính thức làm căn cứ. */
  readonly docsUrl: string;
  readonly caps: AdapterCaps;
  readonly detectCommands: readonly DetectCommand[];
  /** Tên tiến trình (không phân biệt hoa thường) để theo dõi ở mức "process". */
  readonly processNames?: readonly string[];
  /** Phong bì hook → AgentEvent (đã gắn `agent`), null nếu không liên quan. */
  normalize(env: HookEnvelope, opts?: AdapterNormalizeOptions): AgentEvent | null;
  permission?: AdapterPermission;
  usage?: AdapterUsage;
  /** Chỉ có khi caps.install. */
  hooks?: AdapterHooks;
  detect(io: AdapterIO): Promise<AdapterDetectResult>;
}

// ---------------------------------------------------------------- tiện ích dùng chung cho adapter

const VERSION_RE = /\bv?(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?)/;

/** Rút số phiên bản đầu tiên từ đầu ra `--version`; không bao giờ trả đường dẫn hay dòng dài. */
export function parseVersion(stdout: string): string | null {
  const m = VERSION_RE.exec(String(stdout ?? "").slice(0, 2000));
  return m ? m[1]!.slice(0, 40) : null;
}

const NOT_FOUND_CODES = new Set([127, 9009]);

/** Dò bằng các lệnh cố định của adapter. Lỗi "không có lệnh" → found=false; lỗi khác (hết giờ, quyền) → found=null (chưa rõ). */
export async function detectByCommands(adapter: Pick<AgentAdapter, "detectCommands">, io: AdapterIO): Promise<AdapterDetectResult> {
  let unknown = false;
  for (const c of adapter.detectCommands) {
    let r: RunResult;
    try { r = await io.run(c.cmd, c.args, { timeoutMs: 5000 }); } catch { unknown = true; continue; }
    if (r.error === "ENOENT" || (r.code !== null && NOT_FOUND_CODES.has(r.code))) continue;
    if (r.error) { unknown = true; continue; }
    if (r.code === 0) return { found: true, version: parseVersion(r.stdout) };
    unknown = true;
  }
  return { found: unknown ? null : false, version: null };
}

/**
 * Bọc kết nối của hook: bộ giữ quyền ghi câu trả lời kiểu Claude Code, `translate` đổi sang đúng schema của agent
 * ("" = không trả gì → agent tự hỏi ở terminal). Trạng thái kết nối đọc mới mỗi lần (kết nối có thể chết sau khi bọc).
 * Hành vi giống hệt `codexResponse` trong main/integrate.ts.
 */
export function wrapResponseWith<T extends ResponseLike>(res: T, translate: (body: string) => string): T {
  let status = 200;
  const wrap: ResponseLike = {
    writeHead: (s: number) => { status = s; return wrap; },
    end: (body?: string) => {
      const out = translate(String(body ?? ""));
      res.writeHead(status, out ? { "content-type": "application/json" } : { "content-type": "text/plain" });
      res.end(out);
      return wrap;
    },
    on: (ev: "close", fn: () => void) => { res.on(ev, fn); return wrap; },
    get destroyed() { return res.destroyed; },
    get writableEnded() { return res.writableEnded; },
    get socket() { return res.socket; },
  };
  return wrap as T;
}

/** Quyết định của câu trả lời kiểu Claude Code ({hookSpecificOutput:{decision:{behavior,message}}}); không hợp lệ → null (về terminal). */
export function claudeStyleDecision(raw: string): { behavior: "allow" | "deny"; message?: string } | null {
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return null; }
  const o = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const h = o(o(j).hookSpecificOutput);
  if (h.hookEventName !== "PermissionRequest") return null;
  const d = o(h.decision);
  if (d.behavior !== "allow" && d.behavior !== "deny") return null;
  return { behavior: d.behavior, ...(typeof d.message === "string" ? { message: shorten(d.message, 300) } : {}) };
}

export const DENY_MESSAGE = "Người dùng đã từ chối từ Agent Island.";

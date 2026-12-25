/**
 * "Chế độ làm việc" (agent mode) của trợ lý — LÕI THUẦN (không import electron/fs; đồng hồ, fetch, ngẫu nhiên do bên gọi truyền vào).
 * Đây là ĐƯỜNG THỨ HAI tách khỏi chat thường: người dùng bật chủ động, mặc định TẮT. Chat thường giữ nguyên (providers/safety.ts, tests/providers/safety.test.ts).
 *
 * Mức quyền (do NGƯỜI DÙNG chọn cho mỗi phiên; không có mức nào dùng cờ bỏ qua quyền của CLI):
 *   ask   "Hỏi từng việc"      mọi thao tác ghi/chạy lệnh đều hỏi qua island (Claude: --permission-prompt-tool stdio).
 *   edits "Tự sửa tệp"         Claude `--permission-mode acceptEdits` (sửa tệp trong thư mục làm việc tự chạy; lệnh shell còn lại vẫn hỏi).
 *   full  "Toàn quyền trong phiên"  bộ duyệt CỦA APP tự cho phép mọi thứ KHÔNG nguy hiểm (core/danger.ts); nguy hiểm vẫn hỏi, hết giờ = từ chối.
 */
import { benignUrl, reachesOut } from "./outward";
import { classifyToolDanger, isShellTool, removesSoftware } from "./danger";
import { redact } from "./redact";

export type AgentLevel = "ask" | "edits" | "full";
export const AGENT_LEVELS: readonly AgentLevel[] = ["ask", "edits", "full"];
export type AgentProvider = "claude" | "codex";
export const isAgentLevel = (v: unknown): v is AgentLevel => typeof v === "string" && (AGENT_LEVELS as readonly string[]).includes(v);

/** Tên máy chủ MCP điều khiển máy của h-cu (src/main/cu/mcp-config.ts). */
export const CU_SERVER = "agent-island-cu";
/** Công cụ MCP điều khiển máy: đã có người gác riêng (h-cu) hỏi theo rủi ro nên không hỏi lần hai ở bộ duyệt công cụ. */
export const isCuTool = (tool: string): boolean => tool === `mcp__${CU_SERVER}` || tool.startsWith(`mcp__${CU_SERVER}__`);

/* ------------------------------------------------------------------ cài đặt + trần phiên */

/** Trần mỗi phiên: không bao giờ tự tiếp tục khi chạm trần; không có vòng thử lại tự động. */
export interface AgentLimits {
  /** Thời gian tối đa của phiên (phút). */
  maxMinutes: number;
  /** Số bước (lượt gọi công cụ) tối đa. */
  maxSteps: number;
  /** Số ảnh chụp màn hình tối đa. */
  maxScreenshots: number;
  /** Chờ người dùng duyệt tối đa (giây); hết giờ = TỪ CHỐI. */
  approvalSec: number;
}

export const AGENT_LIMIT_BOUNDS: { [K in keyof AgentLimits]: { min: number; max: number; def: number } } = {
  maxMinutes: { min: 1, max: 240, def: 45 },
  maxSteps: { min: 1, max: 500, def: 120 },
  maxScreenshots: { min: 0, max: 300, def: 40 },
  approvalSec: { min: 15, max: 590, def: 120 },
};

/** Đường API (khóa Anthropic, TÍNH PHÍ theo token): chỉ chạy khi người dùng chủ động bật VÀ xác nhận một lần. */
export interface AgentApiSettings {
  enabled: boolean;
  /** Đã bấm xác nhận cảnh báo chi phí (một lần). */
  acknowledged: boolean;
  model: string;
  /** Trần token ước lượng (vào + ra) mỗi phiên. */
  maxTokens: number;
  /** Trần chi phí ước lượng mỗi phiên (USD). */
  maxCostUsd: number;
}

export interface AgentModeSettings extends AgentLimits {
  /** Công tắc tổng: mặc định TẮT; không bao giờ tự bật. */
  enabled: boolean;
  level: AgentLevel;
  /** "auto" = Claude (đã đăng nhập) → Codex (đã đăng nhập) → hướng dẫn cài/đăng nhập. */
  provider: "auto" | AgentProvider;
  /** "" = mặc định của tài khoản (không ép model nhỏ). */
  model: string;
  /** "" = mặc định của CLI (giống hệt khi người dùng tự chạy Claude Code/Codex); giá trị đã lưu của người dùng luôn được giữ. */
  effort: string;
  /** Thư mục làm việc người dùng chọn lần trước ("" = chưa chọn: bắt buộc chọn, không mặc định ~). */
  cwd: string;
  /** Nạp CLAUDE.md/kỹ năng/quy tắc của chính người dùng (làm việc như Claude Code trên máy họ). */
  userConfig: boolean;
  /** Nạp thêm MCP riêng của người dùng (mặc định không: chỉ MCP của app). */
  userMcp: boolean;
  api: AgentApiSettings;
}

export const AGENT_DEFAULTS: AgentModeSettings = {
  enabled: false,
  level: "ask",
  provider: "auto",
  model: "",
  effort: "",
  cwd: "",
  userConfig: true,
  userMcp: false,
  maxMinutes: AGENT_LIMIT_BOUNDS.maxMinutes.def,
  maxSteps: AGENT_LIMIT_BOUNDS.maxSteps.def,
  maxScreenshots: AGENT_LIMIT_BOUNDS.maxScreenshots.def,
  approvalSec: AGENT_LIMIT_BOUNDS.approvalSec.def,
  api: { enabled: false, acknowledged: false, model: "claude-opus-5-5", maxTokens: 400_000, maxCostUsd: 3 },
};

/* ------------------------------------------------------------------ chọn nhà cung cấp */

export interface ProviderProbe { installed: boolean; loggedIn: boolean | "unknown" }
export type ProviderPickReason = "manual" | "claude" | "claude-unavailable" | "none";
export interface ProviderPick { provider: AgentProvider | null; reason: ProviderPickReason }

const usableProbe = (p: ProviderProbe | undefined): boolean => !!p && p.installed && p.loggedIn !== false;

/**
 * Thứ tự: người dùng chọn tay > Claude CLI (có + đã đăng nhập) > Codex CLI (có + đã đăng nhập) > null (hướng dẫn cài/đăng nhập, không nút giả).
 * "manual" mà nhà đó không dùng được → null (KHÔNG âm thầm chuyển sang nhà khác: người dùng đã chọn).
 */
export function pickAgentProvider(manual: "auto" | AgentProvider, probes: { claude?: ProviderProbe; codex?: ProviderProbe }): ProviderPick {
  if (manual !== "auto") return usableProbe(probes[manual]) ? { provider: manual, reason: "manual" } : { provider: null, reason: "none" };
  if (usableProbe(probes.claude)) return { provider: "claude", reason: "claude" };
  if (usableProbe(probes.codex)) return { provider: "codex", reason: "claude-unavailable" };
  return { provider: null, reason: "none" };
}

/** Mức quyền thực tế của Codex (không chuyển được duyệt qua island ở `codex exec`): ask → chỉ đọc; edits/full → workspace-write. */
export function codexSandboxFor(level: AgentLevel): "read-only" | "workspace-write" {
  return level === "ask" ? "read-only" : "workspace-write";
}

/* ------------------------------------------------------------------ bộ duyệt của app */

/** Công cụ dựng sẵn của Claude Code mà mức "full" được tự cho phép khi KHÔNG nguy hiểm. Công cụ lạ (MCP khác…) luôn hỏi. */
const AUTO_TOOLS = new Set([
  "Read", "Glob", "Grep", "LS", "Edit", "MultiEdit", "Write", "NotebookEdit", "NotebookRead", "Bash", "BashOutput", "PowerShell", "KillShell",
  "WebFetch", "WebSearch", "TodoWrite", "Task", "Agent", "TaskOutput", "Monitor", "EnterPlanMode",
]);
/**
 * Chỉ đọc TRÊN MÁY: việc thao tác máy (mức "ask") được chạy luôn khi không nguy hiểm, khỏi dựng thẻ duyệt cho mỗi lần đọc.
 * WebFetch/WebSearch KHÔNG nằm đây: đọc một tệp rồi gửi nó đi trong địa chỉ hay câu tìm kiếm là thứ chữ trên màn hình có thể dụ được.
 */
const READ_ONLY_TOOLS = new Set(["Read", "Glob", "Grep", "LS", "NotebookRead", "TodoWrite"]);
/** Luôn hỏi người dùng dù ở mức nào (kế hoạch, câu hỏi cần người dùng trả lời). */
const ALWAYS_ASK = new Set(["ExitPlanMode", "AskUserQuestion"]);

export type AgentGate = "allow" | "ask";

/** WebFetch "vô hại" cho mức toàn quyền: URL công khai không mang dữ liệu trong chính nó (`benignUrl`); URL khác luôn hỏi người dùng. */
export const webFetchBenign = (input: Record<string, unknown>): boolean => typeof input.url === "string" && benignUrl(input.url);

/** Kịch bản có gỡ phần mềm / định dạng / đặt lại máy: hỏi ngay lúc GHI, vì tới lúc chạy (`powershell -File go.ps1`) thì không còn thấy nội dung. */
function writesRemovalScript(input: Record<string, unknown>): boolean {
  if (typeof input.file_path !== "string" || !/\.(?:ps1|psm1|bat|cmd|sh|bash)$/i.test(input.file_path)) return false;
  const edits = Array.isArray(input.edits) ? input.edits.map((e) => (e && typeof e === "object" ? (e as Record<string, unknown>).new_string : "")) : [];
  return [input.content, input.new_string, ...edits].some((x) => typeof x === "string" && removesSoftware(x));
}

/**
 * Cổng hỏi vì gỡ phần mềm hay đưa dữ liệu ra ngoài mà danger.ts không thấy (kịch bản ghi ra tệp, WebFetch mang dữ liệu): thẻ phải bấm nút,
 * không duyệt bằng giọng. Lệnh shell gửi đi đã cần lời rõ nhất và không tự mở mic.
 */
export const gateDanger = (tool: string, input: Record<string, unknown>): boolean =>
  writesRemovalScript(input) || (tool === "WebFetch" && !webFetchBenign(input)) || (!isShellTool(tool) && reachesOut(tool, input));

/**
 * Mức dùng cho BỘ DUYỆT CỦA APP. Việc thao tác máy chạy CLI ở mức "ask", nhưng người đã chọn "Toàn quyền" thì việc vô hại không hỏi,
 * giống việc thường. Riêng tra web vẫn hỏi: chữ trên màn hình có thể dụ trợ lý nhét dữ liệu vào địa chỉ hay câu tìm.
 */
export const gateLevel = (run: AgentLevel, computer: boolean, user: AgentLevel, tool: string): AgentLevel =>
  computer && user === "full" && tool !== "WebSearch" && tool !== "WebFetch" ? "full" : run;

/**
 * Quyết định của bộ duyệt CỦA APP cho một yêu cầu `can_use_tool`. Chỉ trả "allow" hoặc "ask" — KHÔNG bao giờ tự từ chối thay người dùng
 * (từ chối chỉ do người dùng/hết giờ). Nguy hiểm theo core/danger.ts (gỡ phần mềm, xóa tệp, định dạng, mass-delete, pipe-to-shell, network-out, obfuscated, ghi ngoài cwd/hệ thống…) → luôn "ask".
 * Ra tới người khác, giả phím chuột, tắt chính app (core/outward.ts) → cũng luôn "ask".
 * Công cụ MCP điều khiển máy: "allow" CHỈ khi phiên điều khiển máy đang chạy (người gác h-cu tự hỏi theo rủi ro); nếu không → "ask".
 * `readAuto` (việc thao tác máy): công cụ chỉ đọc/tra cứu lành tính chạy luôn dù mức "ask"; lệnh shell và ghi tệp vẫn hỏi.
 */
export function agentGate(level: AgentLevel, tool: string, input: Record<string, unknown>, cwd: string, ctx: { cuActive: boolean; readAuto?: boolean }): AgentGate {
  if (ALWAYS_ASK.has(tool)) return "ask";
  if (isCuTool(tool)) return ctx.cuActive ? "allow" : "ask";
  if (level !== "full" && !(ctx.readAuto === true && READ_ONLY_TOOLS.has(tool))) return "ask";
  if (!AUTO_TOOLS.has(tool)) return "ask";
  // Tra web chỉ tự chạy ở mức toàn quyền (mức hỏi/sửa tệp đã trả "ask" ở trên); WebFetch còn phải là URL không mang dữ liệu.
  if (tool === "WebFetch" && !webFetchBenign(input)) return "ask";
  const as = tool === "Monitor" ? "Bash" : tool; // Monitor cũng chạy một lệnh shell
  return classifyToolDanger(as, input, cwd).dangerous || reachesOut(as, input) || writesRemovalScript(input) ? "ask" : "allow";
}

/* ------------------------------------------------------------------ làm sạch dữ liệu không tin cậy */

// Ký tự điều khiển (trừ \n, \t), bidi (LRE…RLO, LRI…PDI, LRM/RLM/ALM), zero-width, BOM, ký tự phân cách dòng/đoạn.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** Dữ liệu từ model/công cụ là KHÔNG tin cậy: bỏ ký tự điều khiển/bidi, che bí mật, cắt độ dài. Dùng cho mọi chuỗi hiển thị/ghi nhật ký. */
export function cleanAgentText(s: unknown, max = 600): string {
  const t = typeof s === "string" ? s : s == null ? "" : String(s);
  const c = redact(t.replace(CONTROL, "")).trim();
  return c.length <= max ? c : `${c.slice(0, max - 1)}…`;
}

/** Tóm tắt một lệnh gọi công cụ cho người dùng (một dòng, đã làm sạch). */
export function describeTool(tool: string, input: unknown): string {
  const i = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const pick = s(i.command) || s(i.file_path) || s(i.notebook_path) || s(i.url) || s(i.query) || s(i.pattern) || s(i.path) || s(i.description) || s(i.prompt) || s(i.name) || s(i.text) || s(i.keys);
  if (isCuTool(tool)) {
    const base = tool.replace(`mcp__${CU_SERVER}__`, "");
    if (base === "batch" && Array.isArray(i.actions)) {
      const parts = i.actions.slice(0, 8).map((x) => (x && typeof x === "object" && typeof (x as Record<string, unknown>).action === "string" ? String((x as Record<string, unknown>).action) : "?"));
      return cleanAgentText(`batch ${i.actions.length} bước: ${parts.join(" → ")}`, 160);
    }
    const name = base === "computer" && typeof i.action === "string" ? i.action : base;
    const c = Array.isArray(i.coordinate) && i.coordinate.length === 2 && i.coordinate.every((n) => typeof n === "number") ? (i.coordinate as number[]) : null;
    const at = c ? ` (${c[0]}, ${c[1]})` : typeof i.x === "number" && typeof i.y === "number" ? ` (${i.x}, ${i.y})` : "";
    return cleanAgentText(`${name}${at}${pick ? ` ${pick}` : ""}`, 160);
  }
  return cleanAgentText(pick.replace(/\s+/g, " "), 200);
}

/**
 * Một lời gọi công cụ tính là bao nhiêu BƯỚC cho trần số bước: `batch` gộp N hành động nên tính N (trần không bị nới chỉ vì gộp lệnh); công cụ khác tính 1.
 */
export function toolStepCost(tool: string, input: unknown): number {
  if (isCuTool(tool) && /(^|__)batch$/.test(tool) && input && typeof input === "object" && Array.isArray((input as Record<string, unknown>).actions)) {
    return Math.min(8, Math.max(1, (input as { actions: unknown[] }).actions.length));
  }
  return 1;
}

/** Tên công cụ hiển thị: bỏ tiền tố MCP dài dòng. */
export function toolLabel(tool: string): string {
  if (isCuTool(tool)) return tool.replace(`mcp__${CU_SERVER}__`, "máy:").replace(`mcp__${CU_SERVER}`, "máy");
  return cleanAgentText(tool.replace(/^mcp__/, "").replace(/__/g, "·"), 40);
}

/* ------------------------------------------------------------------ mô hình hiển thị (main → renderer) */

export type AgentRunState = "idle" | "starting" | "running" | "waiting" | "followup" | "done" | "error" | "stopped";

export type AgentStopReason = "user" | "minutes" | "steps" | "screenshots" | "tokens" | "cost" | "quit" | "error";

export type AgentItem =
  | { id: number; k: "user"; text: string }
  | { id: number; k: "text"; text: string }
  | { id: number; k: "tool"; toolId: string; tool: string; summary: string; status: "run" | "ok" | "err" | "denied"; result?: string; thumb?: string }
  | { id: number; k: "perm"; permId: number; tool: string; summary: string; danger: boolean; state: "pending" | "allowed" | "denied" | "expired" | "auto"; expiresAt?: number }
  | { id: number; k: "note"; code: string; text: string };

export interface AgentUsage {
  /** Số bước = số lượt gọi công cụ. */
  steps: number;
  screenshots: number;
  elapsedMs: number;
  /** Ước lượng (đường CLI: từ kết quả của CLI; đường API: cộng dồn từ usage). */
  tokens: number;
  costUsd?: number;
}

export interface AgentRunView {
  id: string;
  state: AgentRunState;
  provider: AgentProvider | "api";
  /** Lý do chọn nhà cung cấp (mã để i18n). */
  providerReason: ProviderPickReason | "api";
  level: AgentLevel;
  cwd: string;
  task: string;
  startedAt: number;
  /** Hạn cứng của phiên (ms epoch). */
  deadline: number;
  usage: AgentUsage;
  limits: AgentLimits;
  items: AgentItem[];
  stopReason?: AgentStopReason;
  /** Mã lỗi + thông điệp đã làm sạch khi state = "error". */
  error?: { code: string; message: string; hint?: string };
  /** Tóm tắt kết quả (văn bản cuối của model) khi xong. */
  summary?: string;
  /** Nhận được yêu cầu chen thêm ngay khi đang làm. */
  canSteer?: boolean;
  /** Có điều khiển máy trong phiên này. */
  cu: boolean;
  /** Việc thao tác máy gọi từ trợ lý chat (không cần bật Chế độ làm việc). */
  computer?: boolean;
  /** Việc làm thật (hành động `work`) giao từ trợ lý chat: kết quả quay về cuộc trò chuyện. */
  chat?: boolean;
  /** Ghi chú giới hạn theo nhà cung cấp (mã i18n), ví dụ codex-ask-readonly. */
  notes: string[];
}

/** Kênh IPC (tiền tố "work:"). */
export const WORK_CHANNELS = {
  status: "work:status",
  start: "work:start",
  send: "work:send",
  stop: "work:stop",
  decide: "work:decide",
  pickDir: "work:pick-dir",
  state: "work:state",
} as const;

/** Trạng thái khả dụng cho UI: chỉ hiện lối vào khi `available`. */
export interface AgentAvailability {
  enabled: boolean;
  available: boolean;
  pick: ProviderPick;
  claude?: ProviderProbe;
  codex?: ProviderProbe;
  /** Điều khiển máy: có thể dùng không (h-cu có mặt + đã bật) và đã có phiên chưa. */
  cu: { available: boolean; active: boolean };
  apiReady: boolean;
}

/** Bộ chọn nhà cung cấp cho đường API: chỉ khi người dùng bật + xác nhận + có khóa. */
export const apiRouteAllowed = (a: AgentApiSettings, hasKey: boolean): boolean => a.enabled && a.acknowledged && hasKey;

/** Chuẩn hóa số trong khoảng. */
export function clampInt(v: unknown, min: number, max: number, def: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : def;
  return Math.min(max, Math.max(min, n));
}

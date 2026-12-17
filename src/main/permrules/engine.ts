/**
 * Bộ máy quyết định quyền: NƠI DUY NHẤT quyết định tự duyệt (quy tắc "luôn cho phép" + danh sách lệnh an toàn) và ghi nhật ký.
 * KHÔNG import electron; mọi thứ (kho quy tắc, nhật ký, cài đặt, đồng hồ) tiêm vào.
 *
 * Luồng cho người tích hợp (xem NOTES/agents-rules.md):
 *   1. hook gửi PermissionRequest → `engine.evaluate({...})`.
 *   2. "allow" → trả quyết định allow cho hook NGAY (engine đã ghi nhật ký + đếm lần dùng). "ask" → `broker.add(...)` như cũ.
 *   3. Người dùng bấm "Luôn cho phép" → `engine.addFromDecision(view, choice, by)` rồi trả allow.
 *   4. Mọi quyết định khác (cho phép/từ chối thủ công, terminal, hết giờ, tắt app) → `engine.recordView(view, result, by)`.
 */
import {
  type AgentId, type AlwaysChoice, type DangerCategory, type DangerReport, type DecisionBy, type DecisionResult, type PermRule, type SafeListSettings,
} from "../../core/agent-types";
import { isShellTool, shellCommandOf } from "../../core/danger";
import { evaluate as evalPure, normalizeCommand, requestDanger, ruleFromRequest, type RuleError, type RuleRequest } from "../../core/perm-rules";
import { shorten } from "../../core/redact";
import type { DecisionLog } from "./decision-log";
import type { RuleStore } from "./rule-store";

export interface PermEngineDeps {
  rules: RuleStore;
  log: DecisionLog;
  safeList: () => SafeListSettings;
  /** Công tắc tổng của tự duyệt (quy tắc + danh sách an toàn). Tắt → evaluate luôn "ask". Tạo quy tắc mới vẫn được. */
  enabled: () => boolean;
  now: () => number;
  /** Thư mục home (để từ chối quy tắc cho cả thư mục home). */
  home?: () => string | undefined;
  /** Các phiên đang sống (để quy tắc "session" chỉ hiệu lực khi phiên còn). */
  live?: () => Iterable<string> | undefined;
  newId?: () => string;
}

export interface EngineRequest {
  sessionId: string;
  agent: AgentId;
  tool: string;
  /** `tool_input` nguyên văn của hook. */
  input: Record<string, unknown>;
  cwd: string;
  /** Tên dự án để ghi nhật ký (mặc định: thư mục cuối của cwd). */
  project?: string;
  /** Nhãn môi trường (WSL: Ubuntu, ssh: host…). */
  env?: string;
}

export type EngineDecision =
  | { action: "ask"; danger: DangerReport }
  | { action: "allow"; by: "rule" | "safe-list"; ruleId?: string; danger: DangerReport };

/** Phần của PermissionView mà engine cần để nhận ra yêu cầu đã `evaluate`. */
export interface ViewLike { sessionId: string; tool: string; detail: string; agent?: AgentId; envLabel?: string }

export type AddRuleResult = { ok: true; rule: PermRule } | { ok: false; error: RuleError | "unknown-request" | "store-full" };

export interface RecordInput {
  sessionId: string;
  agent: AgentId;
  project?: string;
  tool: string;
  command: string;
  danger?: readonly DangerCategory[];
  result: DecisionResult;
  by: DecisionBy;
  ruleId?: string;
  env?: string;
  ts?: number;
}

export interface PermEngine {
  evaluate(req: EngineRequest): EngineDecision;
  /** Ghi nhật ký quyết định thủ công/terminal/hết giờ. Không ném. */
  record(entry: RecordInput): void;
  /** Như record nhưng lấy agent/dự án/nhóm nguy hiểm từ yêu cầu đã evaluate (nếu có) và `view`. */
  recordView(view: ViewLike, result: DecisionResult, by: DecisionBy): void;
  /** Tạo quy tắc từ thẻ đang hiện. Từ chối khi nguy hiểm/câu hỏi/bị cắt/…; xem RuleError. */
  addFromDecision(view: ViewLike, choice: AlwaysChoice, by: "island" | "phone", opts?: { dir?: string }): AddRuleResult;
  /** Phiên kết thúc: xóa quy tắc "session" của phiên và quên các yêu cầu đã nhớ. */
  endSession(sessionId: string): number;
}

const MAX_REMEMBER = 64;
const REMEMBER_TTL_MS = 30 * 60_000;

const lastDir = (cwd: string) => cwd.split(/[\\/]+/).filter(Boolean).pop() ?? "";

/** Văn bản hiển thị (`detail`) của một yêu cầu: PHẢI trùng cách permissionExtras dựng `detail` để nhận ra thẻ từ `view.detail`. */
function detailOf(tool: string, input: Record<string, unknown>): string {
  const s = (v: unknown) => (typeof v === "string" ? v : undefined);
  const file = s(input.file_path) ?? s(input.notebook_path);
  if (isShellTool(tool)) return shorten(shellCommandOf(input), MAX_DETAIL);
  if (tool === "WebFetch") return shorten(s(input.url) ?? "", 200);
  if (tool === "WebSearch") return shorten(s(input.query) ?? "", 200);
  if (tool === "Edit" || tool === "MultiEdit" || tool === "Write") return file ? shorten(file, 200) : "";
  return shorten(s(input.command) ?? file ?? s(input.url) ?? s(input.pattern) ?? s(input.query) ?? "", MAX_DETAIL);
}
const MAX_DETAIL = 400;

export function createPermEngine(deps: PermEngineDeps): PermEngine {
  const remembered = new Map<string, { req: RuleRequest; project: string; env?: string; at: number; danger: DangerCategory[] }>();
  const keyOf = (sessionId: string, tool: string, detail: string) => `${sessionId}\u0000${tool}\u0000${normalizeCommand(detail)}`;

  function remember(r: EngineRequest, req: RuleRequest, danger: DangerCategory[]) {
    const t = deps.now();
    for (const [k, v] of remembered) if (t - v.at > REMEMBER_TTL_MS) remembered.delete(k);
    while (remembered.size >= MAX_REMEMBER) remembered.delete(remembered.keys().next().value as string);
    const k = keyOf(r.sessionId, r.tool, detailOf(req.tool, req.input));
    remembered.delete(k);
    remembered.set(k, { req, project: r.project ?? lastDir(req.cwd), env: r.env, at: t, danger });
  }

  function record(e: RecordInput): void {
    try { deps.log.append(e); } catch { /* nhật ký không bao giờ làm hỏng luồng duyệt */ }
  }

  return {
    evaluate(r) {
      const req: RuleRequest = { tool: r.tool, input: r.input && typeof r.input === "object" ? r.input : {}, cwd: r.cwd ?? "", agent: r.agent, sessionId: r.sessionId };
      let decision: EngineDecision;
      try {
        decision = deps.enabled()
          ? evalPure({ req, rules: deps.rules.list(), now: deps.now(), live: deps.live ? new Set(deps.live() ?? []) : undefined, safeList: deps.safeList() })
          : { action: "ask", danger: requestDanger(req) };
      } catch {
        return { action: "ask", danger: { dangerous: true, categories: [] } }; // lỗi bất ngờ: luôn hỏi
      }
      remember(r, req, decision.danger.categories);
      if (decision.action === "allow") {
        if (decision.ruleId) deps.rules.touch(decision.ruleId);
        record({
          sessionId: r.sessionId, agent: r.agent, project: r.project ?? lastDir(req.cwd), tool: r.tool, command: detailOf(req.tool, req.input),
          danger: decision.danger.categories, result: decision.by === "rule" ? "auto-rule" : "auto-safe", by: decision.by, ruleId: decision.ruleId, env: r.env,
        });
      }
      return decision;
    },
    record,
    recordView(view, result, by) {
      const m = remembered.get(keyOf(view.sessionId, view.tool, view.detail));
      record({
        sessionId: view.sessionId, agent: m?.req.agent ?? view.agent ?? "claude", project: m?.project ?? "", tool: view.tool, command: view.detail,
        danger: m?.danger ?? [], result, by, env: m?.env ?? view.envLabel,
      });
    },
    addFromDecision(view, choice, by, opts) {
      const m = remembered.get(keyOf(view.sessionId, view.tool, view.detail));
      if (!m) return { ok: false, error: "unknown-request" };
      const res = ruleFromRequest(m.req, choice, { now: deps.now(), count: deps.rules.list().length, newId: deps.newId, by, dir: opts?.dir, home: deps.home?.() });
      if (!res.ok) return res;
      if (!deps.rules.add(res.rule)) return { ok: false, error: "store-full" };
      return res;
    },
    endSession(sessionId) {
      for (const [k, v] of remembered) if (v.req.sessionId === sessionId) remembered.delete(k);
      return deps.rules.endSession(sessionId);
    },
  };
}

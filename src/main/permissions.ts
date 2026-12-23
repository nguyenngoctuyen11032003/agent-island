import type { ServerResponse } from "node:http";
import { shorten } from "../core/redact";
import type { PermissionView } from "../core/types";
import { RULE_EXPIRIES, type AgentId, type AlwaysChoice, type RuleScopeKind } from "../core/agent-types";
import { decisionOutput, permissionExtras, validPicks, type DecideOptions, type Decision } from "../core/permission-info";

export { isDangerous } from "../core/danger";
export type { Decision, DecideOptions };

/**
 * Hạn giữ một yêu cầu: bằng hạn chờ của hook (590 s, xem DECISION_TIMEOUT_MAX trong hook/hook.js) và nhỏ hơn timeout 600 s
 * của Claude Code. Hết hạn => hook tự đóng kết nối và trả về terminal.
 */
export const PERMISSION_HOLD_MS = 590_000;
/** Hook đóng trong khoảng này trước `expiresAt` vẫn coi là "hết giờ" (đồng hồ hook khởi động sớm hơn island vài trăm ms). */
const EXPIRY_SLACK_MS = 5_000;

/** View của yêu cầu quyền, kèm mốc hết hạn (ms UTC). `expiresAt` sẽ được thêm vào `PermissionView` ở types.ts (xem NOTES/agents-queue.md). */
export type PermissionRequest = PermissionView & { expiresAt?: number };

/** Thông tin thêm của yêu cầu (nguồn hook từ xa, nhãn môi trường). */
export interface PermissionMeta { agent?: AgentId; envLabel?: string }
/** Ai quyết: người dùng ở island/điện thoại, hoặc hệ thống (tắt app, hết giờ). */
export type DecidedBy = "island" | "phone" | "system";
/** "closed" = hook đóng kết nối khi island chưa quyết (người dùng trả lời ở terminal); "expired" = hết hạn 590 s. */
export type ClosedReason = "closed" | "expired";

export interface BatchResult { done: number[]; skipped: number[] }
export interface BrokerOptions {
  /** Rút ngắn hạn giữ (chỉ để thử nghiệm); không bao giờ dài hơn 590 s. */
  holdMs?: number;
  /**
   * Mã của yêu cầu đầu tiên (mặc định 1). App truyền mốc giờ lúc mở: mã không trùng giữa hai lần chạy, nên trang điện thoại hay cửa sổ
   * còn giữ mã cũ không thể cho phép NHẦM một yêu cầu khác của lần chạy sau.
   */
  firstId?: number;
  /** Đồng hồ đơn điệu (test thay được): giờ máy bị chỉnh giữa lúc chờ không được biến "đã trả lời ở terminal" thành "hết giờ". */
  mono?: () => number;
}

/** Kết nối của hook đã đóng / đã ghi xong (sự kiện 'close' có thể chưa kịp phát). Thuộc tính vắng (response bọc/giả) coi như còn sống. */
const gone = (res: ServerResponse) => res.destroyed === true || res.writableEnded === true || res.socket?.destroyed === true;

const SCOPES: readonly RuleScopeKind[] = ["command", "tool-project", "tool-dir"];
/** Lựa chọn "Luôn cho phép" có đúng hình dạng không (dữ liệu từ renderer/điện thoại không tin được). */
const validAlwaysChoice = (v: unknown): v is AlwaysChoice => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const c = v as Record<string, unknown>;
  return SCOPES.includes(c.scope as RuleScopeKind) && RULE_EXPIRIES.includes(c.expiry as never);
};

/** Duyệt hàng loạt "allow" chỉ cho yêu cầu đọc đủ ở thẻ: không nguy hiểm, không bị cắt, không câu hỏi, không phải kế hoạch. */
export const batchAllowable = (p: PermissionView): boolean => !p.danger && !p.truncated && !p.questions && p.tool !== "ExitPlanMode" && p.tool !== "AskUserQuestion";

interface Pending { req: PermissionRequest; res: ServerResponse; payload: Record<string, unknown>; source: "claude" | "codex"; since: number; timer?: NodeJS.Timeout }

/** Giữ các yêu cầu quyền đang chờ (kết nối HTTP của hook mở sẵn). */
export class PermissionBroker {
  private seq = 0;
  private pending = new Map<number, Pending>();
  private holdMs: number;
  private mono: () => number;
  onChange: () => void = () => {};
  /** Đã trả lời hook (island/điện thoại/hệ thống). Người tích hợp ghi nhật ký và tạo quy tắc "luôn cho phép" từ `opts.alwaysChoice` ở đây. */
  onDecided: (view: PermissionRequest, result: "allow" | "deny" | "terminal", opts: DecideOptions, by: DecidedBy) => void = () => {};
  /** Hook đóng kết nối mà island chưa quyết: đã trả lời ở terminal, hoặc hook hết giờ. */
  onClosed: (view: PermissionRequest, reason: ClosedReason) => void = () => {};

  constructor(opts: BrokerOptions = {}) {
    this.mono = opts.mono ?? (() => performance.now());
    this.holdMs = Number.isFinite(opts.holdMs) && opts.holdMs! > 0 ? Math.min(opts.holdMs!, PERMISSION_HOLD_MS) : PERMISSION_HOLD_MS;
    if (Number.isSafeInteger(opts.firstId) && opts.firstId! > 0) this.seq = opts.firstId! - 1;
  }

  add(sessionId: string, payload: Record<string, unknown>, res: ServerResponse, source: "claude" | "codex" = "claude", meta: PermissionMeta = {}): PermissionRequest {
    const tool = typeof payload.tool_name === "string" ? payload.tool_name : "?";
    const x = permissionExtras(payload);
    // Câu hỏi mà island không hiển thị đủ: để terminal tự hỏi, không giữ.
    // Codex chỉ nhận cho phép/từ chối đơn giản: không có "luôn cho phép" và không trả lời câu hỏi.
    if (source === "codex") { x.always = false; if (tool === "AskUserQuestion") x.questions = undefined; }
    const unanswerable = tool === "AskUserQuestion" && !x.questions;
    // Không bao giờ lỏng hơn phân loại chi tiết: dangerInfo nói nguy hiểm thì là nguy hiểm.
    const danger = x.danger || x.dangerInfo?.dangerous === true;
    const createdAt = Date.now();
    const req: PermissionRequest = {
      id: ++this.seq,
      sessionId,
      tool,
      target: shorten(x.detail, 80),
      detail: x.detail,
      danger,
      ...(x.truncated ? { truncated: true } : {}),
      createdAt,
      expiresAt: createdAt + this.holdMs,
      ...(x.diff ? { diff: x.diff } : {}),
      ...(x.added !== undefined ? { added: x.added } : {}),
      ...(x.removed !== undefined ? { removed: x.removed } : {}),
      ...(x.questions ? { questions: x.questions } : {}),
      // Lệnh nguy hiểm không bao giờ được đề nghị "luôn cho phép".
      ...(x.always && !danger ? { always: true } : {}),
      ...(x.link ? { link: x.link } : {}),
      ...(x.dangerInfo ? { dangerInfo: x.dangerInfo } : {}),
      agent: meta.agent ?? source,
      // Hook PermissionRequest bên trong subagent mang agent_id/agent_type (đã quan sát): roster gắn đúng subagent đó "cần bạn".
      ...(typeof payload.agent_id === "string" && payload.agent_id ? { agentId: payload.agent_id.slice(0, 200) } : {}),
      ...(typeof payload.agent_type === "string" && payload.agent_type ? { agentType: payload.agent_type.slice(0, 80) } : {}),
      ...(meta.envLabel ? { envLabel: meta.envLabel } : {}),
    };
    if (unanswerable) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
      return req;
    }
    // Hook đã bỏ đi trước khi kịp giữ (hủy ngay, terminal đã trả lời): đừng giữ yêu cầu "ma" mà 'close' sẽ không bao giờ dọn.
    if (gone(res)) return req;
    const entry: Pending = { req, res, payload, source, since: this.mono() };
    this.pending.set(req.id, entry);
    // Người dùng trả lời ở terminal (hoặc hook hết giờ) => hook bị hủy => kết nối đóng.
    res.on("close", () => this.closed(req.id));
    // Lưới an toàn: hook không đóng (agent không giết hook) thì tự trả về terminal sau hạn, không bao giờ allow/deny.
    entry.timer = setTimeout(() => this.expire(req.id), this.holdMs + EXPIRY_SLACK_MS);
    entry.timer.unref?.();
    this.onChange();
    return req;
  }

  /** Theo thứ tự đến (cũ nhất trước). */
  list(): PermissionRequest[] {
    return [...this.pending.values()].map((p) => p.req);
  }

  /** Gỡ khỏi hàng đợi (một lần duy nhất) và hủy hẹn giờ. */
  private take(id: number): Pending | undefined {
    const p = this.pending.get(id);
    if (!p) return undefined;
    this.pending.delete(id);
    clearTimeout(p.timer);
    return p;
  }

  /** Kết nối đóng lúc này là vì hết hạn giữ hay vì đã trả lời ở terminal. */
  private reasonOf(p: Pending): ClosedReason { return this.mono() - p.since >= this.holdMs - EXPIRY_SLACK_MS ? "expired" : "closed"; }

  private closed(id: number, reasonOverride?: ClosedReason) {
    const p = this.take(id);
    if (!p) return;
    const reason = reasonOverride ?? this.reasonOf(p);
    this.safe(() => this.onClosed(p.req, reason));
    this.onChange();
  }

  private expire(id: number) {
    const p = this.pending.get(id);
    if (!p) return;
    if (!gone(p.res)) {
      try { p.res.writeHead(200, { "content-type": "application/json" }); p.res.end("{}"); } catch { /* kết nối chết: coi như đã đóng */ }
    }
    this.closed(id, "expired");
  }

  private safe(fn: () => void) { try { fn(); } catch { /* nhật ký hỏng không được làm hỏng luồng duyệt */ } }

  /** Trả lời cho hook. "terminal" = không quyết định, để terminal tự hỏi. Dữ liệu từ renderer/điện thoại luôn được kiểm tra lại ở đây. */
  decide(id: number, decision: Decision, opts: DecideOptions = {}): boolean {
    return this.decideAs(id, decision, opts, opts.by === "phone" ? "phone" : "island");
  }

  private decideAs(id: number, decision: Decision, opts: DecideOptions, by: DecidedBy): boolean {
    const p = this.pending.get(id);
    if (!p) return false;
    if (decision !== "allow" && decision !== "deny" && decision !== "terminal") return false;
    const o: DecideOptions = {};
    const wantsRule = opts.alwaysChoice !== undefined;
    if (wantsRule) {
      // "Luôn cho phép" có phạm vi + hạn: chỉ khi cho phép một yêu cầu không nguy hiểm mà agent đề xuất quy tắc. Island tự quản quy tắc.
      if (decision !== "allow" || p.req.danger || !p.req.always || p.req.questions || !validAlwaysChoice(opts.alwaysChoice)) return false;
      o.alwaysChoice = { scope: opts.alwaysChoice.scope, expiry: opts.alwaysChoice.expiry };
    }
    if (decision === "allow") {
      if (p.req.questions) {
        // Câu hỏi: chỉ "cho phép" khi có lựa chọn hợp lệ; ngược lại từ chối trả lời.
        if (!validPicks(p.req.questions, opts.picked)) return false;
        o.picked = opts.picked;
      } else if (p.req.danger && opts.always) {
        return false;
      } else if (opts.always === true && p.req.always && !wantsRule) {
        o.always = true;
      }
    }
    // Gỡ trước khi ghi: lần trả lời thứ hai (island + điện thoại, bấm đúp) thấy không còn và trả false.
    this.take(id);
    let delivered = false;
    if (!gone(p.res)) {
      try {
        p.res.writeHead(200, { "content-type": "application/json" });
        p.res.end(decisionOutput(decision, p.payload, o, p.source));
        delivered = true;
      } catch { /* kết nối chết giữa chừng: coi như không trả lời được */ }
    }
    if (delivered) this.safe(() => this.onDecided(p.req, decision, by === "system" ? o : { ...o, by }, by));
    // Hook đã đi mất trước khi ta kịp trả lời (người dùng đã trả lời ở terminal): báo "đóng", không ghi quyết định nào.
    else this.safe(() => this.onClosed(p.req, this.reasonOf(p)));
    this.onChange();
    return delivered;
  }

  /**
   * Duyệt hàng loạt. "allow" chỉ áp dụng cho yêu cầu `batchAllowable` (không nguy hiểm, không bị cắt, không câu hỏi, không phải kế hoạch);
   * "deny" áp dụng cho mọi yêu cầu không có câu hỏi. Yêu cầu không đủ điều kiện/không còn/đã đóng nằm trong `skipped`. Không bao giờ tạo quy tắc.
   */
  decideBatch(ids: number[], decision: "allow" | "deny", opts: { by?: "island" | "phone" } = {}): BatchResult {
    const out: BatchResult = { done: [], skipped: [] };
    if (!Array.isArray(ids)) return out;
    const by: DecidedBy = opts.by === "phone" ? "phone" : "island";
    const known = decision === "allow" || decision === "deny";
    const seen = new Set<number>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (!known) { out.skipped.push(id); continue; }
      const p = Number.isInteger(id) ? this.pending.get(id) : undefined;
      const eligible = !!p && !p.req.questions && (decision === "deny" || batchAllowable(p.req));
      if (eligible && this.decideAs(id, decision, {}, by)) out.done.push(id);
      else out.skipped.push(id);
    }
    return out;
  }

  /**
   * Yêu cầu đã qua (island thấy sự kiện chứng tỏ người dùng đã trả lời ở terminal: lời nhắc mới, công cụ đó đã chạy xong, phiên kết thúc…)
   * mà kết nối của hook chưa đóng: gỡ thẻ (không còn "thẻ ma") và trả `{}` cho hook = để terminal tự hỏi, y như hết giờ.
   * KHÔNG BAO GIỜ allow/deny thay người dùng. Ghi nhận là "đóng" (terminal đã trả lời). Trả false nếu yêu cầu không còn.
   */
  release(id: number): boolean {
    const p = this.take(id);
    if (!p) return false;
    if (!gone(p.res)) {
      try { p.res.writeHead(200, { "content-type": "application/json" }); p.res.end("{}"); } catch { /* hook đã đi */ }
    }
    this.safe(() => this.onClosed(p.req, "closed"));
    this.onChange();
    return true;
  }

  /** Khi tắt app: trả về terminal hết. */
  releaseAll() {
    for (const id of [...this.pending.keys()]) this.decideAs(id, "terminal", {}, "system");
  }
}

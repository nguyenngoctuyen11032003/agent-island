import type { PermissionView } from "../../../core/types";
import type { DecideOptions, Decision } from "../../../core/permission-info";
import { agentGate, cleanAgentText, gateDanger, type AgentLevel } from "../../../core/agent-mode";
import type { AgentId } from "../../../core/agent-types";

/**
 * Cầu nối "xin quyền công cụ" của agent ngoài (Claude `can_use_tool`) với bộ duyệt có sẵn của island (PermissionBroker).
 * Broker vốn giữ một kết nối HTTP của hook; ở đây ta đưa cho nó một "response giả" bắt câu trả lời → giải quyết Promise.
 * Nhờ vậy dùng NGUYÊN: thẻ island, phân loại nguy hiểm, hết giờ, duyệt từ điện thoại, nhật ký quyết định.
 *
 * Bất biến an toàn:
 *  - hết giờ / hủy / lỗi / đóng không trả lời  ⇒ TỪ CHỐI (không bao giờ tự duyệt);
 *  - chỉ "allow" khi broker trả allow (người dùng bấm) hoặc bộ duyệt của app (agentGate) cho phép phần KHÔNG nguy hiểm ở mức "full";
 *  - câu hỏi (AskUserQuestion) chỉ allow khi người dùng chọn đáp án (broker kiểm lại).
 */
export interface ResLike {
  writeHead(status: number, headers?: Record<string, string>): unknown;
  end(body?: string): unknown;
  on(ev: "close", fn: () => void): unknown;
}

/** Phần của PermissionBroker mà cầu nối dùng (để test bằng đối tượng giả). */
export interface BrokerPort {
  add(sessionId: string, payload: Record<string, unknown>, res: ResLike, source?: "claude" | "codex", meta?: { agent?: AgentId; envLabel?: string }): PermissionView & { expiresAt?: number };
  decide(id: number, decision: Decision, opts?: DecideOptions): boolean;
  release(id: number): boolean;
}

export type Verdict =
  | { behavior: "allow"; updatedInput?: Record<string, unknown>; permId?: number; auto?: boolean }
  | { behavior: "deny"; message: string; permId?: number; reason: "user" | "timeout" | "stopped" | "error" };

export interface ApprovalDeps {
  broker: BrokerPort;
  /** Quy tắc "Luôn cho phép" của island (nếu có): "allow" → cho phép ngay. Nguy hiểm không bao giờ được engine cho phép. */
  rule?(req: { sessionId: string; tool: string; input: Record<string, unknown>; cwd: string }): "allow" | "ask";
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (h: unknown) => void;
  cuActive(): boolean;
  /** Báo giao diện: thẻ mới / thẻ đã quyết. */
  onAsk?(info: { permId: number; tool: string; input: Record<string, unknown>; danger: boolean; expiresAt?: number }): void;
  onSettled?(permId: number, v: Verdict): void;
}

export interface ApprovalReq {
  /** Id phiên làm việc (tiền tố "work:" để island phân biệt). */
  sessionId: string;
  level: AgentLevel;
  cwd: string;
  tool: string;
  input: Record<string, unknown>;
  timeoutMs: number;
  agent: "claude" | "codex";
  /** Việc thao tác máy: công cụ chỉ đọc lành tính không hỏi (agentGate). */
  readAuto?: boolean;
}

const DENY_MSG = {
  user: "Người dùng đã từ chối thao tác này trong Agent Island. Đừng thử lại y hệt; hãy giải thích ngắn gọn và chọn cách khác hoặc hỏi người dùng.",
  timeout: "Hết thời gian chờ người dùng duyệt nên thao tác bị từ chối. Đừng thử lại y hệt; hỏi người dùng hoặc chọn cách khác.",
  stopped: "Phiên làm việc đã dừng.",
  error: "Không xin được quyền cho thao tác này nên bị từ chối.",
};

/** Một yêu cầu: trả phán quyết. Không bao giờ ném lỗi (lỗi ⇒ từ chối). */
export function askApproval(d: ApprovalDeps, r: ApprovalReq): { verdict: Promise<Verdict>; cancel(): void } {
  let cancelled = false;
  let stopping = false;
  let permId: number | undefined;
  let release: (() => void) | undefined;
  const verdict = new Promise<Verdict>((resolve) => {
    try {
      // 1) bộ duyệt của app: mức "full" tự cho phép phần không nguy hiểm; công cụ điều khiển máy: người gác h-cu tự hỏi.
      if (agentGate(r.level, r.tool, r.input, r.cwd, { cuActive: d.cuActive(), readAuto: r.readAuto }) === "allow") { resolve({ behavior: "allow", auto: true }); return; }
      // 2) quy tắc đã tạo ở island (engine không bao giờ cho phép lệnh nguy hiểm).
      if (d.rule?.({ sessionId: r.sessionId, tool: r.tool, input: r.input, cwd: r.cwd }) === "allow") { resolve({ behavior: "allow", auto: true }); return; }

      // 3) hỏi người dùng qua broker bằng response giả.
      let settled = false;
      let timer: unknown;
      const finish = (v: Verdict) => {
        if (settled) return;
        settled = true;
        d.clearTimeout(timer);
        if (permId !== undefined) { try { d.onSettled?.(permId, v); } catch { /* giao diện lỗi không ảnh hưởng quyết định */ } }
        resolve(v);
      };
      let closeCb: (() => void) | undefined;
      const res: ResLike = {
        writeHead: () => res,
        end: (body?: string) => {
          let behavior = "";
          let updatedInput: Record<string, unknown> | undefined;
          try {
            const j = JSON.parse(body && body.trim() ? body : "{}") as { hookSpecificOutput?: { decision?: { behavior?: unknown; updatedInput?: unknown } } };
            const dec = j.hookSpecificOutput?.decision;
            behavior = typeof dec?.behavior === "string" ? dec.behavior : "";
            if (dec?.updatedInput && typeof dec.updatedInput === "object" && !Array.isArray(dec.updatedInput)) updatedInput = dec.updatedInput as Record<string, unknown>;
          } catch { behavior = ""; }
          // "{}" = hết giờ/đóng/để terminal hỏi: ở chế độ làm việc KHÔNG có terminal ⇒ từ chối.
          if (behavior === "allow") finish({ behavior: "allow", ...(updatedInput ? { updatedInput } : {}), permId });
          else if (stopping) finish({ behavior: "deny", message: DENY_MSG.stopped, permId, reason: "stopped" });
          else finish({ behavior: "deny", message: behavior === "deny" ? DENY_MSG.user : DENY_MSG.timeout, permId, reason: behavior === "deny" ? "user" : "timeout" });
          queueMicrotask(() => closeCb?.());
          return res;
        },
        on: (_ev, fn) => { closeCb = fn; return res; },
      };
      const payload = { session_id: r.sessionId, hook_event_name: "PermissionRequest", tool_name: r.tool, tool_input: r.input, cwd: r.cwd };
      const view = d.broker.add(r.sessionId, payload, res, r.agent, { agent: r.agent });
      permId = view.id;
      // Broker có thể không giữ yêu cầu (câu hỏi không hiển thị được ⇒ trả "{}" ngay): end() đã chạy ⇒ settled.
      if (!settled) {
        d.onAsk?.({ permId: view.id, tool: r.tool, input: r.input, danger: view.danger || gateDanger(r.tool, r.input), expiresAt: Date.now() + r.timeoutMs });
        timer = d.setTimeout(() => { if (!settled) { try { d.broker.release(view.id); } catch { /* bỏ qua */ } finish({ behavior: "deny", message: DENY_MSG.timeout, permId, reason: "timeout" }); } }, r.timeoutMs);
        release = () => { stopping = true; if (permId !== undefined) { try { d.broker.release(permId); } catch { /* bỏ qua */ } } finish({ behavior: "deny", message: DENY_MSG.stopped, permId, reason: "stopped" }); };
        if (cancelled) release();
      }
    } catch {
      resolve({ behavior: "deny", message: DENY_MSG.error, reason: "error" });
    }
  });
  return { verdict, cancel() { cancelled = true; release?.(); } };
}

/** Thông điệp từ chối dành cho model ở các tình huống khác (giới hạn phiên). */
export const denyMessage = (k: keyof typeof DENY_MSG): string => DENY_MSG[k];

/** Mô tả an toàn của yêu cầu cho giao diện. */
export const permSummary = (tool: string, summary: string): string => cleanAgentText(`${tool}: ${summary}`, 220);

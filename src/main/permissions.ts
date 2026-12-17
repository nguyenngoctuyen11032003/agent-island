import type { ServerResponse } from "node:http";
import { shorten } from "../core/redact";
import type { PermissionView } from "../core/types";
import { decisionOutput, permissionExtras, validPicks, type DecideOptions, type Decision } from "../core/permission-info";

export { isDangerous } from "../core/danger";
export type { Decision, DecideOptions };
export type PermissionRequest = PermissionView;

/** Kết nối của hook đã đóng / đã ghi xong (sự kiện 'close' có thể chưa kịp phát). Thuộc tính vắng (response bọc/giả) coi như còn sống. */
const gone = (res: ServerResponse) => res.destroyed === true || res.writableEnded === true || res.socket?.destroyed === true;

/** Giữ các yêu cầu quyền đang chờ (kết nối HTTP của hook mở sẵn). */
export class PermissionBroker {
  private seq = 0;
  private pending = new Map<number, { req: PermissionRequest; res: ServerResponse; payload: Record<string, unknown>; source: "claude" | "codex" }>();
  onChange: () => void = () => {};

  add(sessionId: string, payload: Record<string, unknown>, res: ServerResponse, source: "claude" | "codex" = "claude"): PermissionRequest {
    const tool = typeof payload.tool_name === "string" ? payload.tool_name : "?";
    const x = permissionExtras(payload);
    // Câu hỏi mà island không hiển thị đủ: để terminal tự hỏi, không giữ.
    // Codex chỉ nhận cho phép/từ chối đơn giản: không có "luôn cho phép" và không trả lời câu hỏi.
    if (source === "codex") { x.always = false; if (tool === "AskUserQuestion") x.questions = undefined; }
    const unanswerable = tool === "AskUserQuestion" && !x.questions;
    const req: PermissionRequest = {
      id: ++this.seq,
      sessionId,
      tool,
      target: shorten(x.detail, 80),
      detail: x.detail,
      danger: x.danger,
      ...(x.truncated ? { truncated: true } : {}),
      createdAt: Date.now(),
      ...(x.diff ? { diff: x.diff } : {}),
      ...(x.added !== undefined ? { added: x.added } : {}),
      ...(x.removed !== undefined ? { removed: x.removed } : {}),
      ...(x.questions ? { questions: x.questions } : {}),
      // Lệnh nguy hiểm không bao giờ được đề nghị "luôn cho phép".
      ...(x.always && !x.danger ? { always: true } : {}),
      ...(x.link ? { link: x.link } : {}),
    };
    if (unanswerable) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
      return req;
    }
    // Hook đã bỏ đi trước khi kịp giữ (hủy ngay, terminal đã trả lời): đừng giữ yêu cầu "ma" mà 'close' sẽ không bao giờ dọn.
    if (gone(res)) return req;
    this.pending.set(req.id, { req, res, payload, source });
    // Người dùng trả lời ở terminal => hook bị Claude Code hủy => kết nối đóng.
    res.on("close", () => {
      if (this.pending.delete(req.id)) this.onChange();
    });
    this.onChange();
    return req;
  }

  list(): PermissionRequest[] {
    return [...this.pending.values()].map((p) => p.req);
  }

  /** Trả lời cho hook. "terminal" = không quyết định, để terminal tự hỏi. Dữ liệu từ renderer luôn được kiểm tra lại ở đây. */
  decide(id: number, decision: Decision, opts: DecideOptions = {}): boolean {
    const p = this.pending.get(id);
    if (!p) return false;
    if (decision !== "allow" && decision !== "deny" && decision !== "terminal") return false;
    const o: DecideOptions = {};
    if (decision === "allow") {
      if (p.req.questions) {
        // Câu hỏi: chỉ "cho phép" khi có lựa chọn hợp lệ; ngược lại từ chối trả lời.
        if (!validPicks(p.req.questions, opts.picked)) return false;
        o.picked = opts.picked;
      } else if (p.req.danger && opts.always) {
        return false;
      } else if (opts.always === true && p.req.always) {
        o.always = true;
      }
    }
    // Gỡ trước khi ghi: lần trả lời thứ hai (island + điện thoại, bấm đúp) thấy không còn và trả false.
    this.pending.delete(id);
    let delivered = false;
    if (!gone(p.res)) {
      try {
        p.res.writeHead(200, { "content-type": "application/json" });
        p.res.end(decisionOutput(decision, p.payload, o, p.source));
        delivered = true;
      } catch { /* kết nối chết giữa chừng: coi như không trả lời được */ }
    }
    this.onChange();
    return delivered;
  }

  /** Khi tắt app: trả về terminal hết. */
  releaseAll() {
    for (const id of [...this.pending.keys()]) this.decide(id, "terminal");
  }
}

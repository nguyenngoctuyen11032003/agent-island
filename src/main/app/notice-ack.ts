import type { AckPayload } from "../../core/agent-types";
import { getInbox, inboxTap } from "../modules/inbox";
import { notifAck } from "../modules/notifications";
import { ackNotice, markSessionSeen } from "./notice-state";
import { pushState } from "./snapshot";

/**
 * NHẤP = ĐÃ ĐỌC (kênh `agentx:ack`). Dữ liệu từ renderer không được tin: kiểm hình dạng, giới hạn độ dài, chỉ dùng cho đúng các module đã biết.
 *  - agent: đánh dấu "đã xem" (khóa kèm mốc nên thông báo mới không bị nuốt) và các mục hộp thư của phiên là đã đọc. Thẻ quyền/câu hỏi KHÔNG bị quyết định
 *    (chỉ tắt chuông/nhấp nháy; vẫn chờ ở danh sách cho tới khi bạn Cho phép/Từ chối).
 *  - activity: thông báo của module khác. Windows toast → mục hộp thư của toast đó đã đọc; nhắc việc của hộp thư → mục đó đã đọc.
 * Trả số mục hộp thư đã đổi.
 */
const SESSION_ID = /^[A-Za-z0-9._:-]{1,120}$/;
const ACK_KEY = /^(wait|ask|done):([A-Za-z0-9._:-]{1,120}):(\d{1,16})$/;
const short = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

export function ackFromRenderer(p: unknown): number {
  if (!p || typeof p !== "object") return 0;
  const o = p as Record<string, unknown>;
  let n = 0;
  if (o.kind === "agent") {
    const sid = o.sessionId;
    if (typeof sid !== "string" || !SESSION_ID.test(sid)) return 0;
    let kinds: Array<"perm" | "waiting" | "ask" | "done"> = ["perm", "waiting", "ask", "done"]; // nhấp ở roster/danh sách: mọi mục của phiên
    if (typeof o.ackKey === "string") {
      const m = ACK_KEY.exec(o.ackKey);
      if (!m || m[2] !== sid) return 0;
      ackNotice(o.ackKey);
      kinds = m[1] === "wait" ? ["perm", "waiting"] : m[1] === "ask" ? ["ask"] : ["done"];
    }
    markSessionSeen(sid); // bảng Agent: kết quả/câu hỏi của phiên này đã được xem
    n = inboxTap.agentMark?.(sid, kinds, "read") ?? 0;
  } else if (o.kind === "activity") {
    if (!short(o.moduleId, 64) || !short(o.key, 200) || typeof o.createdAt !== "number" || !Number.isFinite(o.createdAt)) return 0;
    ackNotice(`${o.moduleId}:${o.key}:${o.createdAt}`);
    if (o.moduleId === "notifications" && short(o.id, 40)) { if (notifAck(o.id)) n = 1; }
    else if (o.moduleId === "calendar" && short(o.id, 200)) { n = getInbox()?.markExternal("calendar", [`remind|${o.id}`]) ?? 0; } // nhắc họp: mục hộp thư của lời nhắc đó
    else if (o.moduleId === "inbox" && short(o.id, 80)) { try { if (getInbox()?.mark(o.id, "read")) n = 1; } catch { /* mục đã hết hạn */ } }
  } else return 0;
  pushState();
  return n;
}

export type { AckPayload };

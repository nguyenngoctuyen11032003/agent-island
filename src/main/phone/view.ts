/** Dạng gọn của yêu cầu quyền gửi tới điện thoại và luật "được trả lời kiểu gì". Thuần, không I/O. */
import type { PermissionView } from "../../core/types";
import { redact } from "../../core/redact";

export type Listed = PermissionView & { expiresAt?: number };

/**
 * Cách điện thoại được trả lời một yêu cầu:
 *  - "tap":  không nguy hiểm → cho phép/từ chối bằng một chạm (vẫn cần nonce).
 *  - "hold": nguy hiểm, thấy đủ, `allowDanger` bật → từ chối một chạm; cho phép phải GIỮ nút ≥ 1,5 s kèm nonce thứ hai.
 *  - "deny": nguy hiểm, thấy đủ, `allowDanger` tắt → chỉ được từ chối (an toàn); cho phép phải làm trên máy tính.
 *  - "pc":   câu hỏi, kế hoạch, lệnh bị cắt → luôn "trả lời trên máy tính", không có nút nào.
 */
export type PhoneMode = "tap" | "hold" | "deny" | "pc";

export interface PhoneItem {
  id: number;
  tool: string;
  /** Lệnh/mục tiêu đã che bí mật (che lần nữa ở đây: phòng thủ nhiều lớp). */
  what: string;
  mode: PhoneMode;
  danger?: true;
  reasons?: string[];
  /** Thời gian còn lại (ms) tính theo đồng hồ máy chủ. */
  ttl?: number;
  env?: string;
}

const planOrQuestion = (p: PermissionView) => !!p.questions || p.tool === "ExitPlanMode" || p.tool === "AskUserQuestion";

export function phoneMode(p: PermissionView, allowDanger: boolean): PhoneMode {
  if (p.truncated || planOrQuestion(p)) return "pc";
  if (!p.danger) return "tap";
  return allowDanger ? "hold" : "deny";
}

/** Chỉ các yêu cầu còn sống (chưa quá hạn hook). */
export const liveOnly = (list: Listed[], now: number): Listed[] => list.filter((p) => p.expiresAt === undefined || p.expiresAt > now);

export function phoneItems(list: Listed[], now: number, allowDanger: boolean): PhoneItem[] {
  return liveOnly(list, now).map((p) => ({
    id: p.id,
    tool: p.tool,
    what: redact(p.diff ? `${p.target}${p.added !== undefined ? ` (+${p.added}${p.removed ? ` −${p.removed}` : ""})` : ""}` : p.detail),
    mode: phoneMode(p, allowDanger),
    ...(p.danger ? { danger: true as const, reasons: p.dangerInfo?.categories ?? [] } : {}),
    ...(p.expiresAt !== undefined ? { ttl: Math.max(0, p.expiresAt - now) } : {}),
    ...(p.envLabel ? { env: p.envLabel } : {}),
  }));
}

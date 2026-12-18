import type { SectionStatus, UnavailableReason } from "../../main/modules/controls-win/types";

/**
 * Quy tắc hiển thị một ô điều khiển theo trạng thái phần đọc được từ hệ thống (UX-B: không nút giả):
 *  - "hide": máy này không có/không hỗ trợ (không card Wi-Fi, màn hình để bàn, không micro, Windows không có Snipping Tool…) → không vẽ ô;
 *  - "gray": có nhưng tạm không dùng được (không có Internet để chia sẻ, bị chính sách chặn, hệ thống chậm…) → ô xám + lý do ngắn;
 *  - "skeleton": đang đọc lần đầu → khung xương cùng cỡ (bố cục không nhảy);
 *  - "show": dùng được.
 */
export type TileMode = "show" | "gray" | "hide" | "skeleton";

/** Lý do nghĩa là "máy này không có chức năng đó" (khác lỗi tạm thời). */
export const ABSENT_REASONS: readonly UnavailableReason[] = ["no-capture", "no-display", "no-radio", "no-adapter", "unsupported", "not-windows", "no-mic"];

export function tileMode(status: SectionStatus, reason?: UnavailableReason): TileMode {
  if (status === "loading") return "skeleton";
  if (status === "ok") return "show";
  return reason && ABSENT_REASONS.includes(reason) ? "hide" : "gray";
}

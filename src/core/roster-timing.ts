// Ngưỡng thời gian dùng chung giữa reducer (đóng subagent mất sự kiện) và agent-roster (cách hiển thị). Không phụ thuộc gì khác.

/** Mới bắt đầu, chưa có công cụ nào: "đang chuẩn bị" trong ngần này, sau đó là "đang chạy" (đang suy nghĩ). */
export const PREPARING_MS = 15_000;
/** Subagent không có sự kiện và không có công cụ nào đang mở trong ngần này → "im lặng" (không phải lỗi). */
export const SILENT_MS = 3 * 60_000;
/** Như trên nhưng đang có công cụ mở (lệnh dài): ngưỡng im lặng dài hơn. */
export const SILENT_TOOL_OPEN_MS = 30 * 60_000;
/** Im lặng quá ngần này thì coi là đã mất SubagentStop: không tính "đang chạy", reducer đóng nó (endReason "expired"). */
export const SUBAGENT_EXPIRE_MS = 20 * 60_000;
export const SUBAGENT_EXPIRE_TOOL_OPEN_MS = 4 * 60 * 60_000;
/** Việc nền (shell, monitor…) tính từ lần đầu thấy quá ngần này thì thôi chờ (dev server, watcher chạy mãi). Workflow và PID không rõ dùng hai ngưỡng trên. */
export const BACKGROUND_EXPIRE_MS = 60 * 60_000;
/** Đơn vị xong/thất bại trong ngần này còn tính vào "xong gần đây". */
export const DONE_WINDOW_MS = 10 * 60_000;
/** Lượt kết thúc vì lỗi (StopFailure) còn đòi người dùng chú ý trong ngần này. */
export const ERROR_ATTENTION_MS = 10 * 60_000;
/** Phiên vừa mở chưa có prompt: "đang chuẩn bị" trong ngần này. */
export const IDLE_PREPARING_MS = 60_000;

import type { IslandAction } from "./actions";
import type { MessageUsage, ProviderId } from "./provider-types";

import type { TaskBrief } from "./task-brief";

export type ActionState = "pending" | "done" | "dismissed" | "failed";
export interface ChatAction { action: IslandAction; state: ActionState; note?: string; preview?: string; /** Đường dẫn đã xem trước của hành động `open` (do main lưu). */ path?: string;
  /** Việc `work` mà Chế độ làm việc đang TẮT: không tự chạy; bấm thẻ = đồng ý bật công tắc rồi chạy. */ needsEnable?: boolean;
  /** Việc `computer`/`work`: câu trước của người dùng + cách mô hình hiểu, đi kèm cho người thực hiện (core/task-brief.ts). Do main lưu. */
  brief?: TaskBrief }
export interface ChatMessage {
  id: string; role: "user" | "assistant"; content: string; ts: number; error?: boolean; voice?: boolean; actions?: ChatAction[];
  /** Model đã trả lời tin này (tin cũ không có → hiển thị "unknown"). */
  model?: string;
  /** Provider đã trả lời tin này (thêm bởi Agent A; tin cũ không có). */
  provider?: ProviderId;
  /** Model của tin này do NGƯỜI DÙNG chọn tay (không phải "Tự động"): chỉ khi đó việc work/computer từ tin này dùng đúng model đó. */
  modelPinned?: boolean;
  usage?: MessageUsage;
  /** Đề xuất mô hình phát nhưng bị loại khi kiểm tra (giao diện hiện "đề xuất bị bỏ: lý do"); không bao giờ nuốt im lặng. */
  dropped?: Array<{ type: string; reason: string }>;
  /** Lỗi xảy ra GIỮA câu trả lời: `content` giữ phần chữ đã nhận được, `errorText` là thông điệp lỗi (hiện ở thẻ lỗi bên dưới). Tin lỗi thuần không có trường này (content = thông điệp). */
  errorText?: string;
  /** Nội dung "đang suy nghĩ" (nếu provider trả về). */
  thinking?: string;
}
export interface Conversation {
  id: string; title: string; createdAt: number; updatedAt: number; messages: ChatMessage[];
  /** Model/provider nhớ theo từng hội thoại. */
  model?: string;
  provider?: ProviderId;
}
export type ConversationSummary = Pick<Conversation, "id" | "title" | "updatedAt"> & { count: number; preview: string };

/** Trần độ dài một câu hỏi (ô nhập chặn gửi, main từ chối: không cắt âm thầm). */
export const MAX_CHAT_CHARS = 8000;

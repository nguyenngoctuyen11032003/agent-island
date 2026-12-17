import type { AdapterStatus, AgentId } from "../core/agent-types";

/** Kiểu dùng chung main ↔ renderer (CHỈ kiểu, không phụ thuộc Node): renderer import từ đây, không import agent-adapter.ts. */

/** AdapterStatus (hợp đồng) + chi tiết trạng thái hook để giao diện nói rõ "cần cài lại" / "đã có hook xin quyền". Gán được cho AdapterStatus. */
export interface AdapterStatusEx extends AdapterStatus {
  hookState?: { permissions: boolean; outdated?: boolean };
}

/** Kết quả cài/gỡ (không bao giờ ném lỗi qua IPC). Đường dẫn trong `backup`/`error` đã che thư mục home thành "~". */
export interface AdapterActionResult {
  ok: boolean;
  id: AgentId;
  changed: boolean;
  backup?: string | null;
  warning?: string;
  /** Mã ngắn ("unsupported", "invalid-agent") hoặc thông báo tiếng Việt đã che đường dẫn. */
  error?: string;
  status?: AdapterStatusEx;
}

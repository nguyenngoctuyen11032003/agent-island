/**
 * Cửa ngõ cho phần còn lại của app (đặc biệt là nhà cung cấp trợ lý): lấy dịch vụ phiên, dựng cấu hình MCP cho CLI, mở phiên cho người dùng.
 * Dịch vụ do feature `cu` (src/main/features/cu.ts) tạo lúc khởi động; trước đó mọi hàm ở đây trả null/false.
 */
import type { CuStatusView } from "../../core/cu";
import type { CuService } from "./service";
import { buildMcpConfigFor, installMcpServer, type McpConfig } from "./mcp-config";

let svc: CuService | null = null;
export function setCuService(s: CuService | null): void { svc = s; }
export function cuService(): CuService | null { return svc; }

const listeners = new Set<(s: CuStatusView) => void>();
/** Nghe trạng thái phiên ngay trong main, ĐỒNG BỘ (người nghe chạy xong rồi hành động kế tiếp mới được gửi). */
export function onCuState(cb: (s: CuStatusView) => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }
export function notifyCuState(s: CuStatusView): void { for (const cb of listeners) { try { cb(s); } catch { /* người nghe lỗi không ảnh hưởng phiên */ } } }

/** Có phiên điều khiển đang chạy không (cho nhà cung cấp trợ lý quyết định có gắn MCP không). */
export function cuSessionActive(): boolean { return svc?.connection() != null; }

/**
 * Cấu hình MCP cho phiên ĐANG CHẠY (null nếu không có phiên → đừng gắn công cụ điều khiển máy). Có tác dụng phụ: sao chép máy chủ MCP ra ~/.agent-island/cu-mcp.js.
 * ĐƯỜNG CLI (claude -p, codex exec) dùng công cụ MCP `computer` này (hành động theo lược đồ computer_20251124 + open_app/list_windows/focus_window).
 * ĐƯỜNG API (khóa Anthropic) dùng công cụ gốc `computer_20251124` của Anthropic nhưng gọi CÙNG backend người gác (POST /v1/action với cùng `args`) — sẽ nối ở đợt sau;
 * vì vậy mọi kiểm tra an toàn, hỏi duyệt và nhật ký đều giống nhau ở cả hai đường.
 *  - Claude: `spawn("claude", ["-p", …, ...cfg.claudeArgs], { env: { ...process.env, ...cfg.env } })`
 *  - Codex:  `spawn("codex", ["exec", …cfg.codexArgs, …], { env: { ...process.env, ...cfg.env } })`
 */
export function buildMcpConfig(): McpConfig | null {
  const c = svc?.connection();
  if (!c) return null;
  try { return buildMcpConfigFor({ script: installMcpServer(), port: c.port, token: c.token }); } catch { return null; }
}

/** NGƯỜI DÙNG vừa gõ/nói thêm yêu cầu cho việc đang chạy: trợ lý đang nhường họ thì làm tiếp luôn. Chỉ gọi cho lời của chính người dùng, không cho yêu cầu do mô hình tự sinh. */
export function resumeCuSession(): boolean { return svc?.resume() ?? false; }
/** Việc của trợ lý xong lượt: phiên nghỉ (không tạm dừng khi người dùng chạm máy) cho tới hành động kế tiếp. */
export function restCuSession(): void { svc?.rest(); }

/** Người dùng vừa bấm chạy việc có điều khiển máy: mở phiên luôn. */
export function startCuSession(): Promise<{ ok: boolean; reason?: string }> { return svc ? svc.start() : Promise.resolve({ ok: false, reason: "unsupported" }); }
/** Đơn trực tiếp của chính người dùng cần thao tác máy: mở phiên luôn (đơn là sự đồng ý). Chỉ gọi khi app (không phải mô hình) xác định đó là đơn của họ. */
export function startCuSessionForUser(askedAt?: number): ReturnType<CuService["startForUser"]> { return svc ? svc.startForUser(askedAt) : Promise.resolve({ ok: false, reason: "unsupported" }); }

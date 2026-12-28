/**
 * Cầu nối "trợ lý chat → Chế độ làm việc / Điều khiển máy". Feature "work" đăng ký bộ chạy; chat hỏi `computerTaskReady()` /
 * `workTaskReady()` để biết có được đề xuất hành động `computer` / `work` không. Kết quả của việc giao từ chat quay về đúng
 * cuộc trò chuyện qua `onChatTaskResult` (ChatController đăng ký). Không import electron (module assistant dùng được trong test).
 */
import type { ProviderId } from "../../core/provider-types";
import type { TaskBrief } from "../../core/task-brief";

export interface TaskFrom {
  provider?: ProviderId; model?: string; convId?: string;
  /** Chỉ ChatController đặt: đơn trực tiếp của chính người dùng (tự chạy theo lời nhờ, hoặc họ bấm/nói đồng ý trên thẻ); `askedAt` lúc họ giao. */
  userAsked?: boolean; askedAt?: number;
  /** Câu trước của người dùng + cách mô hình chat hiểu, đi kèm lệnh cho người thực hiện. */
  brief?: TaskBrief;
}
export interface WorkFrom extends TaskFrom { /** Thư mục dự án đã tra từ TÊN dự án (không bao giờ nhận đường dẫn từ mô hình). */ cwd?: string }
export type TaskOutcome = { ok: boolean; message?: string; /** Đã chen vào việc đang chạy / nối tiếp phiên còn mở, không phải việc mới. */ steered?: boolean; /** Không làm vì người dùng vừa dừng: hiện chữ, không đọc to. */ silent?: boolean };

/** Việc đang chạy / đang chờ tin tiếp do cuộc trò chuyện giao (để trợ lý biết mình đang làm gì và chuyển lệnh thêm vào đúng việc đó). */
export interface ActiveChatTask {
  id: string; convId: string; kind: "work" | "computer"; provider: ProviderId;
  /** running = đang làm; waiting = chờ người dùng duyệt; followup = xong lượt, còn nhớ, nhận tin tiếp. */
  state: "running" | "waiting" | "followup";
  task: string; startedAt: number; steps: number;
  /** Lời gần nhất của agent và bước gần nhất (đã làm sạch), để trả lời "tới đâu rồi" mà không phải ngắt việc. */
  lastText?: string; lastStep?: string;
  /** Các lệnh đã chen thêm vào việc này. */
  steers: string[];
  /** Số việc khác đang xếp hàng. */
  queued: number;
}

export interface ComputerRunner {
  /** Người dùng đã bật Điều khiển máy và hệ điều hành hỗ trợ. */
  ready(): boolean;
  /** Máy hỗ trợ nhưng công tắc đang TẮT: chat vẫn đề xuất `computer`, thẻ có nút bật. */
  canEnable?(): boolean;
  run(task: string, o: TaskFrom): Promise<TaskOutcome>;
  /** Có Claude Code/Codex để làm việc thật (không cần bật Chế độ làm việc). Không có = không đề xuất `work`. */
  workReady?(): boolean;
  work?(task: string, o: WorkFrom): Promise<TaskOutcome>;
  /** Việc đang chạy của trợ lý (null = rảnh). */
  active?(): ActiveChatTask | null;
  /** Chen thêm yêu cầu vào việc ĐANG chạy của cuộc trò chuyện này (không dừng, không mở phiên mới). */
  steer?(text: string, convId: string): Promise<TaskOutcome>;
  /** Dừng việc đang chạy (chỉ của cuộc trò chuyện này nếu có convId). true = có việc để dừng. */
  stopTask?(convId?: string): boolean;
}

/** Kết quả một lượt việc giao từ chat: `text` là báo cáo cuối của agent (hoặc lý do lỗi/dừng), đã làm sạch. */
export interface ChatTaskResult { convId: string; ok: boolean; text: string; provider?: ProviderId; model?: string; /** Người dùng vừa bấm dừng: đừng đọc to. */ silent?: boolean }

let runner: ComputerRunner | null = null;
const listeners = new Set<(r: ChatTaskResult) => void>();
export const setComputerRunner = (r: ComputerRunner | null): void => { runner = r; };
export const computerTaskReady = (): boolean => { try { return !!runner?.ready(); } catch { return false; } };
export const computerTaskOff = (): boolean => { try { return runner?.canEnable?.() === true; } catch { return false; } };
export const workTaskReady = (): boolean => { try { return !!runner?.work && !!runner.workReady?.(); } catch { return false; } };
export async function runComputerTask(task: string, o: TaskFrom): Promise<TaskOutcome> {
  return runner ? runner.run(task, o) : { ok: false, message: "Điều khiển máy chưa sẵn sàng trên máy này." };
}
export async function runWorkTask(task: string, o: WorkFrom): Promise<TaskOutcome> {
  return runner?.work ? runner.work(task, o) : { ok: false, message: "Chưa có Claude Code hoặc Codex để làm việc trên máy này." };
}
export const activeChatTask = (): ActiveChatTask | null => { try { return runner?.active?.() ?? null; } catch { return null; } };
export async function steerChatTask(text: string, convId: string): Promise<TaskOutcome> {
  return runner?.steer ? runner.steer(text, convId) : { ok: false, message: "Không có việc nào đang chạy để thêm yêu cầu." };
}
export const stopChatTask = (convId?: string): boolean => { try { return runner?.stopTask?.(convId) ?? false; } catch { return false; } };
/** Đăng ký nhận kết quả việc giao từ chat. Trả hàm hủy. */
export function onChatTaskResult(cb: (r: ChatTaskResult) => void): () => void { listeners.add(cb); return () => listeners.delete(cb); }
export function emitChatTaskResult(r: ChatTaskResult): void { for (const cb of listeners) { try { cb(r); } catch { /* người nghe lỗi không chặn người khác */ } } }

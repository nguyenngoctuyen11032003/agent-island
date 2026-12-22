/**
 * Cầu nối "trợ lý chat → Điều khiển máy". Feature "work" đăng ký bộ chạy; chat hỏi `computerTaskReady()` để biết có được đề xuất
 * hành động `computer` không. Không import electron (module assistant dùng được trong test).
 */
import type { ProviderId } from "../../core/provider-types";

export interface ComputerRunner {
  /** Người dùng đã bật Điều khiển máy và hệ điều hành hỗ trợ. */
  ready(): boolean;
  run(task: string, o: { provider?: ProviderId; model?: string }): Promise<{ ok: boolean; message?: string }>;
}

let runner: ComputerRunner | null = null;
export const setComputerRunner = (r: ComputerRunner | null): void => { runner = r; };
export const computerTaskReady = (): boolean => { try { return !!runner?.ready(); } catch { return false; } };
export async function runComputerTask(task: string, o: { provider?: ProviderId; model?: string }): Promise<{ ok: boolean; message?: string }> {
  return runner ? runner.run(task, o) : { ok: false, message: "Điều khiển máy chưa sẵn sàng trên máy này." };
}

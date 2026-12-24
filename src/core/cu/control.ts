/**
 * Trợ lý đang điều khiển máy tới đâu, để giao diện thu về đúng bong bóng chat và biết bấm vào là dừng. THUẦN.
 *  idle     không điều khiển gì
 *  working  đang khởi động / đang thao tác / đang chờ người dùng duyệt một việc rủi ro cao (kể cả khi lượt chat đã xong)
 *  paused   đang nhường người dùng (họ vừa chạm chuột/phím); tự chạy tiếp khi họ ngừng tay
 */
import type { AgentRunView } from "../agent-mode";
import type { CuControlPhase, CuStatusView } from "./types";

export function controlPhase(i: { cu: CuStatusView | null; run: Pick<AgentRunView, "state" | "cu" | "computer"> | null; opening: boolean }): CuControlPhase {
  const s = i.cu?.session;
  const live = !!s && s.state !== "stopped" ? s : null;
  if (live?.state === "paused") return "paused";
  if (i.opening || live?.current || live?.prompt) return "working";
  const r = i.run;
  if (!live || !r || (r.state !== "starting" && r.state !== "running" && r.state !== "waiting")) return "idle";
  // Việc thao tác máy, hay việc người dùng đánh dấu điều khiển máy: đang làm suốt, kể cả trước thao tác đầu (không thì viên bấm để dừng mất đúng lúc khởi động).
  return r.computer || r.cu ? "working" : "idle";
}

/** Thẻ quyền không duyệt gọn được: lúc đang điều khiển máy chỉ thẻ của CHÍNH việc đang chạy (`work:…`, mỗi lúc một việc) được bung island ra xem. */
export const reviewable = (p: { sessionId: string }): boolean => p.sessionId.startsWith("work:");

/** "Xem chi tiết" còn được mở island không: thẻ đó còn chờ, và không có việc rủi ro cao đang chờ (thẻ ấy chỉ duyệt được ở bong bóng). */
export function reviewHolds(id: number | null, perms: readonly { id: number }[], ask: unknown): boolean {
  return id !== null && !ask && perms.some((p) => p.id === id);
}

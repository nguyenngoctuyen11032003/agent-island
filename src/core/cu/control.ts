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
  // Việc thao tác máy: đang làm suốt. Việc làm chung có đánh dấu điều khiển máy: chỉ khi đã thật sự thao tác.
  return r.computer || (r.cu && live.state === "running") ? "working" : "idle";
}

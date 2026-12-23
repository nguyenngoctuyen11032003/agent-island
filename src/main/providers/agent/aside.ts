import type { AgentRunView } from "../../../core/agent-mode";
import type { CuStatusView } from "../../../core/cu";

/**
 * Khi nào island phải ẨN để cú bấm/phím THẬT của trợ lý không rơi vào chính nó, và khi nào hiện lại được để người dùng gõ thêm.
 *
 * Vì sao không để island hiện + bấm xuyên suốt lúc thao tác: người gác coi mọi chuột/phím của người dùng là "chạm máy" và tạm dừng phiên, nên vẫn không gõ được
 * khi trợ lý đang chạy; và nếu ô nhập của island giữ focus thì phím trợ lý gõ (SendInput đi vào cửa sổ có focus) sẽ vào chính island.
 * Cách an toàn: người dùng chạm máy → phiên TẠM DỪNG (người gác từ chối mọi hành động) → island hiện lại để gõ/nói thêm vào việc đang làm;
 * bấm Tiếp tục → trạng thái phiên phát ĐỒNG BỘ trước khi hành động kế tiếp kịp chạy → ẩn lại.
 */
export function shouldStepAside(run: Pick<AgentRunView, "state" | "cu" | "computer"> | null, cu: { state: string; current: string | null } | null): boolean {
  if (!run || !(run.computer || run.cu)) return false;
  if (run.state !== "running" && run.state !== "waiting") return false;
  if (cu?.current) return true; // đang/sắp thực thi một hành động (người gác đặt `current` trước khi gửi chuột/phím)
  if (run.state === "waiting") return false; // chờ người dùng duyệt trên island
  if (cu?.state === "paused" || cu?.state === "stopped") return false;
  // Việc thao tác máy: ẩn suốt. Việc làm chung có kèm điều khiển máy: chỉ ẩn khi đã thật sự bắt đầu thao tác.
  return !!run.computer || cu?.state === "running";
}

export const cuPhase = (s: CuStatusView | null | undefined): { state: string; current: string | null } | null => (s?.session ? { state: s.session.state, current: s.session.current } : null);

export interface AsideWindow { isDestroyed(): boolean; isVisible(): boolean; hide(): void; showInactive(): void; on(ev: "show", cb: () => void): unknown }

/** Bộ giữ island ẩn/hiện. Nơi khác (theo dõi toàn màn hình, tính năng khác) bật island lên giữa lúc trợ lý thao tác thì ẩn lại ngay. */
export function createAside(win: () => AsideWindow | null | undefined): { run(v: AgentRunView): void; cu(s: CuStatusView): void } {
  let run: AgentRunView | null = null;
  let phase: ReturnType<typeof cuPhase> = null;
  let want = false, hidden = false;
  const guarded = new WeakSet<object>();
  const apply = () => {
    want = shouldStepAside(run, phase);
    const w = win();
    if (!w || w.isDestroyed()) return;
    if (!guarded.has(w)) { guarded.add(w); w.on("show", () => { if (want && !w.isDestroyed()) { hidden = true; w.hide(); } }); }
    if (want) { if (w.isVisible()) { hidden = true; w.hide(); } } else if (hidden) { hidden = false; w.showInactive(); }
  };
  return { run(v) { run = v; apply(); }, cu(s) { phase = cuPhase(s); apply(); } };
}

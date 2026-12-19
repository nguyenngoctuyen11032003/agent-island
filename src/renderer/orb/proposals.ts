/**
 * Duyệt/bỏ các ĐỀ XUẤT đang chờ (thẻ `.action-card.pending` của AssistantView đang dựng ẩn dưới Orb) ngay từ bong bóng cạnh Orb.
 * Cùng một cầu nối DOM như activity.ts: KHÔNG sửa AssistantView, và đi đúng đường cũ (bấm nút Xác nhận/Bỏ qua của thẻ ⇒ io.decide),
 * nên mọi kiểm tra phía main (thẻ xác nhận bắt buộc, trạng thái done/failed…) vẫn như khi bấm trong island.
 */
export type ProposalDecision = "confirm" | "dismiss";

const CARD = ".action-card.pending";

/** Bấm nút của mọi thẻ đang chờ. Trả số thẻ đã bấm (0 = không có thẻ nào / chưa dựng). */
export function decideProposals(root: ParentNode | null | undefined, decision: ProposalDecision): number {
  if (!root) return 0;
  let n = 0;
  for (const card of Array.from(root.querySelectorAll<HTMLElement>(CARD))) {
    const btn = card.querySelector<HTMLButtonElement>(decision === "confirm" ? ".actions .btn.primary" : ".actions .btn:not(.primary)");
    if (btn && !btn.disabled) { btn.click(); n++; }
  }
  return n;
}

/**
 * Phím tắt toàn cục "nhảy tới phiên cần tôi kế tiếp" (G2). Thuần: chọn phiên Cần bạn kế tiếp theo vòng tròn có thứ tự ưu tiên.
 * Thứ tự: CHẶN (quyền/câu hỏi/kế hoạch/thông tin) → lỗi → hỏi-tiếp; trong cùng mức phiên chờ LÂU hơn trước (khớp bảng Agent).
 * Phiên đã hẹn nhắc lại xếp sau cùng nhưng vẫn tới được: người dùng chủ động bấm thì không chặn họ.
 */
export interface NeedsItem { sessionId: string; status: string; need?: string; since: number }

const rank = (need?: string): number => (need === "reply" ? 2 : need === "error" ? 1 : 0);

export function pickNextNeeds(items: readonly NeedsItem[], o: { cursor?: string; skip?: ReadonlySet<string> } = {}): string | null {
  const needs = items.filter((i) => i.status === "needs");
  if (needs.length === 0) return null;
  const skip = o.skip;
  const order = [...needs].sort((a, b) =>
    Number(!!skip?.has(a.sessionId)) - Number(!!skip?.has(b.sessionId)) || rank(a.need) - rank(b.need) || a.since - b.since || (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0));
  const at = o.cursor === undefined ? -1 : order.findIndex((i) => i.sessionId === o.cursor);
  return order[(at + 1) % order.length]!.sessionId;
}

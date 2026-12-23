/**
 * Trạng thái "đã xem" của thông báo trên island (chỉ trong RAM). Nhấp vào một thông báo = đã đọc: popup/chuông/nhấp nháy tắt, mục hộp thư đánh dấu đã đọc.
 * Khóa luôn kèm MỐC của thông báo (core/notify-class.ackKey) nên một thông báo MỚI của cùng phiên không bao giờ bị nuốt bởi lần nhấp trước.
 * Tệp này không import gì (snapshot.ts đọc `isAcked` mà không tạo vòng phụ thuộc).
 */
const MAX_ACKS = 400;
const acked = new Map<string, number>();

export function ackNotice(key: string, at = Date.now()): void {
  if (!key || key.length > 300) return;
  acked.delete(key);
  acked.set(key, at);
  while (acked.size > MAX_ACKS) acked.delete(acked.keys().next().value as string);
}
/** Lần cuối người dùng XEM một phiên agent (mở chi tiết / nhảy tới cửa sổ / nhấp thông báo của nó). Chỉ trong RAM. */
const sessionSeen = new Map<string, number>();
export function markSessionSeen(sessionId: string, at = Date.now()): void {
  if (!sessionId || sessionId.length > 200) return;
  sessionSeen.delete(sessionId);
  sessionSeen.set(sessionId, at);
  while (sessionSeen.size > MAX_ACKS) sessionSeen.delete(sessionSeen.keys().next().value as string);
}
export const sessionSeenAt = (sessionId: string): number | undefined => sessionSeen.get(sessionId);
export const isAcked = (key: string): boolean => acked.has(key);
/** Giờ máy vừa LÙI `d` ms (âm): mốc trong khóa của tin agent (`wait|ask|done:<phiên>:<mốc>`) và lần xem phiên dời theo mốc của phiên. */
export function shiftAcks(d: number): void {
  const old = [...acked];
  acked.clear();
  for (const [k, at] of old) {
    const m = /^((?:wait|ask|done):.+:)(\d+)$/.exec(k);
    acked.set(m ? m[1]! + (Number(m[2]) + d) : k, at);
  }
  for (const [id, at] of sessionSeen) sessionSeen.set(id, at + d);
}
/** Chỉ cho test. */
export function _resetAcks(): void { acked.clear(); sessionSeen.clear(); }

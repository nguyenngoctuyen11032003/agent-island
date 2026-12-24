// Chống duyệt nhầm (AG-02, MOT-5): nút quyền chỉ nhận cú bấm khi yêu cầu đã hiện đủ lâu và hàng đợi vừa không xê dịch.
// Trạng thái chung của cửa sổ: thẻ này biến mất thì thẻ kế (ở bất kỳ đâu) cũng chưa nhận bấm ngay.

/** Yêu cầu MỚI tới: chưa kịp đọc. */
export const ARM_NEW_MS = 400;
/** Vừa quyết định / một yêu cầu biến mất / thẻ đổi chủ: thứ khác vừa trượt vào chỗ con trỏ. */
export const ARM_SHIFT_MS = 500;

const born = new Map<number, number>();
let lockedUntil = 0;
let subject = "";
let subjectAt = -Infinity;

export function lockPerms(now = Date.now()): void { lockedUntil = Math.max(lockedUntil, now + ARM_SHIFT_MS); }

/** Gọi mỗi khi có bản chụp mới (useSnapshot), trước khi vẽ. */
export function notePerms(prev: readonly { id: number }[] | undefined, next: readonly { id: number }[], now = Date.now()): void {
  const alive = new Set(next.map((p) => p.id));
  if (prev?.some((p) => !alive.has(p.id))) lockPerms(now);
  for (const id of born.keys()) if (!alive.has(id)) born.delete(id);
  for (const p of next) if (!born.has(p.id)) born.set(p.id, now);
}

/** Còn bao lâu (ms) nữa nút của yêu cầu `id` mới nhận bấm; 0 = bấm được. */
export const armWait = (id: number, now = Date.now()): number => Math.max(0, lockedUntil - now, (born.get(id) ?? -Infinity) + ARM_NEW_MS - now);
export const permArmed = (id: number, now = Date.now()): boolean => armWait(id, now) === 0;

/** Thẻ thông báo đang nói về phiên nào (gọi lúc vẽ): đổi phiên thì cú bấm vào thẻ bị bỏ qua trong chốc lát. */
export function noticeSubject(sessionId: string, now = Date.now()): void {
  if (sessionId === subject) return;
  if (subject) subjectAt = now;
  subject = sessionId;
}
export const noticeSettled = (now = Date.now()): boolean => now - subjectAt >= ARM_SHIFT_MS;

/** Chỉ cho test. */
export function resetArm(): void { born.clear(); lockedUntil = 0; subject = ""; subjectAt = -Infinity; }

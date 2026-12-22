/**
 * Nhắc lại tin khẩn chưa xử lý (Prompt 6.4; InboxItem.remind). Thuần: nhận "bây giờ" (epoch ms UTC) từ ngoài.
 * Múi giờ không liên quan: mọi mốc là epoch ms. Chịu đồng hồ nhảy:
 *  - lùi: nếu nextAt cách bây giờ XA HƠN khoảng chính sách thì đồng hồ vừa lùi ⇒ dời nextAt = bây giờ + khoảng (không nhắc sớm, không trễ vô hạn);
 *  - tiến: nhắc đúng MỘT lần rồi tính lần sau từ bây giờ (không dồn nhiều lần).
 * Chỉ cần {count, nextAt} (đúng InboxItem.remind), không cần lưu thêm trường.
 */
import type { Priority } from "./activity";
import type { ItemState, Verdict } from "./inbox-types";

export interface RemindPolicy { minutes: readonly number[]; maxCount: number; minPriority: Priority }
export const DEFAULT_REMIND_POLICY: RemindPolicy = { minutes: [15, 30, 30], maxCount: 3, minPriority: 3 };
const MIN = 60_000;

/** Từ settings.remindMinutes: bỏ giá trị hỏng, tối đa 3 lần. */
export function policyFrom(minutes: readonly number[], minPriority: Priority = 3): RemindPolicy {
  const m = minutes.filter((x) => typeof x === "number" && Number.isFinite(x) && x > 0).slice(0, 3);
  return { minutes: m, maxCount: m.length, minPriority };
}

export interface RemindState { count: number; nextAt?: number }
export interface RemindItem {
  priority: Priority;
  state: ItemState;
  silenced: boolean;
  snoozedUntil?: number;
  verdict?: Verdict;
  /** Loại tin. "reminder" (nhắc lịch) không bao giờ nhắc lại: module Lịch đã tự nhắc đa mốc, và nhắc trễ sau khi Tham gia/Bỏ qua hoặc khi họp đã qua là sai (E-I1). */
  kind?: string;
  receivedAt: number;
  remind: RemindState;
}

function eligible(it: RemindItem, p: RemindPolicy): boolean {
  return it.kind !== "reminder" && it.priority >= p.minPriority && (it.state === "new" || it.state === "seen") && !it.silenced && it.verdict !== "silent" && it.remind.count < p.maxCount;
}
const gap = (p: RemindPolicy, count: number) => (p.minutes[Math.min(count, p.minutes.length - 1)] ?? 0) * MIN;

/** Lịch ban đầu khi nhập item: receivedAt + khoảng đầu (nếu đủ điều kiện). */
export function initRemind(it: RemindItem, p: RemindPolicy = DEFAULT_REMIND_POLICY): RemindState {
  return eligible({ ...it, remind: { count: 0 } }, p) ? { count: 0, nextAt: it.receivedAt + gap(p, 0) } : { count: 0 };
}

/** Một bước: có nhắc bây giờ không, và trạng thái nhắc mới. Gọi bao nhiêu lần với cùng `now` cũng chỉ nhắc ≤ 1 lần. */
export function remindStep(it: RemindItem, now: number, p: RemindPolicy = DEFAULT_REMIND_POLICY): { fire: boolean; remind: RemindState } {
  const count = it.remind.count;
  if (!eligible(it, p)) return { fire: false, remind: { count } };
  const g = gap(p, count);
  let nextAt = it.remind.nextAt;
  if (nextAt === undefined) return { fire: false, remind: { count, nextAt: now + g } };
  if (it.snoozedUntil !== undefined && it.snoozedUntil > now) return { fire: false, remind: { count, nextAt: Math.max(nextAt, it.snoozedUntil) } };
  if (nextAt - now > g) nextAt = now + g; // đồng hồ đã lùi
  if (now < nextAt) return { fire: false, remind: { count, nextAt } };
  const c = count + 1;
  return { fire: true, remind: c < p.maxCount ? { count: c, nextAt: now + gap(p, c) } : { count: c } };
}

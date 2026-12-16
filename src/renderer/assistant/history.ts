import type { ConversationSummary } from "../../core/chat-types";
import { fold } from "./models";

export type HistoryBucket = "today" | "yesterday" | "older";
export interface HistoryGroup { id: HistoryBucket; items: ConversationSummary[] }

const dayStart = (ts: number) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function bucketOf(ts: number, now: number): HistoryBucket {
  const today = dayStart(now);
  if (ts >= today) return "today";
  // Hôm qua theo lịch (đúng cả ngày đổi giờ): lùi 12 giờ từ đầu hôm nay rồi lấy đầu ngày.
  if (ts >= dayStart(today - 12 * 3600_000)) return "yesterday";
  return "older";
}

/** Lọc (bỏ dấu, theo tiêu đề + đoạn xem trước) rồi nhóm Hôm nay / Hôm qua / Cũ hơn, mới nhất trước. */
export function groupHistory(list: ConversationSummary[], query: string, now: number): HistoryGroup[] {
  const q = fold(query.trim());
  const shown = (q ? list.filter((c) => fold(`${c.title} ${c.preview}`).includes(q)) : list).slice().sort((a, b) => b.updatedAt - a.updatedAt);
  const groups: HistoryGroup[] = [{ id: "today", items: [] }, { id: "yesterday", items: [] }, { id: "older", items: [] }];
  for (const c of shown) groups.find((g) => g.id === bucketOf(c.updatedAt, now))!.items.push(c);
  return groups.filter((g) => g.items.length > 0);
}

/** Tên mới hợp lệ: bỏ khoảng trắng thừa, ≤ 80 ký tự (main cũng cắt 80); rỗng → null (giữ tên cũ). */
export function cleanTitle(s: string): string | null {
  const t = s.replace(/\s+/g, " ").trim().slice(0, 80);
  return t || null;
}

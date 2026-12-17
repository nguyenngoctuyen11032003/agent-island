import type { InboxListResult, InboxQuery } from "../../core/inbox-ipc";

/**
 * Tải `pages` trang liên tiếp (mỗi trang ≤ pageSize, dùng offset) rồi nối ở renderer.
 * Mỗi lần gọi IPC đều giữ dưới trần của main (500) nên danh sách không còn teo khi cuộn quá 400 tin.
 * Dừng sớm khi một trang ngắn hơn pageSize (đã hết tin).
 */
export async function fetchPages(
  list: (q: InboxQuery) => Promise<InboxListResult>,
  base: Omit<InboxQuery, "limit" | "offset">,
  pages: number,
  pageSize: number,
): Promise<InboxListResult> {
  let first: InboxListResult | undefined;
  const items: InboxListResult["items"] = [];
  for (let p = 0; p < pages; p++) {
    const q: InboxQuery = { ...base, limit: pageSize, ...(p > 0 ? { offset: p * pageSize } : {}) };
    const r = await list(q);
    if (!first) first = r;
    if (!r || !Array.isArray(r.items)) break;
    items.push(...r.items);
    if (r.items.length < pageSize) break;
  }
  return { ...(first as InboxListResult), items };
}

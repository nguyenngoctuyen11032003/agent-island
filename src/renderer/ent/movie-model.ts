// Mô hình thuần của chế độ xem phim. Test: tests/ent-ui/movie-model.test.ts.
export const PAUSE_SUMMARY_AFTER_MS = 120_000;
export const SUMMARY_MAX_ITEMS = 5;

/** Hiện thẻ tóm tắt khi: người dùng bật, phim đang tạm dừng quá 2 phút và có tin chờ. */
export function shouldShowPauseSummary(o: { enabled: boolean; paused: boolean; pausedMs: number; count: number }): boolean {
  return o.enabled && o.paused && o.pausedMs > PAUSE_SUMMARY_AFTER_MS && Math.floor(Number(o.count) || 0) > 0;
}

export interface SummaryItem { id: string; title: string; sub?: string }
/** Tối đa 5 dòng; phần còn lại (kể cả tin không có dòng chi tiết) gộp thành "+N". */
export function summaryRows(items: readonly SummaryItem[] | undefined, count: number): { shown: SummaryItem[]; more: number } {
  const list = (items ?? []).slice(0, SUMMARY_MAX_ITEMS);
  return { shown: list, more: Math.max(0, Math.floor(Number(count) || 0) - list.length) };
}

/**
 * Mốc mục trong một trang Cài đặt: phần tử cao 0, đặt NGAY TRƯỚC `Group` đầu tiên của mục, để
 *  - alias trang cũ cuộn tới đúng mục (PAGE_ALIAS: #voice → Trợ lý › Giọng nói, #codex → Agent › Codex),
 *  - thanh nhảy cố định của trang (settings-jump.tsx) tự liệt kê các mục của trang (≥ 2 mốc thì hiện).
 * Là phần tử con TRỰC TIẾP của vùng trang (CSS `.pane > *` giữ nguyên bố cục), không bọc các Group.
 * `id`: chữ thường không dấu, duy nhất trong trang. `label`: chữ đã dịch hiện trên thanh nhảy.
 * Gọi như hàm: `{sec("codex", ts("sec.codex"))}` (không hook, collectEntries vẫn đi qua).
 */
export function sec(id: string, label: string) {
  return <div className="sec-mark" data-sec={id} data-label={label} aria-hidden="true" style={{ height: 0 }} />;
}

/** Cuộn vùng trang tới mốc `id` (chừa chỗ cho thanh tìm kiếm cố định). Trả false nếu trang chưa có mốc đó. */
export function scrollToSec(pane: HTMLElement, id: string, smooth = true): boolean {
  const el = pane.querySelector<HTMLElement>(`[data-sec="${CSS.escape(id)}"]`);
  if (!el) return false;
  const top = pane.querySelector<HTMLElement>(".pane-top")?.getBoundingClientRect().height ?? 0;
  const gap = parseFloat(getComputedStyle(document.documentElement).fontSize) / 2; // nửa rem: tiêu đề Group không dính sát thanh trên
  const dy = el.getBoundingClientRect().top - pane.getBoundingClientRect().top - top - gap;
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  pane.scrollTo({ top: pane.scrollTop + dy, behavior: smooth && !reduced ? "smooth" : "auto" });
  return true;
}

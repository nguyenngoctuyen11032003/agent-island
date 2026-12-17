/** Nguồn trạng thái hiển thị (document trong trình duyệt; tách ra để test không cần DOM). */
export interface VisibilityLike { hidden: boolean; addEventListener(t: "visibilitychange", f: () => void): void; removeEventListener(t: "visibilitychange", f: () => void): void }

/**
 * setInterval chỉ chạy khi trang đang hiện (A8-08): ẩn island → dừng hẳn bộ hẹn giờ, hiện lại → chạy `fn` một lần ngay rồi tiếp tục.
 * Trả hàm hủy.
 */
export function setVisibleInterval(fn: () => void, ms: number, doc: VisibilityLike = document): () => void {
  let t: ReturnType<typeof setInterval> | undefined;
  const start = () => { if (t === undefined) t = setInterval(fn, ms); };
  const stop = () => { if (t !== undefined) { clearInterval(t); t = undefined; } };
  const on = () => { if (doc.hidden) stop(); else if (t === undefined) { fn(); start(); } };
  doc.addEventListener("visibilitychange", on);
  if (!doc.hidden) start();
  return () => { doc.removeEventListener("visibilitychange", on); stop(); };
}

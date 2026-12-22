/**
 * Esc đã được thành phần bên trong dùng chưa? Dùng = preventDefault, hoặc stopPropagation (phím không nổi tới window):
 * nghe ở pha capture để luôn thấy phím, pha nổi để biết phím có bị chặn giữa đường không.
 */
export function createEscTracker(now: () => number = () => performance.now()) {
  let last: { at: number; ev: KeyboardEvent; reached: boolean } | null = null;
  return {
    capture(ev: KeyboardEvent) { if (ev.key === "Escape") last = { at: now(), ev, reached: false }; },
    bubble(ev: KeyboardEvent) { if (last?.ev === ev) last.reached = true; },
    consumed: (): boolean => !!last && now() - last.at < 500 && (last.ev.defaultPrevented || !last.reached),
  };
}

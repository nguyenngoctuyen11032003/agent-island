/**
 * Hẹn giờ "nhàn rỗi": mỗi lần touch() đẩy hạn ra thêm `ms`; hết hạn mà không có touch nào thì gọi onIdle một lần.
 * Dùng để tắt tiến trình thường trú (PowerShell focus) khi không dùng, dựng lại lười khi cần.
 */
export interface IdleTimer { touch(): void; cancel(): void }
export function createIdleTimer(ms: number, onIdle: () => void): IdleTimer {
  let t: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => { if (t) { clearTimeout(t); t = undefined; } };
  return {
    touch() { cancel(); t = setTimeout(() => { t = undefined; onIdle(); }, ms); (t as { unref?: () => void }).unref?.(); },
    cancel,
  };
}

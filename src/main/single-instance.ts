/**
 * Một bản chạy duy nhất. index.ts đã gọi app.requestSingleInstanceLock(); khi người dùng mở lần hai,
 * nối sự kiện "second-instance" vào handleSecondInstance (xem NOTES/release.md › YÊU CẦU CHO NGƯỜI TÍCH HỢP).
 */
export interface WindowLike {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  isVisible(): boolean;
  restore(): void;
  /** Island không được cướp focus bàn phím: hiện mà không kích hoạt. */
  showInactive(): void;
  moveTop(): void;
}

export interface SecondInstanceDeps {
  island(): WindowLike | null;
  openSettings(): void;
}

/** Trả về việc đã làm (để log/test). "--settings" trong argv của bản thứ hai → mở Cài đặt. */
export function handleSecondInstance(argv: readonly string[], d: SecondInstanceDeps): "island" | "settings" {
  const w = d.island();
  if (argv.includes("--settings") || !w || w.isDestroyed()) {
    d.openSettings();
    return "settings";
  }
  if (w.isMinimized()) w.restore();
  if (!w.isVisible()) w.showInactive();
  w.moveTop();
  return "island";
}

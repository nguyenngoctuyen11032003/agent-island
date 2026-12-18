/**
 * Logic thuần của dock cuộn ngang (không đụng DOM, kiểm bằng tests/dock-scroll.test.ts).
 * Hook `useDockScroll.ts` chỉ nối các hàm này với sự kiện trình duyệt.
 */

/** Quãng (px) con trỏ phải đi trước khi coi là KÉO thay vì NHẤP; dưới ngưỡng này nút vẫn bấm được. */
export const DRAG_THRESHOLD = 5;
/** Hằng thời gian (ms) của quán tính: vận tốc giảm theo e^(-t/tau). */
export const INERTIA_TAU = 325;
/** Dưới vận tốc này (px/ms) quán tính dừng hẳn. */
export const INERTIA_MIN_V = 0.02;
/** Vận tốc tối đa (px/ms) khi thả tay, tránh vọt cả dock sau một cú vuốt quá nhanh. */
export const INERTIA_MAX_V = 4;
/** Chỉ tính các mẫu vận tốc trong khoảng này (ms) trước lúc thả. */
export const VELOCITY_WINDOW = 100;
/** Hằng thời gian (ms) của làm mượt bánh xe chuột. */
export const WHEEL_TAU = 90;
/** Bề rộng (px) vùng mờ dần ở mép khi còn nội dung bị che. */
export const FADE_PX = 22;
/** Khoảng đệm (px) giữ lại giữa nút đang chọn và mép khi tự cuộn vào vùng nhìn thấy. */
export const REVEAL_PAD = 14;
/** Thời lượng (ms) của cuộn mượt tới nút đang bật/focus. */
export const REVEAL_MS = 240;

const LINE_PX = 16;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

/** Số px cuộn tối đa của vùng cuộn (không âm). */
export function maxScroll(scrollWidth: number, clientWidth: number): number {
  return Math.max(0, scrollWidth - clientWidth);
}

/** Con trỏ đã đi đủ xa để coi là kéo chưa (khoảng cách Euclid, ngưỡng bao gồm). */
export function exceedsDragThreshold(dx: number, dy: number, threshold = DRAG_THRESHOLD): boolean {
  return dx * dx + dy * dy >= threshold * threshold;
}

/**
 * Quy đổi một sự kiện wheel thành px cuộn ngang. Bánh xe dọc → cuộn ngang; touchpad ngang (|dx| lớn hơn) dùng luôn dx.
 * deltaMode: 0 = pixel, 1 = dòng, 2 = trang. Trả 0 khi không có chuyển động.
 */
export function wheelToPixels(e: { deltaX: number; deltaY: number; deltaMode: number }, pageSize: number, linePx = LINE_PX): number {
  const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (!Number.isFinite(raw) || raw === 0) return 0;
  const mul = e.deltaMode === 1 ? linePx : e.deltaMode === 2 ? Math.max(1, pageSize) : 1;
  return raw * mul;
}

/** Theo dõi vận tốc kéo trên cửa sổ trượt ngắn; trả px/ms (dương = scrollLeft tăng). */
export class VelocityTracker {
  private pts: { t: number; x: number }[] = [];
  reset(): void { this.pts.length = 0; }
  add(t: number, x: number): void {
    this.pts.push({ t, x });
    const cut = t - VELOCITY_WINDOW * 2;
    while (this.pts.length > 2 && this.pts[0]!.t < cut) this.pts.shift();
  }
  /** Vận tốc tại thời điểm `now`; mẫu quá cũ (người dùng dừng tay rồi mới thả) cho 0. */
  velocity(now: number): number {
    const fresh = this.pts.filter((p) => now - p.t <= VELOCITY_WINDOW);
    if (fresh.length < 2) return 0;
    const a = fresh[0]!;
    const b = fresh[fresh.length - 1]!;
    const dt = b.t - a.t;
    if (dt <= 0) return 0;
    return clamp((b.x - a.x) / dt, -INERTIA_MAX_V, INERTIA_MAX_V);
  }
}

/** Một bước quán tính: trả vị trí mới và vận tốc mới sau `dt` ms (nghiệm đóng, không phụ thuộc tần số khung hình). */
export function inertiaStep(pos: number, v: number, dt: number, tau = INERTIA_TAU): { pos: number; v: number } {
  const k = Math.exp(-dt / tau);
  return { pos: pos + v * tau * (1 - k), v: v * k };
}

/** Một bước làm mượt tiến về `target` (theo hằng thời gian tau); độc lập tần số khung hình. */
export function smoothStep(pos: number, target: number, dt: number, tau = WHEEL_TAU): number {
  const d = target - pos;
  if (Math.abs(d) < 0.25) return target;
  return pos + d * (1 - Math.exp(-dt / tau));
}

/** Mép nào còn nội dung bị che: dùng để bật mờ dần đúng chỗ. `eps` bỏ qua sai số làm tròn của DPR lẻ. */
export function fadeState(scrollLeft: number, clientWidth: number, scrollWidth: number, eps = 1): { left: boolean; right: boolean } {
  const max = maxScroll(scrollWidth, clientWidth);
  if (max <= eps) return { left: false, right: false };
  return { left: scrollLeft > eps, right: scrollLeft < max - eps };
}

/**
 * scrollLeft cần đặt để phần tử [itemLeft, itemLeft+itemWidth) (toạ độ nội dung, tính từ mép trái track) nằm gọn trong
 * vùng nhìn thấy với khoảng đệm `pad`. Đã nằm trong vùng thì giữ nguyên (không giật).
 */
export function revealTarget(scrollLeft: number, clientWidth: number, scrollWidth: number, itemLeft: number, itemWidth: number, pad = REVEAL_PAD): number {
  const max = maxScroll(scrollWidth, clientWidth);
  const p = Math.min(pad, Math.max(0, (clientWidth - itemWidth) / 2));
  let t = scrollLeft;
  if (itemLeft - p < t) t = itemLeft - p;
  else if (itemLeft + itemWidth + p > t + clientWidth) t = itemLeft + itemWidth + p - clientWidth;
  return clamp(t, 0, max);
}

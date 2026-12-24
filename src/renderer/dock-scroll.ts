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

/**
 * Cỡ nút của dock theo hai mật độ (px). PHẢI khớp island-compact.css (tests/dock-fit.test.ts kiểm).
 * `gap`: khe giữa các nút; `group`: khe giữa cụm tab, mũi tên "còn nữa" và cụm cố định.
 */
export const DOCK_SIZES = {
  normal: { btn: 32, gap: 4, group: 6 },
  compact: { btn: 30, gap: 3, group: 4 },
} as const;
/** Đệm ngang của `.dock-scroll` (chừa chỗ cho huy hiệu). Không được lớn hơn khe giữa hai nút, nếu không sẽ lộ mép nút bên cạnh. */
export const DOCK_SIDE_PAD = 2;
/** Bề rộng mũi tên "còn tab nữa". */
export const DOCK_MORE_W = 16;

export interface DockFit {
  compact: boolean;
  /** Số tab hiện trọn khi tràn; `null` = đủ chỗ cho tất cả. */
  visible: number | null;
  /** Bước cuộn (nút + khe) khi tràn; 0 khi không tràn. */
  pitch: number;
  /** `max-width` của `.dock-scroll` khi tràn (gồm đệm ngang): đúng `visible` nút trọn. */
  width: number;
}

/**
 * Xếp dock sao cho chỉ có nút TRỌN: thử cỡ thường, rồi cỡ gọn, cuối cùng mới giới hạn số tab hiện (có mũi tên).
 * `inner`: bề rộng phần nội dung của `.dock`; `others`: bề rộng các phần tử cố định không phải nút dock (huy hiệu hồ sơ).
 */
export function fitDock(inner: number, count: number, fixedButtons: number, others: readonly number[] = []): DockFit {
  const none: DockFit = { compact: false, visible: null, pitch: 0, width: 0 };
  if (!(inner > 0) || count <= 0) return none;
  const items = fixedButtons + others.length;
  const fixedWidth = (d: { btn: number; gap: number }) => fixedButtons * d.btn + others.reduce((a, b) => a + b, 0) + Math.max(0, items - 1) * d.gap;
  for (const compact of [false, true]) {
    const d = compact ? DOCK_SIZES.compact : DOCK_SIZES.normal;
    if (count * d.btn + (count - 1) * d.gap + d.group + fixedWidth(d) <= inner + 0.5) return { ...none, compact };
  }
  const d = DOCK_SIZES.compact;
  const pitch = d.btn + d.gap;
  const avail = inner - fixedWidth(d) - 2 * d.group - DOCK_MORE_W;
  const visible = Math.max(1, Math.min(count - 1, Math.floor((avail + d.gap) / pitch)));
  return { compact: true, visible, pitch, width: visible * pitch - d.gap + 2 * DOCK_SIDE_PAD };
}

/** Vị trí cuộn gần nhất sao cho mép trái trùng đầu một nút. `pitch` 0 = không ép. */
export function snapScroll(x: number, pitch: number, max: number): number {
  return clamp(pitch > 0 ? Math.round(x / pitch) * pitch : x, 0, Math.max(0, max));
}

/** Bánh xe khi dock đang ép theo nút: cộng dồn tới nửa bước mới đi, mỗi lần đi ít nhất một nút. `steps` = số nút cần đi. */
export function wheelSteps(acc: number, px: number, pitch: number): { steps: number; acc: number } {
  const next = (Math.sign(acc) === Math.sign(px) ? acc : 0) + px;
  if (!(pitch > 0) || Math.abs(next) < pitch / 2) return { steps: 0, acc: next };
  return { steps: Math.sign(next) * Math.max(1, Math.round(Math.abs(next) / pitch)), acc: 0 };
}

/** Bấm lại cùng một nút trong khoảng này (ms) là cú bấm thừa của nhấp đúp. */
export const PRESS_GUARD_MS = 350;
/**
 * Chặn nhấp đúp mở rồi đóng ngay: theo giờ và theo từng nút, không theo `event.detail` (useSteadyPress bấm hộ bằng `click()`, detail = 0).
 * Cú bị chặn không gia hạn cửa sổ.
 */
export function createPressGuard(ms = PRESS_GUARD_MS, now: () => number = () => performance.now()): (id: string) => boolean {
  let last = "", at = -Infinity;
  return (id) => {
    const t = now();
    if (id === last && t - at < ms) return false;
    last = id; at = t;
    return true;
  };
}

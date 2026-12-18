/**
 * Lõi thuần: quyết định khi cửa sổ renderer chết (M11 / Prompt 15.4). Không import electron; đồng hồ truyền vào.
 *  - tải lại với trễ tăng dần (mặc định 250 → 500 → 1000 ms: LẦN NÀO cũng dưới 2 giây kể cả cộng thời gian nạp trang);
 *  - chết dồn dập (quá `max` lần trong `windowMs`) thì dừng tự tải lại, rồi thử lại MỘT lần sau `cooldownMs` (không để màn hình trống mãi).
 */

export interface RendererPolicy {
  max: number;
  windowMs: number;
  baseDelayMs: number;
  /** Chờ bao lâu sau "unresponsive" (renderer treo) rồi mới ép tạo lại. */
  unresponsiveGraceMs: number;
  /** Sau khi bỏ cuộc: chờ bao lâu rồi thử lại một lần. */
  cooldownMs: number;
}

export const DEFAULT_RENDERER_POLICY: RendererPolicy = { max: 3, windowMs: 60_000, baseDelayMs: 250, unresponsiveGraceMs: 500, cooldownMs: 60_000 };

export type RendererPlan =
  | { action: "reload"; delayMs: number; history: number[] }
  | { action: "give-up"; history: number[] };

/** `history` = các mốc lần chết trước. Trả về kế hoạch và lịch sử mới (đã cắt theo cửa sổ). */
export function planRendererCrash(history: readonly number[], now: number, p: Pick<RendererPolicy, "max" | "windowMs" | "baseDelayMs">): RendererPlan {
  const times = history.filter((t) => now - t < p.windowMs);
  times.push(now);
  if (times.length > p.max) return { action: "give-up", history: times };
  return { action: "reload", delayMs: p.baseDelayMs * 2 ** (times.length - 1), history: times };
}

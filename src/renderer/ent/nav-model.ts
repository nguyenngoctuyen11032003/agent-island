// Điều hướng bằng tay cầm: sự kiện "game:gamepad" → di chuyển focus. Hàm thuần (nhận hình chữ nhật), test không cần DOM.
export type PadKey = "up" | "down" | "left" | "right" | "accept" | "back" | "menu";
export const PAD_KEYS: readonly PadKey[] = ["up", "down", "left", "right", "accept", "back", "menu"];
export const isPadKey = (v: unknown): v is PadKey => typeof v === "string" && (PAD_KEYS as readonly string[]).includes(v);
export interface Box { x: number; y: number; w: number; h: number }
type Dir = "up" | "down" | "left" | "right";
export const isDir = (k: PadKey): k is Dir => k === "up" || k === "down" || k === "left" || k === "right";

/**
 * Chỉ số phần tử nhận focus khi bấm hướng `dir` từ `cur`. Chọn phần tử gần nhất theo hướng (phạt lệch trục);
 * ngang không có ứng viên thì đi tuần tự (trái = trước, phải = sau) để cột nút xếp dọc vẫn đi được; dọc không có thì đứng yên.
 * `cur` < 0 (chưa focus gì) → phần tử đầu tiên.
 */
export function moveFocus(boxes: readonly Box[], cur: number, dir: Dir): number {
  if (boxes.length === 0) return -1;
  if (cur < 0 || cur >= boxes.length) return 0;
  const c = boxes[cur]!, cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  let best = -1, bestScore = Infinity;
  boxes.forEach((b, i) => {
    if (i === cur) return;
    const dx = b.x + b.w / 2 - cx, dy = b.y + b.h / 2 - cy;
    const main = dir === "right" ? dx : dir === "left" ? -dx : dir === "down" ? dy : -dy;
    const off = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    if (main <= 1) return;
    const score = main + off * 2;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  if (best >= 0) return best;
  if (dir === "left") return Math.max(0, cur - 1);
  if (dir === "right") return Math.min(boxes.length - 1, cur + 1);
  return cur;
}

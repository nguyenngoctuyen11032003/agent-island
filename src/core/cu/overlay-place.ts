/** Đổi toạ độ giữa hai hệ của một màn hình (dấu chỉ vị trí, lá chắn chống tự bấm trúng). THUẦN. */
export interface Rect { x: number; y: number; width: number; height: number }

/** Một màn hình ở hai hệ toạ độ: pixel VẬT LÝ (helper/executor) và DIP (Electron: cửa sổ, workArea). */
export interface DisplayMap { phys: Rect; dip: Rect }

/** Màn hình chứa điểm VẬT LÝ; ngoài mọi màn → màn gần nhất; không có màn → null. */
export function displayAtPhys(p: { x: number; y: number }, displays: readonly DisplayMap[]): DisplayMap | null {
  let best: DisplayMap | null = null, bd = Infinity;
  for (const d of displays) {
    const dx = Math.max(d.phys.x - p.x, 0, p.x - (d.phys.x + d.phys.width - 1)), dy = Math.max(d.phys.y - p.y, 0, p.y - (d.phys.y + d.phys.height - 1));
    const k = Math.hypot(dx, dy);
    if (k < bd) { best = d; bd = k; }
  }
  return best;
}

/**
 * Pixel vật lý trên desktop ảo → DIP của Electron (D-F4). Executor đưa pixel vật lý nhưng cửa sổ tính bằng DIP:
 * ở DPI ≠ 100% phải quy đổi (theo tỉ lệ rộng/cao của CHÍNH màn hình chứa điểm), nếu không sẽ tính sai điểm sắp nhấp. Ngoài mọi màn hình → màn gần nhất.
 */
export function physicalToDip(p: { x: number; y: number }, displays: readonly DisplayMap[]): { x: number; y: number } {
  const best = displayAtPhys(p, displays);
  if (!best) return { x: p.x, y: p.y };
  const sx = best.phys.width > 0 ? best.dip.width / best.phys.width : 1, sy = best.phys.height > 0 ? best.dip.height / best.phys.height : 1;
  return { x: best.dip.x + (p.x - best.phys.x) * sx, y: best.dip.y + (p.y - best.phys.y) * sy };
}

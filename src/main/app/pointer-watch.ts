/**
 * Dò con trỏ rời cửa sổ island. Windows không gửi mouseout/mousemove cho cửa sổ không focus và xuyên chuột, nên island
 * có thể kẹt ở trạng thái bung; main kiểm vị trí con trỏ và báo renderer "pointer-out".
 *
 * Khác bản cũ (setInterval 120 ms chạy mãi, ~8 lần đánh thức mỗi giây kể cả khi nhàn rỗi): chỉ quét khi renderer báo chuột đang
 * trên island (island:hit) hoặc island đang bung (island:expanded). Hết cả hai thì không có timer nào. Không import electron.
 */
export interface PointerWatchDeps {
  isAlive(): boolean;
  isVisible(): boolean;
  cursor(): { x: number; y: number };
  bounds(): { x: number; y: number; width: number; height: number };
  /** Ra ngoài bounds nhưng vẫn tính là còn trên island (điểm neo sau khi khung đổi cỡ, core/shrink-linger.ts). */
  held?(p: { x: number; y: number }): boolean;
  sendOut(): void;
  intervalMs?: number;
}

export interface PointerWatch {
  set(need: { hit?: boolean; expanded?: boolean }): void;
  stop(): void;
}

/** Số lần báo pointer-out liên tiếp (phòng một lần bị nuốt), giữ như bản cũ. */
const MAX_OUT_REPORTS = 3;

export function createPointerWatch(d: PointerWatchDeps): PointerWatch {
  const every = d.intervalMs ?? 120;
  let hit = false, expanded = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let outTicks = 0;

  const tick = () => {
    if (!d.isAlive() || !d.isVisible()) return;
    const p = d.cursor(), b = d.bounds();
    const out = p.x < b.x || p.x >= b.x + b.width || p.y < b.y || p.y >= b.y + b.height;
    if (!out || d.held?.(p)) { outTicks = 0; return; }
    if (outTicks < MAX_OUT_REPORTS) { outTicks++; d.sendOut(); }
  };
  const sync = () => {
    const need = hit || expanded;
    if (need && !timer) { outTicks = 0; timer = setInterval(tick, every); (timer as { unref?: () => void }).unref?.(); }
    else if (!need && timer) { clearInterval(timer); timer = undefined; }
  };
  return {
    set(n) { if (n.hit !== undefined) hit = n.hit; if (n.expanded !== undefined) expanded = n.expanded; sync(); },
    stop() { hit = false; expanded = false; sync(); },
  };
}

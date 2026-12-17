/**
 * Hàng đợi đẩy activity cho connector `ha`: gộp thay đổi (debounce ≥ 500 ms), cùng id thì lấy bản mới nhất, bỏ qua bản trùng nội dung đã đẩy,
 * và giãn cách ≥ gapMs giữa hai lần đẩy để không vượt 2 cập nhật/giây (LA_LIMITS.maxUpdatesPerSec, cửa sổ trượt 1 giây).
 * Chỉ có timer khi đang có việc chờ; `cancel()` hủy ngay. Không import electron/node.
 */
import type { LiveActivityInput } from "./m9-types";

export interface PushQueueOptions {
  /** Trả true nếu đẩy được (false = bị từ chối: sẽ đẩy lại khi nội dung đổi lần sau). */
  push(input: LiveActivityInput): boolean;
  now(): number;
  debounceMs?: number;
  gapMs?: number;
}
export interface PushQueue {
  /** `prio` nhỏ hơn đi trước (cảnh báo trước danh sách). */
  enqueue(input: LiveActivityInput, prio?: number): void;
  /** Quên activity (đã/được gỡ): bỏ bản chờ và bản đã đẩy. */
  drop(id: string): void;
  /** Hủy timer, bỏ hết việc chờ và bộ nhớ "đã đẩy". */
  cancel(): void;
  pending(): number;
}

export function createPushQueue(o: PushQueueOptions): PushQueue {
  const debounceMs = Math.max(500, o.debounceMs ?? 500);
  const gapMs = Math.max(500, o.gapMs ?? 600); // 600 ms: mọi cửa sổ 1 giây chứa tối đa 2 lần đẩy
  const queued = new Map<string, { input: LiveActivityInput; json: string; prio: number }>();
  const sent = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastAt = Number.NEGATIVE_INFINITY;

  const arm = (delay: number) => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; drain(); }, Math.max(0, delay));
  };
  const drain = () => {
    let best: string | null = null;
    for (const [id, q] of queued) if (best === null || q.prio < (queued.get(best) as { prio: number }).prio) best = id;
    if (best === null) return;
    const q = queued.get(best) as { input: LiveActivityInput; json: string };
    queued.delete(best);
    lastAt = o.now();
    if (o.push(q.input)) sent.set(best, q.json);
    if (queued.size > 0) arm(gapMs);
  };

  return {
    enqueue(input, prio = 1) {
      const json = JSON.stringify(input);
      if (sent.get(input.id) === json) { queued.delete(input.id); return; }
      queued.set(input.id, { input, json, prio });
      arm(Math.max(debounceMs, lastAt + gapMs - o.now()));
    },
    drop(id) { queued.delete(id); sent.delete(id); },
    cancel() { if (timer) { clearTimeout(timer); timer = null; } queued.clear(); sent.clear(); lastAt = Number.NEGATIVE_INFINITY; },
    pending: () => queued.size,
  };
}

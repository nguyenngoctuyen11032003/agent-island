/**
 * Giới hạn tần suất: tối đa `maxPerMin` hành động trong cửa sổ trượt 60 s và tối thiểu `minGapMs` giữa hai hành động liên tiếp.
 * THUẦN (đồng hồ truyền vào). `acquire(now)` đặt chỗ một suất: trả thời điểm được phép bắt đầu (≥ now; bên gọi tự đợi phần chênh)
 * hoặc từ chối kèm thời gian nên thử lại.
 */
export interface LimiterOpts { maxPerMin: number; minGapMs: number }
export type Acquire = { ok: true; at: number } | { ok: false; retryAfterMs: number };

/** 90/phút: đủ cho việc nhiều bước thật (batch 8 bước + chụp), vẫn có trần cứng (cài đặt tối đa 120). */
export const DEFAULT_MAX_PER_MIN = 90;
/** Phải đợi ≤ ngần này (ms) để có suất thì người gác ĐỢI thay vì từ chối (D-F6): lô không đứt giữa chừng chỉ vì chạm giới hạn trong chốc lát. */
export const RATE_WAIT_MAX_MS = 2000;
export const DEFAULT_MIN_GAP_MS = 80;
const WINDOW = 60_000;

export class RateLimiter {
  private stamps: number[] = [];
  constructor(private opts: LimiterOpts = { maxPerMin: DEFAULT_MAX_PER_MIN, minGapMs: DEFAULT_MIN_GAP_MS }) {}

  configure(o: Partial<LimiterOpts>): void { this.opts = { ...this.opts, ...o }; }

  /** `cost`: số suất hành động này chiếm (bản vẽ nhiều nét > 1), kẹp theo trần để một bản vẽ lớn vẫn chạy được khi còn nguyên suất. */
  acquire(now: number, cost = 1): Acquire {
    const { maxPerMin, minGapMs } = this.opts;
    const n = Math.min(Math.max(1, cost), Math.max(1, maxPerMin));
    const last = this.stamps.length ? this.stamps[this.stamps.length - 1]! : -Infinity;
    const at = Math.max(now, last + minGapMs);
    // Cửa sổ tính tại thời điểm `at` (không phải `now`): suất đặt trước vẫn tính vào.
    const live = this.stamps.filter((t) => t > at - WINDOW);
    if (live.length + n > maxPerMin) {
      const free = (live[live.length + n - maxPerMin - 1] ?? at) + WINDOW;
      return { ok: false, retryAfterMs: Math.max(1, free - now) };
    }
    this.stamps = [...live, ...Array<number>(n).fill(at)];
    return { ok: true, at };
  }

  /** Trả lại suất vừa đặt (hành động bị chặn trước khi chạy, ví dụ người dùng từ chối). */
  release(at: number, cost = 1): void {
    for (let k = Math.max(1, cost); k > 0; k--) {
      const i = this.stamps.lastIndexOf(at);
      if (i < 0) return;
      this.stamps.splice(i, 1);
    }
  }

  count(now: number): number { return this.stamps.filter((t) => t > now - WINDOW).length; }
  reset(): void { this.stamps = []; }
}

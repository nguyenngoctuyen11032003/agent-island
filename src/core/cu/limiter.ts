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

  acquire(now: number): Acquire {
    const { maxPerMin, minGapMs } = this.opts;
    const last = this.stamps.length ? this.stamps[this.stamps.length - 1]! : -Infinity;
    const at = Math.max(now, last + minGapMs);
    // Cửa sổ tính tại thời điểm `at` (không phải `now`): suất đặt trước vẫn tính vào.
    const live = this.stamps.filter((t) => t > at - WINDOW);
    if (live.length >= maxPerMin) {
      const free = live[live.length - maxPerMin]! + WINDOW;
      return { ok: false, retryAfterMs: Math.max(1, free - now) };
    }
    this.stamps = [...live, at];
    return { ok: true, at };
  }

  /** Trả lại suất vừa đặt (hành động bị chặn trước khi chạy, ví dụ người dùng từ chối). */
  release(at: number): void {
    const i = this.stamps.lastIndexOf(at);
    if (i >= 0) this.stamps.splice(i, 1);
  }

  count(now: number): number { return this.stamps.filter((t) => t > now - WINDOW).length; }
  reset(): void { this.stamps = []; }
}

/**
 * Lõi thuần khôi phục tiến trình (M11 / Prompt 15.4): lùi dần (backoff) + trạng thái "đang khôi phục" của native helper.
 * Không import electron/fs; đồng hồ và nguồn ngẫu nhiên truyền vào (kiểm thử bằng đồng hồ giả).
 *
 * Dùng cho mọi helper chạy dài (audio, thông báo Windows, gamepad, double-ctrl...): chết → `died()` cho biết CHỜ BAO LÂU rồi chạy lại
 * hay BỎ CUỘC; `info()` cho module phụ thuộc biết đang "khôi phục (lần n/N, thử lại sau x ms)" thay vì hiện trống.
 */

export interface BackoffOptions {
  /** Độ trễ của lần thử lại đầu tiên (ms). Mặc định 500. */
  baseMs?: number;
  /** Hệ số nhân mỗi lần. Mặc định 2. */
  factor?: number;
  /** Trần độ trễ (ms). Mặc định 30 000. */
  maxMs?: number;
  /** 0..1: giảm ngẫu nhiên tới `jitter` × độ trễ (không bao giờ vượt trần). Mặc định 0 (xác định). */
  jitter?: number;
  /** Nguồn ngẫu nhiên [0,1) cho jitter. Mặc định Math.random. */
  rand?: () => number;
  /** Bảng độ trễ tường minh (ưu tiên hơn công thức): lần n dùng phần tử n-1; quá bảng thì dùng phần tử cuối. */
  delaysMs?: readonly number[];
}

const finiteOr = (v: number | undefined, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

/**
 * Độ trễ (ms) trước lần thử lại thứ `attempt` (tính từ 1). Không giảm khi `attempt` tăng (khi jitter = 0), không vượt `maxMs`,
 * không bao giờ âm/NaN, với mọi đầu vào (attempt NaN/âm/khổng lồ → vẫn trả số hợp lệ).
 */
export function nextBackoff(attempt: number, o: BackoffOptions = {}): number {
  const n = Number.isFinite(attempt) ? Math.max(1, Math.floor(attempt)) : attempt === Infinity ? Number.MAX_SAFE_INTEGER : 1;
  const maxMs = Math.max(0, finiteOr(o.maxMs, 30_000));
  let d: number;
  if (o.delaysMs && o.delaysMs.length > 0) {
    // Bảng tường minh: dùng đúng giá trị người gọi đặt (không áp trần maxMs).
    const raw = o.delaysMs[Math.min(n, o.delaysMs.length) - 1]!;
    d = Number.isFinite(raw) ? Math.max(0, raw) : maxMs;
  } else {
    const base = Math.max(0, finiteOr(o.baseMs, 500));
    const factor = Math.max(1, finiteOr(o.factor, 2));
    const grown = base === 0 ? 0 : base * Math.pow(factor, Math.min(n - 1, 64)); // chặn 64 mũ để không tràn số
    d = Number.isFinite(grown) ? Math.min(grown, maxMs) : maxMs;
  }
  const j = Math.min(1, Math.max(0, finiteOr(o.jitter, 0)));
  if (j > 0) {
    const r = (o.rand ?? Math.random)();
    d = d * (1 - j * (Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0));
  }
  return Math.round(d);
}

/** idle = chưa chạy; starting = vừa sinh tiến trình, chưa có dữ liệu; running = đã có dữ liệu; recovering = chết, đang chờ chạy lại; failed = bỏ cuộc. */
export type RecoveryPhase = "idle" | "starting" | "running" | "recovering" | "failed";

export interface RecoveryInfo {
  phase: RecoveryPhase;
  /** Số lần chết liên tiếp chưa "khỏe lại" (0 khi đang chạy ổn). */
  attempt: number;
  maxAttempts: number;
  /** Chỉ có khi phase = "recovering": mốc (ms UTC) sẽ chạy lại và còn bao lâu. */
  nextRetryAt?: number;
  retryInMs?: number;
  lastDeathAt?: number;
  lastReason?: string;
}

export type RecoveryDecision = { action: "retry"; attempt: number; delayMs: number } | { action: "give-up"; attempts: number };

export interface RecoveryTrackerOptions {
  backoff?: BackoffOptions;
  /** Số lần thử lại tối đa trước khi bỏ cuộc. Mặc định = độ dài `backoff.delaysMs` nếu có, không thì 6. */
  maxAttempts?: number;
  /** Sống liên tục lâu hơn mức này (tính từ lúc có dữ liệu đầu tiên) thì lần chết kế tiếp tính lại từ đầu. Mặc định 60 000. */
  healthyAfterMs?: number;
  now?: () => number;
}

export interface RecoveryTracker {
  /** Bắt đầu chạy (lần đầu hoặc người dùng bấm thử lại): xóa bộ đếm. */
  start(): void;
  /** Đã sinh tiến trình (lần đầu hoặc sau khi chờ lùi dần). */
  launched(): void;
  /** Tiến trình đã cho dữ liệu hợp lệ (gọi nhiều lần cũng được; chỉ lần đầu của mỗi lượt chạy tính mốc "khỏe"). */
  ready(): void;
  /** Tiến trình chết/không sinh được. Trả về quyết định; tracker tự chuyển phase. */
  died(reason?: string): RecoveryDecision;
  /** Dừng chủ động (tắt module). */
  stop(): void;
  info(): RecoveryInfo;
}

export function createRecoveryTracker(o: RecoveryTrackerOptions = {}): RecoveryTracker {
  const now = o.now ?? Date.now;
  const maxAttempts = Math.max(0, Math.floor(o.maxAttempts ?? (o.backoff?.delaysMs?.length ?? 6)));
  const healthyAfter = Math.max(0, o.healthyAfterMs ?? 60_000);
  let phase: RecoveryPhase = "idle";
  let attempt = 0;
  let readyAt = 0;
  let nextRetryAt: number | undefined;
  let lastDeathAt: number | undefined;
  let lastReason: string | undefined;

  return {
    start() { phase = "starting"; attempt = 0; readyAt = 0; nextRetryAt = undefined; lastReason = undefined; lastDeathAt = undefined; },
    launched() { if (phase === "idle" || phase === "failed") return; phase = "starting"; nextRetryAt = undefined; readyAt = 0; },
    ready() {
      if (phase === "idle" || phase === "failed") return;
      phase = "running"; nextRetryAt = undefined;
      if (readyAt === 0) readyAt = now();
    },
    died(reason) {
      if (phase === "idle") return { action: "give-up", attempts: attempt };
      const t = now();
      lastDeathAt = t; lastReason = reason;
      if (phase === "failed") return { action: "give-up", attempts: attempt };
      if (readyAt !== 0 && t - readyAt > healthyAfter) attempt = 0; // sống đủ lâu: coi như khỏe lại
      readyAt = 0;
      attempt++;
      if (attempt > maxAttempts) { phase = "failed"; nextRetryAt = undefined; return { action: "give-up", attempts: attempt - 1 }; }
      const delayMs = nextBackoff(attempt, o.backoff);
      phase = "recovering"; nextRetryAt = t + delayMs;
      return { action: "retry", attempt, delayMs };
    },
    stop() { phase = "idle"; attempt = 0; readyAt = 0; nextRetryAt = undefined; },
    info() {
      const i: RecoveryInfo = { phase, attempt, maxAttempts };
      if (phase === "recovering" && nextRetryAt !== undefined) { i.nextRetryAt = nextRetryAt; i.retryInMs = Math.max(0, nextRetryAt - now()); }
      if (lastDeathAt !== undefined) i.lastDeathAt = lastDeathAt;
      if (lastReason !== undefined) i.lastReason = lastReason;
      return i;
    },
  };
}

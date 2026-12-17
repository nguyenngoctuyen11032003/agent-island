// Thống kê khung hình thuần (tách khỏi frames.mjs để test được bằng dữ liệu tổng hợp).
export const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
export const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

/** Chu kỳ làm tươi (ms) = trung vị khoảng cách giữa các mốc khung hình khi nhàn rỗi; 16,7 nếu chưa đủ dữ liệu. */
export function refreshInterval(frames) {
  const dts = [];
  for (let i = 1; i < frames.length; i++) dts.push(frames[i] - frames[i - 1]);
  return median(dts) || 16.7;
}

/** Ngân sách "khung đúng hạn" (Prompt mục 3.3): >= 99% ở màn 60 Hz, >= 95% ở màn 120 Hz trở lên. */
export const budgetOnTimePct = (hz) => (hz >= 100 ? 95 : 99);

/**
 * Thống kê một đoạn ghi. `frames` là mốc thời gian (ms) từng khung; `T` = chu kỳ làm tươi (ms).
 * Khung "trễ" = khoảng cách tới khung trước > 1,5 T. Khung "rớt" = số khung bị bỏ lỡ trong khoảng trễ (làm tròn d/T - 1).
 */
export function frameStats(frames, T) {
  const dts = [];
  for (let i = 1; i < frames.length; i++) dts.push(frames[i] - frames[i - 1]);
  const late = dts.filter((d) => d > 1.5 * T);
  const dropped = late.reduce((s, d) => s + Math.max(0, Math.round(d / T) - 1), 0);
  return {
    frames: frames.length, intervals: dts.length,
    onTimePct: dts.length ? (100 * (dts.length - late.length)) / dts.length : null,
    lateFrames: late.length, droppedFrames: dropped,
    longestFrameMs: dts.length ? Math.max(...dts) : 0, p95FrameMs: pct(dts, 0.95), medianFrameMs: median(dts),
  };
}

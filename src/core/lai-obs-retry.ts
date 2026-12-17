/** Lùi dần khi mất kết nối (OBS, Home Assistant): 5 s, 10 s, 20 s, 40 s, rồi trần 60 s. Thuần, không timer. */
export const RETRY_MIN_MS = 5_000;
export const RETRY_MAX_MS = 60_000;

/** `attempt` bắt đầu từ 0 (lần thử lại đầu tiên). Giá trị lạ (âm, NaN) coi như 0. */
export function backoffMs(attempt: number): number {
  const n = Number.isFinite(attempt) && attempt > 0 ? Math.floor(attempt) : 0;
  return Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** Math.min(n, 10));
}

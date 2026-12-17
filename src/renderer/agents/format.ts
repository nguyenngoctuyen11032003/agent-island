// Định dạng giờ/khoảng thời gian cho cảnh báo và tóm tắt (thuần, theo ngôn ngữ).
import type { Lang } from "../i18n";

const pad = (n: number) => String(n).padStart(2, "0");

/** Giờ:phút theo giờ máy, 24 giờ. */
export function clock(ts: number, _lang?: Lang): string {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Số phút → "45 phút" / "2h05". */
export function minText(min: number, lang: Lang): string {
  const m = Math.max(1, Math.round(min));
  if (m < 60) return lang === "vi" ? `${m} phút` : `${m} min`;
  return `${Math.floor(m / 60)}h${pad(m % 60)}`;
}

/** Độ cũ của số liệu: chỉ nói khi đủ đáng kể (≥ 2 phút); nếu không trả "". */
export function ageText(ms: number, lang: Lang): string {
  if (!(ms >= 120_000)) return "";
  return minText(ms / 60_000, lang);
}

/** Độ dài cửa sổ hạn mức (phút) → nhãn ngắn. */
export const windowLabel = (m: number): string => (m === 300 ? "5h" : m === 10080 ? "7d" : m === 1440 ? "24h" : m >= 43200 ? "30d" : `${Math.round(m / 60)}h`);

/** Thời lượng một lượt (ms) → "45s", "3m 07s", "1h 05m". */
export function turnDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${pad(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
}

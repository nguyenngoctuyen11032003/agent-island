// Gộp cài đặt "ent" từ settings.features.ent với mặc định: kiểm kiểu và kẹp khoảng, không bao giờ ném lỗi hay trả NaN.
// main vẫn là nơi kiểm lại (validate của fragment); đây chỉ để giao diện không vỡ khi dữ liệu thiếu/hỏng.
import { DEFAULT_ENT_SETTINGS, type EntSettings } from "../../core/ent-types";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const bool = (v: unknown, fb: boolean) => (typeof v === "boolean" ? v : fb);
const int = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fb);

export const LYRICS_OFFSET_MAX = 10_000;
export function mergeEnt(raw: unknown): EntSettings {
  const d = DEFAULT_ENT_SETTINGS, r = rec(raw);
  const media = rec(r.media), movie = rec(r.movie);
  const offsets: Record<string, number> = {};
  for (const [k, v] of Object.entries(rec(media.lyricsOffsets))) if (typeof v === "number" && Number.isFinite(v)) offsets[k] = int(v, -LYRICS_OFFSET_MAX, LYRICS_OFFSET_MAX, 0);
  return {
    media: { autoPrimary: bool(media.autoPrimary, d.media.autoPrimary), tintFromCover: bool(media.tintFromCover, d.media.tintFromCover), lyricsOffsets: offsets },
    movie: { summaryOnPause: bool(movie.summaryOnPause, d.movie.summaryOnPause) },
  };
}

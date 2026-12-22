import { DEFAULT_ENT_SETTINGS, type EntSettings } from "../../core/ent-types";
import { defineFragment } from "./types";
import { bool, record } from "./validate";

/** Cài đặt "ent" (M5): nhạc/media, xem phim. Renderer đọc settings.features.ent; đổi qua settings:set hoặc kênh riêng. */
export type EntFragment = EntSettings;

const OFFSET_KEY = /^[A-Za-z0-9._:-]{1,120}$/;

function offsets(v: unknown, fb: Record<string, number>): Record<string, number> {
  if (v === undefined) return fb;
  const out: Record<string, number> = {};
  let n = 0;
  for (const [k, x] of Object.entries(record(v))) {
    if (!OFFSET_KEY.test(k) || typeof x !== "number" || !Number.isFinite(x)) continue;
    const ms = Math.max(-10_000, Math.min(10_000, Math.round(x)));
    if (ms !== 0 && n++ < 500) out[k] = ms;
  }
  return out;
}

const ent = defineFragment<EntFragment>({
  ns: "ent",
  defaults: structuredClone(DEFAULT_ENT_SETTINGS),
  validate: (raw, fb) => {
    const r = record(raw);
    const m = record(r.media), mv = record(r.movie);
    return {
      media: {
        autoPrimary: bool(m.autoPrimary, fb.media.autoPrimary), tintFromCover: bool(m.tintFromCover, fb.media.tintFromCover), lyricsOffsets: offsets(m.lyricsOffsets, fb.media.lyricsOffsets),
      },
      movie: { summaryOnPause: bool(mv.summaryOnPause, fb.movie.summaryOnPause) },
    };
  },
  dataNotice: {
    vi: "Giải trí: nhạc đọc phiên phát của Windows (tên bài, nghệ sĩ, ảnh bìa). Mọi thứ mặc định tắt hoặc ở mức nhẹ nhất, không gửi đi đâu (trừ lời bài hát: xem mục Nhạc).",
    en: "Entertainment: music reads the Windows media session (title, artist, cover). Everything is off or minimal by default and nothing is sent anywhere (except lyrics: see Music).",
  },
});
export default ent;

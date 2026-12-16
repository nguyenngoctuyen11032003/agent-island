import { defineFragment } from "./types";
import { bool, int, record } from "./validate";

/**
 * Cài đặt "media" mở rộng (Agent F: lời bài hát). Đọc ở main: fragmentOf(settings, media);
 * renderer đọc settings.features.media và lưu bằng settings:set { features: { media: { …phần đổi } } }.
 * Lời bài hát cần CẢ module "lyrics" bật (Cài đặt › Tính năng) VÀ lyricsConsent = true.
 */
export interface MediaExtrasSettings {
  /** Người dùng đồng ý gửi tên bài + nghệ sĩ + thời lượng tới LRCLIB. */
  lyricsConsent: boolean;
  /** Giữ lời đã tải trên đĩa bao nhiêu ngày. */
  lyricsCacheDays: number;
}

const media = defineFragment<MediaExtrasSettings>({
  ns: "media",
  defaults: { lyricsConsent: false, lyricsCacheDays: 30 },
  validate: (raw, fb) => {
    const r = record(raw);
    return { lyricsConsent: bool(r.lyricsConsent, fb.lyricsConsent), lyricsCacheDays: int(r.lyricsCacheDays, 1, 365, fb.lyricsCacheDays) };
  },
  dataNotice: {
    vi: "Lời bài hát (mặc định tắt): gửi tên bài, nghệ sĩ và thời lượng của bài đang phát tới lrclib.net qua HTTPS (không gửi tài khoản, đường dẫn hay định danh máy). Lời tải về được lưu trong ~/.agent-island/lyrics/.",
    en: "Lyrics (off by default): sends the playing track's title, artist and duration to lrclib.net over HTTPS (no account, path or device ID). Downloaded lyrics are cached in ~/.agent-island/lyrics/.",
  },
});
export default media;

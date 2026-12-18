import { defineFragment } from "./types";
import { bool, int, record, strList } from "./validate";

/**
 * Cài đặt "peeks" + "tránh toàn màn hình" (Agent F). Đọc ở main: fragmentOf(settings, peeks);
 * renderer đọc settings.features.peeks và lưu bằng settings:set { features: { peeks: { …phần đổi } } }.
 * Module peeks tự bật/tắt ở Cài đặt › Tính năng (mặc định TẮT); các công tắc dưới đây là từng loại peek.
 */
export interface PeeksSettings {
  power: boolean;
  audio: boolean;
  locks: boolean;
  volume: boolean;
  /** Thời gian hiện mỗi peek (ms). */
  showMs: number;
  /**
   * Island nhường chỗ (ẩn) khi app khác đang toàn màn hình (game, trình chiếu). TÙY CHỌN, MẶC ĐỊNH TẮT: island luôn hiện trừ khi người dùng bật.
   * Hiện ở Cài đặt › Island thông minh.
   */
  avoidFullscreen: boolean;
  /** Khi bật avoidFullscreen: cả trình duyệt và trình phát video toàn màn hình (YouTube F11, VLC…) cũng làm island ẩn. Mặc định tắt. */
  fullscreenIncludeMedia: boolean;
  /** Tên tiến trình (vd "vlc.exe", "chrome") không làm island ẩn khi toàn màn hình. */
  fullscreenExceptions: string[];
}

const peeks = defineFragment<PeeksSettings>({
  ns: "peeks",
  defaults: { power: true, audio: true, locks: true, volume: true, showMs: 2500, avoidFullscreen: false, fullscreenIncludeMedia: false, fullscreenExceptions: [] },
  validate: (raw, fb) => {
    const r = record(raw);
    return {
      power: bool(r.power, fb.power),
      audio: bool(r.audio, fb.audio),
      locks: bool(r.locks, fb.locks),
      volume: bool(r.volume, fb.volume),
      showMs: int(r.showMs, 1000, 8000, fb.showMs),
      avoidFullscreen: bool(r.avoidFullscreen, fb.avoidFullscreen),
      fullscreenIncludeMedia: bool(r.fullscreenIncludeMedia, fb.fullscreenIncludeMedia),
      fullscreenExceptions: strList(r.fullscreenExceptions, 40, 64, fb.fullscreenExceptions)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[\p{L}\p{N} ._()-]{1,64}$/u.test(s)),
    };
  },
  dataNotice: {
    vi: "Peeks và tránh toàn màn hình: đọc trạng thái pin, phím khóa, âm thanh và cửa sổ đang mở trên máy này. Không lưu, không gửi đi đâu.",
    en: "Peeks and full-screen avoidance read battery, lock keys, audio and the foreground window on this PC. Nothing is stored or sent anywhere.",
  },
});
export default peeks;

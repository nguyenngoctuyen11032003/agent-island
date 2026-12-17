import { DEFAULT_CLIP_SETTINGS, type ClipSettings } from "../../core/m8-types";
import { defineFragment } from "./types";
import { bool, int, record, strList } from "./validate";

/** Lịch sử clipboard M8 (12.4). Mặc định TẮT, chỉ RAM; `persist` mã hóa bằng safeStorage. Không bao giờ lưu nội dung từ trình quản lý mật khẩu. */
const clip = defineFragment<ClipSettings>({
  ns: "clip",
  defaults: DEFAULT_CLIP_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    return {
      enabled: bool(r.enabled, fb.enabled),
      maxItems: int(r.maxItems, 5, 200, fb.maxItems),
      ttlMinutes: int(r.ttlMinutes, 1, 10080, fb.ttlMinutes),
      persist: bool(r.persist, fb.persist),
      skipPasswordLike: bool(r.skipPasswordLike, fb.skipPasswordLike),
      skipOtp: bool(r.skipOtp, fb.skipOtp),
      skipSecretLike: bool(r.skipSecretLike, fb.skipSecretLike),
      excludedApps: strList(r.excludedApps, 64, 80, fb.excludedApps).map((s) => s.trim().toLowerCase()).filter(Boolean),
      maxChars: int(r.maxChars, 100, 20000, fb.maxChars),
    };
  },
  dataNotice: {
    vi: "Lịch sử clipboard (tắt mặc định): giữ trong RAM, hoặc lưu đĩa đã mã hóa nếu bạn bật. Tự bỏ qua nội dung từ trình quản lý mật khẩu, mã OTP và chuỗi giống mật khẩu/khóa. Giới hạn số mục và thời gian giữ.",
    en: "Clipboard history (off by default): kept in RAM, or saved encrypted on disk if you enable it. It skips content from password managers, OTP codes and password/key-like strings. Item count and retention are limited.",
  },
});
export default clip;

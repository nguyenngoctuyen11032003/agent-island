import { DEFAULT_ORB_CHAT, validRate, type OrbChatSettings } from "../../core/orb-chat";
import { isValidAccelerator } from "../../core/hotkey";
import { defineFragment } from "./types";
import { bool, record } from "./validate";

/**
 * Bóng trò chuyện với AI (phím tắt toàn cục "Trò chuyện với AI (bóng)"): settings.features.orbchat.
 * `hotkey` sai dạng → giữ giá trị đang dùng (không bao giờ lưu chuỗi lạ); "" = chưa gán (người dùng đã xóa).
 * Không có dataNotice: mảnh chỉ lưu công tắc/phím; nội dung hội thoại thuộc nguồn dữ liệu "assistant" (trang Riêng tư & dữ liệu).
 */
const orbchat = defineFragment<OrbChatSettings>({
  ns: "orbchat",
  defaults: { ...DEFAULT_ORB_CHAT },
  validate: (raw, fb) => {
    const r = record(raw);
    const hk = r.hotkey;
    return {
      enabled: bool(r.enabled, fb.enabled),
      hotkey: typeof hk === "string" && isValidAccelerator(hk) ? hk : fb.hotkey,
      listen: bool(r.listen, fb.listen),
      persist: bool(r.persist, fb.persist),
      quickEnd: bool(r.quickEnd, fb.quickEnd),
      rate: validRate(r.rate) ? r.rate : fb.rate,
    };
  },
});
export default orbchat;

import { DEFAULT_SMART_SETTINGS, sanitizeOverrides, type SmartSettings } from "../../core/smart-settings";
import { defineFragment } from "./types";
import { bool, oneOf, record } from "./validate";

/**
 * Cài đặt "Island thông minh" (ux-smart-core). Đọc ở main: fragmentOf(settings, smart); renderer: settings.features.smart.
 *  - enabled: công tắc tổng (tắt → không timer/tiến trình nào của tính năng này).
 *  - hideOnCapture / captureKeys / captureAction: ẩn khỏi ảnh chụp/quay màn hình (mặc định TẮT; kiểu "protect": vẫn thấy island, ảnh không có).
 *  - orbOnGame, orbOnAssistantUnpinned: thu thành orb khi chơi game / khi trợ lý đang trao đổi mà island bỏ ghim (mặc định BẬT).
 *  - overrides: ghi đè theo ứng dụng tiền cảnh (normal | orb | hidden).
 */
const smart = defineFragment<SmartSettings>({
  ns: "smart",
  defaults: DEFAULT_SMART_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    return {
      enabled: bool(r.enabled, fb.enabled),
      hideOnCapture: bool(r.hideOnCapture, fb.hideOnCapture),
      captureKeys: bool(r.captureKeys, fb.captureKeys),
      captureAction: oneOf(r.captureAction, ["protect", "hide"] as const, fb.captureAction),
      orbOnGame: bool(r.orbOnGame, fb.orbOnGame),
      orbOnAssistantUnpinned: bool(r.orbOnAssistantUnpinned, fb.orbOnAssistantUnpinned),
      overrides: sanitizeOverrides(r.overrides, fb.overrides),
    };
  },
  dataNotice: {
    vi: "Island thông minh đọc tên ứng dụng đang dùng và tên các công cụ quay/chụp đang chạy (danh sách cố định như OBS, Snipping Tool) để ẩn island khỏi ảnh chụp/quay hoặc thu thành orb khi chơi game. Nếu bật nhận biết phím, một tiến trình nhỏ chỉ nhận ra Print Screen / Win+Shift+S / Win+Alt+PrtSc / Win+G / Win+Alt+R, không ghi lại hay gửi đi phím nào. Mọi thứ chạy tại máy, không gửi gì ra mạng.",
    en: "Smart Island reads the foreground app name and which known recording/capture tools are running (a fixed list such as OBS, Snipping Tool) to hide the island from screenshots/recordings or shrink it to an orb while gaming. If key detection is on, a small process only recognises Print Screen / Win+Shift+S / Win+Alt+PrtSc / Win+G / Win+Alt+R and never records or sends any key. Everything runs locally; nothing is sent over the network.",
  },
});
export default smart;

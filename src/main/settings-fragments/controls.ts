import { defineFragment } from "./types";
import { bool, record } from "./validate";

/**
 * Cài đặt "controls" (Agent E). Đọc ở main: fragmentOf(settings, controls); renderer: settings.features.controls.
 *  - mirrorFlip: lật gương hình webcam ở tab Mirror (mặc định bật, như soi gương).
 *  - wifiScan: cho phép yêu cầu Windows quét lại mạng Wi-Fi (≤ 1 lần / 30 s, chỉ khi tab đang mở).
 *  - appVolumes: hiện âm lượng từng ứng dụng.
 */
export interface ControlsSettings { mirrorFlip: boolean; wifiScan: boolean; appVolumes: boolean }

const controls = defineFragment<ControlsSettings>({
  ns: "controls",
  defaults: { mirrorFlip: true, wifiScan: true, appVolumes: true },
  validate: (raw, fb) => {
    const r = record(raw);
    return { mirrorFlip: bool(r.mirrorFlip, fb.mirrorFlip), wifiScan: bool(r.wifiScan, fb.wifiScan), appVolumes: bool(r.appVolumes, fb.appVolumes) };
  },
  dataNotice: {
    vi: "Điều khiển nhanh đọc trạng thái Wi-Fi, Bluetooth, âm thanh của máy khi tab đang mở; Mirror dùng webcam chỉ khi tab mở, không ghi hay lưu hình. Không gửi gì ra mạng.",
    en: "Quick controls read Wi-Fi, Bluetooth and audio state while the tab is open; Mirror uses the webcam only while its tab is open and never records or saves frames. Nothing is sent over the network.",
  },
});
export default controls;

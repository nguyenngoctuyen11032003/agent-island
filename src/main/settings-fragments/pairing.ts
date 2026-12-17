import { DEFAULT_PAIRING_SETTINGS, type PairingSettings } from "../../core/m7-types";
import { defineFragment } from "./types";
import { bool, int, record } from "./validate";

/**
 * Ghép đôi điện thoại (14.3). Mặc định TẮT. `iface` là tên giao diện mạng người dùng chọn; từ chối mọi địa chỉ "nghe mọi nơi"
 * (0.0.0.0, ::, rỗng-nghĩa-là-không-nghe). Bí mật thiết bị KHÔNG ở đây (chỉ băm, trong paired-devices.json quyền 0600).
 * `allowDanger` mặc định TẮT và chỉ người dùng bật bằng tay.
 */
const BAD_IFACE = /^(0\.0\.0\.0|::|\[::\]|0+(:0+)*|\*)$/i;

const pairing = defineFragment<PairingSettings>({
  ns: "pairing",
  defaults: DEFAULT_PAIRING_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    const iface = typeof r.iface === "string" ? r.iface.trim().slice(0, 80) : fb.iface;
    return {
      enabled: bool(r.enabled, fb.enabled),
      iface: BAD_IFACE.test(iface) ? "" : iface,
      allowDanger: bool(r.allowDanger, fb.allowDanger),
      logKeepDays: int(r.logKeepDays, 1, 365, fb.logKeepDays),
    };
  },
  dataNotice: {
    vi: "Ghép đôi điện thoại: máy chỉ nghe trên giao diện mạng bạn chọn, qua HTTPS tự ký. Thiết bị chỉ lưu dạng băm; nhật ký kết nối ở ~/.agent-island, xóa được trong Cài đặt. Không dùng máy chủ ngoài.",
    en: "Phone pairing: this PC listens only on the network interface you choose, over self-signed HTTPS. Device secrets are stored hashed only; the connection log lives in ~/.agent-island and can be cleared in Settings. No outside server is used.",
  },
});
export default pairing;

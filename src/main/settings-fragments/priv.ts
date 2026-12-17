import { DEFAULT_PRIV_SETTINGS, OTP_TTL_MAX_MIN, type PrivSettings } from "../../core/m10-types";
import { defineFragment } from "./types";
import { bool, int, record } from "./validate";

/** Riêng tư & bảo mật (M10, Prompt 14.4/14.5). Không có bí mật ở đây. */
const priv = defineFragment<PrivSettings>({
  ns: "priv",
  defaults: DEFAULT_PRIV_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    return { otpTtlMin: int(r.otpTtlMin, 1, OTP_TTL_MAX_MIN, fb.otpTtlMin), maskOnShare: bool(r.maskOnShare, fb.maskOnShare) };
  },
  dataNotice: {
    vi: "Riêng tư: mã xác thực (OTP) chỉ giữ trong bộ nhớ vài phút rồi tự xóa, không đưa vào trợ lý AI. Trang Riêng tư liệt kê mọi kết nối ra ngoài; xuất dữ liệu không bao gồm bí mật; \"Xóa toàn bộ dữ liệu\" cần bạn xác nhận. Không có telemetry.",
    en: "Privacy: one-time codes (OTP) are kept in memory for a few minutes then erased and never sent to the AI assistant. The privacy page lists every outgoing connection; exports never include secrets; \"Delete all my data\" needs your confirmation. No telemetry.",
  },
});
export default priv;

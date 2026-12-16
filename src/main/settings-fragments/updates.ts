import { defineFragment } from "./types";
import { bool, int, record } from "./validate";

/**
 * Cài đặt "updates" (Agent G). Đồng ý kiểm tra định kỳ = bật module "updater" (Cài đặt › Tính năng, mặc định tắt);
 * ở đây chỉ có chu kỳ và có nhận bản thử nghiệm hay không.
 */
const updates = defineFragment({
  ns: "updates",
  defaults: { intervalHours: 24, allowPrerelease: false },
  validate: (raw, fb) => {
    const r = record(raw);
    return { intervalHours: int(r.intervalHours, 6, 168, fb.intervalHours), allowPrerelease: bool(r.allowPrerelease, fb.allowPrerelease) };
  },
  dataNotice: {
    vi: "Cập nhật: chỉ khi bạn bật hoặc bấm \"Kiểm tra ngay\", app tải latest.json và trình cài từ GitHub Releases (không gửi dữ liệu của bạn).",
    en: "Updates: only when you turn it on or press \"Check now\", the app downloads latest.json and the installer from GitHub Releases (none of your data is sent).",
  },
});
export default updates;

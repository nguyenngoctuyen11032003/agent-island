import { DEFAULT_LAUNCHER_SETTINGS, LAUNCHER_GROUPS, type LauncherGroupId, type LauncherSettings } from "../../core/m8-types";
import { defineFragment } from "./types";
import { bool, record, strList } from "./validate";

/** Launcher M8 (12.1). Chỉ mục tệp chỉ quét thư mục người dùng cho phép; `scanDrives` mặc định TẮT. */
const lnc = defineFragment<LauncherSettings>({
  ns: "lnc",
  defaults: DEFAULT_LAUNCHER_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw), s = record(r.sources);
    const sources = Object.fromEntries(LAUNCHER_GROUPS.map((g) => [g, bool(s[g], fb.sources[g])])) as Record<LauncherGroupId, boolean>;
    return {
      enabled: bool(r.enabled, fb.enabled),
      indexFiles: bool(r.indexFiles, fb.indexFiles),
      folders: strList(r.folders, 32, 400, fb.folders),
      scanDrives: bool(r.scanDrives, fb.scanDrives),
      sources,
      frecency: bool(r.frecency, fb.frecency),
      zones: strList(r.zones, 16, 60, fb.zones),
    };
  },
  dataNotice: {
    vi: "Launcher: chỉ mục tên tệp/ứng dụng nằm trong RAM, quét nền ở thư mục bạn cho phép (không quét ổ đĩa nếu bạn chưa bật). Đọc thêm tên trong thư mục Tệp gần đây của Windows. Lịch sử mở (để xếp hạng) lưu cục bộ, xóa được. Thư nháp (thư, sự kiện) chỉ được thực hiện khi bạn xác nhận. Không gửi gì ra ngoài.",
    en: "Launcher: the file/app name index lives in RAM and scans only folders you allow (no drive scan unless you turn it on). It also reads names from the Windows Recent folder. Open history (for ranking) is stored locally and can be cleared. Drafts (mail, events) are only carried out after you confirm. Nothing leaves this PC.",
  },
});
export default lnc;

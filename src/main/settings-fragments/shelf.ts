import { DEFAULT_SHELF_SETTINGS, type ShelfMode, type ShelfSettings } from "../../core/m8-types";
import { defineFragment } from "./types";
import { bool, int, oneOf, record } from "./validate";

/** Shelf M8 (12.4): giữ đường dẫn (mặc định) hoặc sao chép; bản sao tự dọn sau thời gian đặt. Không bao giờ xóa tệp gốc. */
const MODES = ["path", "copy"] as const satisfies readonly ShelfMode[];
const shelf = defineFragment<ShelfSettings>({
  ns: "shelf",
  defaults: DEFAULT_SHELF_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    return {
      enabled: bool(r.enabled, fb.enabled),
      mode: oneOf(r.mode, MODES, fb.mode),
      autoCleanMinutes: int(r.autoCleanMinutes, 0, 10080, fb.autoCleanMinutes),
      maxCopyMB: int(r.maxCopyMB, 1, 2048, fb.maxCopyMB),
      showSize: bool(r.showSize, fb.showSize),
    };
  },
  dataNotice: {
    vi: "Shelf: giữ tham chiếu tệp bạn kéo vào, hoặc sao chép vào thư mục tạm của ứng dụng (tự dọn theo thời gian bạn đặt). Tệp gốc không bao giờ bị xóa.",
    en: "Shelf: keeps references to files you drag in, or copies them into the app's temp folder (auto-cleaned on your schedule). Original files are never deleted.",
  },
});
export default shelf;

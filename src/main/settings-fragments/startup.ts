import { defineFragment } from "./types";
import { bool, int, record } from "./validate";
import { DEFAULT_DELAY_SEC, MAX_DELAY_SEC } from "../../core/startup-delay";

/**
 * Cài đặt "startup" (Gói 12 / g12-install): khởi động cùng Windows trễ bao nhiêu giây, và chế độ an toàn.
 *  - delaySec: 0 = không trễ; mặc định 8; tối đa 120. Chỉ có tác dụng với lần mở do mục tự khởi động (cờ --autostart).
 *  - strictSafeMode: true = lần trước thoát đột ngột là vào chế độ an toàn ngay (mặc định false: chỉ khi chết lúc khởi động hoặc lặp lại).
 *  - checkHooks: kiểm tra hook Claude Code/Codex khi khởi động (chỉ HỎI khi lệch; không tự ghi).
 * Chưa đăng ký trong settings-fragments/index.ts thì mã đọc thẳng object `features.startup` (được giữ nguyên khi nạp/lưu) và dùng
 * cùng hàm kiểm tra này.
 */
const startup = defineFragment({
  ns: "startup",
  defaults: { delaySec: DEFAULT_DELAY_SEC, strictSafeMode: false, checkHooks: true },
  validate: (raw, fb) => {
    const r = record(raw);
    return { delaySec: int(r.delaySec, 0, MAX_DELAY_SEC, fb.delaySec), strictSafeMode: bool(r.strictSafeMode, fb.strictSafeMode), checkHooks: bool(r.checkHooks, fb.checkHooks) };
  },
  dataNotice: {
    vi: "Khởi động: chỉ lưu dấu vết lần chạy (thời điểm, phiên bản, thoát êm hay không) trong ~/.agent-island/run-state.json để biết khi nào cần chế độ an toàn. Không gửi đi đâu.",
    en: "Startup: only keeps a run trace (time, version, clean exit or not) in ~/.agent-island/run-state.json to know when safe mode is needed. Nothing is sent anywhere.",
  },
});
export default startup;

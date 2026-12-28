import { checkStopHotkey, DEFAULT_STOP_HOTKEY, SESSION_LEVELS, type SessionLevel } from "../../core/cu";
import { defineFragment } from "./types";
import { bool, int, oneOf, record } from "./validate";

/**
 * Cài đặt "cu" (Điều khiển máy, gói H-cu). Đọc ở main: fragmentOf(settings, cu); renderer: settings.features.cu.
 *  - enabled: MẶC ĐỊNH TẮT. Chỉ khi bật mới có phiên điều khiển (chính đơn của người dùng, hoặc họ bấm "Bắt đầu phiên").
 *  - level: mức mặc định của phiên ("ask-high" — mặc định — chỉ hỏi rủi ro cao; "ask-medium" hỏi từ rủi ro vừa). Rủi ro cao luôn hỏi ở cả hai mức.
 *    Cài đặt lưu từ bản đầu (không có `rev` lẫn `autoStart`) được chuyển một lần sang "ask-high"; chọn lại "ask-medium" sau đó thì giữ.
 *  - hotkey: phím dừng khẩn cấp toàn cục (đăng ký chỉ khi có phiên). Không hợp lệ/đụng phím hệ thống → giữ giá trị cũ.
 *  - maxActionsPerMin: giới hạn tần suất hành động (1–120).
 *  - showPointer: con trỏ riêng của trợ lý hiện ở điểm sắp thao tác. Bật sẵn, kể cả với cài đặt lưu từ bản chưa có mục này.
 *  - yieldToUser: chạm chuột/bàn phím thì trợ lý nhường. MẶC ĐỊNH TẮT (người dùng dùng máy song song); dừng bằng phím dừng khẩn cấp hoặc bong bóng.
 *  - rev: phiên bản của dạng lưu (chỉ để nhận ra cài đặt cũ). Phiên điều khiển không còn hạn giờ nên không có mục thời hạn.
 */
export interface CuSettings { enabled: boolean; level: SessionLevel; hotkey: string; maxActionsPerMin: number; showPointer: boolean; yieldToUser: boolean; rev: number }

const REV = 2;
const cu = defineFragment<CuSettings>({
  ns: "cu",
  defaults: { enabled: false, level: "ask-high", hotkey: DEFAULT_STOP_HOTKEY, maxActionsPerMin: 90, showPointer: true, yieldToUser: false, rev: REV },
  validate: (raw, fb) => {
    const r = record(raw);
    const hk = checkStopHotkey(r.hotkey);
    // Bản đầu lưu mức "ask-medium" vì đó là mặc định, không phải lựa chọn: nhận ra nhờ thiếu cả `rev` (bản này) lẫn `autoStart` (bản giữa).
    const legacy = r.rev === undefined && r.autoStart === undefined && r.level !== undefined;
    return {
      enabled: bool(r.enabled, fb.enabled),
      level: legacy ? "ask-high" : oneOf(r.level, SESSION_LEVELS, fb.level),
      hotkey: hk.ok ? hk.accelerator : (checkStopHotkey(fb.hotkey).ok ? fb.hotkey : DEFAULT_STOP_HOTKEY),
      maxActionsPerMin: int(r.maxActionsPerMin, 1, 120, fb.maxActionsPerMin),
      showPointer: bool(r.showPointer, fb.showPointer),
      yieldToUser: bool(r.yieldToUser, fb.yieldToUser),
      rev: REV,
    };
  },
  dataNotice: {
    vi: "Điều khiển máy (mặc định tắt): khi chính bạn ra lệnh làm việc trên máy (hoặc bấm bắt đầu), trợ lý chụp màn hình (có thể gửi cho nhà cung cấp AI bạn dùng) và giả lập chuột/bàn phím cho tới khi bạn dừng, không có giờ hết hạn. Nhật ký hành động lưu cục bộ ~/.agent-island/cu-audit.jsonl, đã che bí mật, không ghi chữ đã gõ nếu nhạy cảm; xóa được trong Cài đặt.",
    en: "Computer control (off by default): when your own order needs this PC (or you press start), the assistant takes screenshots (which may be sent to the AI provider you use) and simulates mouse/keyboard input until you stop it, with no time limit. The action log is kept locally in ~/.agent-island/cu-audit.jsonl with secrets redacted and no typed text for sensitive actions; you can clear it in Settings.",
  },
});
export default cu;

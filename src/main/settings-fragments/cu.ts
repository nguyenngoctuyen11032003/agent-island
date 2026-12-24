import { checkStopHotkey, DEFAULT_STOP_HOTKEY, SESSION_LEVELS, type SessionLevel } from "../../core/cu";
import { defineFragment } from "./types";
import { bool, int, oneOf, record } from "./validate";

/**
 * Cài đặt "cu" (Điều khiển máy, gói H-cu). Đọc ở main: fragmentOf(settings, cu); renderer: settings.features.cu.
 *  - enabled: MẶC ĐỊNH TẮT. Chỉ khi bật mới có phiên điều khiển (người dùng bấm "Bắt đầu phiên", hoặc tự mở theo autoStart).
 *  - autoStart: BẬT sẵn. Yêu cầu của chính người dùng cần thao tác máy thì mở phiên luôn, không hỏi trước; tắt thì hỏi trước khi mở phiên.
 *  - level: mức mặc định khi bắt đầu phiên ("ask-high" — mặc định — chỉ hỏi rủi ro cao; "ask-medium" hỏi từ rủi ro vừa). Rủi ro cao luôn hỏi ở cả hai mức.
 *    Cài đặt lưu từ bản chưa có autoStart được chuyển một lần sang "ask-high"; chọn lại "ask-medium" sau đó thì giữ.
 *  - maxMinutes: thời hạn tối đa một phiên (phút, 1–120).
 *  - hotkey: phím dừng khẩn cấp toàn cục (đăng ký chỉ khi có phiên). Không hợp lệ/đụng phím hệ thống → giữ giá trị cũ.
 *  - maxActionsPerMin: giới hạn tần suất hành động (1–120).
 *  - showPointer: con trỏ riêng của trợ lý hiện ở điểm sắp thao tác. Bật sẵn, kể cả với cài đặt lưu từ bản chưa có mục này.
 */
export interface CuSettings { enabled: boolean; level: SessionLevel; maxMinutes: number; hotkey: string; maxActionsPerMin: number; showPointer: boolean; autoStart: boolean }

const cu = defineFragment<CuSettings>({
  ns: "cu",
  defaults: { enabled: false, level: "ask-high", maxMinutes: 30, hotkey: DEFAULT_STOP_HOTKEY, maxActionsPerMin: 90, showPointer: true, autoStart: true },
  validate: (raw, fb) => {
    const r = record(raw);
    const hk = checkStopHotkey(r.hotkey);
    // Giá trị đã chuẩn hóa luôn có autoStart, nên thiếu nó nghĩa là cài đặt lưu từ bản cũ (mức "ask-medium" khi đó là mặc định, không phải lựa chọn).
    const legacy = r.autoStart === undefined && r.level !== undefined;
    return {
      enabled: bool(r.enabled, fb.enabled),
      level: legacy ? "ask-high" : oneOf(r.level, SESSION_LEVELS, fb.level),
      maxMinutes: int(r.maxMinutes, 1, 120, fb.maxMinutes),
      hotkey: hk.ok ? hk.accelerator : (checkStopHotkey(fb.hotkey).ok ? fb.hotkey : DEFAULT_STOP_HOTKEY),
      maxActionsPerMin: int(r.maxActionsPerMin, 1, 120, fb.maxActionsPerMin),
      showPointer: bool(r.showPointer, fb.showPointer),
      autoStart: bool(r.autoStart, fb.autoStart),
    };
  },
  dataNotice: {
    vi: "Điều khiển máy (mặc định tắt): trong một phiên (bạn bấm bắt đầu, hoặc tự mở khi chính yêu cầu của bạn cần; tắt được), trợ lý chụp màn hình (có thể gửi cho nhà cung cấp AI bạn dùng) và giả lập chuột/bàn phím. Nhật ký hành động lưu cục bộ ~/.agent-island/cu-audit.jsonl, đã che bí mật, không ghi chữ đã gõ nếu nhạy cảm; xóa được trong Cài đặt.",
    en: "Computer control (off by default): during a session (started by you, or automatically when your own request needs it; you can turn that off), the assistant takes screenshots (which may be sent to the AI provider you use) and simulates mouse/keyboard input. The action log is kept locally in ~/.agent-island/cu-audit.jsonl with secrets redacted and no typed text for sensitive actions; you can clear it in Settings.",
  },
});
export default cu;

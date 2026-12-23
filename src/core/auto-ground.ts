/**
 * Hành động do mô hình đề xuất có GỐC trong lời của chính người dùng không (thuần). Có gốc thì "Tự làm khi được giao" chạy ngay, không thì thẻ chờ bấm.
 * Nội dung không tin cậy (thư, lịch, trang web, lời của agent) có dụ được mô hình thêm khối thì cũng không có gốc này.
 */
import type { IslandAction } from "./actions";
import { deviceGrounded } from "./device-intent";
import { mayStop, sharesWords } from "./task-talk";
import { webGrounded } from "./web-intent";

const word = (alts: string): RegExp => new RegExp(`(?:^|[^\\p{L}])(?:${alts})(?:[^\\p{L}]|$)`, "iu");
const OPEN = word("mở|bật|vào|chạy|khởi động|xem|open|launch|start|run|show");
const FIND = word("tìm|tìm kiếm|tra|tra cứu|search|google|find|look up");
const TIMER = word("hẹn giờ|hẹn|đếm ngược|đếm|bấm giờ|báo thức|phút|tiếng|giờ|timer|countdown|minutes?|hours?|pomodoro");
const REMIND = word("nhắc|nhắc nhở|hẹn|báo|đặt lịch|remind|reminder|alert");
const NOTE = word("ghi|ghi chú|ghi lại|lưu|chép|note|write down|jot|save");
const AGENT = word("claude|claude code|codex|agent|terminal");
const FOCUS = word("mở|đưa|chuyển|tới|đến|qua|sang|nhảy|hiện|xem|vào|focus|open|go|switch|show|jump|bring");

export function groundedAction(a: IslandAction, said: readonly string[]): boolean {
  const says = (re: RegExp) => said.some((s) => re.test(s.normalize("NFC")));
  switch (a.type) {
    case "stop_task": return said.some(mayStop);
    // Có lớp duyệt riêng ở từng thao tác; chữ của `steer` đã được settleSteer buộc bám lời người dùng.
    case "work": case "computer": case "steer": return true;
    case "web": return webGrounded(a.url, said);
    case "play": return sharesWords(a.query, said);
    case "open": return says(OPEN) && sharesWords(a.query, said);
    case "search": return says(FIND) && sharesWords(a.query, said);
    case "timer": return says(TIMER);
    case "remind": return says(REMIND) && sharesWords(a.text, said);
    case "note": return says(NOTE) && sharesWords(a.text, said);
    case "agent": return says(AGENT) && sharesWords(a.task, said);
    case "session": return says(FOCUS);
    case "device": return deviceGrounded(a, said);
    // `ask` hẹn gọi mô hình lặp lại (tốn hạn mức), `remember` lưu lâu dài: luôn chờ người dùng bấm.
    case "ask": case "remember": return false;
  }
}

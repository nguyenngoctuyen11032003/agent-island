/**
 * Câu trả lời ngắn bằng giọng nói cho một đề xuất đang chờ: "đồng ý" / "thôi". Chỉ nhận câu rất ngắn (≤ 4 từ) để
 * "không, ý tôi là..." hay một câu hỏi mới không bị hiểu nhầm thành xác nhận/bỏ qua.
 */
const CONFIRM = /^(ok|oke|okay|ô kê|đồng ý|xác nhận|được|được rồi|ừ|ừ làm đi|làm đi|làm luôn|có|có làm đi|chắc chắn|đúng rồi|yes|yeah|yep|sure|confirm|do it|go ahead)$/;
const DISMISS = /^(không|không cần|thôi|thôi khỏi|khỏi|bỏ qua|hủy|huỷ|hủy đi|đừng|no|nope|cancel|skip|never mind)$/;

export function voiceDecision(text: string): "confirm" | "dismiss" | null {
  // \b của JS không hiểu chữ có dấu: tách từ rồi bỏ các tiểu từ lịch sự ở cuối/đầu.
  const FILLER = new Set(["nhé", "nha", "nhá", "ạ", "à", "please"]);
  const t = text.toLowerCase().normalize("NFC").replace(/[.,!?…"'“”]/g, " ").split(/\s+/).filter((w) => w && !FILLER.has(w)).join(" ");
  if (!t || t.split(" ").length > 4) return null;
  if (CONFIRM.test(t)) return "confirm";
  if (DISMISS.test(t)) return "dismiss";
  return null;
}

/** Giọng nói chỉ xác nhận được thẻ an toàn: mở file/tìm web/giao việc cho agent phải bấm tay ("ok" nghe nhầm không được kích hoạt). Bỏ qua thì luôn được. */
export const voiceConfirmable = (type: string): boolean => type !== "open" && type !== "search" && type !== "agent";

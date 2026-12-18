/**
 * Chọn ngôn ngữ nhận dạng THEO CÂU mà không tốn thêm độ trễ cho câu bình thường (thuần, không I/O).
 *
 * Người nói tiếng Việt vẫn hay nói lệnh tiếng Anh ("open notepad", "start a timer for five minutes") và ngược lại. Whisper bị ép một
 * ngôn ngữ thì với câu ngoại ngữ hoặc trả RỖNG (bịa "Cảm ơn các bạn đã theo dõi" rồi bị lọc) hoặc trả chữ sai nghĩa.
 * `-l auto` đã đo: +340…470 ms MỌI câu (Gói H, Gói I) → không dùng. Thay vào đó: chạy ngôn ngữ chính như cũ; CHỈ khi kết quả rỗng hoặc
 * whisper tự chấm thấp mới nhận dạng lại bằng ngôn ngữ kia rồi chọn bản đáng tin hơn.
 * Đo (scripts/stt-bench, NOTES/i-stt.md): bộ 95 câu tiếng Việt — 0 lần chuyển nhầm (WER không đổi); bộ tiếng Anh — câu lệnh Anh WER 38% → 23%.
 */
export type SttLang = "vi" | "en";

/** Ít nhất chừng này ms tiếng nói mới thử ngôn ngữ thứ hai (ngắn hơn: quá ít để phân biệt). */
export const RETRY_OTHER_MS = 500;
/** avg_logprob dưới ngưỡng này = whisper tự thấy mình đoán. */
export const WEAK_LOGPROB = -0.7;
/**
 * Bản ngôn ngữ kia phải TỰ TIN đến mức này mới được nhận (kể cả khi bản chính rỗng): câu tiếng Anh thật có avg_logprob ≥ −0,30 (đo trên 76 câu),
 * còn tiếng Việt ồn bị đọc thành tiếng Anh vô nghĩa ("Now we will see the page of the page") nằm quanh −0,6.
 */
export const MIN_OTHER_LOGPROB = -0.45;
/** Bản ngôn ngữ kia phải hơn chừng này (log-xác suất) mới thay bản của ngôn ngữ chính (khi bản chính không rỗng). */
export const OTHER_LANG_MARGIN = 0.15;

const VI_MARKS = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
/** Chữ trông đúng là ngôn ngữ `lang`: tiếng Anh thì không được có chữ Việt (dấu thanh/mũ/móc, đ). Tiếng Việt thì không kiểm. */
export const looksLike = (text: string, lang: SttLang): boolean => (lang === "vi" ? true : !VI_MARKS.test(text));

export const otherLang = (lang: SttLang): SttLang => (lang === "vi" ? "en" : "vi");

export interface Pass { text: string; /** avg_logprob của whisper (null = không có, ví dụ whisper-cli). */ logprob: number | null }

/** Có nên nhận dạng lại bằng ngôn ngữ kia không: đủ tiếng nói và (rỗng hoặc tự thấy đoán). Cần có độ tin cậy mới xét "tự thấy đoán". */
export function shouldTryOtherLang(first: Pass, speechMs: number): boolean {
  if (speechMs < RETRY_OTHER_MS) return false;
  return !first.text || (first.logprob !== null && first.logprob < WEAK_LOGPROB);
}

/** Dùng bản ngôn ngữ kia thay bản chính không? Rỗng → có chữ là dùng; không rỗng → phải tin cậy hơn rõ rệt; chữ phải đúng kiểu ngôn ngữ đó. */
export function preferOther(first: Pass, other: Pass, otherLanguage: SttLang): boolean {
  if (!other.text || !looksLike(other.text, otherLanguage)) return false;
  if ((other.logprob ?? -9) < MIN_OTHER_LOGPROB) return false;
  if (!first.text) return true;
  return (other.logprob ?? -9) > (first.logprob ?? -9) + OTHER_LANG_MARGIN;
}

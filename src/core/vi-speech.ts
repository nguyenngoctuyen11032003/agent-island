/**
 * Viết lại chữ thành cách ĐỌC tiếng Việt trước khi đưa vào Piper (giọng vi_VN, âm vị của espeak-ng "vi").
 * Thuần, không I/O. Mỗi luật dưới đây sửa một lỗi đọc đã thấy khi in âm vị bằng `piper --debug`:
 *   - emoji bị đọc thành tên ("😊" → "mặt cười mắt cười");
 *   - dấu chấm trong viết tắt đọc thành "chấm" ("TP.HCM" → "tê pê chấm hát xê em", "v.v." → "vê vê");
 *   - giờ/ngày đọc trơn số ("14:30" → "mười bốn ba mươi", "16/12/2026" không có "tháng", "năm"; "8h30" → "tám hát…");
 *   - số thập phân kiểu Anh "2.5" → "hai chấm năm" (tiếng Việt đọc "hai phẩy năm");
 *   - đơn vị đánh vần từng chữ ("km" → "ca em", "GB" → "đê bê"), "~" → "dấu ngã", "°C" → "sê";
 *   - số điện thoại đọc thành một số khổng lồ; "50.000đ" → "… đờ", "50k" → "… ca", "$20" → "dấu đô la…";
 *   - "Q.1" → "quy chấm một", "SĐT"/"PGS.TS" đánh vần; "-5 độ" → "trừ năm", "+3" → "dấu cộng ba", "10x" → "mười ích";
 *   - vài tên riêng tiếng Anh espeak đọc sai hẳn ("GitHub" → "zt hub", "Code" → "cô-đê", "Chrome", "iPhone"…).
 * Những từ tiếng Anh espeak đã đọc đúng (email, file, OK, Windows, Claude, Codex…) để nguyên.
 */

const L = "\\p{L}\\p{N}"; // ký tự thuộc một từ (có dấu tiếng Việt; \b của JS chỉ hiểu ASCII)
const word = (w: string) => new RegExp(`(?<![${L}])${w}(?![${L}])`, "gu");

/** Phiên âm tên riêng mà espeak "vi" đọc sai. Thứ tự: cụm dài trước. */
const NAMES: Array<[RegExp, string]> = [
  [word("ChatGPT"), "Chát Gi Pi Ti"],
  [word("GPT"), "Gi Pi Ti"],
  [word("GitHub"), "Gít hấp"],
  [word("Google"), "Gu gồ"],
  [word("Chrome"), "Cờ rôm"],
  [word("iPhone"), "Ai phôn"],
  [word("Zalo"), "Da lô"],
  [word("Code"), "Cốt"],
  [word("code"), "cốt"],
];

const UNITS: Record<string, string> = {
  TB: "tê ra bai", GB: "ghi ga bai", MB: "mê ga bai", KB: "ki lô bai",
  km: "ki lô mét", kg: "ki lô gam", cm: "xen ti mét", mm: "mi li mét",
};

/** Đọc từng chữ số theo nhóm 3 từ cuối (nhóm đầu lấy phần dư): 0901234567 → "0 9 0 1, 2 3 4, 5 6 7". */
function digitsGrouped(d: string): string {
  const groups: string[] = [];
  let end = d.length;
  while (end > 0) { const st = end - 3 >= 2 ? end - 3 : 0; groups.unshift(d.slice(st, end).split("").join(" ")); end = st; }
  return groups.join(", ");
}
const VERSION_BEFORE = /(phiên bản|bản|version|ver\.?|v)\s*$/iu;

const okDate = (d: string, m: string) => +d >= 1 && +d <= 31 && +m >= 1 && +m <= 12;
const clock = (h: string, m: string) => `${+h} giờ${+m ? ` ${+m}` : ""}`;

export function normalizeViSpeech(text: string): string {
  let s = text.normalize("NFC");
  // Emoji, tông da, biến thể, nối emoji.
  s = s.replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}\u{20E3}]/gu, "");

  // Viết tắt.
  s = s.replace(/(?<![\p{L}])TP\.?\s?HCM(?![\p{L}])/gu, "Thành phố Hồ Chí Minh")
    .replace(/(?<![\p{L}])(TP|Tp)\.(\s?(?=\p{Lu})|\s*$)/gu, "thành phố ")
    .replace(/(?<![\p{L}])v\.v(?![\p{L}])/gu, "vân vân")
    .replace(/(?<![\p{L}])[Vv][Dd](?=\s*[:.,])/gu, "ví dụ")
    .replace(/(?<![\p{L}])Q\.\s?(?=\d)/gu, "quận ")
    .replace(/(?<![\p{L}])SĐT(?![\p{L}])/gu, "số điện thoại")
    .replace(/(?<![\p{L}])ĐT(?![\p{L}])/gu, "điện thoại")
    .replace(/(?<![\p{L}])PGS\.\s?TS\.?/gu, "phó giáo sư tiến sĩ")
    .replace(/(?<![\p{L}])PGS\.\s?/gu, "phó giáo sư ")
    .replace(/(?<![\p{L}])GS\.\s?(?=\p{Lu})/gu, "giáo sư ")
    .replace(/(?<![\p{L}])ThS\.\s?(?=\p{Lu})/gu, "thạc sĩ ")
    .replace(/(?<![\p{L}])TS\.\s?(?=\p{Lu})/gu, "tiến sĩ ");

  // Số điện thoại (0… hoặc +84…, 9–11 chữ số, có thể cách bằng khoảng trắng/chấm/gạch): đọc từng chữ số.
  s = s.replace(/\+84[ .-]?(\d(?:[ .-]?\d){8,9})(?!\d)/g, (_, d: string) => `cộng 8 4, ${digitsGrouped(d.replace(/\D/g, ""))}`);
  s = s.replace(/(?<![\d.,])0\d(?:[ .-]?\d){7,9}(?!\d)/g, (m: string) => digitsGrouped(m.replace(/\D/g, "")));

  for (const [re, to] of NAMES) s = s.replace(re, to);

  // Đơn vị ngay sau số.
  s = s.replace(new RegExp(`(\\d)\\s?(${Object.keys(UNITS).join("|")})(?![${L}])`, "gu"), (_, d: string, u: string) => `${d} ${UNITS[u]}`);

  // Tiền.
  s = s.replace(/(\d)\s?(đ|₫|VNĐ|VND|vnđ|vnd)(?![\p{L}\d])/gu, "$1 đồng")
    .replace(/(\d)\s?k(?![\p{L}\d])/gu, "$1 nghìn")
    .replace(/(\d)\s?tr(?![\p{L}\d])/gu, "$1 triệu")
    .replace(/(\d)\s?USD(?![\p{L}])/gu, "$1 đô la")
    .replace(/\$\s?(\d[\d.,]*\d|\d)/g, (_, v: string) => `${v} đô la`);
  // Âm/dương, "x lần".
  s = s.replace(/(?<![\d\p{L}])-(?=\d[\d.,]*\s?(độ|°))/gu, "âm ")
    .replace(/(?<![\d\p{L}])\+(?=\d)/gu, "cộng ")
    .replace(/(\d)x(?![\p{L}\d])/gu, "$1 lần");

  // Ngày: 16/12/2026, 16-12-2026; "ngày 5/1".
  s = s.replace(/(?<![\d/.-])(\d{1,2})([/-])(\d{1,2})\2(\d{4})(?![\d/-]|\.\d)/g, (all, d: string, _sep, m: string, y: string) => (okDate(d, m) ? `${+d} tháng ${+m} năm ${y}` : all));
  s = s.replace(/([Nn]gày|[Hh]ôm)\s+(\d{1,2})\/(\d{1,2})(?![\d/])/g, (all, w: string, d: string, m: string) => (okDate(d, m) ? `${w} ${+d} tháng ${+m}` : all));

  // Giờ: 14:30, 8h30, 9h.
  s = s.replace(/(?<![\d:.])(\d{1,2})[:hH](\d{2})(?![\d:])/g, (all, h: string, m: string) => (+h <= 24 && +m < 60 ? clock(h, m) : all));
  s = s.replace(new RegExp(`(?<![${L}])(\\d{1,2})h(?![${L}])`, "gu"), (all, h: string) => (+h <= 24 ? `${+h} giờ` : all));

  // Số thập phân kiểu Anh (1–2 chữ số sau dấu chấm; nhóm 3 chữ số là hàng nghìn): 2.5 → 2,5.
  // Số phiên bản ("phiên bản 3.0", "v1.5") giữ dấu chấm: tiếng Việt đọc "ba chấm không".
  s = s.replace(/(?<![\d.,])(\d+)\.(\d{1,2})(?![\d.])/g, (all, a: string, b: string, at: number, whole: string) =>
    (VERSION_BEFORE.test(whole.slice(0, at)) ? all : `${a},${b}`));
  // Khoảng số: 3-4 ngày → 3 đến 4 ngày (không đụng số điện thoại 090-123-4567).
  s = s.replace(/(?<![\d\-–/.,])(\d{1,4})\s?[-–]\s?(\d{1,4})(?![\d\-–/.,])/g, "$1 đến $2");

  // Ký hiệu.
  s = s.replace(/\s*(->|=>|→|⇒)\s*/g, " sang ")
    .replace(/°/g, " độ ")
    .replace(/~\s?(?=\d)/g, "khoảng ")
    .replace(/~/g, " ")
    .replace(/\s*&\s*/g, " và ");

  return s.replace(/[ \t]{2,}/g, " ").trim();
}

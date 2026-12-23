/**
 * Nhận diện mã xác thực một lần (OTP) trong tin nhắn/thông báo (Prompt 14.4). Thuần: không import electron/node, không đồng hồ.
 *
 * Nguyên tắc: CHỈ coi một số 4–8 chữ số là mã khi có NGỮ CẢNH xác thực đi kèm ("OTP", "mã xác thực", "verification code",
 * "is your … code"…). Số không có ngữ cảnh (số điện thoại, mã đơn hàng, số tiền, ngày giờ, mã bưu điện, số hóa đơn) không bao giờ là mã.
 * `issuer` chỉ có khi suy ra được từ người gửi/tên ứng dụng truyền vào hoặc cụm "từ <Tên>" / "<Tên> verification code" trong chữ; không bịa.
 *
 * Hiệu năng: tuyến tính theo độ dài. Quét ứng viên bằng một regex không lồng lượng từ; mỗi ứng viên chỉ soi cửa sổ ≤ ~200 ký tự quanh nó,
 * và chỉ xét tối đa MAX_CANDIDATES ứng viên đầu tiên (tin nhắn OTP luôn ngắn).
 */
import { REDACT_MASK, type OtpHit } from "./m10-types";

/** Số ứng viên tối đa xét mỗi lần gọi: chặn chi phí trên chuỗi đối kháng hàng MB gồm toàn số. */
export const OTP_MAX_CANDIDATES = 400;
const BEFORE_WINDOW = 90;
const AFTER_WINDOW = 100;
/** Khoảng cách tối đa (ký tự) giữa từ khóa mạnh và mã. */
const KEYWORD_GAP = 60;

// ---- từ khóa -----------------------------------------------------------------------------------------------------
// Chữ tiếng Việt có/không dấu: "mã xác thực" và "ma xac thuc" đều khớp (cờ `iu` lo chữ hoa).
const VN_CLASS: Record<string, string> = {
  a: "aàáảãạăằắẳẵặâầấẩẫậ", e: "eèéẻẽẹêềếểễệ", i: "iìíỉĩị", o: "oòóỏõọôồốổỗộơờớởỡợ", u: "uùúủũụưừứửữự", y: "yỳýỷỹỵ", d: "dđ",
};
const vn = (phrase: string): string => phrase.split("").map((c) => (c === " " ? "\\s+" : VN_CLASS[c] ? `[${VN_CLASS[c]}]` : c)).join("");

const STRONG_SRC = [
  // tiếng Anh
  "otp", "one[- ]?time\\s+(?:pass(?:word|code)?|code|pin)", "verification\\s+(?:code|pin|number)", "verify(?:ing)?\\s+code",
  "security\\s+code(?!\\s+(?:review|audit|scan|change|fix))", "(?:log[- ]?in|log\\s+in|sign[- ]?in)\\s+code", "auth(?:entication|orization)?\\s+code(?!\\s+(?:flow|grant|review|path))", "confirmation\\s+code",
  "passcode", "(?:2fa|mfa|two[- ]factor|2[- ]step)\\s*(?:code|pin|token)?", "access\\s+code", "activation\\s+code", "transaction\\s+(?:code|password)",
  // tiếng Việt
  vn("ma otp"), vn("ma xac thuc"), vn("ma xac minh"), vn("ma xac nhan"), vn("ma dang nhap"), vn("ma bao mat"), vn("ma kich hoat"),
  vn("mat khau mot lan"), vn("ma giao dich otp"), vn("ma smart otp"), vn("xac thuc otp"), vn("ma pin"),
].join("|");
const STRONG = new RegExp(`(?<![\\p{L}\\p{N}])(?:${STRONG_SRC})(?![\\p{L}\\p{N}])`, "giu");

/**
 * "Mã giao dịch" trong tin ngân hàng/ví gần như luôn là số tham chiếu của giao dịch ĐÃ XONG ("Mã giao dịch: 12345678. Bạn đã chuyển…"), không phải OTP.
 * Chỉ coi là mã khi chính tin đó nói đây là mã dùng một lần: có hạn dùng hoặc dặn không đưa cho ai.
 */
const TXN_BEFORE = new RegExp(`(?<![\\p{L}\\p{N}])${vn("ma giao dich")}(?:\\s+${vn("cua")}\\s+(?:${vn("ban")}|${vn("quy khach")}))?\\s*(?:${vn("la")}|[:=])?\\s*$`, "iu");
const ONE_TIME_HINT = new RegExp(`${vn("khong")}\\s+(?:${vn("chia se")}|${vn("cung cap")}|${vn("tiet lo")})|${vn("hieu luc")}|${vn("het han")}`, "iu");

/** Cụm yếu đứng NGAY trước số (chỉ khoảng trắng/dấu giữa): "your code is 1234", "code: 1234", "mã của bạn là 1234", "mã: 1234". */
const WEAK_BEFORE = new RegExp(
  `(?:(?<![\\p{L}\\p{N}])your\\s+(?:[\\p{L}-]+\\s+){0,2}code\\s*(?:is|:|=)?|(?<![\\p{L}\\p{N}])the\\s+code\\s+is|(?<![\\p{L}\\p{N}])code\\s*(?:is|:|=)` +
  `|(?<![\\p{L}\\p{N}])${vn("ma")}\\s+(?:${vn("cua")}\\s+(?:${vn("ban")}|${vn("quy khach")})\\s+)?(?:${vn("la")}|[:=])` +
  `|(?<![\\p{L}\\p{N}])${vn("ma")}\\s*[:=]` +
  `|(?<![\\p{L}\\p{N}])verify\\s+(?:your\\s+|the\\s+)?(?:e-?mail|account|identity|log-?in|sign-?in|phone|device|number|request)\\s*[:=])\\s*[:=-]?\\s*$`, "iu");

/**
 * Sau số: "123456 is your … code", "123456 là mã OTP của bạn", "123456 is the code", và lời mời dùng ngay:
 * "Enter 123456 to verify your login", "Nhập mã 123456 để xác thực tài khoản". Chỉ nhận khi động từ ĐÍCH là xác thực/đăng nhập
 * (không nhận "to get 20% off", "để nhận quà").
 */
const AFTER = new RegExp(
  `^\\s*(?:\\(?otp\\)?|(?:(?:is|${vn("la")})\\s+(?:your|the|my|${vn("ma")}|${vn("cua")})\\b[^.\\n]{0,50}?(?:code|pin|otp|passcode|${vn("ma")}|${vn("mat khau")}))`
  + `|(?<inv>(?:to|${vn("de")})\\s+(?:verify|log\\s*in|login|sign\\s*in|confirm|authenticate|activate|complete\\s+(?:your\\s+)?(?:login|sign[- ]?in|verification)|${vn("xac thuc")}|${vn("xac minh")}|${vn("xac nhan")}|${vn("dang nhap")}|${vn("kich hoat")}|${vn("hoan tat")})|for\\s+(?:authentication|verification|log[- ]?in|sign[- ]?in)))`, "iu");
/** Động từ + "mã/code" ngay trước số: "Use code 123456", "Nhập mã 123456" (chỉ hợp lệ khi AFTER cũng khớp, xem hasContext). */
const IMPERATIVE_BEFORE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?:use|enter|type|input|submit)\\s+(?:the\\s+|your\\s+)?(?:code|otp|pin)|(?:${vn("nhap")}|${vn("dung")}|${vn("su dung")}|${vn("dien")})\\s+(?:${vn("ma")}(?:\\s+(?:otp|${vn("xac thuc")}|${vn("xac minh")}))?)?|(?:use|enter|type|input|submit))\\s*[:=]?\\s*$`, "iu");

// ---- loại trừ -----------------------------------------------------------------------------------------------------
/** Ngay trước số là các từ này: không phải mã (số tài khoản, đơn hàng, điện thoại, phòng, phiên bản…). */
const NOT_BEFORE_WORDS = [
  "stk", "so tk", "tk", "so tai khoan", "account number", "account no", "acct", "a/c", "don hang", "ma don", "ma van don", "van don", "order", "tracking", "hoa don", "invoice",
  "sdt", "so dien thoai", "dien thoai", "phone", "hotline", "tel", "so tien", "amount", "balance", "so du", "phong", "room", "tang", "floor", "pr", "pull request",
  "issue", "ticket", "line", "dong", "build", "version", "phien ban", "nam", "year", "zip", "postal", "ma buu dien", "buu dien", "cmnd", "cccd", "mst", "ma so thue",
  "sku", "ref", "reference", "ma tham chieu", "ma so", "so hop dong", "hop dong", "so hieu", "chuong", "tuyen", "so seri", "seri", "serial", "rfc", "id",
];
const NOT_BEFORE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${NOT_BEFORE_WORDS.map(vn).join("|")})\\s*[:#.]?\\s*$`, "iu");
/** "zip code is 100000", "promo code: 123456", "error code 404…": từ đứng ngay trước chữ "code" cho thấy KHÔNG phải mã xác thực. */
const NOT_CODE_WORDS = "zip|postal|post|area|country|dial(?:ing)?|promo(?:tion(?:al)?)?|discount|coupon|voucher|gift|referral|invite|error|status|exit|color|colour|product|source|tracking|order|booking|reservation|qr|bar|employee|staff|student|customer|member|class|course|room|item|model|part|stock|tax";
const NOT_CODE_KIND = new RegExp(`(?<![\\p{L}\\p{N}])(?:${NOT_CODE_WORDS})\\s*$`, "iu");
/** Cùng danh sách nhưng nằm TRONG cụm yếu ("your promo code is"). */
const NOT_CODE_INSIDE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${NOT_CODE_WORDS})\\s+code`, "iu");
/** Tiền tệ/đơn vị ngay sau số. */
const UNIT_AFTER = /^\s?(?:d|đ|vnd|vnđ|dong|đồng|usd|eur|k|tr|trieu|triệu|nghin|nghìn|ngan|ngàn|%|kg|km|m2|gb|mb|phút|phut|giây|giay|giờ|gio|ngày|ngay|minutes?|mins?|seconds?|secs?|hours?|days?|lần|lan|times?)(?![\p{L}\p{N}])/iu;
/** Tiền tệ ngay trước số. */
// Dấu trừ phải dính liền số ("-123456"); "OTP - 123456" (gạch ngang có khoảng trắng) là dấu phân cách, không phải số âm.
const MONEY_BEFORE = /(?:(?:\$|€|£|¥|usd|vnd|\+)\s?|(?:^|[\s(:])-)$/i;
/**
 * Ứng viên: 4–8 chữ số liền, hoặc "123 456" / "123-456" / "1234 5678". Không dính số khác: không phải một phần số điện thoại
 * "0912 345 678", số tiền "1.250.000", ngày "16/12/2026", giờ "14:30", mã "#1234", thẻ "1234 5678 9012 3456".
 */
const CANDIDATE = /(?<![\p{L}\p{N}_#/:.,+$€£@])(?<!\d[ -])(\d{3}[ -]\d{3}|\d{4}[ -]\d{4}|\d{4,8})(?![\p{L}\p{N}_]|[.,:/-]\d|[ ]\d)/gu;

// ---- nơi gửi ------------------------------------------------------------------------------------------------------
const GENERIC_SENDERS = new Set(["windows", "system", "he thong", "hệ thống", "trinh duyet", "trình duyệt", "browser", "notification", "thong bao", "thông báo", "agent", "internal", "unknown", "sms", "message", "messages", "tin nhan", "tin nhắn", "mail", "email"]);
const STOP_NAMES = new Set(["otp", "code", "ma", "mã", "you", "your", "the", "this", "a", "an", "ban", "bạn", "quy", "quý", "ban,", "please", "dear", "hi", "hello", "sms", "do", "not", "no", "khong", "không", "vui", "xin", "for", "to", "is", "la", "là"]);
const NAME = "\\p{Lu}[\\p{L}\\p{N}&.'-]{1,24}(?:\\s+\\p{Lu}[\\p{L}\\p{N}&.'-]{1,24}){0,2}";
const ISSUER_FROM = new RegExp(`(?<![\\p{L}\\p{N}])(?:${vn("tu")}|from|by)\\s+(${NAME})`, "u");
const ISSUER_OF = new RegExp(`(?<![\\p{L}\\p{N}])(?:${vn("cua")}|of|your)\\s+(${NAME})(?![\\p{L}\\p{N}])`, "u");
const ISSUER_BRAND_CODE = new RegExp(`(${NAME})\\s+(?:verification|security|login|log-in|sign-in|authentication|confirmation)\\s+code`, "u");
const ISSUER_LEAD = new RegExp(`^\\s*(?:\\[([^\\]\\n]{2,30})\\]|(\\p{Lu}[\\p{L}\\p{N}&.'-]{1,24}(?:\\s+\\p{Lu}[\\p{L}\\p{N}&.'-]{1,24}){0,2})\\s*[:\\-–|])`, "u");

function cleanName(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let s = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  // Bỏ từ đệm đứng đầu ("Your Slack" → "Slack").
  const words = s.split(" ");
  while (words.length > 0 && STOP_NAMES.has(words[0]!.toLowerCase())) words.shift();
  s = words.join(" ");
  if (s.length < 2 || s.length > 40) return undefined;
  if (/^[+\d\s().-]{5,}$/.test(s)) return undefined;           // số điện thoại/đầu số không phải tên
  if (/\d{4,}/.test(s)) return undefined;
  if (GENERIC_SENDERS.has(s.toLowerCase())) return undefined;
  return s;
}

/** Nơi gửi: người gửi/tên ứng dụng truyền vào > thẻ đầu tin "[Tên]"/"Tên:" > "từ <Tên>" > "<Tên> verification code" > "của <Tên>". Không đoán thêm. */
function issuerOf(text: string, sender: string | undefined): string | undefined {
  const fromSender = cleanName(sender);
  if (fromSender) return fromSender;
  const head = text.slice(0, 200);
  const lead = ISSUER_LEAD.exec(head);
  const leadName = cleanName(lead?.[1] ?? lead?.[2]);
  if (leadName && !/(?:otp|code|ma\b|mã)/i.test(leadName)) return leadName;
  const scope = text.slice(0, 600);
  for (const re of [ISSUER_FROM, ISSUER_BRAND_CODE, ISSUER_OF]) {
    const m = re.exec(scope);
    const n = cleanName(m?.[1]);
    if (n && !/(?:otp|code|ma\b|mã)/i.test(n)) return n;
  }
  return undefined;
}

/** Bỏ khỏi đoạn giữa "từ khóa OTP" và mã những số đã biết không phải mã (số tiền kèm đơn vị, số tài khoản) để chúng không chặn tin ngân hàng kiểu "Mã OTP giao dịch 5,000,000 VND tới STK 0123456789 là 482913". */
const KNOWN_NUMBERS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${["stk", "so tk", "tk", "so tai khoan", "tai khoan", "account(?: no| number)?", "acct", "a/c"].map((w) => (w.includes("(") ? w : vn(w))).join("|")})\\s*[:#.]?\\s*[\\d][\\d -]{3,24}`
  + "|(?:[$€£]\\s?)?\\d[\\d.,]*\\s?(?:vnd|vnđ|đồng|dong|usd|eur)(?![\\p{L}\\p{N}])|\\d[\\d.,]*\\s?[đd](?![\\p{L}\\p{N}])", "giu");
const stripKnownNumbers = (s: string): string => s.replace(KNOWN_NUMBERS, " ");

/** Trông như năm (1990–2099): "OTP hết hạn 2026" không phải mã; chỉ nhận khi đứng sát sau "là", "is", ":"… */
const YEAR = /^(?:199\d|20\d\d)$/;
const TIGHT = new RegExp(`(?:^|(?:is|${vn("la")}|[:=-]))\\s*$`, "iu");
const OWN_CODE = /^\s*(?:is|là|la|[:=-])?\s*\d{4}/iu;
/** Giữa số và từ khóa đứng sau chỉ được có dấu câu và từ nối. */
const LINK_ONLY = new RegExp(`^[^\\p{L}\\p{N}]*(?:(?:is|as|your|the|my|a|${vn("la")}|${vn("lam")}|${vn("cua")}|${vn("ban")})[^\\p{L}\\p{N}]+)*$`, "iu");

// ---- lõi ----------------------------------------------------------------------------------------------------------
function hasContext(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - BEFORE_WINDOW), start);
  if (NOT_BEFORE.test(before.slice(-32))) return false;
  if (MONEY_BEFORE.test(before)) return false;
  const after = text.slice(end, end + AFTER_WINDOW);
  if (UNIT_AFTER.test(after)) return false;
  // 1) từ khóa mạnh đứng trước, cách ≤ KEYWORD_GAP và giữa chúng không có số 4+ chữ số khác.
  STRONG.lastIndex = 0;
  let last = -1;
  for (let m = STRONG.exec(before); m; m = STRONG.exec(before)) last = m.index + m[0].length;
  if (last >= 0) {
    const between = stripKnownNumbers(before.slice(last)); // số tiền/số tài khoản không tính vào khoảng cách và không chặn
    if (between.length <= KEYWORD_GAP && !/\d{4}/.test(between) && (!YEAR.test(text.slice(start, end)) || TIGHT.test(between))) return true;
  }
  // 2) cụm yếu ngay trước ("your code is", "mã của bạn là", "code:").
  const weak = WEAK_BEFORE.exec(before);
  if (weak && !NOT_CODE_INSIDE.test(weak[0]) && !NOT_CODE_KIND.test(before.slice(Math.max(0, weak.index - 24), weak.index))) return true;
  // 3) cụm đứng sau ("123456 is your verification code", "123456 là mã OTP của bạn"). Lời mời dùng ("to verify", "để xác thực")
  //    chỉ tính khi ngay trước số có động từ nhập/dùng ("Enter 123456 to verify", "Nhập mã 123456 để xác thực").
  const m3 = AFTER.exec(after);
  if (m3) {
    if (!m3.groups?.inv || IMPERATIVE_BEFORE.test(before)) return true;
  }
  // 4) từ khóa mạnh đứng ngay sau số trong cùng câu ("123456 - mã OTP của bạn" đã có ở AFTER; "123456 OTP" ở đây).
  STRONG.lastIndex = 0;
  const s = STRONG.exec(after.slice(0, 40));
  if (s && s.index <= 24 && !/[.\n]/.test(after.slice(0, s.index))) {
    // Từ khóa ấy có mã RIÊNG ngay sau nó ("ID 82910345 passcode 482913") hoặc giữa hai bên là câu chuyện khác ("19001234 hỗ trợ mã OTP") → không phải mã này.
    if (OWN_CODE.test(after.slice(s.index + s[0].length))) return false;
    return LINK_ONLY.test(after.slice(0, s.index));
  }
  // 5) "mã giao dịch … là 482913" kèm lời dặn kiểu mã một lần.
  return TXN_BEFORE.test(before) && ONE_TIME_HINT.test(text.slice(0, 600));
}

const nfc = (s: string): string => (/[\u0300-\u036f]/.test(s) ? s.normalize("NFC") : s);

/** Mọi mã trong chữ (theo thứ tự xuất hiện). `sender`: tên người gửi/ứng dụng nếu biết. */
export function findOtps(text: string, sender?: string): OtpHit[] {
  if (typeof text !== "string" || text.length < 4) return [];
  // Chữ tiếng Việt dạng tổ hợp (NFD: "a" + dấu rời, hay gặp khi chép từ macOS/web) phải về dạng dựng sẵn (NFC) thì "mã xác thực" mới khớp.
  // start/end của kết quả tính trên chuỗi đã chuẩn hóa NFC (giống chuỗi gốc khi nó vốn đã là NFC, trường hợp thường gặp).
  text = nfc(text);
  const hits: OtpHit[] = [];
  let n = 0;
  let issuer: string | undefined;
  let issuerDone = false;
  for (const m of text.matchAll(CANDIDATE)) {
    if (++n > OTP_MAX_CANDIDATES) break;
    const start = m.index;
    const end = start + m[0].length;
    if (!hasContext(text, start, end)) continue;
    if (!issuerDone) { issuer = issuerOf(text, sender); issuerDone = true; }
    hits.push({ code: m[0].replace(/\D/g, ""), ...(issuer ? { issuer } : {}), start, end });
  }
  return hits;
}

/** Mã đầu tiên có ngữ cảnh xác thực, hoặc null. Không có ngữ cảnh → null (không đoán). */
export function detectOtp(text: string, sender?: string): OtpHit | null {
  return findOtps(text, sender)[0] ?? null;
}

/** Thay mọi mã (kể cả dạng "123 456") bằng mặt nạ, giữ nguyên phần còn lại của câu. */
export function maskOtps(text: string, mask: string = REDACT_MASK): string {
  text = nfc(text);
  const hits = findOtps(text);
  if (!hits.length) return text;
  let out = "";
  let at = 0;
  for (const h of hits) { out += text.slice(at, h.start) + mask; at = h.end; }
  return out + text.slice(at);
}

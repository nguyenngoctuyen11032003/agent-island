/** Che thông tin nhạy cảm và rút gọn chuỗi trước khi hiển thị hoặc lưu. */
import { REDACT_MASK, type RedactKind } from "./m10-types";
import { maskOtps, findOtps } from "./otp-detect";
import { isCardNumber, isIban } from "./redact-validators";


/**
 * Quy tắc hiệu năng (đã có test 1 MB): mọi lượng từ lặp đều bị chặn trên (`{1,80}`) hoặc neo bằng lookbehind
 * (chỉ thử khớp ở đầu một "từ"), để thời gian tuyến tính theo độ dài đầu vào. Tránh `[A-Za-z0-9_]*(?:KEY)[A-Za-z0-9_]*`
 * kiểu cũ: với "KEYKEYKEY…" nó chạy bậc hai (1 MB ≈ 4 phút).
 */

// ---- tên khóa nhạy cảm ------------------------------------------------------------------------------------------
// Tách tên thành các từ (snake_case, kebab-case, camelCase, PascalCase) rồi xét từng từ, thay vì tìm chuỗi con:
// "API_KEY", "apiKey", "x-api-key", "AccountKey" bị che; "monkey", "tokenizer", "keyboard" thì không.
const SECRET_WORDS = new Set(["key", "keys", "token", "tokens", "secret", "secrets", "password", "passwords", "passwd", "pwd", "pass", "passphrase", "credential", "credentials", "authorization", "apikey", "privatekey", "secretkey", "accesskey", "signingkey", "authtoken", "accesstoken", "refreshtoken", "idtoken", "clientsecret", "sessiontoken", "bearer"]);
const SECRET_SUFFIX = /(?:secret|secrets|password|passwd|token|tokens|apikey|secretkey|accesskey|privatekey|passphrase)$/;

const nameCache = new Map<string, boolean>();

function isSecretName(name: string): boolean {
  const hit = nameCache.get(name);
  if (hit !== undefined) return hit;
  const r = classifyName(name);
  if (nameCache.size >= 2000) nameCache.clear();
  nameCache.set(name, r);
  return r;
}

function classifyName(name: string): boolean {
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2");
  for (const w of spaced.toLowerCase().split(/[_.-]+/)) {
    if (SECRET_WORDS.has(w) || (w.length > 6 && SECRET_SUFFIX.test(w))) return true;
  }
  return false;
}

// "tên = giá trị" / "tên: giá trị" / "tên": "giá trị". Chỉ khớp phần đầu (tên + dấu); giá trị lấy ở redactAssignments.
// Không nuốt giá trị của tên vô hại: `https://x?token=abc` có tên "https" mà "giá trị" chứa token thật.
const ASSIGN_HEAD = /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]{1,80})(["']?)\s*[=:＝：]\s*/g;
/** Giá trị: chuỗi trong nháy, hoặc tới khoảng trắng / ; , } & . Quote không đóng vẫn bị che tới hết từ. */
const ASSIGN_VALUE = /"[^"]*"|'[^']*'|[^\s;,}&]+/y;

const PASSWORD_WORDS = /(?:pass|pwd|passwd|password|passphrase)/;
function redactAssignments(text: string, hit: (k: RedactKind) => void): string {
  let out = "";
  let last = 0;
  ASSIGN_HEAD.lastIndex = 0;
  for (let m = ASSIGN_HEAD.exec(text); m; m = ASSIGN_HEAD.exec(text)) {
    const end = m.index + m[0].length;
    if (!isSecretName(m[1]!)) continue; // tiếp tục ngay sau dấu '=' để còn thấy tên khóa nằm trong "giá trị"
    ASSIGN_VALUE.lastIndex = end;
    const v = ASSIGN_VALUE.exec(text);
    if (!v) continue;
    out += text.slice(last, m.index) + `${m[1]}${m[2]}=***`;
    hit(PASSWORD_WORDS.test(m[1]!.toLowerCase()) ? "password" : /token|bearer|authorization|credential/i.test(m[1]!) ? "token" : "api-key");
    last = end + v[0].length;
    ASSIGN_HEAD.lastIndex = last;
  }
  return out + text.slice(last);
}

/** Một bước che: [mẫu, thay thế, loại] hoặc [hàm tự xử lý cả chuỗi, loại mặc định]. Hàm gọi `hit(loại)` mỗi lần che. */
type Rep = string | ((...m: string[]) => string);
type Hit = (k: RedactKind) => void;
type Step = [RegExp, Rep, RedactKind] | [(text: string, hit: Hit) => string, RedactKind];

/** Mặt nạ cho các mẫu MỚI (M10). Các mẫu cũ giữ "***" để không đổi định dạng đã có (nhiều test và UI dựa vào đó). */
const M = REDACT_MASK;

// Khóa "AKIA… + secret": secret AWS là 40 ký tự base64 không có tiền tố; chỉ che khi nằm gần một access key id (cùng dòng ≤ 120 ký tự).
const AWS_PAIR = /(\b(?:AKIA|ASIA)[0-9A-Z]{16}\b[^\n]{0,120}?)(?<![A-Za-z0-9/+=])[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+=])/g;

/** Giá trị sau "là/is" trông như bí mật: có chữ số, ký hiệu, hoặc lẫn chữ hoa và chữ thường ("gì", "required" thì không). */
function looksSecretValue(v: string): boolean {
  const s = v.replace(/^["']|["']$/g, "").replace(/[?!.,;:)\]]+$/u, "");
  return /\d/.test(s) || /[^\p{L}\p{N}\s]/u.test(s) || (/\p{Ll}/u.test(s) && /\p{Lu}/u.test(s));
}

const PATTERNS: Step[] = [
  // Khối khóa riêng PEM/PGP: che cả khối (kể cả khi bị cắt dở, chưa có dòng END).
  [/-----BEGIN [A-Z ]*PRIVATE KEY[A-Z ]*-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY[A-Z ]*-----|$)/g, "-----PRIVATE KEY***-----", "private-key"],
  // PuTTY .ppk
  [/PuTTY-User-Key-File-\d:[\s\S]*?(?:Private-MAC:[^\n]*|$)/g, `PuTTY-User-Key-File ${M}`, "private-key"],

  // Header: che cả giá trị, kể cả sơ đồ "Authorization: token xxx" và cả dòng Cookie.
  [/\b((?:proxy-)?authorization\s*[:=]\s*)(?:(?:bearer|basic|token|digest|negotiate)\s+)?[^\s"',;]+/gi, "$1***", "token"],
  [/\b((?:set-)?cookie\s*:)[^\r\n]*/gi, "$1 ***", "token"],
  [/(\s(?:-b|--cookie)\s+)("[^"]*=[^"]*"|'[^']*=[^']*'|\S+=\S*)/g, "$1***", "token"],

  // AWS secret cạnh access key (PHẢI chạy trước mẫu AKIA bên dưới, vì mẫu đó thay mất key id).
  [AWS_PAIR, (_m: string, pre: string) => `${pre}${M}`, "api-key"],

  // Khóa theo định dạng của nhà cung cấp.
  [/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-***", "api-key"],
  [/\b(?:[sr]k_(?:live|test)|whsec)_[A-Za-z0-9]{10,}/g, "sk_***", "api-key"],
  [/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{12,}/g, "gh_***", "api-key"],
  [/\bglpat-[A-Za-z0-9_-]{16,}/g, "glpat-***", "api-key"],
  [/\bxox[abprs]-[A-Za-z0-9-]{8,}/g, "xox-***", "api-key"],
  [/\bxapp-\d-[A-Za-z0-9-]{10,}/g, "xapp-***", "api-key"],
  [/(hooks\.slack\.com\/services\/[A-Z0-9]+\/[A-Z0-9]+\/)[A-Za-z0-9]{8,}/g, "$1***", "api-key"],
  [/(discord(?:app)?\.com\/api\/webhooks\/\d+\/)[A-Za-z0-9_-]{20,}/g, "$1***", "api-key"],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{12,}/g, "AKIA***", "api-key"],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, "AIza***", "api-key"],
  [/\bya29\.[A-Za-z0-9_-]{20,}/g, "ya29.***", "api-key"],
  [/\bGOCSPX-[A-Za-z0-9_-]{20,}/g, "GOCSPX-***", "api-key"],
  [/\bnpm_[A-Za-z0-9]{30,}/g, "npm_***", "api-key"],
  [/\bpypi-[A-Za-z0-9_-]{20,}/g, "pypi-***", "api-key"],
  [/\bhf_[A-Za-z0-9]{30,}/g, "hf_***", "api-key"],
  [/\bdckr_pat_[A-Za-z0-9_-]{16,}/g, "dckr_pat_***", "api-key"],
  [/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, "SG.***", "api-key"],
  [/\bSK[0-9a-f]{32}\b/g, "SK***", "api-key"],
  [/\bkey-[0-9a-f]{32}\b/g, "key-***", "api-key"],
  // M10: thêm nhà cung cấp (mỗi mẫu có test dương/âm trong tests/redact/providers.test.ts).
  [/\brzp_(?:live|test)_[A-Za-z0-9]{14,}\b/g, M, "api-key"],                              // Razorpay
  [/\b(?:shp(?:at|ca|pa|ss))_[a-f0-9]{32}\b/g, M, "api-key"],                          // Shopify
  [/\bdo[por]_v1_[a-f0-9]{64}\b/g, M, "api-key"],                                      // DigitalOcean
  [/\b[0-9a-f]{32}-us\d{1,2}\b/g, M, "api-key"],                                       // Mailchimp
  [/\blin_(?:api|oauth)_[A-Za-z0-9]{32,}/g, M, "api-key"],                             // Linear
  [/\bATATT3[A-Za-z0-9_=-]{40,}/g, M, "api-key"],                                      // Atlassian API token
  [/\bglsa_[A-Za-z0-9]{24,}_[0-9a-f]{8}\b/g, M, "api-key"],                            // Grafana service account
  [/\bsq0(?:atp|csp)-[A-Za-z0-9_-]{22,}/g, M, "api-key"],                              // Square
  [/\bEAA[A-Za-z0-9]{50,}/g, M, "api-key"],                                            // Facebook/Meta
  [/\bpscale_(?:tkn|pw|oauth)_[A-Za-z0-9_.-]{30,}/g, M, "api-key"],                    // PlanetScale
  [/\bsbp_[a-f0-9]{40}\b/g, M, "api-key"],                                             // Supabase
  [/\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, M, "api-key"],                                 // Telegram bot
  [/\b[A-Za-z0-9_.-]{3}\dQ~[A-Za-z0-9_.~-]{31,34}/g, M, "api-key"],                    // Azure AD client secret (…8Q~…)
  [/(\bAccountKey=)[A-Za-z0-9+/]{20,}={0,2}/g, "$1***", "api-key"],                    // Azure Storage
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 ***", "token"],
  // "Basic <chuỗi>" là chữ thường gặp trong văn xuôi: chỉ che khi giống base64 (có chữ số, '=' hoặc '.').
  [/\b(Basic)\s+(?=[A-Za-z0-9._~+/=-]*[0-9=.])[A-Za-z0-9._~+/=-]{8,}/gi, "$1 ***", "token"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, "jwt.***", "jwt"],

  // Chữ ký trong query (SAS của Azure, S3 presigned…).
  [/([?&#](?:sig|signature|x-amz-signature|x-amz-credential|x-goog-signature)=)[^&\s#"']+/gi, "$1***", "token"],

  // Dòng lệnh: mật khẩu đi kèm cờ hoặc lệnh cụ thể.
  [/(?<![\w-])(--?(?:[a-z]{1,15}-){0,3}(?:password|passwd|token|secret|api-?key|apikey|auth)(?:=|\s+))("[^"]*"|'[^']*'|\S+)/gi, "$1***", "password"],
  [/(\s(?:-u|--user|--proxy-user)\s+)("[^"]*:[^"]*"|'[^']*:[^']*'|[^\s:]+:(?!\d+(?:\s|$))\S+)/g, "$1***", "password"],
  [/(\bsshpass\s+-p\s*)("[^"]*"|'[^']*'|\S+)/g, "$1***", "password"],
  [/\b(mysql|mysqldump|mysqladmin|mariadb)\b([^\n]{0,200}?\s)-p(?=\S)\S+/g, "$1$2-p***", "password"],
  [/\b(docker\s+login|podman\s+login|twine\s+upload|helm\s+registry\s+login)\b([^\n]{0,200}?\s-p\s+)\S+/g, "$1$2***", "password"],
  [/\b(redis-cli)\b([^\n]{0,200}?\s-a\s+)\S+/g, "$1$2***", "password"],
  [/(\bconfigure\s+set\s+[A-Za-z0-9_.-]{1,60}\s+)(?=\S)(\S+)/g, (_m: string, pre: string, val: string) => (isSecretName(pre.trim().split(/\s+/).pop() ?? "") ? `${pre}***` : `${pre}${val}`), "api-key"],
  [/(\bConvertTo-SecureString\s+)("[^"]*"|'[^']*'|\S+)/gi, "$1***", "password"],
  [/(\bsetx\s+)([A-Za-z0-9_]{1,80})(\s+)("[^"]*"|'[^']*'|\S+)/gi, (m: string, a: string, name: string, sp: string) => (isSecretName(name) ? `${a}${name}${sp}***` : m), "api-key"],

  // KEY=value, "apiKey":"value", password: value, Pwd=…: xử lý ở redactAssignments, chạy ngay sau mẫu đánh dấu này (tên được xét theo từ).
  [redactAssignments, "password"],

  // Chuỗi kết nối: mật khẩu có thể chứa "/" nên lấy tới "@" cuối của phần authority; cho phép user rỗng (redis://:pass@).
  [/(\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver):\/\/[^/\s:@]*:)[^\s@]+@/gi, "$1***@", "db-url"],
  [/(\/\/[^/\s:@]*:)[^@\s/]+@/g, "$1***@", "db-url"],

  // Tiếng Việt / câu thường: "mật khẩu: xxx", "mật khẩu là xxx", "mật khẩu mới là xxx", "khóa bí mật = xxx".
  // Dạng có dấu "=" / ":" là gán giá trị rõ ràng: luôn che.
  [/(?<![\p{L}\p{N}_])((?:mật khẩu|mat khau|mật mã|khóa bí mật|khoá bí mật|khóa api|mã bí mật|mã thông báo|mã truy cập|mã xác thực|api key|passphrase|password|passwd)(?:\s+(?:mới|moi|cũ|cu|wifi|wi-fi|tạm thời|tam thoi|đăng nhập|dang nhap|hiện tại|của\s+(?:tôi|bạn|mình|em|anh|chị)))?\s*[=:＝：]\s*)("[^"]*"|'[^']*'|[^\s;,}]+)/giu, "$1***", "password"],
  // Dạng văn xuôi "… là/is …" cũng dùng trong câu hỏi ("mật khẩu là gì", "The password is required"): chỉ che khi giá trị trông như bí mật
  // (có chữ số, ký hiệu, hoặc lẫn chữ hoa/thường — cùng tiêu chí looksSecret của prompt-guard.ts).
  [/(?<![\p{L}\p{N}_])((?:mật khẩu|mat khau|mật mã|khóa bí mật|khoá bí mật|khóa api|mã bí mật|mã thông báo|mã truy cập|mã xác thực|api key|passphrase|password|passwd)(?:\s+(?:mới|moi|cũ|cu|wifi|wi-fi|tạm thời|tam thoi|đăng nhập|dang nhap|hiện tại|của\s+(?:tôi|bạn|mình|em|anh|chị)))?\s*(?:là(?![\p{L}])|la(?![\p{L}])|is(?![\p{L}]))\s*)("[^"]*"|'[^']*'|[^\s;,}]+)/giu,
    (m: string, pre: string, val: string) => (looksSecretValue(val) ? `${pre}***` : m), "password"],
  // Viết tắt "mk: xxx" và mã PIN "PIN: 1234" / "mã PIN là 1234" (PIN chỉ che khi giá trị là 4–8 chữ số).
  [/(?<![\p{L}\p{N}_])(mk\s*(?:[=:＝：]|là(?![\p{L}]))\s*)("[^"]*"|'[^']*'|[^\s;,}]{3,40})/giu, (_m: string, pre: string) => `${pre}${M}`, "password"],
  [/(?<![\p{L}\p{N}_])((?:mã\s+pin|ma\s+pin|pin(?:\s+code)?)\s*(?:[=:＝：]|là(?![\p{L}])|is(?![\p{L}]))\s*)\d{4,8}(?![\p{N}])/giu, (_m: string, pre: string) => `${pre}${M}`, "password"],

  // ── M10: dữ liệu tài chính ───────────────────────────────────────────────────────────────────────────────────
  [maskCards, "card"],
  [maskIbans, "bank-account"],
  [maskBankAccounts, "bank-account"],
  // OTP 4–8 chữ số có ngữ cảnh xác thực (otp-detect.ts); số không có ngữ cảnh KHÔNG bị che.
  [maskOtpHits, "otp"],

  // Chuỗi base64 dài trần (khóa/chứng chỉ/ảnh nhúng): không có ngữ cảnh nhưng gần như chắc chắn là dữ liệu mật hoặc vô nghĩa với người đọc.
  // Phải có đủ chữ hoa, chữ thường và chữ số (base64 thật gần như luôn có): chuỗi lặp một ký tự dùng làm "chữ độn" không bị che.
  [/(?<![A-Za-z0-9+/=_-])(?=[A-Za-z0-9+/]*[0-9])(?=[A-Za-z0-9+/]*[A-Z])(?=[A-Za-z0-9+/]*[a-z])[A-Za-z0-9+/]{80,}={0,2}/g, "b64***", "token"],
];

// ---- số thẻ / IBAN / số tài khoản / OTP ------------------------------------------------------------------------------
// Ứng viên số thẻ: 14–19 chữ số liền, nhóm 4-4-4-4(-3), hoặc kiểu Amex/Diners 4-6-4/5; chỉ che khi qua Luhn + tiền tố mạng thẻ.
// Mọi lượng từ đều có chặn trên nhỏ và không lồng nhau; lookbehind chỉ cho thử ở đầu một dãy số.
const CARD_CAND = /(?<![\p{N}])(?<![\p{N}][ .-])(?:\d{14,19}|\d{4}(?:[ .-]\d{4}){2,3}(?:[ .-]\d{1,3})?|\d{4}[ .-]\d{6}[ .-]\d{4,5})(?![\p{N}])/gu;

function maskCards(text: string, hit: Hit): string {
  if (!/\d{4}/.test(text)) return text;
  return text.replace(CARD_CAND, (m) => {
    if (isCardNumber(m.replace(/\D/g, ""))) { hit("card"); return M; }
    // Nhóm cuối ngắn (vd hạn dùng "12" của "… 1111 12/26") có thể bị dính vào: thử lại không có nhóm đó, giữ nguyên phần dư.
    const cut = m.search(/[ .-]\d{1,3}$/);
    if (cut > 0 && isCardNumber(m.slice(0, cut).replace(/\D/g, ""))) { hit("card"); return M + m.slice(cut); }
    return m;
  });
}

// IBAN: 2 chữ hoa + 2 số kiểm + 2–7 nhóm 4 ký tự (+ nhóm cuối ≤ 3); kiểm độ dài theo nước và mod-97. Chữ thường không được nhận (giảm dương tính giả).
const IBAN_CAND = /(?<![\p{L}\p{N}])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?(?![\p{L}\p{N}])/gu;
function maskIbans(text: string, hit: Hit): string {
  return text.replace(IBAN_CAND, (m) => {
    if (isIban(m.replace(/ /g, ""))) { hit("bank-account"); return M; }
    const toks = m.split(" ");
    for (let n = toks.length - 1; n >= 3; n--) {
      if (isIban(toks.slice(0, n).join(""))) { hit("bank-account"); return M + (n < toks.length ? ` ${toks.slice(n).join(" ")}` : ""); }
    }
    return m;
  });
}

// Số tài khoản ngân hàng (VN: 8–16 chữ số) CHỈ khi có ngữ cảnh "STK / số tài khoản / account…" ngay trước.
const ACCT_CTX = new RegExp(
  "((?<![\\p{L}\\p{N}_])(?:stk|s\\.t\\.k|số\\s+tài\\s+khoản|so\\s+tai\\s+khoan|số\\s+tk|so\\s+tk|tài\\s+khoản|tai\\s+khoan|tk|account(?:\\s+(?:number|no\\.?|num\\.?|#))?|acct(?:\\s+no\\.?)?|a\\/c|acc\\s*no\\.?)" +
  "(?:\\s+(?:ngân\\s+hàng|ngan\\s+hang|bank|nhận|nhan|chuyển|chuyen|thụ\\s+hưởng|thu\\s+huong))?\\s*(?:[:#=]|là(?![\\p{L}])|la(?![\\p{L}])|is(?![\\p{L}])|số(?![\\p{L}])|no\\.?)?\\s*)" +
  "(\\d(?:[ .-]?\\d){7,15})(?![\\p{N}])", "giu");
function maskBankAccounts(text: string, hit: Hit): string {
  if (!/\d{8}|\d[ .-]\d/.test(text)) return text;
  return text.replace(ACCT_CTX, (m, pre: string, num: string) => {
    const digits = num.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 16) return m;
    hit("bank-account");
    return `${pre}${M}`;
  });
}

function maskOtpHits(text: string, hit: Hit): string {
  if (text.length < 4) return text;
  const hits = findOtps(text);
  if (!hits.length) return text;
  for (const _h of hits) hit("otp");
  return maskOtps(text);
}

// ---- PII tùy chọn (mặc định TẮT: văn bản thường vẫn giữ email/số điện thoại, xem tests/hardening/redact-corpus "email", "số điện thoại") ----
const PII_STEPS: Step[] = [
  [/(?<![\p{L}\p{N}._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,6}(?![\p{L}\p{N}-])/gu, M, "email"],
  // Điện thoại Việt Nam: 0xxxxxxxxx / +84 xxxxxxxxx (có thể có dấu cách, chấm, gạch).
  [/(?<![\p{N}+.])(?:\+?84|0)[ .-]?[35789]\d(?:[ .-]?\d){7}(?![\p{N}])/gu, M, "phone"],
  // Quốc tế: +CC rồi 6–12 chữ số chia nhóm.
  [/(?<![\p{N}+])\+\d{1,3}[ .-]?\(?\d{1,4}\)?(?:[ .-]?\d{2,4}){2,4}(?![\p{N}])/gu, M, "phone"],
];

export interface RedactOptions {
  /** Che cả email và số điện thoại (mặc định false để không đổi hành vi cũ). */
  pii?: boolean;
  /** Bỏ qua các loại này (ví dụ prompt-guard tắt riêng "otp" theo `disable`). Mặc định: không bỏ loại nào. */
  skip?: readonly RedactKind[];
}
export interface RedactReport { text: string; hits: Array<{ kind: RedactKind; count: number }> }

function run(text: string, steps: Step[], counts: Map<RedactKind, number>, skip?: ReadonlySet<RedactKind>): string {
  let out = text;
  for (const step of steps) {
    if (skip && skip.has(step[step.length - 1] as RedactKind)) continue;
    if (typeof step[0] === "function") {
      const [fn] = step as [(t: string, h: Hit) => string, RedactKind];
      out = fn(out, (k) => counts.set(k, (counts.get(k) ?? 0) + 1));
      continue;
    }
    const [re, rep, kind] = step as [RegExp, Rep, RedactKind];
    out = out.replace(re, (...a: unknown[]) => {
      const m = a as string[];
      const r = typeof rep === "function" ? rep(...m) : rep.replace(/\$(\d)/g, (_x, d: string) => m[Number(d)] ?? "");
      // Chỉ đếm khi thật sự đổi chữ (che lại một giá trị đã là "***" không tính là một lần phát hiện).
      if (r !== m[0]) counts.set(kind, (counts.get(kind) ?? 0) + 1);
      return r;
    });
  }
  return out;
}

/** Che bí mật; trả thêm số lần che theo loại (không bao giờ chứa giá trị). Dùng cho đo đạc (NOTES/redact-eval.md) và để biết "đã che gì". */
export function redactWithReport(text: string, opts: RedactOptions = {}): RedactReport {
  const counts = new Map<RedactKind, number>();
  const skip = opts.skip?.length ? new Set(opts.skip) : undefined;
  let out = run(text, PATTERNS, counts, skip);
  if (opts.pii) out = run(out, PII_STEPS, counts, skip);
  return { text: out, hits: [...counts].map(([kind, count]) => ({ kind, count })) };
}

export function redact(text: string, opts: RedactOptions = {}): string {
  return redactWithReport(text, opts).text;
}

/** Gộp khoảng trắng, che, rồi cắt còn `max` ký tự. */
export function shorten(text: string | undefined, max = 80): string {
  if (!text) return "";
  const flat = redact(text.replace(/\s+/g, " ").trim());
  return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
}

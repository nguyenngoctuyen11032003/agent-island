/** Che thông tin nhạy cảm và rút gọn chuỗi trước khi hiển thị hoặc lưu. */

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

function redactAssignments(text: string): string {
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
    last = end + v[0].length;
    ASSIGN_HEAD.lastIndex = last;
  }
  return out + text.slice(last);
}

/** Một bước che: cặp [mẫu, thay thế] hoặc hàm tự xử lý cả chuỗi. */
type Step = [RegExp, string | ((...m: string[]) => string)] | ((text: string) => string);

const PATTERNS: Step[] = [
  // Khối khóa riêng PEM/PGP: che cả khối (kể cả khi bị cắt dở, chưa có dòng END).
  [/-----BEGIN [A-Z ]*PRIVATE KEY[A-Z ]*-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY[A-Z ]*-----|$)/g, "-----PRIVATE KEY***-----"],

  // Header: che cả giá trị, kể cả sơ đồ "Authorization: token xxx" và cả dòng Cookie.
  [/\b((?:proxy-)?authorization\s*[:=]\s*)(?:(?:bearer|basic|token|digest|negotiate)\s+)?[^\s"',;]+/gi, "$1***"],
  [/\b((?:set-)?cookie\s*:)[^\r\n]*/gi, "$1 ***"],
  [/(\s(?:-b|--cookie)\s+)("[^"]*=[^"]*"|'[^']*=[^']*'|\S+=\S*)/g, "$1***"],

  // Khóa theo định dạng của nhà cung cấp.
  [/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-***"],
  [/\b(?:[sr]k_(?:live|test)|whsec)_[A-Za-z0-9]{10,}/g, "sk_***"],
  [/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{12,}/g, "gh_***"],
  [/\bglpat-[A-Za-z0-9_-]{16,}/g, "glpat-***"],
  [/\bxox[abprs]-[A-Za-z0-9-]{8,}/g, "xox-***"],
  [/\bxapp-\d-[A-Za-z0-9-]{10,}/g, "xapp-***"],
  [/(hooks\.slack\.com\/services\/[A-Z0-9]+\/[A-Z0-9]+\/)[A-Za-z0-9]{8,}/g, "$1***"],
  [/(discord(?:app)?\.com\/api\/webhooks\/\d+\/)[A-Za-z0-9_-]{20,}/g, "$1***"],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{12,}/g, "AKIA***"],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, "AIza***"],
  [/\bya29\.[A-Za-z0-9_-]{20,}/g, "ya29.***"],
  [/\bGOCSPX-[A-Za-z0-9_-]{20,}/g, "GOCSPX-***"],
  [/\bnpm_[A-Za-z0-9]{30,}/g, "npm_***"],
  [/\bpypi-[A-Za-z0-9_-]{20,}/g, "pypi-***"],
  [/\bhf_[A-Za-z0-9]{30,}/g, "hf_***"],
  [/\bdckr_pat_[A-Za-z0-9_-]{16,}/g, "dckr_pat_***"],
  [/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, "SG.***"],
  [/\bSK[0-9a-f]{32}\b/g, "SK***"],
  [/\bkey-[0-9a-f]{32}\b/g, "key-***"],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 ***"],
  // "Basic <chuỗi>" là chữ thường gặp trong văn xuôi: chỉ che khi giống base64 (có chữ số, '=' hoặc '.').
  [/\b(Basic)\s+(?=[A-Za-z0-9._~+/=-]*[0-9=.])[A-Za-z0-9._~+/=-]{8,}/gi, "$1 ***"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, "jwt.***"],

  // Chữ ký trong query (SAS của Azure, S3 presigned…).
  [/([?&#](?:sig|signature|x-amz-signature|x-amz-credential|x-goog-signature)=)[^&\s#"']+/gi, "$1***"],

  // Dòng lệnh: mật khẩu đi kèm cờ hoặc lệnh cụ thể.
  [/(?<![\w-])(--?(?:[a-z]{1,15}-){0,3}(?:password|passwd|token|secret|api-?key|apikey|auth)(?:=|\s+))("[^"]*"|'[^']*'|\S+)/gi, "$1***"],
  [/(\s(?:-u|--user|--proxy-user)\s+)("[^"]*:[^"]*"|'[^']*:[^']*'|[^\s:]+:(?!\d+(?:\s|$))\S+)/g, "$1***"],
  [/(\bsshpass\s+-p\s*)("[^"]*"|'[^']*'|\S+)/g, "$1***"],
  [/\b(mysql|mysqldump|mysqladmin|mariadb)\b([^\n]{0,200}?\s)-p(?=\S)\S+/g, "$1$2-p***"],
  [/\b(docker\s+login|podman\s+login|twine\s+upload|helm\s+registry\s+login)\b([^\n]{0,200}?\s-p\s+)\S+/g, "$1$2***"],
  [/\b(redis-cli)\b([^\n]{0,200}?\s-a\s+)\S+/g, "$1$2***"],
  [/(\bconfigure\s+set\s+[A-Za-z0-9_.-]{1,60}\s+)(?=\S)(\S+)/g, (_m, pre: string, val: string) => (isSecretName(pre.trim().split(/\s+/).pop() ?? "") ? `${pre}***` : `${pre}${val}`)],
  [/(\bConvertTo-SecureString\s+)("[^"]*"|'[^']*'|\S+)/gi, "$1***"],
  [/(\bsetx\s+)([A-Za-z0-9_]{1,80})(\s+)("[^"]*"|'[^']*'|\S+)/gi, (m, a: string, name: string, sp: string) => (isSecretName(name) ? `${a}${name}${sp}***` : m)],

  // KEY=value, "apiKey":"value", password: value, Pwd=…: xử lý ở redactAssignments, chạy ngay sau mẫu đánh dấu này (tên được xét theo từ).
  redactAssignments,

  // Chuỗi kết nối: mật khẩu có thể chứa "/" nên lấy tới "@" cuối của phần authority; cho phép user rỗng (redis://:pass@).
  [/(\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver):\/\/[^/\s:@]*:)[^\s@]+@/gi, "$1***@"],
  [/(\/\/[^/\s:@]*:)[^@\s/]+@/g, "$1***@"],

  // Tiếng Việt / câu thường: "mật khẩu: xxx", "mật khẩu là xxx", "khóa bí mật = xxx".
  [/(?<![\p{L}\p{N}_])((?:mật khẩu|mat khau|mật mã|khóa bí mật|khoá bí mật|khóa api|mã bí mật|mã thông báo|mã truy cập|mã xác thực|api key|passphrase|password|passwd)\s*(?:[=:＝：]|là(?![\p{L}])|la(?![\p{L}])|is(?![\p{L}]))\s*)("[^"]*"|'[^']*'|[^\s;,}]+)/giu, "$1***"],

  // Chuỗi base64 dài trần (khóa/chứng chỉ/ảnh nhúng): không có ngữ cảnh nhưng gần như chắc chắn là dữ liệu mật hoặc vô nghĩa với người đọc.
  // Phải có đủ chữ hoa, chữ thường và chữ số (base64 thật gần như luôn có): chuỗi lặp một ký tự dùng làm "chữ độn" không bị che.
  [/(?<![A-Za-z0-9+/=_-])(?=[A-Za-z0-9+/]*[0-9])(?=[A-Za-z0-9+/]*[A-Z])(?=[A-Za-z0-9+/]*[a-z])[A-Za-z0-9+/]{80,}={0,2}/g, "b64***"],
];

export function redact(text: string): string {
  let out = text;
  for (const step of PATTERNS) {
    if (typeof step === "function") { out = step(out); continue; }
    const [re, rep] = step;
    out = typeof rep === "string" ? out.replace(re, rep) : out.replace(re, rep);
  }
  return out;
}

/** Gộp khoảng trắng, che, rồi cắt còn `max` ký tự. */
export function shorten(text: string | undefined, max = 80): string {
  if (!text) return "";
  const flat = redact(text.replace(/\s+/g, " ").trim());
  return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
}

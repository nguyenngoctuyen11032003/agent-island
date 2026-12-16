/** Che thông tin nhạy cảm và rút gọn chuỗi trước khi hiển thị hoặc lưu. */

const PATTERNS: Array<[RegExp, string]> = [
  // Khối khóa riêng PEM: che cả khối.
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "-----PRIVATE KEY***-----"],
  [/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-***"],
  [/\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/g, "sk_***"],
  [/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{12,}/g, "gh_***"],
  [/\bglpat-[A-Za-z0-9_-]{16,}/g, "glpat-***"],
  [/\bxox[abprs]-[A-Za-z0-9-]{8,}/g, "xox-***"],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{12,}/g, "AKIA***"],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, "AIza***"],
  [/\bnpm_[A-Za-z0-9]{30,}/g, "npm_***"],
  [/\bhf_[A-Za-z0-9]{30,}/g, "hf_***"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 ***"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, "jwt.***"],
  // KEY=value, "apiKey":"value", password: value (kể cả tên khóa nằm trong nháy kiểu JSON)
  [/\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD)[A-Za-z0-9_]*)(["']?)\s*[=:]\s*("[^"]*"|'[^']*'|[^\s;,}]+)/gi, "$1$2=***"],
  [/(--?(?:password|passwd|token|secret|api[-_]?key|auth)(?:=|\s+))("[^"]*"|'[^']*'|\S+)/gi, "$1***"],
  // Chuỗi kết nối CSDL: mật khẩu có thể chứa "/" nên lấy tới "@" cuối của phần authority.
  [/(\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver):\/\/[^/\s:@]+:)[^\s@]+@/gi, "$1***@"],
  [/(\/\/[^/\s:@]+:)[^@\s/]+@/g, "$1***@"],
];

export function redact(text: string): string {
  let out = text;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  return out;
}

/** Gộp khoảng trắng, che, rồi cắt còn `max` ký tự. */
export function shorten(text: string | undefined, max = 80): string {
  if (!text) return "";
  const flat = redact(text.replace(/\s+/g, " ").trim());
  return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
}

/** Che thông tin nhạy cảm và rút gọn chuỗi trước khi hiển thị hoặc lưu. */

const PATTERNS: Array<[RegExp, string]> = [
  [/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-***"],
  [/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{12,}/g, "gh_***"],
  [/\bxox[abprs]-[A-Za-z0-9-]{8,}/g, "xox-***"],
  [/\bAKIA[0-9A-Z]{12,}/g, "AKIA***"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer ***"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, "jwt.***"],
  // KEY=value, --token value, password: value
  [/\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD)[A-Za-z0-9_]*)\s*[=:]\s*("[^"]*"|'[^']*'|\S+)/gi, "$1=***"],
  [/(--?(?:password|passwd|token|secret|api[-_]?key|auth)(?:=|\s+))("[^"]*"|'[^']*'|\S+)/gi, "$1***"],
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

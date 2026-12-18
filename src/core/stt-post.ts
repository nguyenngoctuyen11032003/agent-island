/**
 * Hậu xử lý chữ whisper trả về (thuần, không I/O): chuẩn tên thương hiệu/thuật ngữ, sửa vài lỗi phiên âm quen thuộc,
 * dọn số có dấu ngăn nghìn, gộp cụm từ bị lặp vòng. Chỉ SỬA CHỮ ĐÃ CÓ, không bịa thêm.
 *
 * Danh sách phiên âm (PHONETIC) giữ rất hẹp: chỉ những cách viết gần như không thể là tiếng Việt thường ("cờ lốt", "gít hấp"…),
 * để không bao giờ làm hỏng câu đúng. Kiểm thử có câu tiếng Việt thường để chắc không đổi. Tắt cả bộ bằng AGENT_ISLAND_STT_LEGACY=1.
 */

import type { AppCandidate } from "./app-match";
import { resolveOpenCommand } from "./voice-intent";

/** Ranh giới từ cho chữ Latin/Việt (\b của JS không hiểu chữ có dấu). */
const L = "(?<![\\p{L}\\p{M}\\p{N}])";
const R = "(?![\\p{L}\\p{M}\\p{N}])";
const re = (src: string) => new RegExp(`${L}(?:${src})${R}`, "giu");

/** Tên thương hiệu / viết tắt: chữ thường (hoặc sai hoa thường) → cách viết chuẩn. */
const BRAND: Array<[RegExp, string]> = ([
  ["claude", "Claude"], ["codex", "Codex"], ["github", "GitHub"], ["gitlab", "GitLab"], ["chatgpt", "ChatGPT"], ["openai", "OpenAI"],
  ["anthropic", "Anthropic"], ["agent island", "Agent Island"], ["javascript", "JavaScript"], ["typescript", "TypeScript"],
  ["python", "Python"], ["docker", "Docker"], ["kubernetes", "Kubernetes"], ["windows", "Windows"], ["chrome", "Chrome"],
  ["gmail", "Gmail"], ["zalo", "Zalo"], ["telegram", "Telegram"], ["youtube", "YouTube"], ["visual studio code", "Visual Studio Code"],
  ["vs ?code|vscode", "VS Code"], ["api", "API"], ["cpu", "CPU"], ["gpu", "GPU"], ["ram", "RAM"], ["usb", "USB"], ["pdf", "PDF"],
  ["html", "HTML"], ["css", "CSS"], ["json", "JSON"], ["sql", "SQL"], ["url", "URL"],
] as Array<[string, string]>).map(([k, v]) => [re(k), v]);

/** Phiên âm kiểu người Việt của tên/thuật ngữ → dạng chuẩn. Hẹp có chủ đích (xem đầu tệp). */
const PHONETIC: Array<[RegExp, string]> = ([
  ["c(?:ờ|ơ)[\\s-]?l(?:ốt|ót|ốc)", "Claude"],
  ["claud|clawd|clod|clode|clawed", "Claude"],
  ["cloud code|clawed code", "Claude Code"],
  ["c(?:ô|ố|o)[\\s-]?(?:đếch|đếp|đéc|đếc|dex)", "Codex"],
  ["(?:g|gh|kh)(?:i|í)t[\\s-]?h(?:ấ|ắ|a)p", "GitHub"],
  ["git[\\s-]hub", "GitHub"],
  ["com[\\s-]?mít|cờ[\\s-]?mít|còm[\\s-]?mít", "commit"],
  ["pun[\\s-]?rờ[\\s-]?két|pul[\\s-]?rờ[\\s-]?két|pu(?:l|ll)[\\s-]?re?quest", "pull request"],
] as Array<[string, string]>).map(([k, v]) => [re(k), v]);

/** Một cụm 2–4 từ lặp liền ≥ 3 lần ("cảm ơn cảm ơn cảm ơn") → một lần. Lặp 2 lần là lời nói thật, không đụng. */
function collapsePhraseLoops(t: string): string {
  return t.replace(/((?:[\p{L}\p{M}\p{N}]+[,.]?\s+){1,3}[\p{L}\p{M}\p{N}]+)(?:[,.]?\s+\1){2,}(?![\p{L}\p{M}\p{N}])/giu, "$1");
}

/** "1. 250. 000" (whisper chèn dấu cách sau dấu chấm ngăn nghìn) → "1.250.000". */
function joinThousands(t: string): string {
  let prev = "";
  while (prev !== t) { prev = t; t = t.replace(/(\d)\.\s+(\d{3})(?!\d)/g, "$1.$2"); }
  return t;
}

export interface PolishOptions {
  /** Chạy phiên âm tiếng Việt (chỉ khi nói tiếng Việt). */
  vi?: boolean;
  /**
   * Danh sách ứng dụng THẬT của máy (bảng dựng sẵn + chỉ mục launcher). Có thì câu lệnh mở ứng dụng ("mở nốt pát", "open note pad") được sửa
   * tên cho đúng ("Mở Notepad") — chỉ khi khớp theo âm đủ chắc và hơn hẳn ứng dụng thứ hai (xem core/app-match.ts).
   */
  apps?: readonly AppCandidate[];
}

/** Chữ đã qua cleanTranscript → chữ sạch hơn. Chuỗi rỗng giữ rỗng. */
export function polishTranscript(text: string, o: PolishOptions = {}): string {
  if (!text) return text;
  let t = joinThousands(text);
  if (o.vi !== false) for (const [r, v] of PHONETIC) t = t.replace(r, v);
  for (const [r, v] of BRAND) t = t.replace(r, v);
  t = collapsePhraseLoops(t).replace(/\s{2,}/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
  if (o.apps?.length) {
    const r = resolveOpenCommand(t, o.apps);
    if (r && r.rewrite && r.match.confidence === "high") t = r.text;
  }
  // Viết hoa chữ cái đầu câu (whisper đôi khi trả chữ thường ở đầu).
  return t.replace(/^(\p{Ll})/u, (c) => c.toUpperCase());
}

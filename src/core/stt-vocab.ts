/**
 * Gợi ý ngữ cảnh (initial prompt) cho whisper (thuần, không I/O).
 *
 * Whisper coi prompt như "đoạn nói trước đó": từ có trong đó dễ được chọn khi nghe gần âm (tên dự án, ứng dụng, người quen).
 * Phần cố định (tiếng Việt đủ dấu + vài từ thuật ngữ) cộng phần ĐỘNG lấy từ máy này: tên dự án/agent, ứng dụng hay dùng, tên trong lịch.
 *
 * Riêng tư: danh sách chỉ đi vào tham số của whisper-server chạy cục bộ (127.0.0.1) — không gửi đi đâu, không ghi ra đĩa.
 * Lọc kỹ trước khi dùng: bỏ chuỗi giống khóa/mật khẩu/đường dẫn/email/URL, giới hạn độ dài từng mục và cả đoạn
 * (whisper chỉ giữ ~224 token cuối của prompt; đoạn dài còn làm nó dễ lặp lại).
 */

import { isUsefulAppName } from "./app-match";

export type VoiceLang = "vi" | "en";

/**
 * Phần cố định: câu dẫn có dấu đủ + từ thuật ngữ hay nói với trợ lý.
 * Thứ tự từ git/triển khai cố ý không ghép thành lệnh ("push main", "merge nhánh"): lệnh thật trùng hai mục liền nhau sẽ bị coi là chép lại gợi ý.
 */
export const BASE_PROMPT: Record<VoiceLang, string> = {
  vi: "Trợ lý Agent Island: nhắc lịch, cuộc họp, hẹn giờ, tập trung, phiên agent, Claude, Codex, GitHub, commit, branch, pull request, main, worktree, nhánh, deploy, merge, build, push, kiểm thử, CPU, email, tóm tắt.",
  en: "Agent Island assistant: reminders, meetings, timers, focus, agent sessions, Claude, Codex, GitHub, commit, branch, pull request, main, worktree, deploy, merge, build, push, tests, CPU, email, summary.",
};

const MAX_ITEM = 32;
const MIN_ITEM = 2;
/** Tổng độ dài (ký tự) phần danh sách tên động. */
export const MAX_DYNAMIC_CHARS = 140;
/** Tổng độ dài prompt gửi whisper (cố định + động). */
export const MAX_PROMPT_CHARS = 330;

/** Từ chung chung của hệ điều hành/cài đặt: không giúp nhận dạng. */
const GENERIC = new Set(["setup", "uninstall", "install", "update", "updater", "readme", "license", "help", "settings", "config", "app", "apps", "program", "programs", "windows", "microsoft", "system", "service", "services", "driver", "host", "runtime", "redistributable"]);

/** Mục có phải một tên đọc được (không giống bí mật/đường dẫn/địa chỉ) không. */
export function isSpeakableName(s: string): boolean {
  const t = s.trim();
  if (t.length < MIN_ITEM || t.length > MAX_ITEM) return false;
  if (/[\\/@:]|https?|www\.|\.(com|net|org|io|vn|exe|dll|json|js|ts)\b/i.test(t)) return false;           // đường dẫn, email, URL, tệp
  if (/(?:sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{8,}|bearer|password|passwd|secret|token|api[-_ ]?key|private[-_ ]?key|credential/i.test(t)) return false;
  if (!/^[\p{L}\p{M}\p{N} .+&'_-]+$/u.test(t)) return false;                                              // chỉ chữ/số/dấu cách và vài dấu thường gặp
  const compact = t.replace(/\s/g, "");
  if (/^[A-Za-z0-9_-]{20,}$/.test(compact)) return false;                                                // một chuỗi dài không có khoảng cách (hash/khóa)
  if ((compact.match(/\d/g)?.length ?? 0) > compact.length * 0.4) return false;                           // nhiều chữ số: mã, số điện thoại
  if (/^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9]{12,}$/.test(compact)) return false;                            // trộn chữ-số dài: giống khóa
  return /\p{L}/u.test(t) && !GENERIC.has(t.toLowerCase());
}

/** Làm sạch tên: bỏ đuôi phiên bản/kiến trúc, gạch nối/gạch dưới → dấu cách khi là tên thư mục kiểu `my_project`. */
export function tidyName(s: string): string {
  return s.trim()
    .replace(/\s*\((?:x86|x64|64-bit|32-bit)\)\s*$/i, "")
    .replace(/\s+v?\d+(?:\.\d+){1,3}\s*$/i, "")
    .replace(/[_]+/g, " ").replace(/(?<=\p{L})-(?=\p{L})/gu, " ")
    .replace(/\s+/g, " ").trim();
}

export interface VocabItem { text: string; /** Quan trọng hơn thì đứng trước (mặc định 1). */ weight?: number }

/**
 * Danh sách tên động: lọc, loại trùng (không phân biệt hoa thường/dấu) và loại những từ đã có trong phần cố định, ưu tiên theo
 * `weight` rồi theo thứ tự đưa vào; cắt khi đủ `maxChars`.
 */
export function pickVocab(items: ReadonlyArray<VocabItem | string>, base: string, maxChars = MAX_DYNAMIC_CHARS): string[] {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
  const inBase = fold(base);
  const seen = new Set<string>();
  const ranked = items.map((it, i) => ({ text: tidyName(typeof it === "string" ? it : it.text), w: typeof it === "string" ? 1 : it.weight ?? 1, i }))
    .filter((x) => isSpeakableName(x.text))
    .sort((a, b) => b.w - a.w || a.i - b.i);
  const out: string[] = [];
  let len = 0;
  for (const x of ranked) {
    const k = fold(x.text);
    if (seen.has(k) || inBase.includes(k)) continue;
    seen.add(k);
    const add = x.text.length + 2; // ", "
    if (len + add > maxChars) continue;
    out.push(x.text); len += add;
  }
  return out;
}

/** Tổng độ dài (ký tự) danh sách ứng dụng trong prompt. 120 → làm tệ tiếng Việt (WER +1,9 điểm, "cảm ơn" bị bịa); 70 = ngang không có (đo, NOTES/i-stt.md). */
export const MAX_APP_CHARS = 70;
/** Trần độ dài prompt khi có thêm danh sách ứng dụng. */
export const MAX_PROMPT_CHARS_APPS = 420;

/** Tên ứng dụng cho prompt: đã lọc rác (tài liệu/công cụ phụ), xếp ưu tiên (bảng dựng sẵn > quen thuộc > còn lại), cắt theo độ dài. */
export function pickApps(apps: ReadonlyArray<{ label: string; weight?: number }>, base = "", maxChars = MAX_APP_CHARS): string[] {
  return pickVocab(apps.filter((a) => isUsefulAppName(a.label)).map((a) => ({ text: a.label, weight: a.weight ?? 1 })), base, maxChars);
}

/**
 * Prompt cuối cùng cho whisper. Thứ tự: phần cố định, danh sách ứng dụng (dạng LIỆT KÊ, không phải câu lệnh — câu lệnh mẫu như "Mở Notepad."
 * làm whisper bịa lại chính nó trên câu ngắn: đã đo), rồi tên riêng. Phần động đứng CUỐI (gần âm thanh nhất nên có sức nặng nhất).
 */
export function buildPrompt(lang: VoiceLang, dynamic: ReadonlyArray<VocabItem | string> = [], maxChars = MAX_PROMPT_CHARS, apps: ReadonlyArray<{ label: string; weight?: number }> = []): string {
  const base = BASE_PROMPT[lang] ?? BASE_PROMPT.vi;
  const appNames = apps.length ? pickApps(apps, base, MAX_APP_CHARS) : [];
  const withApps = appNames.length ? `${base} ${lang === "vi" ? "Ứng dụng" : "Apps"}: ${appNames.join(", ")}.` : base;
  const limit = appNames.length ? Math.max(maxChars, MAX_PROMPT_CHARS_APPS) : maxChars;
  const names = pickVocab(dynamic, withApps + " " + appNames.join(" "), Math.min(MAX_DYNAMIC_CHARS, Math.max(0, limit - withApps.length - 24)));
  if (!names.length) return withApps;
  const lead = lang === "vi" ? "Tên riêng hay gặp" : "Names you may hear";
  return `${withApps} ${lead}: ${names.join(", ")}.`;
}

/**
 * Chữ nhận dạng chỉ là đoạn chép lại của prompt (whisper "đọc" gợi ý thay vì nghe): ≥ 2 từ và nằm gọn trong prompt.
 * Dùng để bỏ kết quả và chạy lại không gợi ý. Một từ đơn ("Notepad") là lời nói thật, không tính.
 */
export function isPromptEcho(text: string, prompt: string): boolean {
  if (!prompt) return false;
  const fold = (x: string) => x.normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const t = fold(text);
  return t.split(" ").length >= 2 && (` ${fold(prompt)} `).includes(` ${t} `);
}

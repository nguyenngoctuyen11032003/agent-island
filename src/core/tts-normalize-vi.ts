/**
 * Chuẩn hóa văn bản ĐỌC TO cho giọng Piper tiếng Việt (vi_VN, espeak-ng "vi") — một điểm duy nhất cho mọi đường TTS.
 * Thuần, không I/O, không phụ thuộc. Mục tiêu: người nghe hiểu ĐÚNG nghĩa, không đổi nội dung (chỉ đổi cách viết sang cách đọc).
 *
 * Vì sao cần: espeak "vi" đọc số theo cách riêng và hay sai ("15" → "mười năm" thay vì "mười lăm"; "16/12" không có "tháng";
 * "Notepad", "Chrome", "GitHub" bị đọc theo luật tiếng Anh sơ sài; viết tắt/đơn vị/đường dẫn/URL/ký hiệu bị đánh vần hoặc đọc tên ký tự).
 *
 * Thứ tự xử lý (mỗi bước chỉ động vào phần của nó):
 *   markdown/emoji → viết tắt & mục đặc biệt → URL/email/đường dẫn/tên tệp → phiên bản/IP → ngày/giờ → tiền → đơn vị → thứ/tháng/quý
 *   → số (khoảng, thập phân, âm/dương, phân số, nhân) → từ (viết tắt chữ cái, từ điển mượn, camelCase) → ký hiệu → dấu ngắt/ngữ điệu.
 * `prepareForSpeech` là cổng vào: chọn ngôn ngữ, chế độ giọng hệ điều hành, và công tắc khẩn `raw` (AGENT_ISLAND_TTS_RAW=1).
 */
import { ABBR_VI, EXT_VI, LETTER_EN, LETTER_VI, LEXICON_VI, LEXICON_VI_CS } from "./tts-lexicon-vi";

export type TtsLang = "vi" | "en";

export interface PrepareOptions {
  /** Công tắc khẩn: trả nguyên văn (chỉ cắt khoảng trắng đầu/cuối). */
  raw?: boolean;
  /** Giọng hệ điều hành (speechSynthesis): chỉ dọn ký hiệu/markdown/emoji/URL, để giọng tự đọc số và từ. */
  os?: boolean;
}

/** Tên biến môi trường tắt khẩn: đặt =1 để bỏ hẳn bước chuẩn hóa (đọc nguyên văn). */
export const TTS_RAW_ENV = "AGENT_ISLAND_TTS_RAW";
export const ttsRawFromEnv = (env: Record<string, string | undefined>): boolean => env[TTS_RAW_ENV] === "1";

// ───────────────────────────── Số → chữ ─────────────────────────────

const D = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const d = (i: number): string => D[i] as string;
const GROUP = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ", "tỷ tỷ"];

/** 0..999. `full`: có nhóm cao hơn khác 0 → đọc đủ "không trăm", "linh". */
function below1000(n: number, full: boolean): string {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10;
  const p: string[] = [];
  if (h > 0 || full) p.push(`${d(h)} trăm`);
  if (t === 0) { if (u > 0) { if (h > 0 || full) p.push("linh"); p.push(d(u)); } }
  else if (t === 1) { p.push("mười"); if (u > 0) p.push(u === 5 ? "lăm" : d(u)); }
  else { p.push(`${d(t)} mươi`); if (u > 0) p.push(u === 1 ? "mốt" : u === 5 ? "lăm" : d(u)); }
  return p.join(" ");
}

/** Đọc từng chữ số: "2025" → "hai không hai năm". */
export const digitsVi = (s: string): string => s.replace(/\D/g, "").split("").map((c) => d(+c)).join(" ");

/** Số nguyên không dấu (chuỗi chữ số) → chữ tiếng Việt. Số có số 0 đứng đầu hoặc quá dài (> 21 chữ số) đọc từng chữ số. */
export function numberToVi(input: string | number | bigint): string {
  const s = String(input).replace(/^\+/, "");
  if (!/^\d+$/.test(s)) return s;
  if (s === "0") return "không";
  if ((s.length > 1 && s[0] === "0") || s.length > 21) return digitsVi(s);
  const groups: number[] = [];
  for (let end = s.length; end > 0; end -= 3) groups.unshift(+s.slice(Math.max(0, end - 3), end));
  const out: string[] = [];
  let higher = false;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i] as number, idx = groups.length - 1 - i;
    if (g === 0) continue;
    out.push(`${below1000(g, higher)}${GROUP[idx] ? ` ${GROUP[idx] as string}` : ""}`);
    higher = true;
  }
  return out.join(" ");
}

/** Dãy chữ số dài (số điện thoại, mã): đọc từng chữ số, nhóm 3 từ cuối cho dễ nghe. */
function digitsGroupedVi(d: string): string {
  const groups: string[] = [];
  let end = d.length;
  while (end > 0) { const st = end - 3 >= 2 ? end - 3 : 0; groups.unshift(digitsVi(d.slice(st, end))); end = st; }
  return groups.join(", ");
}

const viMonth = (m: number) => (m === 4 ? "tư" : numberToVi(m));
const ORD: Record<number, string> = { 1: "nhất", 4: "tư" };

/** Phân tích số viết kiểu Việt (1.250.000 / 2,5), Anh (1,250.50 / 2.5) → {int, frac}. */
function parseNum(raw: string): { int: string; frac: string } {
  const dots = (raw.match(/\./g) ?? []).length, commas = (raw.match(/,/g) ?? []).length;
  if (dots === 0 && commas === 0) return { int: raw, frac: "" };
  const lastD = raw.lastIndexOf("."), lastC = raw.lastIndexOf(",");
  let decSep: "." | "," | "" = "";
  if (dots > 0 && commas > 0) decSep = lastD > lastC ? "." : ",";
  else {
    const sep = dots > 0 ? "." : ",", cnt = dots || commas;
    const parts = raw.split(sep);
    const last = parts[parts.length - 1] ?? "";
    if (cnt === 1) {
      const intPart = parts[0] ?? "";
      const thousands = last.length === 3 && intPart.length <= 3 && !intPart.startsWith("0");
      decSep = thousands ? "" : sep;
    } else decSep = parts.slice(1).every((p) => p.length === 3) ? "" : sep;
  }
  if (!decSep) return { int: raw.replace(/[.,]/g, ""), frac: "" };
  const i = raw.lastIndexOf(decSep);
  return { int: raw.slice(0, i).replace(/[.,]/g, ""), frac: raw.slice(i + 1) };
}

/** Phần thập phân: 1 chữ số → chữ số; 2 chữ số → số (".05" → "không năm"); từ 3 chữ số → từng chữ số. */
function fracVi(f: string): string {
  if (f.length === 1) return d(+f);
  if (f.length === 2) return f.charAt(0) === "0" ? `không ${d(+f.charAt(1))}` : numberToVi(f);
  return digitsVi(f);
}

/** Một số viết (có thể có dấu phân cách) → chữ. */
export function numStrToVi(raw: string): string {
  const { int, frac } = parseNum(raw);
  let w: string;
  if (int.length >= 10 && int[0] !== "0" && frac === "") w = digitsGroupedVi(int);
  else w = numberToVi(int);
  return frac ? `${w} phẩy ${fracVi(frac)}` : w;
}

// ───────────────────────────── Từ điển mở rộng được ─────────────────────────────

const lex = new Map<string, string>(Object.entries(LEXICON_VI));
const lexCs = new Map<string, string>(Object.entries(LEXICON_VI_CS));
const abbr = new Map<string, string>(Object.entries(ABBR_VI));
const ext = new Map<string, string>(Object.entries(EXT_VI));

/**
 * Thêm/ghi đè mục từ điển lúc chạy. Khóa viết thường → khớp không phân biệt hoa/thường; khóa có chữ hoa → khớp đúng dạng đó.
 * Giá trị nên là âm tiết tiếng Việt cách nhau bằng dấu cách.
 */
export function extendTtsLexicon(entries: Record<string, string>): void {
  for (const [k, v] of Object.entries(entries)) {
    if (!k || !v) continue;
    if (k !== k.toLowerCase()) lexCs.set(k, v); else lex.set(k, v);
  }
}
export const ttsLexiconSize = (): number => lex.size + lexCs.size + abbr.size;

// ───────────────────────────── Tiện ích regex ─────────────────────────────

const L = "\\p{L}\\p{N}";
const NUM = "\\d+(?:[.,]\\d+)*";
const nb = `(?![${L}])`; // sau từ
const pre = `(?<![${L}])`; // trước từ

const spellEn = (s: string) => s.toUpperCase().split("").map((c) => LETTER_EN[c] ?? c).join(" ");
const spellVi = (s: string) => s.toUpperCase().split("").map((c) => LETTER_VI[c] ?? c).join(" ");

// ───────────────────────────── Bước 1: markdown, emoji, ký hiệu thừa ─────────────────────────────

function stripMarkup(s: string): string {
  return s
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/```island-action[\s\S]*?(```|$)/g, " ")
    .replace(/```[\s\S]*?(```|$)/g, " đoạn mã ")
    .replace(/!?\[([^\]]*)\]\(([^)]*)\)/g, (_, t: string) => t)
    .replace(/`([^`]*)`/g, "$1")
    .replace(/<\/?[a-zA-Z][^>\n]*>/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s{0,6}([-*+•·]|\d+[.)])\s+/gm, "")
    .replace(/(\d) ?\* ?(?=\d)/g, "$1 × ") // phép nhân, trước khi bỏ dấu sao in nghiêng
    .replace(/(\*\*|__|~~)/g, "")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/g, "$1$2")
    .replace(/^[\s|:-]*(\|[\s|:-]*)+$/gm, " ")
    .replace(/\s*\|\s*/g, ", ")
    // Emoji, biểu tượng, hình hộp, mũi tên trang trí (mũi tên → / ← xử lý ở bước ký hiệu nên giữ lại).
    .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{20E3}\u{2500}-\u{257F}\u{2580}-\u{259F}\u{25A0}-\u{25FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu, "")
    .replace(/[*]{1,3}(?=\s|$)/g, " ");
}

// ───────────────────────────── Bước 2: viết tắt, mục đặc biệt ─────────────────────────────

const SPECIAL: Array<[RegExp, string | ((...m: string[]) => string)]> = [
  [new RegExp(`${pre}TP\\.?\\s?HCM${nb}`, "gu"), "Thành phố Hồ Chí Minh"],
  [new RegExp(`${pre}(?:TP|Tp)\\.(\\s?(?=\\p{Lu})|\\s*$)`, "gu"), "thành phố "],
  [new RegExp(`${pre}v\\.v(?![\\p{L}])`, "gu"), "vân vân"],
  [new RegExp(`${pre}(?:e\\.g|E\\.g)\\.?`, "gu"), "ví dụ"],
  [new RegExp(`${pre}(?:i\\.e|I\\.e)\\.?`, "gu"), "tức là"],
  [new RegExp(`${pre}[Vv][Dd](?=\\s*[:.,])`, "gu"), "ví dụ"],
  [new RegExp(`${pre}Q\\.\\s?(?=\\d)`, "gu"), "quận "],
  [new RegExp(`${pre}PGS\\.\\s?TS\\.?`, "gu"), "phó giáo sư tiến sĩ"],
  [new RegExp(`${pre}PGS\\.\\s?`, "gu"), "phó giáo sư "],
  [new RegExp(`${pre}GS\\.\\s?(?=\\p{Lu})`, "gu"), "giáo sư "],
  [new RegExp(`${pre}ThS\\.\\s?(?=\\p{Lu})`, "gu"), "thạc sĩ "],
  [new RegExp(`${pre}TS\\.\\s?(?=\\p{Lu})`, "gu"), "tiến sĩ "],
  [new RegExp(`${pre}[Vv]s\\.?${nb}`, "gu"), "so với"],
  [new RegExp(`${pre}[Ww]i-?[Ff]i${nb}`, "gu"), "quai phai"],
  [new RegExp(`${pre}[Ee]-mail${nb}`, "gu"), "i meo"],
  [new RegExp(`${pre}Node\\.js${nb}`, "giu"), "nốt giây ét"],
  [/(?<![\p{L}\p{N}])C\+\+/gu, "xi cộng cộng"],
  [/(?<![\p{L}\p{N}])C#/gu, "xi sắc"],
  [/(?<![\p{L}\p{N}])F#/gu, "ép sắc"],
  [/(?<![\p{L}\p{N}])\.NET(?![\p{L}\p{N}])/gu, "đốt nét"],
  [/(?<![\p{L}\p{N}])Q&A(?![\p{L}\p{N}])/gu, "hỏi và đáp"],
  [/(?<![\p{L}\p{N}])R&D(?![\p{L}\p{N}])/gu, "nghiên cứu và phát triển"],
  [/(?<![\p{L}\p{N}])I\/O(?![\p{L}\p{N}])/gu, "ai âu"],
  [/(?<![\p{L}\p{N}])24\/7(?![\p{L}\p{N}])/gu, "hai mươi bốn trên bảy"],
  [/(?<![\p{L}\p{N}])(and|và)\/(or|hoặc)(?![\p{L}\p{N}])/giu, "và hoặc"],
  [/(?<![\p{L}\p{N}])GPT-?(\d)o(?![\p{L}\p{N}])/gu, (_m, d) => `di pi ti ${numberToVi(d)} âu`],
  [/(?<![\p{L}\p{N}])5G(?![\p{L}\p{N}])/gu, "năm di"],
  [/(?<![\p{L}\p{N}])([2-8])K(?![\p{L}\p{N}])/gu, (_m, d) => `${numberToVi(d)} ca`],
  [/(?<![\p{L}\p{N}])([234])D(?![\p{L}\p{N}])/gu, (_m, d) => `${numberToVi(d)} đi`],
  [/(?<![\p{L}\p{N}])COVID-?19(?![\p{L}\p{N}])/gu, "cô vít mười chín"],
];
// Viết tắt tiếng Việt (SĐT, ĐT, CMND…): nguyên từ, phân biệt hoa/thường.
const ABBR_RE = new RegExp(`${pre}(${[...abbr.keys()].sort((a, b) => b.length - a.length).join("|")})${nb}`, "gu");

/** Phím tắt: "Ctrl+C" → "cơn trôn cộng xi" (phím chữ đọc theo tên chữ cái tiếng Anh). */
const MODS: Record<string, string> = { ctrl: "cơn trôn", control: "cơn trôn", alt: "ôn", shift: "xíp", win: "uyn", cmd: "com măn", fn: "ép en", option: "óp sần" };
function shortcuts(s: string): string {
  return s.replace(/(?<![\p{L}\p{N}])((?:(?:Ctrl|Control|Alt|Shift|Win|Cmd|Fn|Option)\s?\+\s?)+)([A-Za-z0-9]|F\d{1,2}|Tab|Esc|Enter|Space|Delete|Backspace)(?![\p{L}\p{N}])/giu, (_m, mods: string, key: string) => {
    const m = mods.split("+").map((x) => x.trim()).filter(Boolean).map((x) => MODS[x.toLowerCase()] ?? x).join(" cộng ");
    const k = /^[A-Za-z]$/.test(key) ? spellEn(key) : /^\d$/.test(key) ? numberToVi(key) : /^F\d+$/i.test(key) ? `ép ${numberToVi(key.slice(1))}` : key;
    return `${m} cộng ${k}`;
  });
}

// ───────────────────────────── Bước 3: URL, email, đường dẫn, tên tệp ─────────────────────────────

const EXTS = "txt|md|json|tsx?|jsx?|mjs|cjs|py|pdf|png|jpe?g|gif|svg|mp3|mp4|wav|zip|exe|msi|dll|docx?|xlsx?|pptx|csv|html?|css|ya?ml|toml|xml|log|ini|bat|ps1|sh|sql|db|sqlite|onnx|bin|dmg|iso|rar|7z";

const SEG = "[\\p{L}\\p{N}_.@-]+";
const UNIX_PATH = new RegExp(
  `(?<![\\p{L}\\p{N}.\\\\/])(?:(?:~|\\.{1,2})/(?:${SEG}/)*${SEG}|/(?:${SEG}/)+${SEG}|(?:${SEG}/)+[\\p{L}\\p{N}_@-]+(?:\\.[\\p{L}\\p{N}_-]+)*\\.(?:${EXTS}))(?![\\p{L}\\p{N}])`,
  "giu",
);

/** "github.com" → "github chấm com" (bỏ www). */
const hostWords = (h: string) => h.replace(/^www\./i, "").split(".").filter(Boolean).join(" chấm ");
/** Tên tệp "App.test.tsx" → "App chấm test chấm ti ét éc" (đuôi đã biết đọc theo từ điển đuôi). */
function fileWords(name: string): string {
  const parts = name.split(".");
  if (parts.length < 2) return name.replace(/[_-]+/g, " ");
  const e = parts.pop() as string;
  const stem = parts.join(" chấm ").replace(/[_-]+/g, " ");
  const ew = ext.get(e.toLowerCase());
  return `${stem} chấm ${ew ?? spellEn(e)}`;
}

function linkify(s: string): string {
  // URL đầy đủ (có giao thức hoặc www.): chỉ đọc tên miền.
  s = s.replace(/\b(?:https?|ftp):\/\/([^\s/?#<>()]+)[^\s<>()]*|\bwww\.([^\s/?#<>()]+)[^\s<>()]*/gi, (_m, h1: string | undefined, h2: string | undefined) => {
    const host = (h1 ?? h2 ?? "").replace(/:\d+$/, "").replace(/[.,;:!?]+$/, "");
    return `liên kết ${hostWords(host)}`;
  });
  // Cổng sau tên máy/IP: localhost:3000 → "localhost cổng ba không không không".
  s = s.replace(/(?<![\p{L}\p{N}.])(localhost|(?:\d{1,3}\.){3}\d{1,3}):(\d{2,5})(?!\d)/giu, (_m, h: string, port: string) => `${h} cổng ${digitsVi(port)}`);
  // Email.
  s = s.replace(/(?<![\p{L}\p{N}._%+-])([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/gu, (_m, u: string, h: string) =>
    `${u.replace(/[._]/g, " chấm ").replace(/^ chấm /, "").replace(/[-+]/g, " ")} a còng ${hostWords(h)}`);
  // Đường dẫn Windows (C:\a\b\c.txt) và Unix/tương đối có từ 2 đoạn trở lên (src/core/x.ts, ~/.agent-island/tts).
  const withTail = (m: string) => { const core = m.replace(/[.,;:!?]+$/, ""); return pathWords(core) + m.slice(core.length); };
  s = s.replace(/(?<![\p{L}\p{N}])[A-Za-z]:[\\/](?:[^\\/:*?"<>|\s]+[\\/])*[^\\/:*?"<>|\s]+/gu, withTail);
  // Unix: bắt đầu bằng ~ . .. hoặc / (từ 2 đoạn), hoặc tương đối có đuôi tệp đã biết (src/core/x.ts). "Windows/Linux" KHÔNG phải đường dẫn.
  s = s.replace(UNIX_PATH, withTail);
  // Tên tệp trong ngoặc kép có thể có dấu cách: "Báo cáo quý 3.docx".
  s = s.replace(new RegExp(`["“'‘]([^"”'’\\n]{1,80}?\\.(?:${EXTS}))["”'’]`, "giu"), (_m, f: string) => `tệp ${fileWords(f)}`);
  // Tên tệp trần: package.json, README.md, App.tsx.
  s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}.@/\\\\-])([\\p{L}\\p{N}_-]+(?:\\.[\\p{L}\\p{N}_-]+)*\\.(?:${EXTS}))(?![\\p{L}\\p{N}])`, "giu"), (_m, f: string) => (/^[A-Z][A-Za-z]*\.js$/.test(f) ? fileWords(f) : `tệp ${fileWords(f)}`));
  // Tên miền trần (example.com, github.io).
  s = s.replace(/(?<![\p{L}\p{N}.@/-])([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|app|ai|vn|edu|gov|co|info|me|us|uk|xyz))(?![\p{L}\p{N}-])/giu, (_m, h: string) => hostWords(h));
  return s;
}
function pathWords(p: string): string {
  const parts = p.split(/[\\/]/).filter((x) => x && x !== "~" && x !== "." && x !== "..");
  const base = (parts[parts.length - 1] ?? "").replace(/[.,;:!?)]+$/, "");
  if (!base) return "đường dẫn";
  const isFile = new RegExp(`\\.(?:${EXTS})$`, "i").test(base);
  return isFile ? `tệp ${fileWords(base)}` : `thư mục ${base.replace(/^\./, "").replace(/[_-]+/g, " ")}`;
}

// ───────────────────────────── Bước 4–9: số, ngày, giờ, tiền, đơn vị ─────────────────────────────

const VER_CUE = "phiên bản|bản|version|ver|build|python|node|nodejs|electron|chrome|windows|android|ios|macos|ubuntu|java|typescript|react|vue|angular|claude|gpt|gemini|codex|llama|qwen|opus|sonnet|haiku|piper|whisper|php|ruby|rust|vscode|git|docker|npm|cuda|v";

function dottedVersions(s: string): string {
  // ≥ 3 phần: IP (4 phần ≤ 255) đọc từng chữ số; còn lại là phiên bản, mỗi phần đọc như số.
  s = s.replace(/(?<![\p{L}\p{N}.])(v|V)?(\d+(?:\.\d+){2,})(?:-([\p{L}][\p{L}\p{N}]*(?:\.\d+)*))?(?![\p{L}\p{N}]|\.\d)/gu, (all, v: string | undefined, d: string, pre: string | undefined) => {
    const parts = d.split(".");
    const ip = !v && parts.length === 4 && parts.every((p) => +p <= 255 && p.length <= 3);
    // Số có dấu phân cách hàng nghìn (1.250.000) không phải phiên bản.
    if (!ip && !v && parts[0]!.length <= 3 && !parts[0]!.startsWith("0") && parts.slice(1).every((p) => p.length === 3)) return all;
    const words = parts.map((p) => (ip || (p.length > 1 && p[0] === "0") ? digitsVi(p) : numberToVi(p))).join(" chấm ");
    const tail = pre ? ` ${pre.split(".").map((x) => (/^\d+$/.test(x) ? numberToVi(x) : x)).join(" ")}` : "";
    return `${v ? "phiên bản " : ""}${words}${tail}`;
  });
  // 2 phần chỉ khi có từ gợi ý phiên bản đứng trước: "phiên bản 3.0", "v1.5", "Python 3.12".
  s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${VER_CUE})(\\s?)v?(\\d+)\\.(\\d+)(?!\\d|\\.\\d)`, "giu"), (_m, cue: string, sp: string, x: string, y: string) => {
    const yw = y.length > 1 && y[0] === "0" ? digitsVi(y) : numberToVi(y);
    return `${cue.toLowerCase() === "v" ? "phiên bản " : `${cue}${sp || " "}`}${numberToVi(x)} chấm ${yw}`;
  });
  // "v2", "V10" đứng riêng.
  s = s.replace(/(?<![\p{L}\p{N}])[vV](\d{1,2})(?![\p{L}\p{N}]|\.\d)/gu, (_m, d: string) => `phiên bản ${numberToVi(d)}`);
  return s;
}

const okDate = (d: number, m: number) => d >= 1 && d <= 31 && m >= 1 && m <= 12;
const DATE_CTX = `(?:hôm nay|hôm qua|ngày|hôm|hạn|trước|sau|vào|kể từ)`;
const FRACTIONS = new Set(["1/2", "1/3", "2/3", "1/4", "3/4"]);

function dates(s: string): string {
  // ISO: 2026-12-19
  s = s.replace(/(?<![\d/.-])(\d{4})-(\d{1,2})-(\d{1,2})(?![\d-])/g, (all, y: string, m: string, d: string) => (okDate(+d, +m) ? `ngày ${+d} tháng ${+m} năm ${y}` : all));
  // 16/12/2026, 16-12-2026, 16.12.2026
  s = s.replace(/(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4})(?![\d/-]|\.\d)/g, (all, d: string, _sep: string, m: string, y: string) => (okDate(+d, +m) ? `ngày ${+d} tháng ${+m} năm ${y}` : all));
  // Bỏ "ngày ngày", "ngày hôm" trùng.
  s = s.replace(/\b([Nn]gày)\s+ngày\b/g, "$1");
  // "ngày 5/1", "từ 3/2", bare d/m có từ gợi ý ngày đứng trước.
  s = s.replace(new RegExp(`(${DATE_CTX})(\\s+)(\\d{1,2})/(\\d{1,2})(?![\\d/])`, "giu"), (all, w: string, sp: string, d: string, m: string) => {
    if (!okDate(+d, +m)) return all;
    return /^(?:ngày|hôm)/i.test(w) ? `${w}${sp}${+d} tháng ${+m}` : `${w}${sp}ngày ${+d} tháng ${+m}`;
  });
  // "tháng 12/2025", bare m/yyyy
  s = s.replace(/(?<![\d/.-])(?:[Tt]háng\s+)?(\d{1,2})\/(\d{4})(?![\d/])/g, (all, m: string, y: string) => (+m >= 1 && +m <= 12 ? `tháng ${+m} năm ${y}` : all));
  return s;
}

const period = (h24: number): string => (h24 >= 4 && h24 < 11 ? "sáng" : h24 >= 11 && h24 < 13 ? "trưa" : h24 >= 13 && h24 < 18 ? "chiều" : h24 >= 18 && h24 < 22 ? "tối" : "đêm");
function clockWords(h: number, m?: number, sec?: number): string {
  return `${h} giờ${m ? ` ${m} phút` : ""}${sec ? ` ${sec} giây` : ""}`;
}

function times(s: string): string {
  const T = "(\\d{1,2})[:hH](\\d{2})(?::(\\d{2}))?";
  const one = (h: string, m: string, sec?: string) => (+h <= 24 && +m < 60 && (sec === undefined || +sec < 60) ? clockWords(+h, +m, sec ? +sec : 0) : null);
  // Khoảng giờ 9:00-17:00 → "9 giờ đến 17 giờ"
  s = s.replace(new RegExp(`(?<![\\d:.])${T}\\s?[-–—]\\s?${T}(?![\\d:])`, "g"), (all, h1: string, m1: string, s1: string | undefined, h2: string, m2: string, s2: string | undefined) => {
    const a = one(h1, m1, s1), b = one(h2, m2, s2);
    return a && b ? `${a} đến ${b}` : all;
  });
  // 9h-11h → 9 giờ đến 11 giờ
  s = s.replace(/(?<![\d:.])(\d{1,2})[hH]\s?[-–—]\s?(\d{1,2})[hH](?![\p{L}\p{N}])/gu, (all, a: string, b: string) => (+a <= 24 && +b <= 24 ? `${+a} giờ đến ${+b} giờ` : all));
  // 3:30 PM / 3 PM
  s = s.replace(/(?<![\d:.])(\d{1,2})(?:[:hH](\d{2}))?\s?([AaPp])\.?[Mm]\.?(?![\p{L}\p{N}])/gu, (all, h: string, m: string | undefined, ap: string) => {
    if (+h < 1 || +h > 12 || (m !== undefined && +m > 59)) return all;
    const pm = ap.toLowerCase() === "p";
    const h24 = (+h % 12) + (pm ? 12 : 0);
    return `${clockWords(+h, m ? +m : 0)} ${period(h24)}`;
  });
  // 14:30, 8h30, 14:30:15
  s = s.replace(new RegExp(`(?<![\\d:.])${T}(?![\\d:])`, "g"), (all, h: string, m: string, sec?: string) => one(h, m, sec) ?? all);
  // Tỉ lệ khung hình 16:9, 4:3 (phút luôn 2 chữ số nên không lẫn với giờ).
  s = s.replace(/(?<![\d:.])(\d{1,2}):(\d)(?![\d:])/g, "$1 trên $2");
  // 9h, 14H (giờ tròn)
  s = s.replace(new RegExp(`(?<![${L}.:])(\\d{1,2})[hH](?![${L}])`, "gu"), (all, h: string) => (+h <= 24 ? `${+h} giờ` : all));
  // 5 min, 30 phút đã là chữ; "5min" / "5 mins"
  return s;
}

// Đơn vị ngay sau số. Khóa phân biệt hoa/thường; `tight` = chỉ khi dính liền số (không dấu cách) vì quá dễ nhầm với chữ khác.
const UNITS: Array<[string, string, boolean]> = [
  ["km/h", "ki lô mét trên giờ", false], ["m/s", "mét trên giây", false], ["MB/s", "mê ga bai trên giây", false], ["GB/s", "di ga bai trên giây", false],
  ["KB/s", "ki lô bai trên giây", false], ["Mbps", "mê ga bít trên giây", false], ["Gbps", "di ga bít trên giây", false], ["Kbps", "ki lô bít trên giây", false],
  ["km²", "ki lô mét vuông", false], ["m²", "mét vuông", true], ["m³", "mét khối", true], ["km2", "ki lô mét vuông", false], ["m2", "mét vuông", true],
  ["km", "ki lô mét", false], ["cm", "xen ti mét", false], ["mm", "mi li mét", false], ["µm", "mi crô mét", false], ["nm", "na nô mét", false],
  ["kg", "ki lô gam", false], ["mg", "mi li gam", false], ["ml", "mi li lít", false], ["mL", "mi li lít", false],
  ["TB", "tê ra bai", false], ["GB", "di ga bai", false], ["MB", "mê ga bai", false], ["KB", "ki lô bai", false], ["PB", "pê ta bai", false],
  ["Tb", "tê ra bít", false], ["Gb", "di ga bít", false], ["Mb", "mê ga bít", false], ["Kb", "ki lô bít", false], ["kb", "ki lô bít", false],
  ["KiB", "ki bi bai", false], ["MiB", "mê bi bai", false], ["GiB", "di bi bai", false],
  ["GHz", "di ga héc", false], ["MHz", "mê ga héc", false], ["kHz", "ki lô héc", false], ["Hz", "héc", false],
  ["kWh", "ki lô oát giờ", false], ["mAh", "mi li am pe giờ", false], ["kW", "ki lô oát", false], ["mV", "mi li vôn", false],
  ["fps", "khung hình trên giây", false], ["FPS", "khung hình trên giây", false], ["dpi", "đi pi ai", false], ["rpm", "vòng trên phút", false],
  ["kcal", "ki lô ca lo", false], ["mph", "dặm trên giờ", false], ["px", "pích xơ", false], ["ms", "mi li giây", false], ["µs", "mi crô giây", false], ["ns", "na nô giây", false],
  ["secs", "giây", false], ["sec", "giây", false], ["mins", "phút", false], ["min", "phút", false], ["hrs", "giờ", false], ["hr", "giờ", false],
  ["lbs", "pao", false], ["lb", "pao", false], ["oz", "ao", false], ["ft", "phít", false],
  ["m", "mét", true], ["g", "gam", true], ["l", "lít", true], ["L", "lít", true], ["s", "giây", true], ["V", "vôn", true], ["W", "oát", true],
];
const UNIT_MAP = new Map(UNITS.map(([k, v, t]) => [k, { v, t }]));
const UNIT_RE = new RegExp(`(\\d)(\\s?)(${UNITS.map(([k]) => k.replace(/\./g, "\\.")).sort((a, b) => b.length - a.length).join("|")})(?![${L}²³/])`, "gu");

function units(s: string): string {
  s = s.replace(UNIT_RE, (all, d: string, sp: string, u: string) => {
    const e = UNIT_MAP.get(u);
    if (!e) return all;
    if (e.t && sp) return all;
    return `${d} ${e.v}`;
  });
  return s
    .replace(/(\d)\s?(?:°|º)\s?([CF])(?![\p{L}])/gu, (_m, d: string, c: string) => `${d} độ ${c === "C" ? "xê" : "ép"}`)
    .replace(/(\d)\s?℃/gu, "$1 độ xê").replace(/(\d)\s?℉/gu, "$1 độ ép")
    .replace(/(\d)\s?°/gu, "$1 độ");
}

function money(s: string): string {
  const CUR: Record<string, string> = { "$": "đô la", "US$": "đô la", USD: "đô la", "€": "ơ rô", EUR: "ơ rô", "£": "bảng Anh", GBP: "bảng Anh", "¥": "yên", JPY: "yên", CNY: "nhân dân tệ", "₩": "won", "₹": "rupi" };
  const SUF: Record<string, string> = { k: "nghìn", K: "nghìn", m: "triệu", M: "triệu", b: "tỷ", B: "tỷ", bn: "tỷ", tr: "triệu" };
  // Ký hiệu/mã tiền đứng TRƯỚC số: $20, $1,200.50, US$5M, USD 100, €30, £5.
  s = s.replace(/(?<![\p{L}\p{N}])(US\$|\$|€|£|¥|₩|₹|USD|EUR|GBP|JPY|CNY)\s?(\d+(?:[.,]\d+)*)(?:\s?(bn|tr|[kKmMbB])(?![\p{L}\p{N}]))?/gu, (_m, c: string, n: string, suf: string | undefined) => {
    const name = CUR[c];
    if (!suf && /^\d{1,3}(?:,\d{3})*\.\d{2}$/.test(n) && !n.endsWith(".00") && (c === "$" || c === "US$" || c === "USD")) {
      const [i, cents] = n.split(".");
      return `${i} ${name} ${+(cents ?? 0)} xu`;
    }
    return `${n}${suf ? ` ${SUF[suf]}` : ""} ${name}`;
  });
  // Mã tiền đứng SAU số: 100 USD, 50.000đ, 20 euro, 5tr, 50k.
  s = s.replace(/(\d)\s?(USD|usd|EUR|GBP|JPY|CNY)(?![\p{L}\p{N}])/gu, (_m, d: string, c: string) => `${d} ${CUR[c.toUpperCase()]}`);
  s = s.replace(/(\d)\s?\$(?![\p{L}\p{N}])/gu, "$1 đô la");
  s = s.replace(/(\d)\s?(đ|₫|VNĐ|VND|vnđ|vnd)(?![\p{L}\p{N}])/gu, "$1 đồng");
  s = s.replace(/(\d)\s?tr(?![\p{L}\p{N}])/gu, "$1 triệu");
  s = s.replace(/(\d)\s?k(?![\p{L}\p{N}])/gu, "$1 nghìn");
  s = s.replace(/(\d)\s?K(?![\p{L}\p{N}])/gu, "$1 nghìn");
  s = s.replace(/(\d)(tỷ|triệu|nghìn|ngàn)(?![\p{L}\p{N}])/gu, "$1 $2");
  return s;
}

function phones(s: string): string {
  s = s.replace(/\+84[ .-]?(\d(?:[ .-]?\d){8,9})(?!\d)/g, (_m, d: string) => `cộng tám bốn, ${digitsGroupedVi(d.replace(/\D/g, ""))}`);
  s = s.replace(/(?<![\d.,/])0\d(?:[ .-]?\d){7,9}(?!\d)/g, (m) => digitsGroupedVi(m.replace(/\D/g, "")));
  s = s.replace(/(?<![\d.,/])(1[89]00)[ .-]?(\d{4})(?!\d)/g, (_m, a: string, b: string) => `${digitsVi(a)}, ${digitsVi(b)}`);
  return s;
}

/** Thứ, tháng, quý, thứ tự: "thứ 4" → "thứ tư", "tháng 4" → "tháng tư", "lần thứ 3" → "thứ ba". */
function calendar(s: string): string {
  s = s.replace(/(?<![\p{L}\p{N}])([Tt]hứ)\s+(\d{1,3})(?!\d|[.,]\d)/gu, (_m, w: string, n: string) => {
    const k = +n;
    return `${w} ${ORD[k] ?? numberToVi(k)}`;
  });
  s = s.replace(/(?<![\p{L}\p{N}])([Tt]háng)\s+(\d{1,2})(?!\d|[.,]\d|\/)/gu, (all, w: string, n: string) => (+n >= 1 && +n <= 12 ? `${w} ${viMonth(+n)}` : all));
  s = s.replace(/(?<![\p{L}\p{N}])([Qq]uý)\s+(\d)(?!\d|[.,]\d)/gu, (all, w: string, n: string) => (+n >= 1 && +n <= 4 ? `${w} ${viMonth(+n)}` : all));
  s = s.replace(/(?<![\p{L}\p{N}])CN(?![\p{L}\p{N}])/gu, "chủ nhật");
  return s;
}

function numbers(s: string): string {
  // Mã lỗi, cổng, mã số… (3–5 chữ số sau từ gợi ý) đọc từng chữ số: "lỗi 404" → "bốn không bốn", "cổng 8080".
  s = s.replace(/(?<![\p{L}\p{N}])((?:[Ll]ỗi|[Mm]ã(?: lỗi| số)?|[Cc]ổng|[Pp]ort|[Ee]rror|[Ss]tatus|HTTP|RTX|GTX|RX|GT|[Ss]ố hiệu)\s)(\d{3,5})(?![\p{L}\p{N}]|[.,]\d)/gu, (_m, w: string, d: string) => `${w}${digitsVi(d)}`);
  // Phân số / tỉ lệ: 1/2 → một phần hai; 3/5 → ba trên năm; 24/7 đã xử lý ở mục đặc biệt.
  s = s.replace(/(?<![\p{L}\p{N}/.,])(\d{1,3}(?:[.,]\d{1,2})?)\/(\d{1,3})(?![\p{L}\p{N}/])/gu, (_m, a: string, b: string) => {
    return FRACTIONS.has(`${a}/${b}`) ? `${numberToVi(a)} phần ${+b === 4 ? "tư" : numberToVi(b)}` : `${a} trên ${b}`;
  });
  s = s.replace(/#(\d+)/g, "số $1").replace(/(\d)\^(\d)/g, "$1 mũ $2").replace(/(\d)\s?\+\s?(?=\d)/g, "$1 cộng ").replace(/~\s?(?=\d)/g, "khoảng ");
  // Nhân: 1920x1080, 3 × 4; "10x" = 10 lần.
  s = s.replace(/(?<![\p{L}\p{N}])(\d+)\s?[x×]\s?(\d+)(?![\p{L}\p{N}])/gu, "$1 nhân $2");
  s = s.replace(/(\d)x(?![\p{L}\p{N}])/gu, "$1 lần");
  // Số có dấu: -5 → âm 5 (dấu trừ dính vào số, đứng sau khoảng trắng/đầu câu/mở ngoặc); +5 → cộng 5.
  s = s.replace(/(?<![\p{L}\p{N}.,)\]])[-−](?=\d)/gu, "âm ").replace(/(?<![\p{L}\p{N}.,)\]])\+(?=\d)/gu, "cộng ");
  // Khoảng số: 3-4 → 3 đến 4 (không đụng 3-4-5).
  // Trong câu có phép tính ("=") chỉ coi gạch dính liền là khoảng ("5 - 3 = 2" không thành "5 đến 3").
  const sep = s.includes("=") ? "[-–]" : "\\s?[-–]\\s?";
  s = s.replace(new RegExp(`(?<![\\d\\-–/.,])(${NUM})${sep}(${NUM})(?![\\d\\-–/]|[.,]\\d|\\s?[-–]\\s?\\d)`, "gu"), "$1 đến $2");
  // Số còn lại (không dính chữ cái hai bên).
  s = s.replace(new RegExp(`(?<![${L}.,])${NUM}(?![${L}])`, "gu"), (m) => numStrToVi(m.replace(/[.,]+$/, "")) + (/[.,]$/.test(m) ? m.slice(-1) : ""));
  return s;
}

// ───────────────────────────── Bước 11: từ ─────────────────────────────

const VOWELS = /[AEIOUY]/;
/** Một âm tiết tiếng Việt (không dấu): phụ âm đầu + vần + phụ âm cuối hợp lệ. */
const VI_SYLLABLE = /^(?:ngh|ng|gh|gi|kh|nh|ph|th|tr|ch|qu|[bcdghklmnprstvx])?[aeiouy]{1,3}(?:ch|ng|nh|c|m|n|p|t)?$/;
function wordToVi(tok: string): string {
  const c = lexCs.get(tok);
  if (c) return c;
  const l = lex.get(tok.toLowerCase());
  if (l) return l;
  if (!/^[A-Za-z0-9]+$/.test(tok)) {
    // Chữ HOA có dấu (CHÀO, ĐƯỢC) → viết thường để espeak không đánh vần.
    if (tok.length > 1 && tok === tok.toUpperCase() && tok !== tok.toLowerCase() && /\p{L}/u.test(tok) && /[^\u0000-\u007f]/.test(tok) && !/\d/.test(tok)) return tok.toLowerCase();
    return tok;
  }
  if (/^\d+$/.test(tok)) return tok;
  const ordm = /^(\d+)(?:st|nd|rd|th)$/.exec(tok);
  if (ordm) return `thứ ${ORD[+(ordm[1] ?? 0)] ?? numberToVi(ordm[1] ?? 0)}`;
  // Chữ + số dính nhau: mp3, x64, RTX4090, H264, i7, S3.
  if (/\d/.test(tok) && /[A-Za-z]/.test(tok)) {
    return (tok.match(/[A-Za-z]+|\d+/g) ?? [tok]).map((r) => {
      if (/^\d+$/.test(r)) return r.length <= 2 ? numberToVi(r) : digitsVi(r);
      return wordToVi(r) === r && r.length <= 4 ? spellEn(r) : wordToVi(r);
    }).join(" ");
  }
  // Một chữ hoa đứng riêng: tên chữ cái tiếng Việt (phương án A, vitamin C).
  if (tok.length === 1 && tok === tok.toUpperCase()) return spellVi(tok);
  // camelCase / PascalCase: tách từng phần rồi đọc từng phần (readFile → "read" + "phai").
  if (/[a-z][A-Z]/.test(tok)) return (tok.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? [tok]).map(wordToVi).join(" ");
  // VIẾT HOA toàn bộ: 2–4 chữ → đánh vần theo tên chữ cái tiếng Anh (CPU, SSD…); từ dài hoặc đọc được như từ → chữ thường.
  if (tok === tok.toUpperCase()) {
    // Viết hoa nhưng đọc được như MỘT âm tiết Việt (XONG, CHAO, THU) hoặc như từ (NASA) → chữ thường; còn lại là viết tắt kỹ thuật → đánh vần.
    if (tok.length >= 5) return VOWELS.test(tok) ? tok.toLowerCase() : spellEn(tok);
    if (tok.length >= 3 && VI_SYLLABLE.test(tok.toLowerCase())) return tok.toLowerCase();
    return /^[BCDFGHJKLMNPQRSTVWXZ][AEIOUY][BCDFGHJKLMNPQRSTVWXZ][AEIOUY]$/.test(tok) ? tok.toLowerCase() : spellEn(tok);
  }
  return tok;
}

function words(s: string): string {
  s = s.replace(ABBR_RE, (m) => abbr.get(m) ?? m);
  s = s.replace(/[\p{L}\p{N}_]+/gu, (tok) => {
    if (tok.includes("_")) return tok.split("_").filter(Boolean).map(wordToVi).join(" ");
    return wordToVi(tok);
  });
  return s;
}

// ───────────────────────────── Bước 12–13: ký hiệu, dấu ngắt ─────────────────────────────

function symbols(s: string): string {
  return s
    .replace(/\s*(?:->|=>|→|⇒|⟶)\s*/g, " sang ")
    .replace(/\s*(?:<-|←|⇐)\s*/g, " từ ")
    .replace(/\s*↔\s*/g, " hai chiều ")
    .replace(/≠/g, " khác ").replace(/≈/g, " xấp xỉ ").replace(/≤/g, " nhỏ hơn hoặc bằng ").replace(/≥/g, " lớn hơn hoặc bằng ")
    .replace(/\s=\s|(?<=[\p{L}\p{N}])=(?=[\p{L}\p{N}])/gu, " bằng ")
    .replace(/ < /g, " nhỏ hơn ").replace(/ > /g, " lớn hơn ")
    .replace(/±/g, " cộng trừ ").replace(/×/g, " nhân ").replace(/÷/g, " chia ").replace(/√/g, " căn ").replace(/∞/g, " vô cực ")
    .replace(/©/g, " bản quyền ").replace(/[®™]/g, "").replace(/§/g, " mục ")
    .replace(/(\d)\^(\d)/g, "$1 mũ $2")
    .replace(/(?<=[\p{L}\p{N}])\s?\+\s?(?=[\p{L}\p{N}])/gu, " cộng ").replace(/ \+ /g, " cộng ")
    .replace(/\s*&\s*/g, " và ")
    .replace(/#([\p{L}_][\p{L}\p{N}_]*)/gu, "thẻ $1").replace(/#/g, " thăng ")
    .replace(/[•▪‣]/g, ", ")
    .replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, " ")
    .replace(/(?<![\p{L}\p{N}])@([\p{L}_][\p{L}\p{N}_]*)/gu, "a còng $1").replace(/@/g, " a còng ")
    .replace(/%/g, " phần trăm ").replace(/‰/g, " phần nghìn ")
    .replace(/°/g, " độ ")
    .replace(/~\s?(?=\d)/g, "khoảng ").replace(/~/g, " ")
    .replace(/\*/g, " ").replace(/\\/g, " ").replace(/\^/g, " ")
    .replace(/(?<=[\p{L}\p{N}])\/(?=(?:tháng|năm|tuần|ngày|giờ|phút|giây|người|lần|máy|tệp)(?![\p{L}\p{N}]))/gu, " mỗi ")
    .replace(/(?<=[\p{L}\p{N}])\/(?=[\p{L}\p{N}])/gu, ", ")
    .replace(/\//g, " ")
    .replace(/_/g, " ")
    .replace(/[{}[\]<>]/g, " ")
    .replace(/[“”„‟«»‹›"]/g, " ")
    .replace(/(^|\s)['‘’]+|['‘’]+(?=\s|$)/g, "$1");
}

/** Ngắt nhịp: dấu ngoặc → dấu phẩy, gạch nối/dấu gạch dài → dấu phẩy, dọn dấu thừa, bảo đảm kết câu bằng dấu câu. */
function prosody(s: string): string {
  s = s
    .replace(/\s*\(\s*([^()]*?)\s*\)\s*/g, ", $1, ")
    .replace(/[()]/g, " ")
    .replace(/\s*(?:—|–|--+)\s*/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/\s+[:;]\s+/g, (m) => m.trim() + " ")
    // Từ nối đầu câu → thêm dấu phẩy ("Tuy nhiên mình…" → "Tuy nhiên, mình…").
    .replace(/(^|[.!?…]\s+)(Tuy nhiên|Ngoài ra|Ví dụ|Đầu tiên|Sau đó|Cuối cùng|Nhìn chung|Tóm lại|Hơn nữa|Mặt khác|Thứ nhất|Thứ hai|Thứ ba|Đồng thời)(?=\s+[\p{L}\p{N}])/gu, "$1$2,")
    // Từ nối giữa câu dài: "…nhưng…" cần ngắt hơi (chỉ khi phía trước đã có ≥ 4 từ và chưa có dấu ngắt).
    .replace(/((?:[^\s,.;:!?…]+\s+){4,}[^\s,.;:!?…]+)\s+(nhưng|tuy nhiên|vì vậy|do đó|bởi vì|trong khi|mặc dù|đồng thời)(?=\s)/gu, "$1, $2");
  // Dọn dấu: ", ,", " ,", ",.", ".,", khoảng trắng thừa.
  s = s
    .replace(/\s+([,.;:!?…])/g, "$1")
    .replace(/(?<![\p{L}\p{N}])(khoảng|phút|giờ|giây)\s+\1(?![\p{L}\p{N}])/giu, "$1")
    .replace(/([,;:])\s*([,;:])+/g, "$1")
    .replace(/,\s*([.!?…])/g, "$1")
    .replace(/^[\s,;:]+/, "")
    .replace(/([.!?…])\s*,/g, "$1")
    .replace(/([,;:])(?=[^\s\d])/g, "$1 ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  s = s.replace(/[,;:]+$/, "");
  if (s && !/[.!?…]$/.test(s)) s += ".";
  return s;
}

// ───────────────────────────── Cổng vào ─────────────────────────────

/** Chuẩn hóa đầy đủ cho giọng Piper tiếng Việt. */
export function normalizeViTts(text: string): string {
  let s = stripMarkup(text.normalize("NFC")).replace(/\r?\n+/g, ". ");
  s = shortcuts(s);
  for (const [re, to] of SPECIAL) s = s.replace(re, to as never);
  s = linkify(s).replace(/(?<![\p{L}\p{N}])(tệp|file|thư mục)\s+tệp(?![\p{L}\p{N}])/giu, "$1");
  s = dates(s);
  s = dottedVersions(s).replace(/(?<![\p{L}\p{N}])(phiên bản|bản|version)\s+phiên bản(?![\p{L}\p{N}])/giu, "$1");
  s = times(s);
  s = phones(s);
  s = money(s);
  s = units(s);
  s = calendar(s);
  s = numbers(s);
  s = words(s);
  s = symbols(s);
  s = prosody(s);
  return /^\p{Lu}/u.test(text.trimStart()) && /^\p{Ll}/u.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

// ── Tiếng Anh (nhẹ): giọng hệ điều hành/giọng Anh vốn đọc số và từ đúng; chỉ dọn ký hiệu, đường dẫn, URL, đơn vị. ──
const EN_UNITS: Array<[RegExp, string]> = [
  [/(\d)\s?km\/h\b/g, "$1 kilometers per hour"], [/(\d)\s?km\b/g, "$1 kilometers"], [/(\d)\s?cm\b/g, "$1 centimeters"], [/(\d)\s?mm\b/g, "$1 millimeters"],
  [/(\d)\s?kg\b/g, "$1 kilograms"], [/(\d)\s?TB\b/g, "$1 terabytes"], [/(\d)\s?GB\b/g, "$1 gigabytes"], [/(\d)\s?MB\b/g, "$1 megabytes"], [/(\d)\s?KB\b/g, "$1 kilobytes"],
  [/(\d)\s?GHz\b/g, "$1 gigahertz"], [/(\d)\s?MHz\b/g, "$1 megahertz"], [/(\d)\s?ms\b/g, "$1 milliseconds"], [/(\d)\s?fps\b/gi, "$1 frames per second"],
  [/(\d)\s?px\b/g, "$1 pixels"], [/(\d)\s?°\s?C\b/g, "$1 degrees Celsius"], [/(\d)\s?°\s?F\b/g, "$1 degrees Fahrenheit"], [/(\d)\s?°/g, "$1 degrees"],
  [/(\d)\s?(?:%)/g, "$1 percent"], [/\$\s?(\d[\d,]*(?:\.\d+)?)/g, "$1 dollars"], [/€\s?(\d[\d,]*(?:\.\d+)?)/g, "$1 euros"], [/(\d)\s?[kK](?![\p{L}\d])/gu, "$1 thousand"],
];
export function normalizeEnTts(text: string): string {
  let s = stripMarkup(text.normalize("NFC")).replace(/\r?\n+/g, ". ");
  s = s.replace(/\b(?:https?|ftp):\/\/([^\s/?#<>()]+)[^\s<>()]*|\bwww\.([^\s/?#<>()]+)[^\s<>()]*/gi, (_m, h1?: string, h2?: string) => `link to ${(h1 ?? h2 ?? "").replace(/^www\./i, "").replace(/[.,;:!?]+$/, "").replace(/\./g, " dot ")}`);
  s = s.replace(/(?<![\p{L}\p{N}._%+-])([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/gu, (_m, u: string, h: string) => `${u.replace(/\./g, " dot ")} at ${h.replace(/\./g, " dot ")}`);
  s = s.replace(/(?<![\p{L}\p{N}])[A-Za-z]:[\\/](?:[^\\/:*?"<>|\s]+[\\/])*[^\\/:*?"<>|\s]+/gu, (m) => `file ${(m.split(/[\\/]/).pop() ?? "").replace(/\./g, " dot ")}`);
  s = s.replace(/(?<![\p{L}\p{N}.])(?:~|\.{1,2})?\/?(?:[\p{L}\p{N}_.@-]+\/)+[\p{L}\p{N}_.@-]+(?![\p{L}\p{N}])/gu, (m) => (/^\d+(?:[./]\d+)*$/.test(m) ? m : `file ${(m.split("/").pop() ?? "").replace(/\./g, " dot ")}`));
  s = s.replace(/(?<![\p{L}\p{N}])[vV](\d+(?:\.\d+){1,3})(?![\p{L}\p{N}.])/gu, (_m, d: string) => `version ${d.replace(/\./g, " point ")}`);
  s = s.replace(/(?<![\d.])(\d+(?:\.\d+){2,})(?![\d.])/g, (_m, d: string) => d.replace(/\./g, " point "));
  for (const [re, to] of EN_UNITS) s = s.replace(re, to);
  s = s
    .replace(/\s*(?:->|=>|→|⇒)\s*/g, " to ").replace(/\s*&\s*/g, " and ").replace(/(?<=\S)\s?\+\s?(?=\S)/g, " plus ")
    .replace(/@/g, " at ").replace(/#(\d+)/g, "number $1").replace(/#/g, " hashtag ").replace(/~\s?(?=\d)/g, "about ").replace(/[~*\\^_]/g, " ")
    .replace(/\s*=\s*/g, " equals ").replace(/×/g, " times ").replace(/÷/g, " divided by ").replace(/≈/g, " approximately ")
    .replace(/(?<=[\p{L}\p{N}])\/(?=[\p{L}\p{N}])/gu, " slash ").replace(/\//g, " ")
    .replace(/[{}[\]<>]/g, " ").replace(/[“”„«»"]/g, " ");
  return prosody(s).replace(/\b(version)\s+version\b/gi, "$1");
}

/**
 * Cổng vào DUY NHẤT của mọi đường TTS (Piper trong main, giọng hệ điều hành trong renderer).
 *  - `raw` (AGENT_ISLAND_TTS_RAW=1): bỏ qua hoàn toàn, đọc nguyên văn.
 *  - `os`: giọng hệ điều hành tự đọc số/từ đúng ngôn ngữ của nó → chỉ dọn ký hiệu/markdown/emoji/URL/đường dẫn.
 */
export function prepareForSpeech(text: string, lang: TtsLang = "vi", opt: PrepareOptions = {}): string {
  if (opt.raw) return text.trim();
  if (opt.os) return lightClean(text, lang);
  return lang === "en" ? normalizeEnTts(text) : normalizeViTts(text);
}

function lightClean(text: string, lang: TtsLang): string {
  let s = stripMarkup(text.normalize("NFC")).replace(/\r?\n+/g, ". ");
  s = lang === "vi" ? linkify(s) : s.replace(/\b(?:https?|ftp):\/\/([^\s/?#<>()]+)[^\s<>()]*/gi, (_m, h: string) => `link ${h}`);
  return prosody(symbolsLight(s));
}
const symbolsLight = (s: string) => s.replace(/\s*(?:->|=>|→|⇒)\s*/g, " → ").replace(/[*_~`\\^]/g, " ").replace(/[{}[\]<>]/g, " ");

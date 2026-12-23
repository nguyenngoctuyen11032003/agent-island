/** Phần thuần của launcher: hiểu câu gõ vào (tính toán, hẹn giờ, giao việc cho agent, tìm web, loại file) và chấm điểm khớp tên. */

/* ------------------------------------------------------------ Tính toán */

type Tok = { t: "num"; v: number } | { t: "op"; v: string } | { t: "id"; v: string };

const FUNCS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10, exp: Math.exp,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };

/** Cách đọc số có MỘT dấu chấm và đúng 3 chữ số sau nó ("12.500"): phần thập phân (kiểu Anh) hay nhóm nghìn (kiểu Việt). */
export type Dot3 = "decimal" | "thousands";
const DOT3 = /^[1-9]\d{0,2}\.\d{3}$/;
/** Câu có số nhập nhằng kiểu "12.500" không? Trả số đầu tiên như vậy (để giao diện nói rõ đã hiểu thế nào). */
export const ambiguousNumber = (q: string): string | null => (q.match(/\d[\d.,]*/g) ?? []).find((x) => DOT3.test(x)) ?? null;

/**
 * Một cụm chữ số có dấu chấm/phẩy → số; null nếu nhóm sai ("1,23,456"), không đoán bừa.
 * Có cả hai dấu: dấu SAU CÙNG là dấu thập phân ("1.234,5", "1,234.5"). Một dấu lặp lại: nhóm nghìn.
 * Một dấu phẩy với đúng 3 chữ số sau và không mở đầu bằng 0 là nhóm nghìn ("1,000"); còn lại là dấu thập phân ("1,23456", "0,125").
 */
function parseNumeral(raw: string, dot3: Dot3): number | null {
  const plain = (x: string): number | null => (/^(\d+\.?\d*|\.\d+)$/.test(x) ? Number(x) : null);
  const grouped = (x: string, sep: "." | ","): string | null => (new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(x) ? x.split(sep).join("") : null);
  const dots = raw.split(".").length - 1, commas = raw.split(",").length - 1;
  if (dots && commas) {
    const dec = raw.lastIndexOf(".") > raw.lastIndexOf(",") ? "." : ",", k = raw.lastIndexOf(dec);
    const int = grouped(raw.slice(0, k), dec === "." ? "," : ".");
    return int === null ? null : plain(`${int}.${raw.slice(k + 1)}`);
  }
  if (commas > 1 || dots > 1) { const g = grouped(raw, commas ? "," : "."); return g === null ? null : Number(g); }
  if (commas) return /^[1-9]\d{0,2},\d{3}$/.test(raw) ? Number(raw.replace(",", "")) : plain(raw.replace(",", "."));
  return dot3 === "thousands" && DOT3.test(raw) ? Number(raw.replace(".", "")) : plain(raw);
}

function tokenize(src: string, dot3: Dot3): Tok[] | null {
  let s = src.toLowerCase().replace(/×/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-");
  // "1 000 000": khoảng trắng nhóm nghìn thì gộp; hai số đứng cạnh nhau ("10 5*2") thì không phải phép tính, đừng dính thành 105.
  s = s.replace(/(?<=\d)[ \u00a0](?=\d{3}(?!\d))/g, "");
  if (/[\d.,]\s+[\d.,]/.test(s)) return null;
  s = s.replace(/\s+/g, "");
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.,]/.test(s[j]!)) j++;
      const v = parseNumeral(s.slice(i, j), dot3);
      if (v === null) return null;
      out.push({ t: "num", v });
      i = j;
    } else if (/[a-z]/.test(c)) {
      let j = i;
      while (j < s.length && /[a-z]/.test(s[j]!)) j++;
      const id = s.slice(i, j);
      if (id === "x") out.push({ t: "op", v: "*" }); else out.push({ t: "id", v: id });
      i = j;
    } else if ("+-*/^%()x".includes(c)) {
      out.push({ t: "op", v: c === "x" ? "*" : c });
      i++;
    } else return null;
  }
  return out;
}

/**
 * Tính biểu thức bằng bộ phân tích đệ quy (KHÔNG dùng eval/Function). Trả null nếu không phải phép tính hợp lệ.
 * Hỗ trợ + - * / ^ %, ngoặc, hàm (sqrt, sin…), pi, e, "x" như dấu nhân, "15% của 200", dấu "=" gõ thừa ở cuối.
 * Cộng/trừ phần trăm theo cách của máy tính cầm tay: "200+10%" = 220 (không phải 200,1).
 */
export function calculate(src: string, dot3: Dot3 = "decimal"): number | null {
  const toks = tokenize(src.trim().replace(/\s*=$/, "").replace(PCT_OF, "%*"), dot3);
  if (!toks || toks.length === 0) return null;
  let pos = 0;
  const peek = () => toks[pos];
  const eat = (v?: string) => { const t = toks[pos]; if (t && t.t === "op" && (v === undefined || t.v === v)) { pos++; return true; } return false; };
  let depth = 0;
  const fail = () => { throw new Error("x"); };

  const primary = (): number => {
    const t = peek();
    if (!t) return fail() as never;
    if (t.t === "num") { pos++; return t.v; }
    if (t.t === "id") {
      pos++;
      if (t.v in CONSTS) return CONSTS[t.v]!;
      const f = FUNCS[t.v];
      if (!f || !eat("(")) return fail() as never;
      if (++depth > 20) fail();
      const v = expr();
      if (!eat(")")) fail();
      depth--;
      return f(v);
    }
    if (eat("(")) {
      if (++depth > 20) fail();
      const v = expr();
      if (!eat(")")) fail();
      depth--;
      return v;
    }
    return fail() as never;
  };
  const unary = (): number => { if (eat("-")) return -unary(); if (eat("+")) return unary(); return power(); };
  const power = (): number => { const b = primary(); let v = b; if (eat("^")) v = Math.pow(b, unary()); while (eat("%")) v = v / 100; return v; };
  /** Số hạng vừa đọc là một phần trăm trần ("10%"), không kèm nhân/chia. */
  let pct = false;
  const term = (): number => {
    let v = unary();
    const last = toks[pos - 1];
    let single = !!last && last.t === "op" && last.v === "%";
    for (;;) {
      if (eat("*")) { v *= unary(); single = false; }
      else if (eat("/")) { v /= unary(); single = false; }
      else { pct = single; return v; }
    }
  };
  // Sai số nhị phân khi hiệu gần 0 ("0.3-0.1-0.2" = -2.8e-17): là 0. Số nguyên thì không đụng tới.
  const near0 = (r: number, a: number, b: number) => (!Number.isInteger(r) && Math.abs(r) < 1e-14 * Math.max(Math.abs(a), Math.abs(b)) ? 0 : r);
  const expr = (): number => {
    let v = term(), base = !pct;
    for (;;) {
      const sign = eat("+") ? 1 : eat("-") ? -1 : 0;
      if (!sign) { pct = false; return v; }
      const x = term(), d = sign * (pct && base ? v * x : x);
      base ||= !pct;
      v = near0(v + d, v, d);
    }
  };
  try {
    const v = expr();
    if (pos !== toks.length || !Number.isFinite(v)) return null;
    return v;
  } catch { return null; }
}

/** "15% của 200", "15% of 200": phần trăm CỦA một số. */
const PCT_OF = /%\s*(?:của|cua|of)\s+/giu;
/** Ngày viết bằng số ("2026-12-23", "23/12/2026"): không phải phép trừ/chia. */
const DATE_LIKE = /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}([/-])\d{1,2}\1\d{4})$/;

/** Câu gõ có thật sự là phép tính (có toán tử hoặc hàm), không phải một con số trần hay một từ? */
export function looksLikeMath(q: string): boolean {
  const s = q.trim().replace(PCT_OF, "%*");
  if (!s || DATE_LIKE.test(s) || !/[0-9]|pi|\be\b/i.test(s)) return false;
  if (!/[-+*/^%×÷x(]|sqrt|sin|cos|tan|log|ln|abs|round|floor|ceil|exp/i.test(s.replace(/^-/, ""))) return false;
  if (/[a-wyz]{3,}/i.test(s.replace(/sqrt|sin|cos|tan|log|ln|abs|round|floor|ceil|exp|pi/gi, ""))) return false;
  return true;
}

export function formatNumber(v: number): string {
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
  return String(Number(v.toPrecision(12)));
}

/* -------------------------------------------------------------- Hẹn giờ */

/** "5 min", "5m", "1h30", "1h 30m", "90s", "pomodoro", "timer 10", "hẹn giờ 5 phút" → số phút (có thể lẻ). */
export function parseTimer(q: string, focusMinutes = 25): { minutes: number; label: string } | null {
  const s = q.trim().toLowerCase();
  if (/^(pomodoro|focus|tập trung)$/.test(s)) return { minutes: focusMinutes, label: "Pomodoro" };
  const body = s.replace(/^(timer|hẹn giờ|hen gio|đặt giờ|đếm ngược|dem nguoc|alarm)\s+/, "");
  const prefixed = body !== s;
  if (/^(?:nửa|nua)\s+(?:tiếng|tieng|giờ|gio)$/.test(body)) return { minutes: 30, label: formatDuration(30) };
  const half = /^(\d+)\s*(?:h|giờ|gio|tiếng|tieng)\s*(?:rưỡi|ruoi)$/.exec(body);
  if (half && +half[1]! < 10) { const minutes = +half[1]! * 60 + 30; return { minutes, label: formatDuration(minutes) }; }
  const m = /^(?:(\d+(?:[.,]\d+)?)(?!\d)\s*(?:h|hr|hrs|hour|hours|giờ|gio|tiếng|tieng)\s*)?(?:(\d+(?:[.,]\d+)?)(?!\d)\s*(?:m|min|mins|minute|minutes|phút|phut|p)?\s*)?(?:(\d+(?:[.,]\d+)?)(?!\d)\s*(?:s|sec|secs|second|seconds|giây|giay)\s*)?$/.exec(body);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  const n = (x?: string) => (x ? Number(x.replace(",", ".")) : 0);
  // "1h30": số trần ngay sau giờ là phút. "5" trần: chỉ nhận khi có tiền tố "timer".
  const bareNumberOnly = !!m[2] && !m[1] && !m[3] && !/[a-zàáạảãâăđêôơưíìòóùúý]/.test(body);
  if (bareNumberOnly && !prefixed) return null;
  const minutes = n(m[1]) * 60 + n(m[2]) + n(m[3]) / 60;
  if (!Number.isFinite(minutes) || minutes < 1 / 6 || minutes > 600) return null;
  return { minutes, label: formatDuration(minutes) };
}

export function formatDuration(minutes: number): string {
  // Tính theo GIÂY rồi mới tách (tránh "1h60" khi phút lẻ làm tròn lên 60); dưới 1 giờ hiện cả giây lẻ ("1′30″"), từ 1 giờ làm tròn phút.
  const total = Math.round(minutes * 60);
  if (total < 60) return `${total}s`;
  if (total >= 3600) {
    const mins = Math.round(total / 60), h = Math.floor(mins / 60), m = mins % 60;
    return `${h}h${m ? String(m).padStart(2, "0") : ""}`;
  }
  const m = Math.floor(total / 60), sec = total % 60;
  return sec ? `${m}′${String(sec).padStart(2, "0")}″` : `${m}′`;
}

/* ----------------------------------------------------- Agent, web, loại */

export function parseAgent(q: string): { agent: "claude" | "codex"; task: string } | null {
  const m = /^(claude|codex)\s+(\S[\s\S]*)$/i.exec(q.trim());
  return m ? { agent: m[1]!.toLowerCase() as "claude" | "codex", task: m[2]!.trim() } : null;
}

export function parseWeb(q: string): string | null {
  const m = /^(?:g|web|\?|google|search|tìm)\s+(\S[\s\S]*)$/i.exec(q.trim());
  return m ? m[1]!.trim() : null;
}

export const searchUrl = (q: string) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`;

export type FileKind = "images" | "videos" | "music" | "docs" | "archives" | "code";

const KIND_EXT: Record<FileKind, string[]> = {
  images: ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "heic", "tif", "tiff", "ico", "avif"],
  videos: ["mp4", "mkv", "mov", "avi", "webm", "wmv", "m4v"],
  music: ["mp3", "wav", "flac", "m4a", "ogg", "aac", "wma"],
  docs: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "odt", "csv", "rtf"],
  archives: ["zip", "rar", "7z", "tar", "gz"],
  code: ["ts", "tsx", "js", "jsx", "py", "rs", "go", "java", "cs", "cpp", "c", "h", "json", "html", "css"],
};
const KIND_WORDS: Record<string, FileKind> = {
  images: "images", image: "images", photos: "images", photo: "images", pictures: "images", ảnh: "images", hình: "images",
  videos: "videos", video: "videos", phim: "videos",
  music: "music", songs: "music", audio: "music", nhạc: "music",
  docs: "docs", documents: "docs", document: "docs", "tài liệu": "docs",
  archives: "archives", zips: "archives", code: "code",
};
export const kindOfExt = (ext: string): FileKind | null => {
  const e = ext.toLowerCase();
  for (const k of Object.keys(KIND_EXT) as FileKind[]) if (KIND_EXT[k].includes(e)) return k;
  return null;
};

/** "images", "videos mèo", "ảnh du lịch" → loại + phần tên còn lại. */
export function parseKind(q: string): { kind: FileKind; rest: string } | null {
  const s = q.trim();
  const m = /^(tài liệu|\S+)(?:\s+(.*))?$/.exec(s);
  const kind = m && KIND_WORDS[m[1]!.toLowerCase()];
  return kind ? { kind, rest: (m![2] ?? "").trim() } : null;
}

/* ---------------------------------------------------------- Chấm điểm */

/** Bỏ dấu tiếng Việt và hạ chữ thường để "nhac" khớp "Nhạc". */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

/** Điểm khớp tên với truy vấn (0 = không khớp). Khớp đủ mọi từ của truy vấn. */
export function score(name: string, query: string): number {
  return scoreFolded(fold(name), fold(query).trim());
}

/** Như `score` nhưng cả hai đã được `fold` sẵn (chỉ mục giữ sẵn tên đã fold để khỏi fold lại mỗi lần gõ). */
export function scoreFolded(n: string, q: string): number {
  if (!q) return 1;
  return scoreWords(n, q, q.split(/\s+/).filter(Boolean));
}

const SEP_CHARS = " \t\n\r\f\v._-()[]";
const isSep = (c: string) => SEP_CHARS.includes(c);

/** `n` có một TỪ (tách bởi khoảng trắng . _ - ( ) [ ]) bắt đầu bằng `w` không? Không cấp phát, tương đương split + startsWith. */
function hasWordStart(n: string, w: string): boolean {
  let i = n.indexOf(w);
  while (i !== -1) {
    if (i === 0 || isSep(n[i - 1]!)) return true;
    i = n.indexOf(w, i + 1);
  }
  return false;
}

/** Lõi chấm điểm; `qs` là các từ của truy vấn đã tách sẵn (searchScored tách một lần cho cả trăm nghìn mục). */
export function scoreWords(n: string, q: string, qs: readonly string[]): number {
  if (!q) return 1;
  if (n === q) return 100;
  if (n.startsWith(q)) return 85;
  let total = 0;
  for (const w of qs) {
    // Từ chứa ký tự phân tách không thể là "đầu một từ" của tên: chỉ còn nhánh "chứa".
    if (!/[._\-()[\]]/.test(w) && hasWordStart(n, w)) total += 60;
    else if (n.includes(w)) total += 40;
    else if (qs.length === 1 && isSubsequence(w, n) && w.length >= 3) total += 15;
    else return 0;
  }
  return Math.round(total / qs.length) - Math.min(10, Math.floor(n.length / 20));
}

export function isSubsequence(q: string, s: string): boolean {
  let pos = -1;
  for (let k = 0; k < q.length; k++) { pos = s.indexOf(q[k]!, pos + 1); if (pos < 0) return false; }
  return true;
}

export { KIND_EXT };

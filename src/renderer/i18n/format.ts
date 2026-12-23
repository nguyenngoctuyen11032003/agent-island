/**
 * Định dạng theo vùng và số ít/số nhiều (Prompt 16.4). Hàm THUẦN, không phụ thuộc React/Electron; dùng `Intl` có sẵn của Chromium/Node.
 *
 * - `localeOf(lang)`: mã vùng cho Intl (vi → vi-VN, en → en-US; ngôn ngữ thêm bằng JSON tự đăng ký ở locales.ts).
 * - `plural(lang, n, forms)`: chọn dạng theo `Intl.PluralRules` (tiếng Việt chỉ có `other`; tiếng Anh `one`/`other`; ngôn ngữ khác có thể có few/many…).
 * - `interp(template, vars, lang)`: thay `{tên}` và cú pháp số nhiều kiểu ICU rút gọn
 *     "{n, plural, one {# group} other {# groups}}"   (# = số đã định dạng theo vùng; bắt buộc có nhánh `other`).
 * - `formatNumber/Percent/Currency/Date/Time/DateTime/Relative/List/Bytes`: bộ định dạng được nhớ lại (tạo Intl.* tốn kém).
 * Lỗi định dạng (giá trị lạ, vùng không hỗ trợ) không bao giờ ném: trả chuỗi dễ đọc nhất có thể.
 */

export type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";
export type PluralForms = Partial<Record<PluralCategory, string>> & { other: string };

/** Mã vùng cho các ngôn ngữ đã biết. `registerLocaleTag` thêm cái mới (ngôn ngữ cộng đồng đóng góp). */
const TAGS: Record<string, string> = { vi: "vi-VN", en: "en-US" };
export function registerLocaleTag(lang: string, tag: string): void { if (/^[a-z]{2,3}$/.test(lang) && tag.length <= 20) TAGS[lang] = tag; }
export const localeOf = (lang: string): string => TAGS[lang] ?? TAGS.en!;

const cache = new Map<string, unknown>();
function memo<T>(key: string, make: () => T): T {
  let v = cache.get(key) as T | undefined;
  if (v === undefined) { v = make(); if (cache.size > 200) cache.clear(); cache.set(key, v); }
  return v;
}
const safe = <T>(f: () => T, fallback: T): T => { try { return f(); } catch { return fallback; } };

// ---------------------------------------------------------------- số ít / số nhiều

export function pluralCategory(lang: string, n: number): PluralCategory {
  const rules = memo(`pr:${lang}`, () => safe(() => new Intl.PluralRules(localeOf(lang)), new Intl.PluralRules("en-US")));
  return rules.select(Number.isFinite(n) ? n : 0) as PluralCategory;
}

/** Dạng đúng với số `n` ("1 nhóm"/"2 nhóm", "1 group"/"2 groups"). Thiếu dạng của loại đó thì dùng `other`. */
export function plural(lang: string, n: number, forms: PluralForms): string {
  return forms[pluralCategory(lang, n)] ?? forms.other;
}

// ---------------------------------------------------------------- số, tiền, tỉ lệ

export function formatNumber(lang: string, n: number, opts?: Intl.NumberFormatOptions): string {
  if (!Number.isFinite(n)) return String(n);
  const key = `nf:${lang}:${JSON.stringify(opts ?? {})}`;
  return safe(() => memo(key, () => new Intl.NumberFormat(localeOf(lang), opts)).format(n), String(n));
}
/** 0.256 → "26%" (en) / "26 %" (vi tuỳ ICU). */
export const formatPercent = (lang: string, ratio: number, digits = 0): string =>
  formatNumber(lang, ratio, { style: "percent", maximumFractionDigits: digits, minimumFractionDigits: digits });
/** Tiền tệ theo mã ISO 4217 ("VND", "USD"); mã sai → số kèm mã. */
export const formatCurrency = (lang: string, n: number, currency: string): string =>
  /^[A-Z]{3}$/.test(currency) ? formatNumber(lang, n, { style: "currency", currency }) : `${formatNumber(lang, n)} ${currency}`;

/** Dung lượng: 1536 → "1,5 KB" (vi) / "1.5 KB" (en). Đơn vị nhị phân (1024). */
export function formatBytes(lang: string, bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${formatNumber(lang, v, { maximumFractionDigits: i === 0 ? 0 : v < 10 ? 1 : 0 })} ${units[i]}`;
}

// ---------------------------------------------------------------- ngày giờ

export type DateInput = number | Date;
const toDate = (d: DateInput): Date | null => { const x = d instanceof Date ? d : new Date(d); return Number.isNaN(x.getTime()) ? null : x; };
function dtf(lang: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  // Độ lệch giờ hiện tại nằm trong khóa: người dùng đổi múi giờ của máy thì không dùng lại bộ định dạng cũ.
  return memo(`df:${lang}:${new Date().getTimezoneOffset()}:${JSON.stringify(opts)}`, () => safe(() => new Intl.DateTimeFormat(localeOf(lang), opts), new Intl.DateTimeFormat("en-US", opts)));
}
export const formatDate = (lang: string, d: DateInput, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string => { const x = toDate(d); return x ? safe(() => dtf(lang, opts).format(x), x.toISOString().slice(0, 10)) : ""; };
export const formatTime = (lang: string, d: DateInput, opts: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" }): string => { const x = toDate(d); return x ? safe(() => dtf(lang, opts).format(x), x.toISOString().slice(11, 16)) : ""; };
export const formatDateTime = (lang: string, d: DateInput, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" }): string => { const x = toDate(d); return x ? safe(() => dtf(lang, opts).format(x), x.toISOString()) : ""; };

/** Mốc tương đối ("5 phút trước", "in 2 hours"): chọn đơn vị lớn nhất mà |giá trị| ≥ 1. `now` truyền vào để test được. */
export function formatRelative(lang: string, at: DateInput, now: DateInput = Date.now()): string {
  const a = toDate(at), b = toDate(now);
  if (!a || !b) return "";
  const sec = Math.round((a.getTime() - b.getTime()) / 1000);
  const abs = Math.abs(sec);
  const [unit, div]: [Intl.RelativeTimeFormatUnit, number] = abs < 60 ? ["second", 1] : abs < 3600 ? ["minute", 60] : abs < 86400 ? ["hour", 3600] : abs < 86400 * 30 ? ["day", 86400] : abs < 86400 * 365 ? ["month", 86400 * 30] : ["year", 86400 * 365];
  const rtf = memo(`rt:${lang}`, () => safe(() => new Intl.RelativeTimeFormat(localeOf(lang), { numeric: "auto" }), new Intl.RelativeTimeFormat("en-US", { numeric: "auto" })));
  return rtf.format(Math.round(sec / div), unit);
}

/** "A, B và C" / "A, B, and C". */
export function formatList(lang: string, items: readonly string[], type: "conjunction" | "disjunction" = "conjunction"): string {
  const lf = memo(`lf:${lang}:${type}`, () => safe(() => new Intl.ListFormat(localeOf(lang), { style: "long", type }), new Intl.ListFormat("en-US", { style: "long", type })));
  return lf.format(items);
}

// ---------------------------------------------------------------- nội suy chuỗi

export type Vars = Readonly<Record<string, string | number>>;
const PLURAL_HEAD = /^\s*([A-Za-z_][\w]*)\s*,\s*plural\s*,/;

/** Đọc một khối `{ … }` cân ngoặc bắt đầu ở `from` (ký tự tại `from` là "{"). Trả chỉ số của "}" khớp, hoặc -1. */
function closeAt(s: string, from: number): number {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/** Các nhánh `one {…} other {…}` của một khối plural (phần sau "plural,"). */
function parseBranches(body: string): Partial<Record<string, string>> {
  const out: Partial<Record<string, string>> = {};
  let i = 0;
  while (i < body.length) {
    const m = /\s*(=\d+|zero|one|two|few|many|other)\s*\{/y;
    m.lastIndex = i;
    const r = m.exec(body);
    if (!r) break;
    const open = i + r[0].length - 1;
    const close = closeAt(body, open);
    if (close < 0) break;
    out[r[1]!] = body.slice(open + 1, close);
    i = close + 1;
  }
  return out;
}

/**
 * Thay biến trong mẫu chuỗi. `{x}` → giá trị (số được định dạng theo vùng khi `lang` có). Khối `{n, plural, …}` chọn nhánh theo số `n`
 * ("=0", "=1" ưu tiên hơn loại plural; "#" trong nhánh = n). Biến thiếu giữ nguyên `{x}` (lộ lỗi thay vì ẩn).
 */
export function interp(template: string, vars?: Vars, lang = "en"): string {
  if (!vars || template.indexOf("{") < 0) return template;
  let out = "";
  let i = 0;
  while (i < template.length) {
    const c = template[i]!;
    if (c !== "{") { out += c; i++; continue; }
    const end = closeAt(template, i);
    if (end < 0) { out += template.slice(i); break; }
    const inner = template.slice(i + 1, end);
    const head = PLURAL_HEAD.exec(inner);
    if (head) {
      const raw = vars[head[1]!];
      const n = typeof raw === "number" ? raw : Number(raw);
      const branches = parseBranches(inner.slice(head[0].length));
      const pick = Number.isFinite(n) ? (branches[`=${n}`] ?? branches[pluralCategory(lang, n)] ?? branches.other) : branches.other;
      out += pick === undefined ? template.slice(i, end + 1) : interp(pick.replace(/#/g, Number.isFinite(n) ? formatNumber(lang, n) : "#"), vars, lang);
    } else {
      const name = inner.trim();
      out += Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : template.slice(i, end + 1);
    }
    i = end + 1;
  }
  return out;
}

/** Tên biến dùng trong mẫu (cả `{x}` lẫn `{n, plural, …}` và biến lồng trong nhánh). Dùng cho kiểm tra vi/en khớp biến. */
export function varsOf(template: string): string[] {
  const found = new Set<string>();
  const walk = (s: string): void => {
    let i = 0;
    while (i < s.length) {
      if (s[i] !== "{") { i++; continue; }
      const end = closeAt(s, i);
      if (end < 0) return;
      const inner = s.slice(i + 1, end);
      const head = PLURAL_HEAD.exec(inner);
      if (head) {
        found.add(head[1]!);
        for (const b of Object.values(parseBranches(inner.slice(head[0].length)))) if (b) walk(b);
      } else if (/^\s*[A-Za-z_][\w]*\s*$/.test(inner)) found.add(inner.trim());
      i = end + 1;
    }
  };
  walk(template);
  return [...found].sort();
}

/** Mẫu có khối plural hợp lệ (có nhánh `other`, cân ngoặc)? Trả danh sách lỗi (rỗng = tốt). */
export function pluralProblems(template: string): string[] {
  const problems: string[] = [];
  let i = 0;
  while (i < template.length) {
    if (template[i] !== "{") { i++; continue; }
    const end = closeAt(template, i);
    if (end < 0) { problems.push("ngoặc { không đóng"); break; }
    const inner = template.slice(i + 1, end);
    const head = PLURAL_HEAD.exec(inner);
    if (head) {
      const b = parseBranches(inner.slice(head[0].length));
      if (b.other === undefined) problems.push(`{${head[1]}, plural} thiếu nhánh "other"`);
    }
    i = end + 1;
  }
  return problems;
}

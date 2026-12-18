/**
 * Kiểm tra chuỗi giao diện (Prompt 16.4, kiểm CI "thiếu bản dịch"). Hàm THUẦN: nhận từ điển/mã nguồn đã đọc sẵn, trả danh sách vấn đề.
 * Dùng bởi `scripts/i18n-check.mjs` (dòng lệnh/CI) và `tests/i18n/*` (vitest).
 *
 * Luật cho MỖI từ điển { vi, en }:
 *  1. vi và en có CÙNG tập khóa (thiếu/thừa là lỗi). Với namespace tra bằng "ns.khóa" thì khóa không được chứa dấu chấm (`dotKeyProblems`).
 *  2. Không chuỗi rỗng/chỉ khoảng trắng.
 *  3. Biến `{x}` (kể cả trong khối plural) khớp hai ngôn ngữ; khối plural có nhánh `other` và cân ngoặc.
 *  4. Chuỗi en không còn nguyên văn tiếng Việt có dấu (quên dịch); chuỗi vi/en giống hệt nhau chỉ cảnh báo (warn) vì có chữ chung (tên riêng, "OK").
 * Và cho tệp ngôn ngữ thêm bằng JSON (xem locales.ts) so với bộ gốc: thiếu khóa, thừa khóa, biến lệch.
 */
import { pluralProblems, varsOf } from "./format";

export type DictPair = { vi: Readonly<Record<string, string>>; en: Readonly<Record<string, string>> };
export type Severity = "error" | "warn";
export interface Problem { sev: Severity; where: string; key: string; kind: string; detail: string }

const VI_DIACRITIC = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
/** Từ/cụm tiếng Anh ngắn có thể giống hệt giữa hai ngôn ngữ mà không phải lỗi (không cảnh báo). */
const SAME_OK = /^(?:[\p{Lu}\d][\p{L}\d.&+/_()-]*(?:\s+[\p{Lu}\d][\p{L}\d.&+/_()-]*)*|[^\p{L}]*)$/u;

export const isDictPair = (v: unknown): v is DictPair => {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const flat = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x) && Object.values(x as object).every((s) => typeof s === "string");
  return flat(o.vi) && flat(o.en);
};

/** Tìm mọi từ điển { vi, en } trong các export của một module (default, dict, ns, CORE…). */
export function dictsOfModule(mod: Record<string, unknown>): Array<{ name: string; dict: DictPair }> {
  const out: Array<{ name: string; dict: DictPair }> = [];
  for (const [name, v] of Object.entries(mod)) if (isDictPair(v)) out.push({ name, dict: v });
  return out;
}

export function checkDict(where: string, d: DictPair): Problem[] {
  const p: Problem[] = [];
  const add = (sev: Severity, key: string, kind: string, detail: string) => p.push({ sev, where, key, kind, detail });
  const vi = d.vi as Record<string, string>, en = d.en as Record<string, string>;
  for (const k of Object.keys(vi)) if (!(k in en)) add("error", k, "missing-en", "có trong vi, thiếu trong en");
  for (const k of Object.keys(en)) if (!(k in vi)) add("error", k, "missing-vi", "có trong en, thiếu trong vi");
  for (const k of Object.keys(vi)) {
    const a = vi[k], b = en[k];
    if (a === undefined || b === undefined) continue;
    if (!a.trim()) add("error", k, "empty-vi", "chuỗi vi rỗng");
    if (!b.trim()) add("error", k, "empty-en", "chuỗi en rỗng");
    if (!a.trim() || !b.trim()) continue;
    const va = varsOf(a), vb = varsOf(b);
    if (va.join(",") !== vb.join(",")) add("error", k, "vars", `biến lệch: vi {${va.join(", ")}} ≠ en {${vb.join(", ")}}`);
    for (const [lang, s] of [["vi", a], ["en", b]] as const) for (const m of pluralProblems(s)) add("error", k, "plural", `${lang}: ${m}`);
    if (a === b) {
      if (VI_DIACRITIC.test(b) && !SAME_OK.test(b)) add("error", k, "untranslated-en", "chuỗi en giống hệt vi và có dấu tiếng Việt (quên dịch)");
      else if (!SAME_OK.test(a) && /\p{L}{3}\s+\p{L}{2}/u.test(a)) add("warn", k, "same-text", "vi và en giống hệt nhau (kiểm tra quên dịch)");
    }
  }
  return p;
}

/** Khóa của namespace tra bằng "ns.khóa" không được chứa dấu chấm (sẽ bị cắt nhầm). Một số bảng phẳng riêng (settings-i18n) cố ý dùng dấu chấm nên không áp. */
export function dotKeyProblems(where: string, d: DictPair): Problem[] {
  return Object.keys(d.vi).filter((k) => k.includes(".")).map((k) => ({ sev: "error" as const, where, key: k, kind: "bad-key", detail: "khóa chứa dấu chấm (xung đột với cú pháp ns.khóa)" }));
}

// ---------------------------------------------------------------- tệp ngôn ngữ thêm bằng JSON

/** Bộ gốc phẳng: khóa "ns.khóa" (hoặc khóa gốc không tiền tố) → { vi, en }. */
export type FlatBase = Readonly<Record<string, { vi: string; en: string }>>;

/** Dựng bộ gốc phẳng từ CORE (khóa trần) + NAMESPACES ("ns.khóa") + các từ điển riêng đã đăng ký trong `extra` ("tên.khóa"). */
export function flatBaseOf(core: DictPair, namespaces: Record<string, DictPair>, extra: Record<string, DictPair> = {}): FlatBase {
  const out: Record<string, { vi: string; en: string }> = {};
  for (const [k, v] of Object.entries(core.vi)) out[k] = { vi: v, en: core.en[k] ?? v };
  for (const [ns, d] of Object.entries({ ...namespaces, ...extra })) for (const [k, v] of Object.entries(d.vi)) out[`${ns}.${k}`] = { vi: v, en: d.en[k] ?? v };
  return out;
}

export interface LocaleFile { meta: { code: string; name: string; tag?: string }; strings: Record<string, string> }

export function checkLocaleFile(file: unknown, base: FlatBase): Problem[] {
  const p: Problem[] = [];
  const add = (sev: Severity, key: string, kind: string, detail: string) => p.push({ sev, where: "locale", key, kind, detail });
  if (!file || typeof file !== "object") return [{ sev: "error", where: "locale", key: "", kind: "shape", detail: "tệp không phải đối tượng JSON" }];
  const f = file as Partial<LocaleFile>;
  const code = f.meta?.code;
  if (typeof code !== "string" || !/^[a-z]{2,3}$/.test(code)) add("error", "meta.code", "meta", 'cần "meta.code" là mã ISO 639-1/2 chữ thường (vd "fr")');
  else if (code === "vi" || code === "en") add("error", "meta.code", "meta", "vi và en là ngôn ngữ gốc, không đặt lại bằng JSON");
  if (typeof f.meta?.name !== "string" || !f.meta.name.trim()) add("error", "meta.name", "meta", 'cần "meta.name" (tên ngôn ngữ viết bằng chính ngôn ngữ đó)');
  const strings = f.strings;
  if (!strings || typeof strings !== "object") { add("error", "strings", "shape", 'cần đối tượng "strings"'); return p; }
  for (const k of Object.keys(base)) if (!(k in strings)) add("error", k, "missing", "thiếu bản dịch");
  for (const [k, v] of Object.entries(strings)) {
    const b = base[k];
    if (!b) { add("warn", k, "extra", "khóa không có trong bộ gốc (bị bỏ qua)"); continue; }
    if (typeof v !== "string" || !v.trim()) { add("error", k, "empty", "chuỗi rỗng hoặc không phải chuỗi"); continue; }
    if (varsOf(v).join(",") !== varsOf(b.en).join(",")) add("error", k, "vars", `biến lệch: {${varsOf(v).join(", ")}} ≠ gốc {${varsOf(b.en).join(", ")}}`);
    for (const m of pluralProblems(v)) add("error", k, "plural", m);
  }
  return p;
}

// ---------------------------------------------------------------- quét chuỗi viết cứng trong JSX

export interface Hardcoded { line: number; kind: "text" | "attr"; text: string }

/**
 * Từ được phép đứng một mình trong JSX mà không qua i18n: tên riêng/sản phẩm, tên ngôn ngữ viết bằng chính nó (nút chọn ngôn ngữ),
 * thuật ngữ kỹ thuật không dịch. Khớp theo toàn chuỗi (không phân biệt hoa/thường).
 */
const ALLOW = new RegExp("^(?:" + [
  "agent island", "claude(?: code)?", "codex", "windows", "google", "microsoft", "telegram", "zalo", "teams", "outlook", "slack", "discord", "obs",
  "tiếng việt", "english", "vietnamese", "cli", "api(?: key)?", "url", "json", "ok", "pin", "dock", "hook(?:s)?", "markdown", "wi-fi", "usb", "vs ?code", "esc", "enter", "tab", "shift", "ctrl", "alt", "space", "home", "end", "del", "backspace", "win", "liquid glass",
].join("|") + ")$", "i");

/** Quét MỘT tệp .tsx: văn bản nằm giữa thẻ JSX và thuộc tính aria-label/title/placeholder/alt có chữ viết cứng (không qua t()). */
export function scanHardcoded(source: string): Hardcoded[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const lineAt = (i: number) => code.slice(0, i).split("\n").length;
  const out: Hardcoded[] = [];
  const natural = (t: string) => /\p{L}{3}/u.test(t) && !/^[,:?/.;&|()=[\]\-+*]/.test(t) && !ALLOW.test(t);
  // Văn bản giữa thẻ: ">chữ<", trước ">" không phải khoảng trắng/=/- (loại so sánh, mũi tên, kiểu generic).
  for (const m of code.matchAll(/(?<=[^\s=\-])>([^<>{}=();&|]*[\p{L}][^<>{}=();&|]*)</gu)) {
    const t = m[1]!.replace(/\s+/g, " ").trim();
    if (natural(t)) out.push({ line: lineAt(m.index), kind: "text", text: t });
  }
  for (const m of code.matchAll(/\b(aria-label|title|placeholder|alt)="([^"{}]+)"/g)) {
    const t = m[2]!.trim();
    if (natural(t) && !/^(?:https?|wss?):\/\//.test(t) && !/^[\w.-]+(?:\.exe)?(?:,\s*[\w.-]+)*$/.test(t)) out.push({ line: lineAt(m.index), kind: "attr", text: `${m[1]}="${t}"` });
  }
  return out;
}

// ---------------------------------------------------------------- nghi vấn số nhiều

/**
 * Chuỗi tiếng Anh có số đứng trước danh từ số nhiều mà KHÔNG dùng khối plural ("{n} items", "{count} sessions"):
 * với n = 1 sẽ thành "1 items". Chỉ là gợi ý (heuristic): trả danh sách để người xem.
 */
export function pluralSuspects(en: Record<string, string>): Array<{ key: string; text: string }> {
  const out: Array<{ key: string; text: string }> = [];
  for (const [key, text] of Object.entries(en)) {
    if (text.includes(", plural,")) continue;
    if (/\{(?:n|count|total|m|t|k|num)\}\s+(?:[a-z-]+\s+)?[a-z]{3,}s\b(?!')/i.test(text) && !/\{(?:n|count|total|m|t|k|num)\}\s+(?:of|on|in|at|to|is|was|has|was)\b/i.test(text)) out.push({ key, text });
  }
  return out;
}

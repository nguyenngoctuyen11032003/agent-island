/**
 * Mô hình tìm kiếm của trang Cài đặt (M7, Prompt 16.3). THUẦN: không React, không DOM, test được trực tiếp.
 * - `foldVi`: bỏ dấu tiếng Việt (và mọi dấu kết hợp), "đ" → "d", chữ thường: "Phím tắt" khớp "phim tat".
 * - `searchSettings`: tìm theo nhãn + mô tả + từ khóa + tên mục; MỌI từ của truy vấn phải khớp (AND).
 * - `splitHighlight`: cắt một chuỗi gốc thành đoạn "có đánh dấu / không" theo truy vấn (vị trí tính trên chuỗi GỐC, có dấu).
 * - `shouldFilter`: IME-safe, không lọc khi đang gõ dở bằng bộ gõ (composition).
 */

const MARKS = /[̀-ͯ]/g;

/** Bỏ dấu + hạ chữ thường. Giữ nguyên độ dài khi chuỗi đã là ASCII. */
export function foldVi(s: string): string {
  return s.normalize("NFD").replace(MARKS, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();
}

/** Như foldVi nhưng trả thêm bảng ánh xạ: map[i] = chỉ số (UTF-16) trong chuỗi GỐC của ký tự thứ i ở chuỗi đã bỏ dấu. */
export function foldWithMap(s: string): { folded: string; map: number[] } {
  let folded = "";
  const map: number[] = [];
  let i = 0;
  for (const ch of s) {
    const f = foldVi(ch);
    for (let k = 0; k < f.length; k++) map.push(i);
    folded += f;
    i += ch.length;
  }
  return { folded, map };
}

/** Tách truy vấn thành các từ (đã bỏ dấu, bỏ khoảng trắng thừa). */
export function tokenize(query: string): string[] {
  return foldVi(query).split(/\s+/).filter(Boolean);
}

/** Chuỗi thành khóa neo ổn định (dùng cho data-sid và id mục tìm kiếm). */
export function slug(s: string): string {
  return foldVi(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x";
}

export interface SearchEntry {
  /** Duy nhất trong toàn chỉ mục. */
  id: string;
  /** Trang chứa mục (id trang trong Cài đặt). */
  page: string;
  /** Tên nhóm/thẻ chứa mục (hiện làm dòng phụ trong kết quả). */
  section?: string;
  label: string;
  desc?: string;
  keywords?: string[];
  /** Mục kỹ thuật: chỉ tìm thấy khi bật chế độ Nâng cao. */
  advanced?: boolean;
  /** Khóa neo của hàng (data-sid) để nhảy tới và đánh dấu; trống = chỉ mở trang. */
  anchor?: string;
}

export type HitField = "label" | "keywords" | "section" | "desc";
export interface SearchHit { entry: SearchEntry; score: number; field: HitField }
export interface SearchResult { hits: SearchHit[]; /** Số kết quả bị ẩn vì là mục nâng cao (để gợi ý bật chế độ Nâng cao). */ hiddenAdvanced: number }

interface Prepared { label: string; words: string[]; keywords: string; section: string; desc: string }
const cache = new WeakMap<SearchEntry, Prepared>();
function prep(e: SearchEntry): Prepared {
  let p = cache.get(e);
  if (!p) {
    const label = foldVi(e.label);
    p = { label, words: label.split(/[^a-z0-9]+/).filter(Boolean), keywords: foldVi((e.keywords ?? []).join(" ")), section: foldVi(e.section ?? ""), desc: foldVi(e.desc ?? "") };
    cache.set(e, p);
  }
  return p;
}

/** Điểm một từ trên một mục; 0 = không khớp. Nhãn > từ khóa > tên mục > mô tả. */
function scoreToken(p: Prepared, tok: string): { score: number; field: HitField } {
  if (p.label === tok) return { score: 12, field: "label" };
  if (p.words.some((w) => w.startsWith(tok))) return { score: 8, field: "label" };
  if (p.label.includes(tok)) return { score: 5, field: "label" };
  if (p.keywords.includes(tok)) return { score: 4, field: "keywords" };
  if (p.section.includes(tok)) return { score: 2, field: "section" };
  if (p.desc.includes(tok)) return { score: 1, field: "desc" };
  return { score: 0, field: "desc" };
}

export function searchSettings(entries: readonly SearchEntry[], query: string, opts: { advanced: boolean; limit?: number } = { advanced: false }): SearchResult {
  const toks = tokenize(query);
  if (!toks.length) return { hits: [], hiddenAdvanced: 0 };
  const hits: Array<SearchHit & { i: number }> = [];
  let hiddenAdvanced = 0;
  entries.forEach((entry, i) => {
    const p = prep(entry);
    let total = 0;
    let best: { score: number; field: HitField } = { score: 0, field: "desc" };
    for (const tok of toks) {
      const s = scoreToken(p, tok);
      if (!s.score) return; // AND: thiếu một từ là loại
      total += s.score;
      if (s.score > best.score) best = s;
    }
    if (entry.advanced && !opts.advanced) { hiddenAdvanced++; return; }
    hits.push({ entry, score: total, field: best.field, i });
  });
  hits.sort((a, b) => b.score - a.score || a.i - b.i);
  const limit = opts.limit ?? 50;
  return { hits: hits.slice(0, limit).map(({ i: _i, ...h }) => h), hiddenAdvanced };
}

export interface Piece { text: string; hit: boolean }
/** Cắt `text` thành các đoạn; đoạn khớp một từ truy vấn (không phân biệt dấu) có hit=true. Ghép lại bằng nối chuỗi luôn ra đúng `text`. */
export function splitHighlight(text: string, query: string): Piece[] {
  const toks = tokenize(query);
  if (!toks.length || !text) return [{ text, hit: false }];
  const { folded, map } = foldWithMap(text);
  const mark = new Array<boolean>(text.length).fill(false);
  for (const tok of toks) {
    let from = 0;
    for (;;) {
      const at = folded.indexOf(tok, from);
      if (at < 0) break;
      const start = map[at]!;
      const last = at + tok.length - 1;
      const endOrig = (last + 1 < map.length ? map[last + 1]! : text.length);
      for (let k = start; k < endOrig; k++) mark[k] = true;
      from = at + Math.max(1, tok.length);
    }
  }
  const out: Piece[] = [];
  let cur = "";
  let curHit = mark[0] ?? false;
  for (let k = 0; k < text.length; k++) {
    if (mark[k] !== curHit) { out.push({ text: cur, hit: curHit }); cur = ""; curHit = mark[k]!; }
    cur += text[k];
  }
  if (cur) out.push({ text: cur, hit: curHit });
  return out;
}

/** IME: đang gõ dở (composition) thì giữ kết quả cũ, không lọc theo chuỗi chưa chốt. */
export function shouldFilter(composing: boolean): boolean { return !composing; }

/** Tìm kiếm văn bản đơn giản cho ghi chú (M8). Thuần: bỏ dấu tiếng Việt, không phân biệt hoa/thường, mọi từ phải khớp. */

/** Bỏ dấu, đ→d, chữ thường. */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();
}

export interface Searchable { title: string; tags: string[]; app?: string; body: string }

/** Tách câu tìm thành các từ (tối đa 8 từ, mỗi từ ≤ 80 ký tự). */
export function queryTerms(q: string): string[] {
  return foldText(q).split(/\s+/).filter(Boolean).slice(0, 8).map((t) => t.slice(0, 80));
}

/**
 * Mọi từ phải khớp ở đâu đó (tiêu đề, thẻ, tên ứng dụng, thân). Từ bắt đầu bằng `#` chỉ khớp thẻ (theo tiền tố).
 * Câu tìm rỗng → khớp tất cả.
 */
export function matchesQuery(q: string, n: Searchable): boolean {
  const terms = queryTerms(q);
  if (terms.length === 0) return true;
  const title = foldText(n.title);
  const tags = n.tags.map(foldText);
  const app = foldText(n.app ?? "");
  const body = foldText(n.body);
  return terms.every((t) => {
    if (t.startsWith("#")) { const k = t.slice(1); return k.length > 0 && tags.some((g) => g.startsWith(k)); }
    return title.includes(t) || app.includes(t) || tags.some((g) => g.includes(t)) || body.includes(t);
  });
}

/** Đoạn trích quanh chỗ khớp đầu tiên trong thân (một dòng, ≤ `max` ký tự). Không khớp → đầu thân. */
export function snippet(body: string, q: string, max = 120): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const t = queryTerms(q).find((x) => !x.startsWith("#"));
  const chars = Array.from(flat);
  // foldText có thể đổi độ dài (tổ hợp dấu): gấp từng ký tự và nhớ ký tự gốc của mỗi vị trí để chỉ số khớp bản gốc.
  let folded = "";
  const origin: number[] = [];
  chars.forEach((c, ci) => { const f = foldText(c) || c; for (let k = 0; k < f.length; k++) origin.push(ci); folded += f; });
  let at = 0;
  if (t) {
    const i = folded.indexOf(t);
    if (i > 0) at = Math.max(0, (origin[i] ?? 0) - 30);
  }
  const out = chars.slice(at, at + max).join("");
  return (at > 0 ? "…" : "") + out + (at + max < chars.length ? "…" : "");
}

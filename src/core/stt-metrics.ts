/**
 * Số đo độ chính xác nhận dạng giọng nói tiếng Việt (thuần, không I/O): chuẩn hoá chữ → WER / CER / tỉ lệ giữ từ khoá.
 * Dùng cho `scripts/stt-bench.mjs` (đo cấu hình nhận dạng trước/sau) — không chạy whisper ở đây.
 *
 * Chuẩn hoá để so sánh công bằng giữa "chữ chuẩn" và chữ whisper trả về:
 *  - chữ thường, NFC, bỏ dấu câu;
 *  - số viết bằng chữ số ↔ chữ ("15" = "mười lăm", "1,5" = "một phẩy năm", "20%" = "hai mươi phần trăm", "9h30" = "chín giờ ba mươi");
 *  - gộp vài biến thể đọc đồng nghĩa giữa các vùng miền (lẻ/linh, ngàn/nghìn, mốt/một, lăm/năm) — hai phía đều gộp nên không thiên vị.
 * WER có dấu (đúng chính tả) và WER không dấu (nghe đúng âm nhưng sai dấu) được tính riêng.
 */

const DIGIT = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

/** 0 … 999 999 999 999 → chữ tiếng Việt (đọc số đếm thông thường). */
export function numberToVi(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 999_999_999_999) return String(n);
  if (n < 10) return DIGIT[n]!;
  const parts: string[] = [];
  const groups: Array<[number, string]> = [[1e9, "tỷ"], [1e6, "triệu"], [1e3, "nghìn"], [1, ""]];
  let rest = n;
  let started = false;
  for (const [unit, name] of groups) {
    const g = Math.floor(rest / unit);
    rest -= g * unit;
    if (g === 0) continue;
    parts.push(`${hundreds(g, started)}${name ? " " + name : ""}`.trim());
    started = true;
  }
  return parts.join(" ");
}

/** Đọc một nhóm 1–999; `full` = có nhóm lớn hơn phía trước (đọc "không trăm", "linh"). */
function hundreds(g: number, full: boolean): string {
  const h = Math.floor(g / 100), t = Math.floor((g % 100) / 10), u = g % 10;
  const out: string[] = [];
  if (h > 0 || full) out.push(`${DIGIT[h]} trăm`);
  if (t === 0) { if (u > 0) out.push(h > 0 || full ? `linh ${DIGIT[u]}` : DIGIT[u]!); }
  else if (t === 1) { out.push("mười"); if (u > 0) out.push(DIGIT[u]!); }
  else { out.push(`${DIGIT[t]} mươi`); if (u > 0) out.push(DIGIT[u]!); }
  return out.join(" ");
}

const digitsOneByOne = (s: string) => [...s].map((c) => DIGIT[Number(c)]).join(" ");

/** Bỏ dấu tiếng Việt (và đ → d). */
export function stripDiacritics(s: string): string {
  return s.normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFC");
}

const VARIANT: Record<string, string> = { lẻ: "linh", ngàn: "nghìn", mốt: "một", lăm: "năm", tư: "bốn" };

/**
 * Vị trí dấu thanh kiểu cũ/mới (hoà/hòa, thuỷ/thủy, khoẻ/khỏe) là cùng một cách viết: dồn dấu về nguyên âm đầu (oa, oe, uy).
 * Không dồn khi nguyên âm đầu của "qu" (quý) — cả hai phía đều qua cùng phép biến đổi nên vẫn khớp.
 */
export function canonTone(s: string): string {
  return s.normalize("NFD").replace(/([ou])([aey])([\u0300\u0301\u0303\u0309\u0323])/g, "$1$3$2").normalize("NFC");
}

/** Chuẩn hoá để so sánh (xem đầu tệp). Trả chuỗi các từ cách nhau một dấu cách. */
export function normalizeVi(input: string): string {
  let t = canonTone(input.toLowerCase());
  // Dấu chấm/cách ngăn hàng nghìn kiểu Việt: "1.250.000", "1. 250. 000" → 1250000.
  t = t.replace(/\b\d{1,3}(?:\.\s?\d{3})+\b/g, (m) => m.replace(/[.\s]/g, ""));
  // Số điện thoại: bỏ dấu cách/chấm giữa các nhóm, rồi đọc từng chữ số.
  t = t.replace(/\b0\d{2,3}[ .]?\d{3}[ .]?\d{3,4}\b/g, (m) => ` ${digitsOneByOne(m.replace(/[ .]/g, ""))} `);
  t = t.replace(/(\d{1,2})\s*[:h]\s*(\d{2})\b/g, "$1 giờ $2").replace(/(\d{1,2})\s*h\b/g, "$1 giờ");
  t = t.replace(/(\d{1,2})\/(\d{1,2})(?!\d)/g, "$1 tháng $2");
  t = t.replace(/(\d+)\s*%/g, "$1 phần trăm");
  t = t.replace(/(\d+)[,.](\d+)/g, (_m, a: string, b: string) => `${a} phẩy ${b.length > 1 || b.startsWith("0") ? digitsOneByOne(b) : b}`);
  t = t.replace(/\d+/g, (m) => ` ${m.length > 1 && m.startsWith("0") ? digitsOneByOne(m) : numberToVi(Number(m))} `);
  t = t.replace(/[^\p{L}\p{M}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
  return t.split(" ").map((w) => VARIANT[w] ?? w).join(" ");
}

/** Khoảng cách sửa (Levenshtein) giữa hai dãy. */
export function editDistance<T>(a: readonly T[], b: readonly T[]): number {
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

export interface ErrCount { edits: number; refLen: number }
const words = (s: string) => (s ? s.split(" ") : []);

/** Lỗi theo từ, có dấu (chính tả đúng). */
export function werCount(ref: string, hyp: string): ErrCount {
  const r = words(normalizeVi(ref));
  return { edits: editDistance(r, words(normalizeVi(hyp))), refLen: r.length };
}
/** Lỗi theo từ, bỏ dấu (nghe đúng âm, sai dấu không tính). */
export function werCountNoTone(ref: string, hyp: string): ErrCount {
  const r = words(stripDiacritics(normalizeVi(ref)));
  return { edits: editDistance(r, words(stripDiacritics(normalizeVi(hyp)))), refLen: r.length };
}
/** Lỗi theo ký tự (bỏ khoảng trắng thừa), có dấu. */
export function cerCount(ref: string, hyp: string): ErrCount {
  const r = [...normalizeVi(ref)];
  return { edits: editDistance(r, [...normalizeVi(hyp)]), refLen: r.length };
}

export const rate = (e: ErrCount) => (e.refLen ? e.edits / e.refLen : 0);
export function sumCounts(list: ErrCount[]): ErrCount {
  return list.reduce((a, c) => ({ edits: a.edits + c.edits, refLen: a.refLen + c.refLen }), { edits: 0, refLen: 0 });
}

/** Từ khoá có trong chữ nhận được không (bỏ dấu, không phân biệt hoa thường, theo ranh giới từ). */
export function termHit(term: string, hyp: string): boolean {
  const key = stripDiacritics(normalizeVi(term));
  if (!key) return true;
  return ` ${stripDiacritics(normalizeVi(hyp))} `.includes(` ${key} `);
}
/** Tỉ lệ từ khoá giữ được (0..1) và danh sách bị mất. */
export function termRecall(terms: readonly string[], hyp: string): { hit: number; total: number; missed: string[] } {
  const missed = terms.filter((t) => !termHit(t, hyp));
  return { hit: terms.length - missed.length, total: terms.length, missed };
}

/** Phân vị p (0..1) của danh sách số (nội suy tuyến tính); 0 nếu rỗng. */
export function percentile(xs: readonly number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const k = (s.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(k), hi = Math.ceil(k);
  return s[lo]! + (s[hi]! - s[lo]!) * (k - lo);
}

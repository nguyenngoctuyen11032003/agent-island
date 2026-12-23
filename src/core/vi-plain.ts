/**
 * Câu gõ KHÔNG DẤU ("tat nhac di") — THUẦN. Mẫu câu lệnh chỉ viết một lần, có dấu; câu không có dấu nào thì so với bản bỏ dấu của chính mẫu đó.
 * Câu đã có dấu luôn so với mẫu có dấu, nên "tất nhạc" không thành "tắt nhạc".
 */

/** Bỏ dấu tiếng Việt (đ → d), giữ nguyên mọi ký tự khác kể cả cú pháp biểu thức chính quy. */
export const plainVi = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
/** Câu có ít nhất một chữ mang dấu. */
export const isToned = (s: string): boolean => /[\u00c0-\u024f\u1ea0-\u1ef9]/.test(s.normalize("NFC"));

const cache = new Map<RegExp, RegExp>();
/** Mẫu hợp với câu này: chính nó khi câu có dấu, bản không dấu (dựng một lần) khi câu gõ không dấu. */
export function patternFor(text: string): (re: RegExp) => RegExp {
  if (isToned(text)) return (re) => re;
  return (re) => {
    let p = cache.get(re);
    if (!p) cache.set(re, (p = new RegExp(plainVi(re.source), re.flags)));
    return p;
  };
}

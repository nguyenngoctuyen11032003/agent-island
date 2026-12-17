/**
 * Chia sẻ cấu trúc (structural sharing) cho bản chụp trạng thái đẩy từ main (A8-09): nhánh nào không đổi giá trị thì GIỮ NGUYÊN
 * tham chiếu cũ, nên React.memo / so sánh `===` ở các thành phần con thấy "không đổi" và khỏi render lại cả cây.
 * Chỉ xử lý object thuần và mảng (dữ liệu JSON qua IPC); mọi thứ khác so bằng `Object.is`.
 */
const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (v === null || typeof v !== "object") return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

export function shareStructure<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(prev)) return next;
    const out = next.map((x, i) => (i < prev.length ? shareStructure(prev[i], x) : x));
    return (out.length === prev.length && out.every((x, i) => x === prev[i]) ? prev : out) as T;
  }
  if (isPlain(next)) {
    if (!isPlain(prev)) return next;
    const nk = Object.keys(next);
    const out: Record<string, unknown> = {};
    let same = nk.length === Object.keys(prev).length;
    for (const k of nk) {
      const v = shareStructure(prev[k], next[k]);
      out[k] = v;
      if (same && (!(k in prev) || v !== prev[k])) same = false;
    }
    return (same ? prev : out) as T;
  }
  return next;
}

/** So sánh nông hai object/mảng (một cấp): dùng làm `isEqual` cho selector trả object mới mỗi lần. */
export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

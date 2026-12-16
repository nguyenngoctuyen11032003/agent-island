/**
 * SemVer 2.0 tối giản (đủ cho cập nhật): đọc "X.Y.Z[-pre][+build]", cho phép tiền tố "v", bỏ qua build metadata.
 * Thuần, không phụ thuộc Node/Electron. Sai dạng → null (parse) hoặc ném lỗi (compare).
 */
export interface SemVer { major: number; minor: number; patch: number; pre: Array<string | number> }

const MAX_LEN = 128;
const NUM = "(0|[1-9]\\d{0,14})";
const IDENT = "(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)";
const RE = new RegExp(`^v?${NUM}\\.${NUM}\\.${NUM}(?:-(${IDENT}(?:\\.${IDENT})*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`);

export function parse(v: string): SemVer | null {
  if (typeof v !== "string" || v.length === 0 || v.length > MAX_LEN) return null;
  const m = RE.exec(v);
  if (!m) return null;
  const pre = m[4] ? m[4].split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [];
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre };
}

const sign = (n: number): -1 | 0 | 1 => (n < 0 ? -1 : n > 0 ? 1 : 0);

function must(v: string): SemVer {
  const p = parse(v);
  if (!p) throw new Error(`Phiên bản không hợp lệ: ${String(v).slice(0, 40)}`);
  return p;
}

/** -1 nếu a < b, 0 nếu bằng (bỏ qua build), 1 nếu a > b. */
export function compare(a: string, b: string): -1 | 0 | 1 {
  const x = must(a), y = must(b);
  for (const k of ["major", "minor", "patch"] as const) if (x[k] !== y[k]) return sign(x[k] - y[k]);
  if (!x.pre.length || !y.pre.length) return sign(y.pre.length - x.pre.length); // không có pre > có pre
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    if (typeof p === "number" && typeof q === "number") return sign(p - q);
    if (typeof p === "number") return -1; // số < chữ
    if (typeof q === "number") return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

export function isPrerelease(v: string): boolean {
  return (parse(v)?.pre.length ?? 0) > 0;
}

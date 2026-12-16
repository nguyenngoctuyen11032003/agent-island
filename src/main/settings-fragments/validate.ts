/** Hàm kiểm tra dùng chung cho validate() của các mảnh cài đặt. Luôn trả giá trị hợp lệ, không ném lỗi. */

export const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);

export const int = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};

export const str = (v: unknown, max: number, d: string): string => (typeof v === "string" ? v.slice(0, max) : d);

export const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : d);

export const strList = (v: unknown, maxItems: number, maxLen: number, d: string[]): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, maxItems).map((x) => x.slice(0, maxLen)) : d;

export const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

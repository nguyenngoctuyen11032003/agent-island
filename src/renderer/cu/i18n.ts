// Tra chuỗi nhẹ cho riêng namespace "cu" (cửa sổ overlay không nên nạp toàn bộ i18n.ts). Khóa dạng "cu.<khóa>" như t() chung.
import cu from "../i18n/cu";

export type CuLang = "vi" | "en";
export type CuT = (k: string) => string;
type Dict = Record<string, string | undefined>;

export function makeCuT(lang: CuLang | string): CuT {
  const l: CuLang = lang === "en" ? "en" : "vi";
  return (k) => {
    const kk = k.startsWith("cu.") ? k.slice(3) : k;
    return (cu[l] as Dict)[kk] ?? (cu.vi as Dict)[kk] ?? k;
  };
}

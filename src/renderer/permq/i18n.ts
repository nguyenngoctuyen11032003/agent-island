import { useContext, useMemo } from "react";
import dict from "../i18n/permq";
import { LangContext, type Lang } from "../i18n";

export type PqKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
/** Hàm tra chuỗi "permq"; thuần để test không cần React. */
export type Tq = (k: PqKey, vars?: Vars) => string;

/** Chèn biến {n}, {t}… vào chuỗi. Biến thiếu giữ nguyên chỗ trống. */
export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra thẳng từ dict: chạy được ngoài React và trước khi người tích hợp đăng ký namespace "permq". Thiếu bản dịch → tiếng Việt → chính khóa. */
export function makeTq(lang: Lang): Tq {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}

export function useTq(): { lang: Lang; t: Tq } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTq(lang), [lang]);
  return { lang, t };
}

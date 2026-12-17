import { useContext, useMemo } from "react";
import dict from "../i18n/perm";
import { LangContext, type Lang } from "../i18n";

export type PermKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
/** Hàm tra chuỗi "perm". Các view/hàm thuần nhận kiểu này để test không cần React. */
export type Tp = (k: PermKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra thẳng từ dict: chạy được ngoài React và trước khi người tích hợp đăng ký namespace "perm" vào i18n.ts. */
export function makeTp(lang: Lang): Tp {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}

export function usePt(): { lang: Lang; t: Tp } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTp(lang), [lang]);
  return { lang, t };
}

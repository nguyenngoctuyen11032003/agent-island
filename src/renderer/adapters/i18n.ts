import { useContext, useMemo } from "react";
import dict from "../i18n/adapters";
import { LangContext, type Lang } from "../i18n";

export type AdpKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
/** Hàm tra chuỗi "adapters"; thành phần thuần nhận kiểu này nên test không cần React. */
export type Ta = (k: AdpKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra theo khóa động (vd `caps.limitation` = "adapters.limit_codex"): thiếu → null. */
export function taMaybe(lang: Lang, k: string, vars?: Vars): string | null {
  const key = k.startsWith("adapters.") ? k.slice("adapters.".length) : k;
  const s = (dict[lang] as Record<string, string>)[key] ?? (dict.vi as Record<string, string>)[key];
  return s === undefined ? null : fmt(s, vars);
}

/** Tra thẳng từ dict: chạy được ngoài React và trước khi người tích hợp đăng ký namespace "adapters" vào i18n.ts. */
export function makeTa(lang: Lang): Ta {
  return (k, vars) => taMaybe(lang, k, vars) ?? k;
}

export function useTa(): { lang: Lang; t: Ta } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTa(lang), [lang]);
  return { lang, t };
}

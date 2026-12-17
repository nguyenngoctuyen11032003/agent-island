import { useContext, useMemo } from "react";
import dict from "../i18n/ent";
import { LangContext, type Lang } from "../i18n";

export type EntKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
/** Hàm tra chuỗi "ent"; các hàm/giao diện thuần nhận kiểu này để test không cần React. */
export type Te = (k: EntKey, vars?: Vars) => string;

/** Chèn biến {n}, {name}… vào chuỗi. Biến thiếu giữ nguyên chỗ trống. */
export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra theo khóa động (cd_*, hud_*, …): thiếu → null để chỗ gọi có phương án dự phòng. */
export function teMaybe(lang: Lang, k: string, vars?: Vars): string | null {
  const s = (dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k];
  return s === undefined ? null : fmt(s, vars);
}

/** Tra thẳng từ dict: chạy được ngoài React và trước khi người tích hợp đăng ký namespace "ent" vào i18n.ts. */
export function makeTe(lang: Lang): Te {
  return (k, vars) => teMaybe(lang, k, vars) ?? k;
}

export function useTe(): { lang: Lang; t: Te } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTe(lang), [lang]);
  return { lang, t };
}

// Tra chuỗi "agentx" (vùng M6-session). Đọc thẳng từ dict nên chạy được ngoài React và trước khi người tích hợp đăng ký namespace vào i18n.ts.
import { useContext, useMemo } from "react";
import dict from "../i18n/agentx";
import { LangContext, type Lang } from "../i18n";

export type AxKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
/** Hàm tra chuỗi; các hàm/giao diện thuần nhận kiểu này để test không cần React. */
export type Te = (k: AxKey, vars?: Vars) => string;

/** Chèn biến {n}, {name}… vào chuỗi. Biến thiếu giữ nguyên chỗ trống. */
export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra theo khóa động (focus_<mã>…): thiếu → null để chỗ gọi có phương án dự phòng. */
export function teMaybe(lang: Lang, k: string, vars?: Vars): string | null {
  const s = (dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k];
  return s === undefined ? null : fmt(s, vars);
}

export function makeTe(lang: Lang): Te {
  return (k, vars) => teMaybe(lang, k, vars) ?? k;
}

export function useTe(): { lang: Lang; te: Te } {
  const lang = useContext(LangContext);
  const te = useMemo(() => makeTe(lang), [lang]);
  return { lang, te };
}

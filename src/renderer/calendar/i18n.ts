import { useContext } from "react";
import dict from "../i18n/calendar";
import { LangContext, type Lang } from "../i18n";

export type CalKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tc = (k: CalKey, vars?: Vars) => string;

/** Chèn biến {n}, {title}… vào chuỗi. Biến thiếu giữ nguyên chỗ trống. */
export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra theo khóa động (mã giai đoạn, trạng thái, lỗi…): thiếu → null để chỗ gọi có phương án dự phòng. */
export function tcMaybe(lang: Lang, k: string, vars?: Vars): string | null {
  const s = (dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k];
  return s === undefined ? null : fmt(s, vars);
}

/** Hàm tra chuỗi "calendar" có biến; chạy được cả ngoài React (cài đặt truyền `lang`). */
export function makeTc(lang: Lang): Tc {
  return (k, vars) => tcMaybe(lang, k, vars) ?? k;
}

export function useTc(): { lang: Lang; t: Tc } {
  const lang = useContext(LangContext);
  return { lang, t: makeTc(lang) };
}

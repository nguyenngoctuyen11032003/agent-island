import { useContext } from "react";
import dict from "../i18n/inbox";
import { LangContext, type Lang } from "../i18n";

export type InboxKey = keyof typeof dict.vi;

/** Chèn biến {n}, {source}… vào chuỗi. Biến thiếu giữ nguyên chỗ trống. */
export function fmt(s: string, vars?: Record<string, string | number>): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra chuỗi "inbox" thẳng từ dict (chạy được cả trước khi người tích hợp đăng ký namespace vào i18n.ts). */
export function ti(lang: Lang, k: InboxKey, vars?: Record<string, string | number>): string {
  return fmt((dict[lang] as Record<string, string>)[k] ?? dict.vi[k] ?? k, vars);
}

/** Tra theo khóa động (mã lý do, trạng thái nguồn…): thiếu → null để gọi chỗ khác có phương án dự phòng. */
export function tiMaybe(lang: Lang, k: string, vars?: Record<string, string | number>): string | null {
  const s = (dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k];
  return s === undefined ? null : fmt(s, vars);
}

export function useTi() {
  const lang = useContext(LangContext);
  return { lang, t: (k: InboxKey, vars?: Record<string, string | number>) => ti(lang, k, vars), maybe: (k: string, vars?: Record<string, string | number>) => tiMaybe(lang, k, vars) };
}

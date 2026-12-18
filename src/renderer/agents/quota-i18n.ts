// Tra chuỗi "quota" (khối Hạn mức). Đọc thẳng từ dict nên chạy được ngoài React; cùng kiểu với agents/i18n.ts.
import { useContext, useMemo } from "react";
import dict from "../i18n/quota";
import { LangContext, type Lang } from "../i18n";
import { fmt, type Vars } from "./i18n";

export type QKey = keyof typeof dict.vi;
export type Tq = (k: QKey, vars?: Vars) => string;

export function makeTq(lang: Lang): Tq {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}

export function useTq(): { lang: Lang; tq: Tq } {
  const lang = useContext(LangContext);
  const tq = useMemo(() => makeTq(lang), [lang]);
  return { lang, tq };
}

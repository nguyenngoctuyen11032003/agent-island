import { useContext, useMemo } from "react";
import { LangContext } from "../i18n";
import { makeTr, type RemindLang, type Tr } from "./i18n";

/** Hook tra chuỗi "remind" theo ngôn ngữ giao diện, hoặc theo `vi` nếu được truyền. */
export function useRemindLang(vi?: boolean): { t: Tr; lang: RemindLang } {
  const ctx = useContext(LangContext);
  const lang: RemindLang = (vi ?? ctx !== "en") ? "vi" : "en";
  return useMemo(() => ({ t: makeTr(lang), lang }), [lang]);
}

export function useRemindT(vi?: boolean): Tr { return useRemindLang(vi).t; }

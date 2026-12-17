import { useContext, useMemo } from "react";
import { LangContext } from "../i18n";
import { makeTn, type NotesLang, type Tn } from "./i18n";

/** Ngôn ngữ dùng cho ghi chú: `vi` (nếu truyền) thắng ngôn ngữ của ngữ cảnh. */
export function useNotesLang(vi?: boolean): NotesLang {
  const lang = useContext(LangContext);
  return vi === undefined ? (lang === "en" ? "en" : "vi") : vi ? "vi" : "en";
}
/** Hook tra chuỗi "notes". */
export function useNotesT(vi?: boolean): Tn {
  const l = useNotesLang(vi);
  return useMemo(() => makeTn(l), [l]);
}

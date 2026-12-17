import { useContext, useMemo } from "react";
import { LangContext } from "../i18n";
import { makeTi, type Ti } from "./i18n";

/** Hook tra chuỗi "input" theo ngôn ngữ giao diện. */
export function useInputT(): Ti {
  const lang = useContext(LangContext);
  return useMemo(() => makeTi(lang === "en" ? "en" : "vi"), [lang]);
}

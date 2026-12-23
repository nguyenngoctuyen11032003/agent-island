import { useState } from "react";
import { Card } from "../design";
import { Icon } from "../icons";
import { Wave } from "../Wave";
import { errorText } from "./call";
import type { StepCtx } from "./ctx";
import { guessLanguage, type Lang } from "./model";
import { CallStatus, ChoiceGroup } from "./parts";

/** Bước 1: chào + ngôn ngữ. Ngôn ngữ áp NGAY (giao diện đổi trước khi lưu xong; lưu lỗi thì báo và hoàn lại). */
export function StepWelcome({ ctx }: { ctx: StepCtx }) {
  const { t, state, dispatch } = ctx;
  const [err, setErr] = useState<string | null>(null);
  const guessed: Lang = guessLanguage(typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : []);
  const pick = async (lang: Lang) => {
    if (lang === state.lang) return;
    const prev = state.lang;
    dispatch({ type: "setLang", lang });
    setErr(null);
    try { await ctx.save({ language: lang, languageAuto: false }); }
    catch (e) { dispatch({ type: "setLang", lang: prev }); setErr(errorText(e, t("langErr"))); }
  };
  return (
    <div className="ob-stack">
      <div className="ob-hero" aria-hidden="true"><span className="ob-pill"><Icon name="agent" size={18} /><Wave bars={5} size={20} /></span></div>
      <p className="ob-lead">{t("wLead")}</p>
      <Card className="ob-card">
        <h2 className="ob-h2" id="ob-lang-h">{t("langLabel")}</h2>
        <ChoiceGroup<Lang> label={t("langLabel")} value={state.lang} onChange={(l) => void pick(l)}
          options={[{ value: "vi", label: t("langVi") }, { value: "en", label: t("langEn") }]} />
        <p className="ob-note">{t(guessed === state.lang ? "langGuess" : "langOwn", { lang: guessed === "vi" ? t("langVi") : t("langEn") })}</p>
        {err && <CallStatus state={{ status: "error", message: `${t("langErr")}: ${err}` }} />}
      </Card>
      <ul className="ob-facts">
        <li><Icon name="timer" size={16} /><span>{t("wTime")}</span></li>
        <li><Icon name="shield" size={16} /><span>{t("wPrivacy")}</span></li>
      </ul>
    </div>
  );
}

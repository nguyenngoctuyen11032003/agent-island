import { useEffect } from "react";
import type { PresetDef, PresetId } from "../../core/m7-types";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../design";
import { Icon } from "../icons";
import type { StepCtx } from "./ctx";
import type { OnbKey } from "./i18n";
import { PRESET_IDS } from "../../core/m7-types";
import { tabSummary } from "./tabSummary";
import { useCall } from "./useCall";

export const LABEL: Record<PresetId, { name: OnbKey; desc: OnbKey; icon: string }> = {
  coder: { name: "pCoder", desc: "pCoderD", icon: "agent" },
  office: { name: "pOffice", desc: "pOfficeD", icon: "calendar" },
  student: { name: "pStudent", desc: "pStudentD", icon: "note" },
  creative: { name: "pCreative", desc: "pCreativeD", icon: "palette" },
  gamer: { name: "pGamer", desc: "pGamerD", icon: "system" },
  entertainment: { name: "pEntertainment", desc: "pEntertainmentD", icon: "music" },
};

export const TAB_LABEL: Record<string, OnbKey> = {
  assistant: "tabAssistant", timer: "tabTimer", notes: "tabNotes", system: "tabSystem", today: "tabToday", controls: "tabControls",
  study: "tabStudy", inbox: "tabInbox", agents: "tabAgents", clip: "tabClip", shelf: "tabShelf", lyrics: "tabLyrics", quick: "tabQuick", liveact: "tabLiveact",
};

/** Bước 2: "Bạn làm gì?" — chọn nhiều nhóm (preset). Danh sách tải từ `onb:presets`; áp dụng khi bấm Tiếp tục (xem Onboarding.tsx). */
export function StepRole({ ctx }: { ctx: StepCtx }) {
  const { t, state, dispatch, api } = ctx;
  const list = useCall<[], PresetDef[]>(() => api.presets(), { fallback: t("rErrTitle"), unavailable: t("tryUnavailable") });
  const { run } = list;
  useEffect(() => { void run(); }, [run]);

  const body = () => {
    const s = list.state;
    if (s.status === "idle" || s.status === "loading") return <Skeleton rows={4} label={t("rLoading")} />;
    if (s.status === "error") return <ErrorState title={t("rErrTitle")} detail={s.message} fix={t("rErrFix")} retryLabel={t("retry")} onRetry={() => void run()} />;
    if (s.value.length === 0) return <EmptyState icon="grid" title={t("rEmptyTitle")} hint={t("rEmptyHint")} />;
    return (
      <ul className="ob-presets" aria-label={t("rGroup")}>
        {s.value.map((p) => {
          const on = state.presets.includes(p.id);
          const l = LABEL[p.id];
          return (
            <li key={p.id}>
              <button type="button" className={`ob-preset${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => dispatch({ type: "togglePreset", id: p.id })}>
                <span className="ob-preset-icon" aria-hidden="true"><Icon name={l.icon} size={20} /></span>
                <span className="ob-preset-main">
                  <span className="ob-preset-name">{t(l.name)}</span>
                  <span className="ob-preset-desc">{t(l.desc)}</span>
                  <span className="ob-preset-meta">{t("rCounts", { m: p.modules.length, t: p.tabs.length })}</span>
                </span>
                <span className="ob-preset-check" aria-hidden="true">{on && <Icon name="tick" size={16} />}</span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  const sum = tabSummary(state.presets, { agents: state.agents });
  const names = (ids: readonly string[]) => ids.map((id) => t(TAB_LABEL[id] ?? "tabAssistant")).join(", ");
  const loaded = list.state.status === "ok" && list.state.value.length > 0;
  const all = state.presets.length === PRESET_IDS.length;
  return (
    <div className="ob-stack">
      <p className="ob-lead">{t("rLead")}</p>
      {loaded && (
        <div className="ob-actions">
          <Button size="sm" variant="secondary" icon={all ? "x" : "tick"} onClick={() => dispatch({ type: "setPresets", ids: all ? [] : PRESET_IDS })}>{all ? t("rClear") : t("rAll")}</Button>
          <span className="ob-note" role="status">{state.presets.length ? t("rSelected", { n: state.presets.length }) : t("rNone")}</span>
        </div>
      )}
      <Card as="section" className="ob-card" aria-label={t("aqGroup")}>
        <h3 className="ob-h3" id="ob-aq">{t("aqTitle")}</h3>
        <ul className="ob-presets" role="group" aria-labelledby="ob-aq">
          {([true, false] as const).map((yes) => {
            const on = state.agents === yes;
            return (
              <li key={String(yes)}>
                <button type="button" className={`ob-preset${on ? " is-on" : ""}`} aria-pressed={on} data-agents={yes ? "yes" : "no"} onClick={() => dispatch({ type: "setAgents", value: yes })}>
                  <span className="ob-preset-icon" aria-hidden="true"><Icon name={yes ? "agent" : "x"} size={20} /></span>
                  <span className="ob-preset-main">
                    <span className="ob-preset-name">{t(yes ? "aqYes" : "aqNo")}</span>
                    <span className="ob-preset-desc">{t(yes ? "aqYesD" : "aqNoD")}</span>
                  </span>
                  <span className="ob-preset-check" aria-hidden="true">{on && <Icon name="tick" size={16} />}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card as="section" className="ob-card" aria-label={t("rSumTitle")}>
        <h3 className="ob-h3">{t("rSumTitle")}</h3>
        <ul className="ob-chips" aria-live="polite">
          {sum.always.map((id) => <li key={id} className="ob-tab">{t(TAB_LABEL[id] ?? "tabAssistant")}</li>)}
          {sum.chosen.map((id) => <li key={id} className="ob-tab is-extra">{t(TAB_LABEL[id] ?? "tabAssistant")}</li>)}
        </ul>
        <p className="ob-note">{sum.chosen.length ? t("rSumExtra", { tabs: names(sum.chosen) }) : state.presets.length ? t("rSumSame") : t("rSumNone")}</p>
        {sum.auto.length > 0 && <p className="ob-note">{t("rSumAuto", { tabs: names(sum.auto) })}</p>}
      </Card>
      {body()}
    </div>
  );
}

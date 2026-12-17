import { useEffect } from "react";
import type { PresetDef, PresetId } from "../../core/m7-types";
import { EmptyState, ErrorState, Skeleton } from "../design";
import { Icon } from "../icons";
import type { StepCtx } from "./ctx";
import type { OnbKey } from "./i18n";
import { useCall } from "./useCall";

const LABEL: Record<PresetId, { name: OnbKey; desc: OnbKey; icon: string }> = {
  coder: { name: "pCoder", desc: "pCoderD", icon: "agent" },
  office: { name: "pOffice", desc: "pOfficeD", icon: "calendar" },
  student: { name: "pStudent", desc: "pStudentD", icon: "note" },
  creative: { name: "pCreative", desc: "pCreativeD", icon: "palette" },
  gamer: { name: "pGamer", desc: "pGamerD", icon: "system" },
  entertainment: { name: "pEntertainment", desc: "pEntertainmentD", icon: "music" },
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

  return (
    <div className="ob-stack">
      <p className="ob-lead">{t("rLead")}</p>
      {body()}
      <p className="ob-note" role="status">{state.presets.length ? t("rSelected", { n: state.presets.length }) : t("rNone")}</p>
    </div>
  );
}

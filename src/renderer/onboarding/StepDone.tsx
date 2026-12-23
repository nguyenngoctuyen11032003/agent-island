import { Card, Chip, Skeleton } from "../design";
import { Icon } from "../icons";
import { prettyAccelerator } from "../../core/hotkey";
import { connectCounts } from "./connectItems";
import type { StepCtx } from "./ctx";
import type { OnbKey } from "./i18n";
import { LABEL, TAB_LABEL } from "./StepRole";
import { tabSummary } from "./tabSummary";
import { useConnectSystem } from "./useConnectSystem";

/** Bước 6: tổng kết ngắn những gì đã bật (nhóm, tab, kết nối, ngôn ngữ) và phím tắt chính đọc từ cài đặt thật. Nút "Bắt đầu dùng" ở chân trang. */
export function StepDone({ ctx }: { ctx: StepCtx }) {
  const { t, state, view } = ctx;
  const sys = useConnectSystem(ctx);
  const sum = tabSummary(state.presets, { agents: state.agents });
  const tabs = [...sum.always, ...sum.chosen];
  const counts = connectCounts(sys.plan);
  const titleOf: Record<string, OnbKey> = { autostart: "aTitle", claude: "kTitle", codex: "xTitle", notif: "nTitle", mic: "mTitle", calendar: "lTitle", inbox: "iTitle" };
  const on = sys.plan.items.filter((i) => i.done).map((i) => t(titleOf[i.id] as OnbKey));
  const off = sys.plan.items.filter((i) => !i.done).map((i) => t(titleOf[i.id] as OnbKey));
  const keys: ReadonlyArray<{ label: OnbKey; value: string }> = [
    { label: "dKeyIsland", value: view.hotkey },
    { label: "dKeyLauncher", value: view.hotkeys.launcher },
    { label: "dKeyAssistant", value: view.hotkeys.assistant },
    { label: "dKeyVoice", value: view.hotkeys.voice },
  ];
  return (
    <div className="ob-stack">
      <p className="ob-lead">{t("dLead")}</p>

      <Card as="section" className="ob-card" aria-label={t("dTabs")}>
        <header className="ob-card-head"><span className="ob-card-icon" aria-hidden="true"><Icon name="grid" size={18} /></span><h3 className="ob-h3">{t("dTabs")}</h3></header>
        <ul className="ob-chips">{tabs.map((id) => <li key={id} className="ob-tab">{t(TAB_LABEL[id] ?? "tabAssistant")}</li>)}</ul>
        <p className="ob-note">{state.presets.length ? `${t("dGroups")}: ${state.presets.map((p) => t(LABEL[p].name)).join(", ")}` : t("dGroupsNone")}</p>
      </Card>

      <Card as="section" className="ob-card" aria-label={t("dConnect")}>
        <header className="ob-card-head">
          <span className="ob-card-icon" aria-hidden="true"><Icon name="link" size={18} /></span><h3 className="ob-h3">{t("dConnect")}</h3>
          {!sys.loading && <Chip tone={counts.on > 0 ? "success" : undefined}>{t("dConnectN", { on: counts.on, total: counts.total })}</Chip>}
        </header>
        {sys.loading ? <Skeleton rows={1} label={t("cChecking")} /> : (
          <>
            <p className="ob-note">{on.length ? t("dOnList", { list: on.join(", ") }) : t("dNoneOn")}</p>
            {off.length > 0 && <p className="ob-note">{t("dOffList", { list: off.join(", ") })}</p>}
          </>
        )}
        <p className="ob-note">{t("dLang")}: {state.lang === "vi" ? t("langVi") : t("langEn")}</p>
      </Card>

      <Card as="section" className="ob-card" aria-label={t("dKeys")}>
        <header className="ob-card-head"><span className="ob-card-icon" aria-hidden="true"><Icon name="keyboard" size={18} /></span><h3 className="ob-h3">{t("dKeys")}</h3></header>
        <dl className="ob-keys">
          {keys.map((k) => (
            <div key={k.label}><dt>{t(k.label)}</dt><dd>{k.value ? <kbd className="ob-kbd">{prettyAccelerator(k.value)}</kbd> : <span className="ob-note">{t("dKeyUnset")}</span>}</dd></div>
          ))}
        </dl>
        <p className="ob-note">{t("dKeysHint")}</p>
      </Card>

      <p className="ob-note">{t("dRedo")} {t("dStartHint")}</p>
    </div>
  );
}

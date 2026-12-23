import { AGENT_IDS, type AgentId, type DecisionLogEntry, type DecisionResult } from "../../core/agent-types";
import type { Lang } from "../i18n";
import { EmptyState, ErrorState, Skeleton } from "../design";
import { ConfirmButton, Group, Num, Row, Toggle } from "../settings-ui";
import type { Tp } from "./i18n";
import { BY_KEY, dangerList, formatTime, RESULT_KEY, RESULTS, resultTone, type LogFilter, type LogSettings } from "./model";
import { NoticeLine } from "./RulesView";
import type { LogState } from "./store";

export interface LogViewProps {
  t: Tp;
  lang: Lang;
  state: LogState;
  settings: LogSettings;
  onSettings(next: LogSettings): void;
  onFilter(f: LogFilter): void;
  onMore(): void;
  onExport(): void;
  onClear(): void;
  onRetry(): void;
}

function ResultPill({ t, result }: { t: Tp; result: DecisionResult }) {
  return <span className={`perm-res perm-res-${resultTone(result)}`}>{t(RESULT_KEY[result])}</span>;
}

export function LogRow({ t, lang, e }: { t: Tp; lang: Lang; e: DecisionLogEntry }) {
  return (
    <tr className="perm-row">
      <td className="perm-td-time">{formatTime(e.ts, lang)}</td>
      <td>{e.agent}</td>
      <td>{e.tool}</td>
      <td className="perm-td-cmd">
        <code className="perm-cmd" title={e.command}>{e.command}</code>
        {e.danger.length > 0 && <span className="perm-tag perm-tag-warn">{t("dangerTag", { list: dangerList(e.danger, t) })}</span>}
      </td>
      <td><ResultPill t={t} result={e.result} /></td>
      <td>{t(BY_KEY[e.by])}</td>
    </tr>
  );
}

/** Phần nhật ký: cài đặt bật/giữ, bộ lọc, bảng, xuất, xóa có xác nhận (thuần: không hook). */
export function LogView(p: LogViewProps) {
  const { t, lang, state } = p;
  return (
    <Group title={t("logTitle")}>
      <Row title={t("logIntro")} note />
      <Row title={t("logEnabled")} desc={t("logEnabledDesc")}><Toggle on={p.settings.enabled} onChange={(v) => p.onSettings({ ...p.settings, enabled: v })} label={t("logEnabled")} /></Row>
      <Row title={t("logKeepDays")} desc={t("logKeepDaysDesc")}><Num v={p.settings.keepDays} min={1} max={365} unit="" set={(n) => p.onSettings({ ...p.settings, keepDays: n })} label={t("logKeepDays")} /></Row>
      <div className="perm-body">
        <NoticeLine t={t} notice={state.notice} />
        <div className="perm-filters" data-gap-ok="spacer pushes the buttons to the right edge">
          <label className="perm-sel">
            <span>{t("filterResult")}</span>
            <select className="perm-select" value={state.filter.result} aria-label={t("filterResult")} onChange={(e) => p.onFilter({ ...state.filter, result: e.target.value as DecisionResult | "all" })}>
              <option value="all">{t("filterAll")}</option>
              {RESULTS.map((r) => <option key={r} value={r}>{t(RESULT_KEY[r])}</option>)}
            </select>
          </label>
          <label className="perm-sel">
            <span>{t("filterAgent")}</span>
            <select className="perm-select" value={state.filter.agent} aria-label={t("filterAgent")} onChange={(e) => p.onFilter({ ...state.filter, agent: e.target.value as AgentId | "all" })}>
              <option value="all">{t("filterAll")}</option>
              {AGENT_IDS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <span className="perm-count" role="status">{state.status === "ready" ? t("logCount", { n: state.hasMore ? `${state.entries.length}+` : state.entries.length }) : ""}</span>
          <span className="perm-spacer" />
          <button type="button" className="perm-btn" disabled={state.busy} onClick={p.onExport}>{t("logExport")}</button>
          <ConfirmButton className="perm-btn perm-btn-danger" label={t("logClear")} confirm={t("logClearConfirm")} onConfirm={p.onClear} disabled={state.busy} />
        </div>
        {state.status === "loading" && <div className="perm-state"><Skeleton rows={4} label={t("loading")} /></div>}
        {state.status === "error" && <div className="perm-state"><ErrorState title={t("loadError")} fix={t("loadErrorFix")} retryLabel={t("retry")} onRetry={p.onRetry} /></div>}
        {state.status === "ready" && (state.entries.length === 0 ? <div className="perm-state"><EmptyState icon="history" title={t("logEmptyTitle")} hint={t("logEmptyHint")} /></div> : (
          <div className="perm-table-wrap" tabIndex={0} role="region" aria-label={t("logTable")}>
            <table className="perm-table">
              <caption className="perm-sr">{t("logTable")}</caption>
              <thead><tr>
                <th scope="col">{t("colTime")}</th><th scope="col">{t("colAgent")}</th><th scope="col">{t("colTool")}</th>
                <th scope="col">{t("colCommand")}</th><th scope="col">{t("colResult")}</th><th scope="col">{t("colBy")}</th>
              </tr></thead>
              <tbody>{state.entries.map((e) => <LogRow key={e.id} t={t} lang={lang} e={e} />)}</tbody>
            </table>
          </div>
        ))}
        {state.status === "ready" && state.hasMore && <button type="button" className="perm-btn" disabled={state.busy} onClick={p.onMore}>{t("logMore")}</button>}
      </div>
    </Group>
  );
}

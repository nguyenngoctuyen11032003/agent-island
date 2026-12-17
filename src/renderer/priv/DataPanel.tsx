import { Banner, Button, Chip, EmptyState, ErrorState, Section, Skeleton } from "../design";
import type { PrivExportResult } from "../../core/m10-types";
import type { PrivDataItemX } from "../../core/priv-data";
import type { Tp } from "./i18n";
import { exportErrKey, formatBytes, kindKey, noteKey, totalBytes } from "./model";

export type Load<T> = { state: "loading" } | { state: "error" } | { state: "ok"; data: T };
export type ExportState = { state: "idle" } | { state: "running" } | { state: "done"; result: PrivExportResult } | { state: "cancelled" };

export function ItemFlags({ it, t }: { it: PrivDataItemX; t: Tp }) {
  const nk = noteKey(it.note);
  return (
    <span className="prv-chips">
      {it.secret && <Chip tone="warning" icon="shield">{t("flagSecret")}</Chip>}
      <Chip icon={it.exportable ? "download" : "x"}>{it.exportable ? t("flagExport") : t("flagNoExport")}</Chip>
      {it.action === "keep" && <Chip icon="pin">{t("flagKeep")}</Chip>}
      {it.note === "symlink" && <Chip icon="link">{t("flagLink")}</Chip>}
      {nk && it.note !== "symlink" && <span className="prv-flag-note">{t(nk)}</span>}
    </span>
  );
}

export function InventoryTable({ items, t }: { items: readonly PrivDataItemX[]; t: Tp }) {
  return (
    <div className="prv-scroll" role="region" aria-label={t("dataTitle")} tabIndex={0}>
      <table className="prv-table">
        <caption className="prv-sr">{t("dataTitle")}</caption>
        <thead><tr><th scope="col">{t("colPath")}</th><th scope="col">{t("colKind")}</th><th scope="col">{t("colSize")}</th><th scope="col">{t("colFlags")}</th></tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={`${it.path}-${i}`}>
              <th scope="row" className="prv-path">{it.path}</th>
              <td>{t(kindKey(it.kind))}</td>
              <td className="prv-num">{formatBytes(it.bytes, t)}{it.dir && typeof it.files === "number" ? <span className="prv-sub"> · {t("folderFiles", { n: it.files })}</span> : null}</td>
              <td><ItemFlags it={it} t={t} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface DataPanelProps {
  t: Tp;
  items: Load<PrivDataItemX[]>;
  exp: ExportState;
  wipeDisabled?: boolean;
  onRefresh(): void;
  onExport(): void;
  onWipe(): void;
}

/** "Dữ liệu trên máy bạn": kiểm kê, Xuất dữ liệu, Xóa toàn bộ dữ liệu của tôi. */
export function DataPanel({ t, items, exp, wipeDisabled, onRefresh, onExport, onWipe }: DataPanelProps) {
  return (
    <Section title={t("dataTitle")} description={t("dataDesc")} actions={<Button size="sm" variant="ghost" icon="history" onClick={onRefresh}>{t("refresh")}</Button>}>
      {items.state === "loading" && <Skeleton rows={4} label={t("loading")} />}
      {items.state === "error" && <ErrorState title={t("loadError")} retryLabel={t("retry")} onRetry={onRefresh} />}
      {items.state === "ok" && (items.data.length === 0
        ? <EmptyState icon="shield" title={t("dataEmpty")} />
        : <>
            <p className="prv-summary">{t("dataSummary", { n: items.data.length, size: formatBytes(totalBytes(items.data), t) })}</p>
            <InventoryTable items={items.data} t={t} />
          </>)}
      <div className="prv-actions">
        <div className="prv-action">
          <Button variant="secondary" icon="download" loading={exp.state === "running"} onClick={onExport}>{exp.state === "running" ? t("exporting") : t("exportBtn")}</Button>
          <p className="prv-hint">{t("exportDesc")}</p>
        </div>
        <div className="prv-action">
          <Button variant="danger" icon="trash" disabled={wipeDisabled} onClick={onWipe}>{t("wipeBtn")}</Button>
          <p className="prv-hint">{t("wipeDesc")}</p>
        </div>
      </div>
      <div role="status" aria-live="polite" className="prv-status">
        {exp.state === "done" && (exp.result.ok
          ? <Banner tone="info">{t("exportOk", { n: exp.result.files ?? 0, size: formatBytes(exp.result.bytes ?? 0, t), dir: exp.result.dir ?? "" })}</Banner>
          : <Banner tone="danger">{t(exportErrKey(exp.result.error))}</Banner>)}
        {exp.state === "cancelled" && <Banner tone="info">{t("exportCancelled")}</Banner>}
      </div>
    </Section>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LA_CONNECTOR_MAX_RESTARTS, type LaConnectorId, type LaConnectorView } from "../../core/m9-types";
import { EmptyState, ErrorState, Section, Skeleton } from "../design";
import { Icon } from "../icons";
import { createLaBridge, type LaBridge } from "./bridge";
import { langOf, makeTl, type Tl, type TlKey } from "./i18n";
import { CONNECTOR_STATUS_ICON } from "./model";

export type ConnectorLoad = "loading" | "ready" | "error" | "offline";
export interface ConnectorListViewProps {
  t: Tl;
  load: ConnectorLoad;
  connectors: LaConnectorView[];
  /** Cổng Live Activity đang bật? false và connector đã bật → báo "đã bật nhưng cổng tắt". Bỏ trống = không báo. */
  gateEnabled?: boolean;
  /** KHE: người tích hợp cắm component cài đặt của từng tích hợp (src/renderer/la-int/<id>/<Tên>Settings.tsx). */
  renderSettings?(id: LaConnectorId): ReactNode;
  onRetry(): void;
}

export function ConnectorListView({ t, load, connectors, gateEnabled, renderSettings, onRetry }: ConnectorListViewProps) {
  return (
    <Section title={t("cn_title")} description={t("cn_intro")}>
      {load === "loading" && <Skeleton rows={3} label={t("cn_loading")} />}
      {load === "offline" && <EmptyState icon="warn" title={t("cn_offline")} />}
      {load === "error" && <ErrorState title={t("cn_loadError")} retryLabel={t("retry")} onRetry={onRetry} />}
      {load === "ready" && (
        <ul className="lva-conns" aria-label={t("cn_list")}>
          {connectors.map((c) => {
            const slot = renderSettings?.(c.id);
            return (
              <li key={c.id} className={`lva-conn lva-conn-${c.status}`} data-connector={c.id}>
                <div className="lva-conn-head">
                  <span className="lva-conn-name">{t(`conn_${c.id}` as TlKey)}</span>
                  <span className="lva-conn-status"><Icon name={CONNECTOR_STATUS_ICON[c.status]} size={13} /><span>{t(`cs_${c.status}` as TlKey)}</span></span>
                </div>
                {c.reason && <p className="lva-note lva-bad">{t("cn_reason", { reason: c.reason })}</p>}
                {c.restarts > 0 && <p className="lva-note">{t("cn_restarts", { n: c.restarts, max: LA_CONNECTOR_MAX_RESTARTS })}</p>}
                {c.enabled && gateEnabled === false && <p className="lva-note lva-bad">{t("cn_enabledOff")}</p>}
                {slot != null && slot !== false && <div className="lva-conn-slot">{slot}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

export interface ConnectorListProps {
  vi: boolean;
  renderSettings?(id: LaConnectorId): ReactNode;
  gateEnabled?: boolean;
  bridge?: LaBridge;
}

/** Trạng thái các connector (la:connectors + sự kiện `connectors`): tắt / đang khởi động / chạy / thử lại / dừng, lý do, số lần khởi động lại. */
export function ConnectorList({ vi, renderSettings, gateEnabled, bridge }: ConnectorListProps) {
  const t = useMemo(() => makeTl(langOf(vi)), [vi]);
  const b = useMemo(() => bridge ?? createLaBridge(), [bridge]);
  const [load, setLoad] = useState<ConnectorLoad>("loading");
  const [list, setList] = useState<LaConnectorView[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const fetchList = useCallback(() => {
    if (!b.available()) { setLoad("offline"); return; }
    setLoad("loading");
    void b.connectors().then((r) => { if (!alive.current) return; if (r.ok) { setList(r.value); setLoad("ready"); } else setLoad(r.code === "no-bridge" ? "offline" : "error"); });
  }, [b]);
  useEffect(() => { fetchList(); return b.onConnectors((l) => { if (alive.current) { setList(l); setLoad("ready"); } }); }, [b, fetchList]);
  return <ConnectorListView t={t} load={load} connectors={list} gateEnabled={gateEnabled} renderSettings={renderSettings} onRetry={fetchList} />;
}
export default ConnectorList;

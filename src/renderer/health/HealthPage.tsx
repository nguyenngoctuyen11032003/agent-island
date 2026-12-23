import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DiagOptions, HealthExportResult, HealthPreview, HealthSnapshot } from "../../core/health-diag";
import { BUDGETS } from "../../core/perf-summary";
import { Banner, Button, Chip, ErrorState, Section, Skeleton, Toggle } from "../design";
import { Icon } from "../icons";
import { createHealthApi, type HealthApi } from "./api";
import { makeTp, type Tp } from "./i18n";
import { alertText, FpsMeter, formatAgo, formatKB, formatMB, formatMs, isUsage, levelOf, moduleStatusKey, reasonKey, slug, sourceStatusKey, toneOfModule, toneOfSource } from "./model";

export type Load<T> = { state: "loading" } | { state: "error" } | { state: "ok"; data: T };
export type ExportState = { state: "idle" } | { state: "running" } | { state: "done"; result: HealthExportResult };
export type PreviewState = { state: "closed" } | { state: "loading" } | { state: "error" } | { state: "ok"; data: HealthPreview };

export interface HealthViewProps {
  t: Tp;
  vi: boolean;
  now: number;
  snap: Load<HealthSnapshot>;
  fps: number | null;
  includeLogs: boolean;
  onIncludeLogs(v: boolean): void;
  preview: PreviewState;
  exp: ExportState;
  onRefresh(): void;
  onPreview(): void;
  onExport(): void;
}

const fileName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? "";

function Alerts({ s, t, vi }: { s: HealthSnapshot; t: Tp; vi: boolean }) {
  const level = levelOf(s.alerts);
  const title = level === "ok" ? t("statusOk") : level === "usage" ? t("statusUsage") : t(level === "bad" ? "statusBad" : "statusWarn", { n: s.alerts.filter((a) => !isUsage(a)).length });
  return (
    <div className="hl-status">
      <Banner tone={level === "bad" ? "danger" : level === "warn" ? "warning" : "info"} title={title}>
        {s.alerts.length > 0 && (
          <ul className="hl-alerts">
            {s.alerts.map((a, i) => <li key={`${a.id}-${a.subject ?? i}`} className={`hl-alert hl-alert-${a.level}`}>{alertText(a, t, vi, s)}</li>)}
          </ul>
        )}
      </Banner>
    </div>
  );
}

function Processes({ s, t }: { s: HealthSnapshot; t: Tp }) {
  return (
    <Section title={t("secProc")} description={t("procDesc", { mb: BUDGETS.privateMB })}>
      {s.processes.length === 0 ? <p className="hl-note">{t("noProc")}</p> : (
        <div className="hl-scroll" role="region" aria-label={t("secProc")} tabIndex={0}>
          <table className="hl-table">
            <caption className="hl-sr">{t("secProc")}</caption>
            <thead><tr><th scope="col">{t("colType")}</th><th scope="col" className="hl-num">{t("colPid")}</th><th scope="col" className="hl-num">{t("colRam")}</th><th scope="col" className="hl-num">{t("colCpu")}</th><th scope="col" className="hl-num">{t("colWake")}</th></tr></thead>
            <tbody>
              {s.processes.map((p) => (
                <tr key={p.pid}><th scope="row">{p.type}</th><td className="hl-num">{p.pid}</td><td className="hl-num">{formatMB(p.workingSetMB)}</td><td className="hl-num">{formatMB(p.cpuPercent)}</td><td className="hl-num">{p.idleWakeups !== undefined ? formatMB(p.idleWakeups) : "–"}</td></tr>
              ))}
            </tbody>
            <tfoot><tr><th scope="row">{t("total")}</th><td /><td className="hl-num hl-total">{formatMB(s.totalWorkingSetMB)}</td><td /><td /></tr></tfoot>
          </table>
        </div>
      )}
      <p className="hl-fps" role="status" aria-live="off">
        <span className="hl-fps-label">{t("fps")}</span>{" "}
        <span className="hl-fps-value">{s.fps !== undefined ? t("fpsValue", { n: s.fps }) : t("fpsWait")}</span>
      </p>
    </Section>
  );
}

function Modules({ s, t }: { s: HealthSnapshot; t: Tp }) {
  return (
    <Section title={t("secMod")} description={t("modDesc")}>
      {s.modules.length === 0 ? <p className="hl-note">{t("noMod")}</p> : (
        <div className="hl-scroll" role="region" aria-label={t("secMod")} tabIndex={0}>
          <table className="hl-table">
            <caption className="hl-sr">{t("secMod")}</caption>
            <thead><tr><th scope="col">{t("colModule")}</th><th scope="col">{t("colStatus")}</th><th scope="col" className="hl-num">{t("colBusy")}</th><th scope="col">{t("colErr")}</th></tr></thead>
            <tbody>
              {s.modules.map((m) => {
                const k = moduleStatusKey(m.status);
                return (
                  <tr key={m.id}>
                    <th scope="row">{m.id}</th>
                    <td><Chip tone={toneOfModule(m.status)}>{k ? t(k) : m.status}</Chip></td>
                    <td className="hl-num">{formatMs(m.busyMsPerMin)}</td>
                    <td className="hl-err">{m.error ?? "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function Sources({ s, t, now }: { s: HealthSnapshot; t: Tp; now: number }) {
  return (
    <Section title={t("secSrc")} description={t("srcDesc")}>
      {s.sources.length === 0 ? <p className="hl-note">{t("srcNone")}</p> : (
        <ul className="hl-src-list">
          {s.sources.map((x) => {
            const k = sourceStatusKey(x.status);
            const why = x.reason ? t(reasonKey(x.reason)) : "";
            return (
              <li key={x.id} className="hl-src">
                <div className="hl-src-head">
                  <span className="hl-src-name">{x.label || x.id}</span>
                  <Chip tone={toneOfSource(x.status)}>{k ? t(k) : x.status}</Chip>
                </div>
                {(why && why !== reasonKey(x.reason ?? "")) || x.message ? <p className="hl-src-why">{why && why !== reasonKey(x.reason ?? "") ? why : x.message}</p> : null}
                <p className="hl-src-last">{t("colLast")}: {formatAgo(now, x.lastSuccessAt ?? x.lastEventAt, t)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function Diagnostics(p: HealthViewProps) {
  const { t, preview, exp } = p;
  const result = exp.state === "done" ? exp.result : null;
  return (
    <Section title={t("secDiag")} description={t("diagDesc")}>
      <p className="hl-note">{t("diagIn")}</p>
      <p className="hl-note">{t("diagNotIn")}</p>
      <div className="hl-diag-opts">
        <span className="hl-diag-label" id="hl-logs-label">{t("diagLogs")}</span>
        <Toggle checked={p.includeLogs} onChange={p.onIncludeLogs} label={t("diagLogs")} />
      </div>
      <div className="hl-actions">
        <Button variant="secondary" icon="tick" onClick={p.onPreview} aria-expanded={preview.state !== "closed"} aria-controls="hl-preview">{preview.state === "closed" ? t("diagPreview") : t("diagPreviewHide")}</Button>
        <Button variant="primary" icon="download" loading={exp.state === "running"} onClick={p.onExport}>{t("diagExport")}</Button>
      </div>
      <div className="hl-result" role="status" aria-live="polite">
        {exp.state === "running" && <span>{t("exporting")}</span>}
        {result?.ok === true && <span className="hl-ok">{t("exportDone", { kb: formatKB(result.bytes), name: fileName(result.path) })}</span>}
        {result && !result.ok && "canceled" in result && <span>{t("exportCancelled")}</span>}
        {result && !result.ok && "error" in result && <span className="hl-bad" role="alert">{t(`exportErr_${slug(result.error)}`)}</span>}
      </div>
      <div id="hl-preview" className="hl-preview">
        {preview.state === "loading" && <Skeleton rows={3} label={t("exporting")} />}
        {preview.state === "error" && <ErrorState title={t("previewErr")} retryLabel={t("retry")} onRetry={p.onPreview} />}
        {preview.state === "ok" && (
          <>
            <h4 className="hl-preview-title">{t("previewTitle")}</h4>
            <p className="hl-note">{t("previewStats", { kb: formatKB(preview.data.bytes), n: preview.data.redaction.strings, k: preview.data.redaction.droppedKeys })}{preview.data.truncated ? ` ${t("previewTrunc")}` : ""}</p>
            <pre className="hl-pre" tabIndex={0} aria-label={t("previewTitle")}>{preview.data.excerpt}</pre>
            {preview.data.bytes > preview.data.excerpt.length && <p className="hl-note">{t("previewMore")}</p>}
          </>
        )}
      </div>
    </Section>
  );
}

/** Phần hiển thị thuần (không IPC): thử được bằng renderToStaticMarkup. */
export function HealthView(p: HealthViewProps) {
  const { t } = p;
  const s = p.snap.state === "ok" ? { ...p.snap.data, ...(p.fps !== null ? { fps: p.fps } : {}) } : null;
  return (
    <div className="hl-root">
      <header className="hl-head">
        <h2 className="hl-title"><Icon name="system" size={20} /> {t("title")}</h2>
        <Button size="sm" variant="ghost" icon="refresh" onClick={p.onRefresh}>{t("refresh")}</Button>
      </header>
      <p className="hl-intro">{t("intro")}</p>
      {p.snap.state === "loading" && <Skeleton rows={5} label={t("loading")} />}
      {p.snap.state === "error" && <ErrorState title={t("loadError")} retryLabel={t("retry")} onRetry={p.onRefresh} />}
      {s && (
        <>
          <Alerts s={s} t={t} vi={p.vi} />
          <Processes s={s} t={t} />
          <Modules s={s} t={t} />
          <Sources s={s} t={t} now={p.now} />
        </>
      )}
      <Diagnostics {...p} />
    </div>
  );
}

export interface HealthPageProps {
  vi: boolean;
  /** Dùng cho thử nghiệm. Mặc định đi qua window.island.health. */
  api?: HealthApi;
  /** Chu kỳ làm mới khi trang mở và đang hiện (ms). 0 = không tự làm mới. */
  refreshMs?: number;
}

/**
 * Trang "Sức khỏe và hiệu năng". Chỉ đo và chỉ có timer KHI TRANG ĐANG MỞ VÀ HIỆN (làm mới mỗi vài giây + đo FPS bằng requestAnimationFrame);
 * rời trang là dừng hết. Không gọi mạng; xuất báo cáo chỉ khi người dùng bấm.
 */
export function HealthPage({ vi, api: apiProp, refreshMs = 5000 }: HealthPageProps) {
  const t = useMemo(() => makeTp(vi), [vi]);
  const api = useMemo(() => apiProp ?? createHealthApi(), [apiProp]);
  const [snap, setSnap] = useState<Load<HealthSnapshot>>({ state: "loading" });
  const [fps, setFps] = useState<number | null>(null);
  const [includeLogs, setIncludeLogs] = useState(true);
  const [preview, setPreview] = useState<PreviewState>({ state: "closed" });
  const [exp, setExp] = useState<ExportState>({ state: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);
  const fpsRef = useRef<number | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => {
    api.snapshot(fpsRef.current ?? undefined).then((d) => { if (alive.current) { setSnap({ state: "ok", data: d }); setNow(Date.now()); } }, () => { if (alive.current) setSnap((cur) => (cur.state === "ok" ? cur : { state: "error" })); });
  }, [api]);

  useEffect(() => {
    load();
    const off = api.onRecovered(load);
    const timer = refreshMs > 0 ? setInterval(() => { if (typeof document === "undefined" || document.visibilityState !== "hidden") load(); }, refreshMs) : undefined;
    return () => { off(); if (timer !== undefined) clearInterval(timer); };
  }, [api, load, refreshMs]);

  useEffect(() => {
    if (typeof requestAnimationFrame !== "function") return undefined;
    const meter = new FpsMeter();
    let raf = 0;
    const tick = (ts: number) => {
      const v = meter.push(ts);
      if (v !== null) { fpsRef.current = v; setFps(v); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const opts = (): DiagOptions => ({ includeLogs, ...(fpsRef.current !== null ? { fps: fpsRef.current } : {}) });
  const doPreview = () => {
    if (preview.state !== "closed") { setPreview({ state: "closed" }); return; }
    setPreview({ state: "loading" });
    api.preview(opts()).then((d) => alive.current && setPreview(d ? { state: "ok", data: d } : { state: "error" }), () => alive.current && setPreview({ state: "error" }));
  };
  const doExport = () => {
    if (exp.state === "running") return;
    setExp({ state: "running" });
    api.exportReport(opts()).then((r) => alive.current && setExp({ state: "done", result: r }), () => alive.current && setExp({ state: "done", result: { ok: false, error: "write-failed" } }));
  };
  // Đổi lựa chọn nhật ký thì bản xem trước cũ không còn đúng: đóng lại.
  const onIncludeLogs = (v: boolean) => { setIncludeLogs(v); setPreview({ state: "closed" }); };

  return <HealthView t={t} vi={vi} now={now} snap={snap} fps={fps} includeLogs={includeLogs} onIncludeLogs={onIncludeLogs} preview={preview} exp={exp} onRefresh={load} onPreview={doPreview} onExport={doExport} />;
}

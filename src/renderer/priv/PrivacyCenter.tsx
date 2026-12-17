import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PrivSettings, PrivWipeResult } from "../../core/m10-types";
import type { ConnSettingsSnapshot, NetConnectionViewX } from "../../core/priv-connections";
import type { PrivDataItemX } from "../../core/priv-data";
import { describeSources, type DataSourceView } from "../../core/priv-sources";
import { ConnectionsSection } from "./Connections";
import { DataPanel, type ExportState, type Load } from "./DataPanel";
import { PrivSettingsForm } from "./PrivSettingsForm";
import { SourcesSection } from "./Sources";
import { WipeDialog, type WipePhase } from "./WipeDialog";
import { createPrivApi, type PrivApi } from "./api";
import { makeTp, type Tp } from "./i18n";
import { Icon } from "../icons";

export interface PrivacyViewProps {
  t: Tp;
  settings: PrivSettings;
  onSettings(next: PrivSettings): void;
  conns: Load<NetConnectionViewX[]>;
  items: Load<PrivDataItemX[]>;
  sources: Load<DataSourceView[]>;
  exp: ExportState;
  wipe: { phase: WipePhase; preview: Load<PrivDataItemX[]>; typed: string; result: PrivWipeResult | null; locked: boolean };
  onGoto?: (page: string) => void;
  onRefresh(): void;
  onExport(): void;
  onWipeOpen(): void;
  wipeHandlers: { onTyped(v: string): void; onNext(): void; onBack(): void; onCancel(): void; onConfirm(): void; onRetry(): void };
}

function Loading<T>({ l, t, children }: { l: Load<T>; t: Tp; children: (d: T) => React.ReactNode }) {
  if (l.state === "loading") return <p className="prv-note" role="status">{t("loading")}</p>;
  if (l.state === "error") return <p className="prv-note" role="alert">{t("loadError")}</p>;
  return <>{children(l.data)}</>;
}

/** Phần hiển thị thuần (không IPC): thử được bằng renderToStaticMarkup. */
export function PrivacyCenterView(p: PrivacyViewProps) {
  const { t } = p;
  return (
    <div className="prv-root">
      <header className="prv-head">
        <h2 className="prv-title"><Icon name="shield" size={20} /> {t("title")}</h2>
        <p className="prv-intro">{t("intro")}</p>
      </header>
      <Loading l={p.conns} t={t}>{(c) => <ConnectionsSection conns={c} t={t} {...(p.onGoto ? { onGoto: p.onGoto } : {})} />}</Loading>
      <DataPanel t={t} items={p.items} exp={p.exp} wipeDisabled={p.wipe.locked} onRefresh={p.onRefresh} onExport={p.onExport} onWipe={p.onWipeOpen} />
      <Loading l={p.sources} t={t}>{(s) => <SourcesSection sources={s} t={t} {...(p.onGoto ? { onGoto: p.onGoto } : {})} />}</Loading>
      <PrivSettingsForm t={t} settings={p.settings} onSettings={p.onSettings} />
      <WipeDialog t={t} phase={p.wipe.phase} preview={p.wipe.preview} typed={p.wipe.typed} result={p.wipe.result} {...p.wipeHandlers} />
    </div>
  );
}

export interface PrivacyCenterProps {
  vi: boolean;
  settings: PrivSettings;
  onSettings(next: PrivSettings): void;
  /** Ảnh chụp cài đặt (modules + features) cho phần "từng nguồn dữ liệu". Không truyền thì trang tự đọc `settings:get`. */
  snapshot?: ConnSettingsSnapshot | null;
  /** Chuyển tới một trang cài đặt (id: updates, calendar, tools, peeks, assistant, live, agents, advanced, voice, general, …). Không truyền thì ẩn nút. */
  onGoto?: (page: string) => void;
  /** Dùng cho thử nghiệm. Mặc định đi qua window.island.priv. */
  api?: PrivApi;
}

/** Trang "Riêng tư & dữ liệu". Chỉ gọi IPC khi mở trang hoặc khi người dùng bấm; không timer. */
export function PrivacyCenter({ vi, settings, onSettings, snapshot, onGoto, api: apiProp }: PrivacyCenterProps) {
  const t = useMemo(() => makeTp(vi), [vi]);
  const api = useMemo(() => apiProp ?? createPrivApi(), [apiProp]);
  const [conns, setConns] = useState<Load<NetConnectionViewX[]>>({ state: "loading" });
  const [items, setItems] = useState<Load<PrivDataItemX[]>>({ state: "loading" });
  const [snap, setSnap] = useState<Load<ConnSettingsSnapshot>>(snapshot ? { state: "ok", data: snapshot } : { state: "loading" });
  const [exp, setExp] = useState<ExportState>({ state: "idle" });
  const [phase, setPhase] = useState<WipePhase>("closed");
  const [preview, setPreview] = useState<Load<PrivDataItemX[]>>({ state: "loading" });
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<PrivWipeResult | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => {
    setConns({ state: "loading" }); setItems({ state: "loading" });
    api.connections().then((d) => alive.current && setConns({ state: "ok", data: d }), () => alive.current && setConns({ state: "error" }));
    api.inventory().then((d) => alive.current && setItems({ state: "ok", data: d }), () => alive.current && setItems({ state: "error" }));
    if (!snapshot) api.snapshot().then((d) => alive.current && setSnap(d ? { state: "ok", data: d } : { state: "error" }));
  }, [api, snapshot]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (snapshot) setSnap({ state: "ok", data: snapshot }); }, [snapshot]);

  // `settings` (PrivSettings) đổi thì nguồn OTP đổi theo; ghép vào bản chụp cục bộ để không phải đọc lại.
  const sources = useMemo<Load<DataSourceView[]>>(() => {
    if (snap.state !== "ok") return snap.state === "error" ? { state: "error" } : { state: "loading" };
    const feats = { ...(snap.data.features ?? {}), priv: { ...((snap.data.features as Record<string, unknown> | undefined)?.priv as object | undefined), ...settings } };
    return { state: "ok", data: describeSources({ ...snap.data, features: feats }) };
  }, [snap, settings]);

  const doExport = () => {
    if (exp.state === "running") return;
    setExp({ state: "running" });
    api.exportData().then((r) => {
      if (!alive.current) return;
      setExp(!r.ok && r.error === "cancelled" ? { state: "cancelled" } : { state: "done", result: r });
    }, () => alive.current && setExp({ state: "done", result: { ok: false, error: "other" } }));
  };
  const loadPreview = () => {
    setPreview({ state: "loading" });
    api.wipePreview().then((d) => alive.current && setPreview({ state: "ok", data: d }), () => alive.current && setPreview({ state: "error" }));
  };
  const wipeOpen = () => { setTyped(""); setResult(null); setPhase("review"); loadPreview(); };
  const close = () => { if (phase === "running") return; setPhase("closed"); setTyped(""); };
  const doWipe = () => {
    if (phase !== "confirm") return;
    setPhase("running");
    api.wipe().then((r) => { if (!alive.current) return; setResult(r); setPhase("done"); },
      () => { if (!alive.current) return; setResult({ ok: false, removed: 0, bytes: 0, restart: false, error: "other" }); setPhase("done"); });
  };

  return (
    <PrivacyCenterView t={t} settings={settings} onSettings={onSettings} conns={conns} items={items} sources={sources} exp={exp}
      wipe={{ phase, preview, typed, result, locked: result?.ok === true }} {...(onGoto ? { onGoto } : {})}
      onRefresh={load} onExport={doExport} onWipeOpen={wipeOpen}
      wipeHandlers={{ onTyped: setTyped, onNext: () => setPhase("confirm"), onBack: () => { setTyped(""); setPhase("review"); }, onCancel: close, onConfirm: doWipe, onRetry: loadPreview }} />
  );
}

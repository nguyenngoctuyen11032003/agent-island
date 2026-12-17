import { useCallback, useEffect, useRef, useState } from "react";
import type { AdapterStatusEx } from "../../adapters/adapter-ui-types";
import type { AgentId } from "../../core/agent-types";
import type { Lang } from "../i18n";
import { adaptersApi } from "./client";
import { makeTa, type Ta } from "./i18n";
import { canUninstall, foundText, hookView, levelKey, limitationText, primaryAction, resultView, sanitizeStatuses, type ResultView } from "./model";
import "./adapters.css";

export type Busy = Partial<Record<AgentId, "install" | "uninstall">>;
export type Notes = Partial<Record<AgentId, ResultView>>;

export interface AdaptersViewProps {
  lang: Lang;
  /** null = đang tải lần đầu. */
  status: AdapterStatusEx[] | null;
  loadError?: boolean;
  refreshing?: boolean;
  busy?: Busy;
  notes?: Notes;
  /** Agent đang chờ bấm lần hai để gỡ. */
  confirming?: AgentId | null;
  /** settings.features.agents.adapters (người tích hợp nối). Thiếu onToggle → không hiện công tắc. */
  enabled?: Partial<Record<AgentId, boolean>>;
  onToggle?(id: AgentId, on: boolean): void;
  onInstall(id: AgentId): void;
  onUninstall(id: AgentId): void;
  onRefresh(): void;
}

const yn = (t: Ta, v: boolean) => (v ? t("capYes") : t("capNo"));

function AgentRow({ s, p, t }: { s: AdapterStatusEx; p: AdaptersViewProps; t: Ta }) {
  const busy = p.busy?.[s.id];
  const hook = hookView(s, t);
  const action = primaryAction(s);
  const limit = limitationText(p.lang, s);
  const note = p.notes?.[s.id];
  const armed = p.confirming === s.id;
  const on = p.enabled?.[s.id];
  const hid = `adp-${s.id}`;
  return (
    <li className="adp-item" data-agent={s.id} aria-labelledby={`${hid}-n`}>
      <div className="adp-main">
        <div className="adp-line">
          <span className="adp-name" id={`${hid}-n`}>{s.name}</span>
          <span className={`adp-level adp-level-${s.caps.level}`}>{t(levelKey(s.caps.level))}</span>
        </div>
        <div className={`adp-meta ${s.found === false ? "adp-muted" : ""}`}>{foundText(s, t)}</div>
        {s.found === false && s.caps.install && <div className="adp-hint">{t("findHint")}</div>}
        {hook && <div className="adp-hook"><span className="adp-k">{t("hookLabel")}:</span> <span className={`adp-tone adp-tone-${hook.tone}`}>{hook.text}</span></div>}
        {!hook && <div className="adp-hook"><span className="adp-k">{t("hookLabel")}:</span> <span className="adp-tone adp-tone-muted">{t("hookNone")}</span></div>}
        <ul className="adp-caps" aria-label={s.name}>
          <li>{t("capPerm")}: <b>{yn(t, s.caps.permissions)}</b></li>
          <li>{t("capUsage")}: <b>{yn(t, s.caps.usage)}</b></li>
          <li>{t("capInstall")}: <b>{yn(t, s.caps.install)}</b></li>
        </ul>
        {limit && <p className="adp-limit">{limit}</p>}
        {s.error && <p className="adp-err" role="alert">{s.error}</p>}
        {note && <div className={`adp-note-${note.kind}`} role={note.kind === "error" ? "alert" : "status"}>{note.lines.map((l, i) => <div key={i}>{l}</div>)}</div>}
        {s.docsUrl && <a className="adp-doc" href={s.docsUrl} target="_blank" rel="noopener noreferrer" aria-label={t("docsAria", { name: s.name })}>{t("docs")}</a>}
      </div>
      <div className="adp-actions">
        {p.onToggle && on !== undefined && (
          <button type="button" className={`adp-sw ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={t("toggleAria", { name: s.name })} onClick={() => p.onToggle!(s.id, !on)} />
        )}
        {action && (
          <button type="button" className="adp-btn adp-btn-main" disabled={!!busy} aria-busy={busy === "install" || undefined}
            aria-label={t(action === "install" ? "installAria" : "reinstallAria", { name: s.name })} onClick={() => p.onInstall(s.id)}>
            {busy === "install" ? t("busyInstall") : t(action === "install" ? "install" : "reinstall")}
          </button>
        )}
        {canUninstall(s) && (
          <button type="button" className={`adp-btn adp-btn-danger ${armed ? "armed" : ""}`} disabled={!!busy} aria-busy={busy === "uninstall" || undefined}
            aria-label={t("uninstallAria", { name: s.name })} onClick={() => p.onUninstall(s.id)}>
            {busy === "uninstall" ? t("busyUninstall") : armed ? t("uninstallConfirm") : t("uninstall")}
          </button>
        )}
      </div>
    </li>
  );
}

/** Phần Cài đặt › Agent (thuần: nhận trạng thái qua props, dễ test bằng react-dom/server). */
export function AdaptersSectionView(p: AdaptersViewProps) {
  const t = makeTa(p.lang);
  return (
    <section className="adp" aria-labelledby="adp-title">
      <div className="adp-head">
        <h3 id="adp-title" className="adp-title">{t("title")}</h3>
        <button type="button" className="adp-btn" onClick={p.onRefresh} disabled={!!p.refreshing} aria-busy={p.refreshing || undefined} aria-label={t("refreshAria")}>
          {p.refreshing ? t("refreshing") : t("refresh")}
        </button>
      </div>
      <p className="adp-intro">{t("intro")}</p>
      {p.status === null && !p.loadError && <div className="adp-state" role="status">{t("loading")}</div>}
      {p.loadError && p.status === null && (
        <div className="adp-state adp-state-err" role="alert">{t("loadError")} <button type="button" className="adp-btn" onClick={p.onRefresh}>{t("retry")}</button></div>
      )}
      {p.status !== null && <ul className="adp-list">{p.status.map((s) => <AgentRow key={s.id} s={s} p={p} t={t} />)}</ul>}
    </section>
  );
}

const noop = () => undefined;

/**
 * Bản nối IPC: gọi window.island.adapters (status/install/uninstall/refresh). Gỡ cần bấm hai lần (4 giây).
 * `enabled`/`onToggle` do trang Cài đặt truyền từ settings.features.agents.adapters.
 */
export function AdaptersSection({ lang, enabled, onToggle }: { lang: Lang; enabled?: AdaptersViewProps["enabled"]; onToggle?: AdaptersViewProps["onToggle"] }) {
  const [status, setStatus] = useState<AdapterStatusEx[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<Busy>({});
  const [notes, setNotes] = useState<Notes>({});
  const [confirming, setConfirming] = useState<AgentId | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => { if (!confirming) return; const id = setTimeout(() => setConfirming(null), 4000); return () => clearTimeout(id); }, [confirming]);

  const apply = useCallback((raw: unknown): boolean => {
    const s = sanitizeStatuses(raw);
    if (!live.current) return false;
    if (s) { setStatus(s); setLoadError(false); return true; }
    setLoadError(true);
    return false;
  }, []);
  const load = useCallback((fn: () => Promise<unknown>) => { setRefreshing(true); fn().then(apply, () => { if (live.current) setLoadError(true); }).finally(() => { if (live.current) setRefreshing(false); }); }, [apply]);
  useEffect(() => { load(() => adaptersApi.status()); }, [load]);

  const act = useCallback(async (id: AgentId, what: "install" | "uninstall") => {
    const name = status?.find((x) => x.id === id)?.name ?? id;
    setBusy((b) => ({ ...b, [id]: what }));
    let res;
    try { res = await (what === "install" ? adaptersApi.install(id) : adaptersApi.uninstall(id)); } catch { res = null; }
    if (!live.current) return;
    setNotes((n) => ({ ...n, [id]: resultView(res, what, name, makeTa(lang)) }));
    if (res?.status) setStatus((cur) => sanitizeStatuses(cur ? cur.map((x) => (x.id === id ? res!.status : x)) : [res!.status]) ?? cur);
    else load(() => adaptersApi.status());
    setBusy((b) => { const { [id]: _drop, ...rest } = b; return rest; });
  }, [status, lang, load]);

  return (
    <AdaptersSectionView
      lang={lang} status={status} loadError={loadError} refreshing={refreshing} busy={busy} notes={notes} confirming={confirming} enabled={enabled}
      onToggle={onToggle}
      onInstall={(id) => { setNotes((n) => { const { [id]: _d, ...r } = n; return r; }); void act(id, "install"); }}
      onUninstall={(id) => { if (confirming !== id) { setConfirming(id); return; } setConfirming(null); setNotes((n) => { const { [id]: _d, ...r } = n; return r; }); void act(id, "uninstall"); }}
      onRefresh={() => { setConfirming(null); load(() => adaptersApi.refresh()); }}
    />
  );
}

void noop;

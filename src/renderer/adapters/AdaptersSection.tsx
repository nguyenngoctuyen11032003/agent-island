import { useCallback, useEffect, useRef, useState } from "react";
import type { AdapterStatusEx } from "../../adapters/adapter-ui-types";
import type { AgentId } from "../../core/agent-types";
import { ErrorState, Skeleton } from "../design";
import type { Lang } from "../i18n";
import { Group, Row, RowTitleReset, Toggle } from "../settings-ui";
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

function AgentRow({ s, p, t }: { s: AdapterStatusEx; p: AdaptersViewProps; t: Ta }) {
  const busy = p.busy?.[s.id];
  const hook = hookView(s, t);
  const action = primaryAction(s);
  const limit = limitationText(p.lang, s);
  const note = p.notes?.[s.id];
  const armed = p.confirming === s.id;
  const on = p.enabled?.[s.id];
  // Công tắc CHỈ có ở agent chỉ theo dõi tiến trình (aider, opencode): đó là cách duy nhất bật việc dò tiến trình. Agent dùng hook không có công tắc.
  const toggle = !!p.onToggle && on !== undefined && s.caps.level === "process";
  return (
    <Row
      title={s.name}
      desc={
        <span className="adp-desc" data-agent={s.id}>
          <span className={`adp-line adp-line-${s.found === false ? "muted" : "plain"}`}>{foundText(s, t)} · <span className={`adp-level adp-level-${s.caps.level}`}>{t(levelKey(s.caps.level))}</span></span>
          {hook && <span className="adp-line"><span className="adp-k">{t("hookLabel")}:</span> <span className={`adp-tone adp-tone-${hook.tone}`}>{hook.text}</span></span>}
          {s.found === false && s.caps.install && <span className="adp-line adp-k">{t("findHint")}</span>}
          {limit && <span className="adp-line adp-limit">{limit}</span>}
          {s.error && <span className="adp-line adp-err" role="alert">{s.error}</span>}
          {note && <span className={`adp-line adp-note-${note.kind}`} role={note.kind === "error" ? "alert" : "status"}>{note.lines.join(" ")}</span>}
          {s.docsUrl && <a className="adp-doc" href={s.docsUrl} target="_blank" rel="noopener noreferrer" aria-label={t("docsAria", { name: s.name })}>{t("docs")}</a>}
        </span>
      }
    >
      <div className="inline">
        {toggle && <RowTitleReset><Toggle on={on!} label={t("toggleAria", { name: s.name })} onChange={(v) => p.onToggle!(s.id, v)} /></RowTitleReset>}
        {action && (
          <button type="button" className="pri" disabled={!!busy} aria-busy={busy === "install" || undefined}
            aria-label={t(action === "install" ? "installAria" : "reinstallAria", { name: s.name })} onClick={() => p.onInstall(s.id)}>
            {busy === "install" ? t("busyInstall") : t(action === "install" ? "install" : "reinstall")}
          </button>
        )}
        {canUninstall(s) && (
          <button type="button" className={`danger ${armed ? "armed" : ""}`} disabled={!!busy} aria-busy={busy === "uninstall" || undefined}
            aria-label={t("uninstallAria", { name: s.name })} onClick={() => p.onUninstall(s.id)}>
            {busy === "uninstall" ? t("busyUninstall") : armed ? t("uninstallConfirm") : t("uninstall")}
          </button>
        )}
      </div>
    </Row>
  );
}

/** Mục "Agent khác" của Cài đặt › Agent (thuần: nhận trạng thái qua props, dễ test bằng react-dom/server). Cùng bố cục Group/Row với các mục khác. */
export function AdaptersSectionView(p: AdaptersViewProps) {
  const t = makeTa(p.lang);
  return (
    <div className="adp" role="group" aria-label={t("title")}>
      <Group title={t("title")}>
        <Row note title={t("intro")} />
        {p.status === null && !p.loadError && <div className="adp-state"><Skeleton rows={3} label={t("loading")} /></div>}
        {p.loadError && p.status === null && <div className="adp-state"><ErrorState title={t("loadError")} fix={t("loadErrorFix")} retryLabel={t("retry")} onRetry={p.onRefresh} /></div>}
        {p.status !== null && p.status.map((s) => <AgentRow key={s.id} s={s} p={p} t={t} />)}
        <Row title={t("refreshRow")} desc={t("refreshRowD")}>
          <button type="button" onClick={p.onRefresh} disabled={!!p.refreshing} aria-busy={p.refreshing || undefined} aria-label={t("refreshAria")}>
            {p.refreshing ? t("refreshing") : t("refresh")}
          </button>
        </Row>
      </Group>
    </div>
  );
}

const noop = () => undefined;

/**
 * Bản nối IPC: gọi window.island.adapters (status/install/uninstall/refresh). Gỡ cần bấm hai lần (4 giây).
 * `hide`: agent đã có mục riêng (Claude Code, Codex) nên không lặp lại ở đây. `enabled`/`onToggle` (settings.features.agents.adapters) chỉ hiện ở agent theo dõi tiến trình.
 */
export function AdaptersSection({ lang, enabled, onToggle, hide = [] }: { lang: Lang; enabled?: AdaptersViewProps["enabled"]; onToggle?: AdaptersViewProps["onToggle"]; hide?: readonly AgentId[] }) {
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
      lang={lang} status={status && hide.length ? status.filter((x) => !hide.includes(x.id)) : status} loadError={loadError} refreshing={refreshing} busy={busy} notes={notes} confirming={confirming} enabled={enabled}
      onToggle={onToggle}
      onInstall={(id) => { setNotes((n) => { const { [id]: _d, ...r } = n; return r; }); void act(id, "install"); }}
      onUninstall={(id) => { if (confirming !== id) { setConfirming(id); return; } setConfirming(null); setNotes((n) => { const { [id]: _d, ...r } = n; return r; }); void act(id, "uninstall"); }}
      onRefresh={() => { setConfirming(null); load(() => adaptersApi.refresh()); }}
    />
  );
}

void noop;

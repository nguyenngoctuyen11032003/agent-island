import type { AgentRoster } from "../core/agent-roster";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useKeyboardGrab } from "./keyboard";
import { sendAck } from "./Notice";
import type { Snapshot } from "../core/types";
import { PermQueue, windowActions } from "./permq";
import { permDefaults } from "./permq/defaults";
import { QuotaPanel } from "./agents/QuotaPanel";
import { Timeline } from "./Timeline";
import { elapsed } from "./format";
import { useT } from "./i18n";
import { AgentAvatar, Icon } from "./icons";
import { EmptyState } from "./design";
import type { TurnSummary } from "../core/agent-types";
import { cutEnded } from "./agents/ended-cut";
import { launchText, type LaunchRes } from "./agents/launch-msg";
import { focusMessage } from "./agents/focus";
import { RosterPanel, useRoster } from "./agents/roster";
import { useAgentx, type AgentxApi } from "./agents/hooks";
import { useSessionDetail } from "./agents/session-detail";
import { useTe } from "./agents/i18n";
import { InsightBannerView } from "./agents/InsightBanner";
import { buildList, prefsKey, readPrefs, type Row } from "./agents/session-model";
import { RowChips, SessionGroups, SessionToolbarView, type RowActions } from "./agents/SessionList";
import type { AgentxState } from "./agents/client";
import { isRealKey } from "./i18n/ime";

/** Khởi chạy agent trên một tác vụ trong terminal mới (thư mục của phiên gần nhất). */
function LaunchBar({ setToast }: { setToast(m: string): void }) {
  const t = useT();
  const { te } = useTe();
  const [agent, setAgent] = useState<"claude" | "codex">("claude");
  const [task, setTask] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const grab = useKeyboardGrab(ref);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!task.trim() || busy) return;
    setBusy(true);
    try {
      const r = await window.island.invoke<LaunchRes>("agent:launch", agent, task);
      setToast(launchText(r, te));
      if (r?.ok) setTask("");
    } catch {
      setToast(launchText(null, te));
    } finally { setBusy(false); }
  };
  return (
    <div className="launch glow-field" onClick={(e) => e.stopPropagation()}>
      <div className="seg" role="radiogroup" aria-label={te("agentPick")}>
        {(["claude", "codex"] as const).map((a) => <button key={a} role="radio" aria-checked={agent === a} className={agent === a ? "on" : ""} onClick={() => setAgent(a)}>{a === "claude" ? "Claude" : "Codex"}</button>)}
      </div>
      <input ref={ref} value={task} maxLength={4000} placeholder={t("launchPlaceholder")} onMouseDown={grab} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => { if (isRealKey(e)) void go(); }} onBlur={() => void window.island.invoke("island:keyboard", false)} />
      <button className="send-btn" disabled={!task.trim() || busy} aria-busy={busy} onClick={go} aria-label={t("start")} title={t("start")}><Icon name="send" size={17} /></button>
    </div>
  );
}

/** Hành động của M6-session mà AgentsTab cần (do `useAgentx()` cung cấp; test đưa bản giả). */
export type AgentxActions = Pick<AgentxApi, "dismiss" | "pin" | "rename" | "hideOld" | "setView">;
const NO_ACTIONS: AgentxActions = { dismiss: async () => false, pin: async () => false, rename: async () => false, hideOld: async () => false, setView: async () => false };

export interface AgentsTabViewProps {
  snap: Snapshot; now: number; setToast(m: string): void; detailId: string | null; setDetailId(id: string | null): void;
  /** Cảnh báo + tóm tắt từ `window.island.agentx.invoke("insights")` (thiếu = không có). */
  agentx?: AgentxState;
  actions?: AgentxActions;
}

/** Tab Agent: lấy dữ liệu M6 qua IPC `agentx` (thiếu cầu IPC thì chạy như cũ, không cảnh báo/tóm tắt). */
export function AgentsTab(p: { snap: Snapshot; now: number; setToast(m: string): void; detailId: string | null; setDetailId(id: string | null): void }) {
  const ax = useAgentx();
  return <AgentsTabView {...p} agentx={ax.state} actions={ax} />;
}

/** Phần roster đáng hiện riêng: chỉ phiên có agent con, cùng các yêu cầu thuộc những phiên đó. */
export function subagentRoster(r: AgentRoster): AgentRoster {
  const sessions = r.sessions.filter((s) => s.units.length > 1);
  const ids = new Set(sessions.map((s) => s.sessionId));
  return { ...r, sessions, needs: r.needs.filter((n) => ids.has(n.sessionId)) };
}

export function AgentsTabView({ snap, now, setToast, detailId, setDetailId, agentx, actions = NO_ACTIONS }: AgentsTabViewProps) {
  // Mở một phiên từ danh sách/roster = đã xem thông báo của phiên đó: hộp thư đánh dấu đã đọc (thẻ quyền chưa quyết vẫn chờ).
  const openDetail = (id: string | null) => { if (id) sendAck({ kind: "agent", sessionId: id }); setDetailId(id); };
  const t = useT();
  const roster = useRoster(snap);
  const teams = useMemo(() => subagentRoster(roster), [roster]);
  const { lang, te } = useTe();
  const [showEnded, setShowEnded] = useState(false);
  const [endedPages, setEndedPages] = useState(1);
  const prefs = useMemo(() => readPrefs(snap.settings.features), [snap.settings.features]);
  // Lựa chọn hiển thị đổi ngay (lạc quan) rồi mới lưu; cài đặt thật đổi (từ Cài đặt/phiên khác) thì bỏ lựa chọn cục bộ.
  const [view, setView] = useState<{ groupByProject?: boolean; onlyNeedsMe?: boolean }>({});
  const key = prefsKey(prefs);
  useEffect(() => setView({}), [key]);
  const eff = { ...prefs, ...view };
  const model = useMemo(() => buildList(snap.sessions, eff, snap.permissions, now), [snap.sessions, snap.permissions, eff.groupByProject, eff.onlyNeedsMe, eff.hideOlderHours, eff.pinned, eff.aliases, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const summaries = useMemo(() => new Map<string, TurnSummary>((agentx?.summaries ?? []).map((m) => [m.sessionId, m])), [agentx?.summaries]);
  const rows = useMemo(() => new Map<string, Row>([...model.groups.flatMap((g) => g.rows), ...model.ended].map((r) => [r.s.id, r])), [model]);
  const nameOf = (id: string) => rows.get(id)?.name ?? prefs.aliases[id] ?? snap.sessions.find((x) => x.id === id)?.displayName ?? "?";
  // Phiên đã xong/ẩn trong ảnh chụp là bản cắt gọn: màn chi tiết lấy bản đầy đủ theo yêu cầu (agentx:detail).
  const detail = useSessionDetail(detailId ? snap.sessions.find((s) => s.id === detailId) : undefined);
  const insights = (agentx?.insights ?? []).filter((i) => snap.sessions.some((s) => s.id === i.sessionId && !s.hidden));

  const focus = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const r = await window.island.invoke<{ ok: boolean; message: string; reason?: string }>("session:focus", id);
    const m = focusMessage(r, lang);
    if (m) setToast(m);
  };
  const rowActions: RowActions = {
    open: (id) => openDetail(id),
    focus: (row, e) => void focus(row.s.id, e),
    hide: (id, e) => { e.stopPropagation(); void window.island.invoke("session:hide", id); },
    pin: async (id, on) => { if (!(await actions.pin(id, on))) setToast(te("saveFail")); },
    rename: (id, name) => actions.rename(id, name),
  };
  const setViewPref = (patch: { groupByProject?: boolean; onlyNeedsMe?: boolean }) => { setView((v) => ({ ...v, ...patch })); void actions.setView(patch); };
  const banner = (list: typeof insights): ReactNode => (
    <InsightBannerView insights={list} usage={snap.usage} now={now} lang={lang} te={te} nameOf={nameOf} onDismiss={(id) => void actions.dismiss(id)} onOpen={(id) => openDetail(id)} />
  );

  if (detail) {
    const row = rows.get(detail.id);
    const sum = detail.state === "done" ? summaries.get(detail.id) : undefined;
    return <Timeline s={{ ...detail, displayName: row?.name ?? detail.displayName }} now={now} onFocus={(e) => void focus(detail.id, e)} summary={sum} banner={banner(insights.filter((i) => i.sessionId === detail.id))} />;
  }
  return (
    <>
      {snap.permissions.length > 0 && (
        <PermQueue perms={snap.permissions} sessions={snap.sessions} defaults={permDefaults(snap)} now={now} {...windowActions()} />
      )}
      {banner(insights)}
      {/* Một phiên thì không có gì để nhóm hay lọc; vẫn hiện khi bộ lọc đang giấu bớt phiên. */}
      {(model.liveCount > 1 || model.hiddenOld > 0 || eff.onlyNeedsMe) && (
        <SessionToolbarView te={te} groupByProject={eff.groupByProject} onlyNeedsMe={eff.onlyNeedsMe} needsCount={model.needsCount} hideOlderHours={eff.hideOlderHours} hiddenOld={model.hiddenOld}
          onGroup={(v) => setViewPref({ groupByProject: v })} onNeeds={(v) => setViewPref({ onlyNeedsMe: v })} onHideOld={(h) => void actions.hideOld(h).then((ok) => { if (!ok) setToast(te("saveFail")); })} />
      )}
      {model.liveCount === 0 && snap.permissions.length === 0 && <div className="ax-state"><EmptyState icon="agent" title={t("noAgents")} hint={t("noAgentsHint")} /></div>}
      {model.liveCount > 0 && model.groups.length === 0 && eff.onlyNeedsMe && (
        <div className="ax-empty" role="status">{te("noNeeds")}<button type="button" className="ax-toggle" onClick={() => setViewPref({ onlyNeedsMe: false })}>{te("showAll")}</button></div>
      )}
      <SessionGroups groups={model.groups} now={now} summaries={summaries} mixedAgents={model.mixedAgents} actions={rowActions} te={te} />
      {/* Bảng agent con: chỉ các phiên CÓ agent con; phiên một agent đã nằm trong danh sách trên, không liệt kê hai lần. */}
      {teams.sessions.length > 0 && <RosterPanel roster={teams} now={now} onFocusSession={(id) => openDetail(id)} onReview={(need) => openDetail(need.sessionId)} />}
      <QuotaPanel usage={snap.usage} now={now} />
      <LaunchBar setToast={setToast} />
      {model.ended.length > 0 && (
        <div className="history">
          <button className={`hist-toggle ${showEnded ? "open" : ""}`} onClick={() => setShowEnded((v) => !v)} aria-expanded={showEnded}><span>{t("history")}</span><span className="count">{model.ended.length}</span><Icon name="chev" size={13} /></button>
          {showEnded && (
            <>
              <button className="link right" onClick={() => window.island.invoke("history:clear")}>{t("clearHistory")}</button>
              <ul className="rows">
                {cutEnded(model.ended, endedPages).shown.map((r) => (
                  <li key={r.s.id} className="row agent-row ended ax-ended" tabIndex={0} onClick={() => openDetail(r.s.id)} onKeyDown={(e) => { if (e.target === e.currentTarget && (isRealKey(e) || e.key === " ")) { e.preventDefault(); openDetail(r.s.id); } }}>
                    <AgentAvatar state="ended" label={t("ended")} source={r.s.source} />
                    <div className="grow"><div className="title"><span className="nm">{r.name}</span><RowChips row={r} showAgent={model.mixedAgents} te={te} /></div><div className="sub sens">{r.s.taskTitle ?? r.s.title ?? "—"}</div></div>
                    <span className="time">{elapsed(r.s, now)}</span>
                  </li>
                ))}
              </ul>
              {cutEnded(model.ended, endedPages).rest > 0 && <button type="button" className="link right" onClick={() => setEndedPages((n) => n + 1)}>{te("showMoreEnded", { n: cutEnded(model.ended, endedPages).rest })}</button>}
            </>
          )}
        </div>
      )}
    </>
  );
}

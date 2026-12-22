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
import { ConfirmButton } from "./settings-ui";
import type { TurnSummary } from "../core/agent-types";
import { cutEnded } from "./agents/ended-cut";
import { launchText, type LaunchRes } from "./agents/launch-msg";
import { focusMessage } from "./agents/focus";
import { useRoster } from "./agents/roster";
import { BoardView, type BoardActions } from "./agents/board/BoardView";
import { useBoard, type BoardFilter } from "./agents/board/model";
import type { ItemMeta, SortMode } from "./agents/board/arrange";
import { useBt } from "./agents/board/i18n";
import { useAgentx, type AgentxApi } from "./agents/hooks";
import { useSessionDetail } from "./agents/session-detail";
import { useTe } from "./agents/i18n";
import { InsightBannerView } from "./agents/InsightBanner";
import { buildList, HIDE_OLD_CHOICES, prefsKey, readPrefs, type Row } from "./agents/session-model";
import { RowChips } from "./agents/SessionList";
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
      <input ref={ref} value={task} maxLength={4000} aria-label={t("launchLabel")} placeholder={t("launchPlaceholder")} onMouseDown={grab} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => { if (isRealKey(e)) void go(); }} onBlur={() => void window.island.invoke("island:keyboard", false)} />
      <button className="send-btn" disabled={!task.trim() || busy} aria-busy={busy} onClick={go} aria-label={t("start")} title={t("start")}><Icon name="send" size={17} /></button>
    </div>
  );
}

/** Hành động của M6-session mà AgentsTab cần (do `useAgentx()` cung cấp; test đưa bản giả). */
export type AgentxActions = Pick<AgentxApi, "dismiss" | "pin" | "rename" | "hideOld" | "setView"> & Partial<Pick<AgentxApi, "snooze">>;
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

export function AgentsTabView({ snap, now, setToast, detailId, setDetailId, agentx, actions = NO_ACTIONS }: AgentsTabViewProps) {
  // Mở một phiên từ danh sách/roster = đã xem thông báo của phiên đó: hộp thư đánh dấu đã đọc (thẻ quyền chưa quyết vẫn chờ).
  const openDetail = (id: string | null) => { if (id) sendAck({ kind: "agent", sessionId: id }); setDetailId(id); };
  const t = useT();
  const roster = useRoster(snap);
  const { lang, te } = useTe();
  const { bt } = useBt();
  const [showEnded, setShowEnded] = useState(false);
  const [endedPages, setEndedPages] = useState(1);
  const [showBackground, setShowBackground] = useState(false);
  const [focusNote, setFocusNote] = useState<{ name: string } | null>(null);
  const prefs = useMemo(() => readPrefs(snap.settings.features), [snap.settings.features]);
  // Bộ lọc đổi ngay (lạc quan) rồi mới lưu "chỉ hiện cần tôi"; cài đặt thật đổi (từ Cài đặt/phiên khác) thì bỏ lựa chọn cục bộ.
  const [filterLocal, setFilterLocal] = useState<BoardFilter | null>(null);
  const key = prefsKey(prefs);
  useEffect(() => setFilterLocal(null), [key]);
  const filter: BoardFilter = filterLocal ?? (prefs.onlyNeedsMe ? "needs" : "all");
  // Cách xếp: đổi ngay (lạc quan) rồi mới lưu; cài đặt thật đổi thì bỏ lựa chọn cục bộ.
  const [sortLocal, setSortLocal] = useState<SortMode | null>(null);
  useEffect(() => setSortLocal(null), [prefs.sortMode]);
  const sort: SortMode = sortLocal ?? prefs.sortMode;
  // Dữ liệu phụ theo phiên (dự án thật, nhánh git, hẹn nhắc lại): lấy từ ảnh chụp, không nằm trong mục bảng của lõi.
  const metaMap = useMemo(() => new Map<string, ItemMeta>(snap.sessions.map((s) => [s.id, { project: s.projectName, lastEventAt: s.lastEventAt, startedAt: s.startedAt, ...(s.snoozedUntil !== undefined ? { snoozedUntil: s.snoozedUntil } : {}), ...(s.branch ? { branch: s.branch } : {}) }])), [snap.sessions]);
  const metaOf = useMemo(() => (id: string) => metaMap.get(id), [metaMap]);
  const board = useBoard(snap, roster, { showBackground });
  // Lịch sử (phiên đã đóng) vẫn dùng mô hình danh sách cũ: ẩn phiên cũ theo giờ, tên đặt tay.
  const model = useMemo(() => buildList(snap.sessions, { ...prefs, onlyNeedsMe: false }, snap.permissions, now), [snap.sessions, snap.permissions, prefs, now]);
  const summaries = useMemo(() => new Map<string, TurnSummary>((agentx?.summaries ?? []).map((m) => [m.sessionId, m])), [agentx?.summaries]);
  const rows = useMemo(() => new Map<string, Row>([...model.groups.flatMap((g) => g.rows), ...model.ended].map((r) => [r.s.id, r])), [model]);
  const nameOf = (id: string) => board.items.find((i) => i.sessionId === id)?.name ?? rows.get(id)?.name ?? prefs.aliases[id] ?? snap.sessions.find((x) => x.id === id)?.displayName ?? "?";
  // Phiên đã xong/ẩn trong ảnh chụp là bản cắt gọn: màn chi tiết lấy bản đầy đủ theo yêu cầu (agentx:detail).
  const detail = useSessionDetail(detailId ? snap.sessions.find((s) => s.id === detailId) : undefined);
  const insights = (agentx?.insights ?? []).filter((i) => snap.sessions.some((s) => s.id === i.sessionId && !s.hidden));

  const focus = async (id: string, e?: { stopPropagation(): void }) => {
    e?.stopPropagation();
    const r = await window.island.invoke<{ ok: boolean; message: string; reason?: string }>("session:focus", id);
    const m = focusMessage(r, lang);
    if (m) setToast(m);
    // Đúng cửa sổ nhưng không chắc tab (Windows Terminal nhiều tab): nói rõ giới hạn và cho sao chép tên phiên để tự chọn tab. Không coi là đã xem (phía main).
    setFocusNote(r?.reason === "tab-unknown" ? { name: nameOf(id) } : null);
  };
  const boardActions: BoardActions = {
    open: (id) => openDetail(id),
    focus: (id, e) => void focus(id, e),
    hide: (id, e) => { e?.stopPropagation(); void window.island.invoke("session:hide", id); },
    // Thao tác hàng loạt: chỉ gọi đúng các kênh sẵn có cho từng phiên (ack = đã xem; ẩn = session:hide). Danh sách do giao diện chọn từ phiên Xong, không bao giờ từ Cần bạn.
    ackMany: (ids) => { for (const id of ids) sendAck({ kind: "agent", sessionId: id }); },
    hideMany: async (ids) => { await Promise.all(ids.map((id) => window.island.invoke("session:hide", id))); },
    ...(actions.snooze ? { snooze: async (id: string, minutes: number) => { const ok = await actions.snooze!(id, minutes); setToast(ok ? (minutes > 0 ? bt("snoozeSet", { n: minutes }) : bt("snoozeCleared")) : bt("snoozeFail")); } } : {}),
    pin: async (id, on) => { if (!(await actions.pin(id, on))) setToast(te("saveFail")); },
    rename: (id, name) => actions.rename(id, name),
  };
  const setFilter = (f: BoardFilter) => {
    setFilterLocal(f);
    if ((f === "needs") !== prefs.onlyNeedsMe) void actions.setView({ onlyNeedsMe: f === "needs" });
  };
  const setSort = (m: SortMode) => {
    setSortLocal(m);
    if (m !== prefs.sortMode) void actions.setView({ sortMode: m });
  };
  const banner = (list: typeof insights): ReactNode => (
    <InsightBannerView insights={list} usage={snap.usage} now={now} lang={lang} te={te} nameOf={nameOf} onDismiss={(id) => void actions.dismiss(id)} onOpen={(id) => openDetail(id)} />
  );
  const pinned = useMemo(() => new Set(prefs.pinned), [prefs.pinned]);
  const renamed = useMemo(() => new Set(Object.keys(prefs.aliases)), [prefs.aliases]);
  const hideChoices = HIDE_OLD_CHOICES.includes(prefs.hideOlderHours) ? HIDE_OLD_CHOICES : [...HIDE_OLD_CHOICES, prefs.hideOlderHours].sort((a, b) => a - b);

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
      <BoardView board={board} now={now} bt={bt} te={te} lang={lang} filter={filter} onFilter={setFilter} pinned={pinned} renamed={renamed}
        showBackground={showBackground} onToggleBackground={() => setShowBackground((v) => !v)} actions={boardActions} summaries={summaries} sort={sort} onSort={setSort} meta={metaOf}
        focusNote={focusNote} onDismissFocusNote={() => setFocusNote(null)} onCopyName={(name) => { void navigator.clipboard?.writeText(name).then(() => setToast(bt("copied")), () => setToast(te("saveFail"))); }} />
      {board.items.length === 0 && snap.permissions.length === 0 && <div className="ax-state"><EmptyState icon="agent" title={t("noAgents")} hint={t("noAgentsHint")} /></div>}
      <LaunchBar setToast={setToast} />
      <QuotaPanel usage={snap.usage} now={now} />
      {model.ended.length > 0 && (
        <div className="history">
          <button className={`hist-toggle ${showEnded ? "open" : ""}`} onClick={() => setShowEnded((v) => !v)} aria-expanded={showEnded}><span>{t("history")}</span><span className="count">{model.ended.length}</span><Icon name="chev" size={13} /></button>
          {showEnded && (
            <>
              <div className="ax-bar" onClick={(e) => e.stopPropagation()}>
                <label className="ax-sel">
                  <span>{te("hideOldLabel")}</span>
                  <select value={prefs.hideOlderHours} onChange={(e) => void actions.hideOld(Number(e.target.value)).then((ok) => { if (!ok) setToast(te("saveFail")); })}>
                    {hideChoices.map((h) => <option key={h} value={h}>{h === 0 ? te("hideOldOff") : te("hideOldAfter", { n: h })}</option>)}
                  </select>
                </label>
                <ConfirmButton className="link right" label={t("clearHistory")} confirm={te("clearHistoryConfirm")} onConfirm={() => window.island.invoke("history:clear")} />
              </div>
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

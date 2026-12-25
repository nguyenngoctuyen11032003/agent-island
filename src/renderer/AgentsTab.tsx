import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HeldRegion, useHeld, useHover } from "./hold";
import { LIST_SHIFT_MAX, reducedNow } from "./design/list-motion";
import { DUR, EASE } from "./design/tokens";
import { sendAck } from "./Notice";
import type { Snapshot } from "../core/types";
import { PermQueue, windowActions } from "./permq";
import { permDefaults } from "./permq/defaults";
import { useQuotaPanel } from "./agents/QuotaPanel";
import { Timeline } from "./Timeline";
import { elapsed } from "./format";
import { useT } from "./i18n";
import { AgentAvatar, Icon } from "./icons";
import { EmptyState } from "./design";
import { ConfirmButton } from "./settings-ui";
import type { TurnSummary } from "../core/agent-types";
import { cutEnded } from "./agents/ended-cut";
import { LaunchBar } from "./agents/LaunchBar";
import { focusMessage, focusSession } from "./agents/focus";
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

/** Giao việc + hạn mức: hạn mức chỉ là một nút tròn nhỏ cuối hàng chip, bấm mới mở chi tiết ngay dưới thanh. */
function LaunchArea({ snap, now, setToast }: { snap: Snapshot; now: number; setToast(m: string): void }) {
  const quota = useQuotaPanel(snap.usage, now);
  const key = snap.sessions.map((s) => `${s.id}:${s.state}`).join("|");
  return <><LaunchBar setToast={setToast} now={now} sessionsKey={key} trailing={quota.button} />{quota.panel}</>;
}

/**
 * MOT-5: thẻ quyền chen vào/rời đi phía trên thì phần dưới (cảnh báo + bảng) trượt tới chỗ mới thay vì nhảy. Chỉ khối bọc này chạy
 * (hàng trong bảng có chuyển động riêng). Đang cuộn thì trình duyệt tự neo vị trí đang đọc: không trượt.
 */
function useSlide(order: string) {
  const ref = useRef<HTMLDivElement>(null);
  const top = useRef<number | null>(null);
  const last = useRef(order);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) { top.current = null; return; }
    const was = top.current, changed = last.current !== order;
    top.current = el.offsetTop;
    last.current = order;
    const dy = was === null ? 0 : was - el.offsetTop;
    if (!changed || !dy || (el.closest(".scroll")?.scrollTop ?? 0) > 0 || reducedNow() || typeof el.animate !== "function") return;
    el.animate([{ transform: `translateY(${Math.max(-LIST_SHIFT_MAX, Math.min(LIST_SHIFT_MAX, dy))}px)` }, { transform: "none" }], { duration: DUR.base, easing: `cubic-bezier(${EASE.out.join(",")})` });
  });
  return ref;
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
  const liveInsights = (agentx?.insights ?? []).filter((i) => snap.sessions.some((s) => s.id === i.sessionId && !s.hidden));
  // Đang trỏ vào danh sách: không có gì chen lên trên nó (thanh báo ở đầu trang lo phần nhìn thấy); đang trỏ vào thẻ: hàng đợi không lớn thêm.
  const [overList, listHover] = useHover();
  const [overCard, cardHover] = useHover();
  const perms = useHeld(snap.permissions, overList, overCard);
  const insights = useHeld(liveInsights, overList);
  const slide = useSlide(perms.map((p) => p.id).join());

  const [jumping, setJumping] = useState<string | null>(null);
  const jumpingRef = useRef<string | null>(null);
  const focus = async (id: string, e?: { stopPropagation(): void }) => {
    e?.stopPropagation();
    if (jumpingRef.current) return; // đang mở một cửa sổ: bấm dồn không xếp thêm lượt
    jumpingRef.current = id; setJumping(id);
    const r = await focusSession(id);
    jumpingRef.current = null; setJumping(null);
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
    unhide: () => void window.island.invoke("session:unhide"),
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
  const banner = (list: typeof liveInsights): ReactNode => (
    <InsightBannerView insights={list} usage={snap.usage} now={now} lang={lang} te={te} nameOf={nameOf} onDismiss={(id) => void actions.dismiss(id)} onOpen={(id) => openDetail(id)} />
  );
  const queue = (
    <HeldRegion held={overList}>
      {perms.length > 0 && (
        <div className="pq-card" {...cardHover}><PermQueue perms={[...perms]} sessions={snap.sessions} defaults={permDefaults(snap)} now={now} {...windowActions()} /></div>
      )}
    </HeldRegion>
  );
  const pinned = useMemo(() => new Set(prefs.pinned), [prefs.pinned]);
  const renamed = useMemo(() => new Set(Object.keys(prefs.aliases)), [prefs.aliases]);
  const hideChoices = HIDE_OLD_CHOICES.includes(prefs.hideOlderHours) ? HIDE_OLD_CHOICES : [...HIDE_OLD_CHOICES, prefs.hideOlderHours].sort((a, b) => a - b);

  if (detail) {
    const row = rows.get(detail.id);
    const sum = detail.state === "done" ? summaries.get(detail.id) : undefined;
    // AG-04: yêu cầu quyền vẫn duyệt được ngay ở màn chi tiết.
    return (
      <>
        {queue}
        <div ref={slide} {...listHover}><Timeline s={{ ...detail, displayName: row?.name ?? detail.displayName }} now={now} onFocus={(e) => void focus(detail.id, e)} summary={sum} banner={banner(insights.filter((i) => i.sessionId === detail.id))} /></div>
      </>
    );
  }
  return (
    <>
      {queue}
      <div ref={slide} {...listHover}>
        {banner([...insights])}
        <BoardView board={board} now={now} bt={bt} te={te} lang={lang} filter={filter} onFilter={setFilter} pinned={pinned} renamed={renamed}
          showBackground={showBackground} onToggleBackground={() => setShowBackground((v) => !v)} actions={boardActions} jumping={jumping} summaries={summaries} sort={sort} onSort={setSort} meta={metaOf}
          focusNote={focusNote} onDismissFocusNote={() => setFocusNote(null)} onCopyName={(name) => { void navigator.clipboard?.writeText(name).then(() => setToast(bt("copied")), () => setToast(te("saveFail"))); }} />
      </div>
      {board.items.length === 0 && board.hidden === 0 && snap.permissions.length === 0 && <div className="ax-state"><EmptyState icon="agent" title={t("noAgents")} hint={t("noAgentsHint")} /></div>}
      <LaunchArea snap={snap} now={now} setToast={setToast} />
      {model.ended.length > 0 && (
        <div className="history">
          <button className={`hist-toggle ${showEnded ? "open" : ""}`} onClick={() => setShowEnded((v) => !v)} aria-expanded={showEnded}><span>{t("history")}</span><span className="count">{model.ended.length}</span><Icon name="chev" size={14} /></button>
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

import { useEffect, useMemo, useReducer, useRef, type Dispatch, type KeyboardEvent } from "react";
import type { AlwaysChoice } from "../../core/agent-types";
import type { SessionView } from "../../core/types";
import { PermCard } from "../Notice";
import { Icon } from "../icons";
import { useTq, type Tq } from "./i18n";
import { lockPerms, permArmed } from "./arm";
import {
  clock, currentIndex, eligibleFor, expiryState, initialUi, isPermExpired, onQueueKey, PERM_BATCH_MIN, reduceUi, remainingMs, runBatch, showBatch, sortQueue, waited,
  type OnDecide, type OnDecideBatch, type QueuedPerm, type QueueUi, type UiAction,
} from "./model";

export interface PermQueueProps {
  perms: QueuedPerm[];
  sessions: SessionView[];
  /** Mặc định của bộ chọn "Luôn cho phép" (Cài đặt › Agent › Quy tắc). */
  defaults: Partial<AlwaysChoice>;
  onDecide: OnDecide;
  onDecideBatch: OnDecideBatch;
  now: number;
}

export interface PermQueueViewProps extends PermQueueProps {
  ui: QueueUi;
  dispatch: Dispatch<UiAction>;
  t: Tq;
  /** Người dùng bấm xác nhận trong hộp thoại hàng loạt. */
  onConfirmBatch?(): void;
}

const sessionName = (sessions: SessionView[], id: string, t: Tq) => sessions.find((s) => s.id === id)?.displayName ?? t("sessionUnknown");

/** Đếm ngược tới `expiresAt`: hết giờ ⇒ nói rõ sẽ hỏi lại ở terminal (không bao giờ tự quyết). */
export function Countdown({ perm, now, t }: { perm: QueuedPerm; now: number; t: Tq }) {
  const state = expiryState(perm, now);
  if (state === "unknown") return null;
  const left = clock(remainingMs(perm, now) ?? 0);
  if (state === "expired" || isPermExpired(perm, now)) return <div className="pq-left pq-expired" role="status">{t("expired")}</div>;
  return (
    <div className={`pq-left ${state === "soon" ? "pq-soon" : ""}`} aria-label={t("leftAria", { t: left })} title={t("expiryNote")}>
      {state === "soon" ? t("expiringSoon", { t: left }) : t("left", { t: left })}
    </div>
  );
}

/** Hộp xác nhận duyệt hàng loạt: liệt kê từng yêu cầu; mặc định focus vào "Hủy"; Esc đóng. */
function BatchDialog({ perms, sessions, ui, dispatch, t, onConfirm }: Pick<PermQueueViewProps, "perms" | "sessions" | "ui" | "dispatch" | "t"> & { onConfirm(): void }) {
  const d = ui.dialog!;
  const listed = perms.filter((p) => d.ids.includes(p.id));
  const n = listed.length;
  const allow = d.mode === "allow";
  return (
    <div className="pq-dialog" role="alertdialog" aria-modal="true" aria-labelledby="pq-dlg-title" aria-describedby="pq-dlg-desc"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); dispatch({ type: "closeDialog" }); } }} onClick={(e) => e.stopPropagation()}>
      <h3 id="pq-dlg-title" className="pq-dlg-title">{t(allow ? "batchAllowTitle" : "batchDenyTitle", { n })}</h3>
      <p id="pq-dlg-desc" className="pq-dlg-desc">{t(allow ? "batchAllowWarn" : "batchDenyWarn")}</p>
      <ul className="pq-dlg-list">
        {listed.map((p) => (
          <li key={p.id} className="pq-dlg-item">
            <span className="pq-dlg-who">{sessionName(sessions, p.sessionId, t)}</span>
            <code className="pq-dlg-cmd sens" title={p.detail}>{p.tool}: {p.target}</code>
          </li>
        ))}
      </ul>
      <div className="pq-row">
        <button type="button" className="btn pq-cancel" autoFocus disabled={ui.busy} onClick={() => dispatch({ type: "closeDialog" })}>{t("cancel")}</button>
        <button type="button" className={`btn ${allow ? "allow" : "deny"} pq-confirm`} disabled={ui.busy || n < PERM_BATCH_MIN} onClick={onConfirm}>
          {ui.busy ? t("batchBusy") : t(allow ? "batchConfirmAllow" : "batchConfirmDeny", { n })}
        </button>
      </div>
    </div>
  );
}

function NoticeLine({ ui, t }: { ui: QueueUi; t: Tq }) {
  const n = ui.notice;
  if (!n) return null;
  if (n.kind === "batch") return <div className="pq-notice" role="status">{n.skipped > 0 ? t("batchResult", { done: n.done, skipped: n.skipped }) : t("batchResultDone", { done: n.done })}{n.skipped > 0 && <span className="pq-sub"> {t("batchSkippedNote")}</span>}</div>;
  return <div className="pq-notice pq-notice-bad" role="alert">{t(n.kind === "batchFail" ? "batchFail" : n.kind === "gone" ? "gone" : "decideFail")}</div>;
}

/** Hàng đợi yêu cầu quyền thuần theo `ui` (test dựng bằng react-dom/server). */
export function PermQueueView(p: PermQueueViewProps) {
  const { perms, sessions, defaults, onDecide, now, ui, dispatch, t } = p;
  const queue = useMemo(() => sortQueue(perms), [perms]);
  const n = queue.length;
  const peak = useRef(0);
  peak.current = n === 0 ? 0 : Math.max(peak.current, n);
  if (n === 0) return null;
  const i = currentIndex(queue, ui);
  const cur = queue[i]!;
  const oldest = queue[0]!;
  const behind = n - 1 - i;
  const canAll = showBatch(queue, "allow"), canDenyAll = showBatch(queue, "deny");
  const onKey = (e: KeyboardEvent<HTMLElement>) => { onQueueKey(e, queue, ui, dispatch); };
  const oldestLeft = remainingMs(oldest, now);
  const oldestState = expiryState(oldest, now);
  return (
    <section className="pq" aria-label={t("queueAria", { i: i + 1, n })} onKeyDown={onKey}>
      {/* Đã từng có nút chuyển thì đầu hàng giữ chiều cao đó: còn lại một yêu cầu cũng không kéo nút Cho phép lên dưới con trỏ. */}
      <header className={`pq-head${peak.current > 1 ? " pq-head-tall" : ""}`}>
        {/* Chỉ có một yêu cầu thì "1/1" không nói thêm điều gì. */}
        <span className={n > 1 ? "pq-pos" : "ax-sr"} aria-live="polite" aria-atomic="true">{t("position", { i: i + 1, n })}</span>
        <span className="pq-who pq-clip" title={sessionName(sessions, cur.sessionId, t)}>{sessionName(sessions, cur.sessionId, t)}</span>
        {n > 1 && (
          <div className="pq-nav" role="group" aria-label={t("navGroup")} title={t("navHint")}>
            <button type="button" className="pq-navbtn" aria-label={t("prev")} disabled={i === 0} title={t("prev")} onClick={(e) => { e.stopPropagation(); dispatch({ type: "nav", to: "prev", perms: queue }); }}><span className="pq-nav-prev" aria-hidden="true"><Icon name="chev" size={16} /></span></button>
            <button type="button" className="pq-navbtn" aria-label={t("next")} disabled={i === n - 1} title={t("next")} onClick={(e) => { e.stopPropagation(); dispatch({ type: "nav", to: "next", perms: queue }); }}><Icon name="chev" size={16} /></button>
          </div>
        )}
      </header>
      {i > 0 && (
        // Yêu cầu cũ nhất không bị chôn: luôn có lối về, kèm thời gian chờ và hạn còn lại.
        <div className={`pq-oldest ${oldestState === "soon" || oldestState === "expired" ? "pq-soon" : ""}`}>
          <span className="pq-oldest-text">{oldestLeft === undefined ? t("oldestBannerNoLeft", { t: waited(oldest, now) }) : t("oldestBanner", { t: waited(oldest, now), left: clock(oldestLeft) })}</span>
          <button type="button" className="pq-link" aria-label={t("oldestGoAria")} onClick={(e) => { e.stopPropagation(); dispatch({ type: "select", id: oldest.id }); }}>{t("oldestGo")}</button>
        </div>
      )}
      {/* "1/3" ở đầu đã nói còn bao nhiêu; câu đầy đủ dành cho trình đọc màn hình. */}
      {behind > 0 && <div className="pq-behind ax-sr">{t("behind", { n: behind })}</div>}
      <PermCard key={cur.id} perm={cur} defaults={defaults} onDecide={onDecide} now={now} />
      <Countdown perm={cur} now={now} t={t} />
      {(canAll || canDenyAll) && !ui.dialog && (
        <div className="pq-batch">
          {canAll && <button type="button" className="btn pq-all" title={t("approveAllHint")} onClick={(e) => { e.stopPropagation(); dispatch({ type: "openDialog", mode: "allow", perms: queue }); }}>{t("approveAll", { n: eligibleFor(queue, "allow").length })}</button>}
          {canDenyAll && <button type="button" className="btn pq-denyall" onClick={(e) => { e.stopPropagation(); dispatch({ type: "openDialog", mode: "deny", perms: queue }); }}>{t("denyAll", { n: eligibleFor(queue, "deny").length })}</button>}
        </div>
      )}
      {ui.dialog && <BatchDialog perms={queue} sessions={sessions} ui={ui} dispatch={dispatch} t={t} onConfirm={() => p.onConfirmBatch?.()} />}
      <NoticeLine ui={ui} t={t} />
    </section>
  );
}

/** Đã hiện hàng đợi (từ 2 yêu cầu) thì giữ tới khi hết: đổi về thẻ đơn làm mọi nút nhảy chỗ dưới con trỏ. */
export function useQueueLatch(n: number): boolean {
  const queued = useRef(false);
  queued.current = n >= 2 || (n === 1 && queued.current);
  return queued.current;
}

/** Hàng đợi có trạng thái. Đưa `perms` của MỌI phiên (không lọc theo phiên) để không yêu cầu nào bị chôn. */
export function PermQueue(props: PermQueueProps) {
  const { t } = useTq();
  const [ui, dispatch] = useReducer(reduceUi, initialUi);
  const queue = useMemo(() => sortQueue(props.perms), [props.perms]);
  useEffect(() => { dispatch({ type: "sync", perms: queue }); }, [queue]);
  const uiRef = useRef(ui);
  uiRef.current = ui;
  return <PermQueueView {...props} ui={ui} dispatch={dispatch} t={t} onConfirmBatch={() => {
    const d = uiRef.current.dialog;
    if (!d || !d.ids.every((id) => permArmed(id))) return; // danh sách vừa đổi dưới con trỏ: bấm lại sau khi đọc
    lockPerms();
    void runBatch(uiRef.current, props.onDecideBatch, dispatch);
  }} />;
}

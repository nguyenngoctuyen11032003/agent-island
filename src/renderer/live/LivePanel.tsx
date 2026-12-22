import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LaActivityView, LaStatus } from "../../core/m9-types";
import type { Snapshot } from "../../core/types";
import { Banner, EmptyState, ErrorState, useLiveRegion } from "../design";
import { ActivityCard } from "./ActivityCard";
import { createLaBridge, type LaBridge } from "./bridge";
import { useTl, type Tl } from "./i18n";
import { activityRef, isMaskingContext, maskActivity, needsTick, parseActivities, sortActivities, startTicker, type LiveCard, type ViewAction } from "./model";

export type PanelState = "off" | "error" | "empty" | "list";
export interface LivePanelViewProps {
  t: Tl;
  state: PanelState;
  cards: LiveCard[];
  now: number;
  /** Chi tiết lỗi nghe cổng (chỉ khi state = "error"). */
  error?: string;
  /** Kết quả thao tác gần nhất (đọc bằng aria-live). */
  notice?: string;
  onAction(card: LiveCard, action: ViewAction): void;
  onDismiss(card: LiveCard): void;
  onRetry?(): void;
  /** Mở trang Cài đặt › Live (chỉ có khi người gọi cung cấp). */
  onOpenSettings?(): void;
}

/** Phần vẽ thuần (test bằng renderToStaticMarkup). */
export function LivePanelView({ t, state, cards, now, error, notice, onAction, onDismiss, onRetry, onOpenSettings }: LivePanelViewProps) {
  const anyMasked = cards.some((c) => c.masked);
  return (
    <section className="lva" aria-label={t("title")}>
      {anyMasked && <Banner tone="info">{t("sharingBanner")}</Banner>}
      <p className="lva-notice" role="status" aria-live="polite">{notice ?? ""}</p>
      {state === "off" && <EmptyState icon="live" title={t("off")} hint={t("offHint")} action={onOpenSettings ? { label: t("openSettings"), onClick: onOpenSettings } : undefined} />}
      {state === "error" && <ErrorState title={t("error")} detail={error} fix={t("errorHint")} retryLabel={t("retry")} onRetry={onRetry} />}
      {state === "empty" && <EmptyState icon="live" title={t("empty")} hint={t("emptyHint")} />}
      {state === "list" && (
        <ul className="lva-list" aria-label={t("listLabel")}>
          {cards.map((c) => <ActivityCard key={`${c.source}\u0000${c.id}`} t={t} card={c} now={now} onAction={onAction} onDismiss={onDismiss} />)}
        </ul>
      )}
    </section>
  );
}

/** Đồng hồ 1 giây CHỈ khi `active` (tab đang hiện, cửa sổ hiện, và có đếm ngược chưa tới mốc). Không hoạt động thì không timer nào. */
export function useSecondTicker(active: boolean, initial: number): number {
  const [now, setNow] = useState(initial);
  useEffect(() => (active ? startTicker(setNow) : undefined), [active]);
  return now;
}
function useDocumentVisible(): boolean {
  const [vis, setVis] = useState(() => (typeof document === "undefined" ? true : document.visibilityState !== "hidden"));
  useEffect(() => {
    if (typeof document === "undefined") return;
    const on = () => setVis(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return vis;
}

export interface LivePanelProps {
  snap: Snapshot;
  now: number;
  /** Ghi đè tín hiệu chia sẻ màn hình (mặc định: lớp phủ hồ sơ `private-share` hoặc chế độ riêng tư của island). */
  sharing?: boolean;
  /** Tiêm cầu IPC (mặc định window.island.la). */
  bridge?: LaBridge;
  onOpenSettings?(): void;
}

type LaCfg = { enabled?: boolean };

/** Nội dung tab "Live": danh sách activity từ snapshot `data.liveactivity` + sự kiện `la:activities`. */
export function LivePanel({ snap, now: now0, sharing, bridge, onOpenSettings }: LivePanelProps) {
  const { t } = useTl();
  const b = useMemo(() => bridge ?? createLaBridge(), [bridge]);
  const raw = snap.data?.liveactivity;
  const enabled = (snap.settings.features?.la as LaCfg | undefined)?.enabled === true;
  const [list, setList] = useState<LaActivityView[]>(() => parseActivities(raw));
  const [status, setStatus] = useState<LaStatus | null>(null);
  const [notice, setNotice] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Snapshot mới → cập nhật; sự kiện từ main → cập nhật (bản nào đến sau thắng, cả hai đều phản ánh trạng thái hiện tại của main).
  useEffect(() => { setList(parseActivities(raw)); }, [raw]);
  useEffect(() => b.onActivities((l) => { if (alive.current) setList(l); }), [b]);
  // Snapshot chưa mang khóa liveactivity (chưa nối vào snapshot): tự hỏi main một lần.
  useEffect(() => {
    if (raw !== undefined || !enabled) return;
    void b.activities().then((r) => { if (alive.current && r.ok) setList(r.value); });
  }, [b, enabled, raw === undefined]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadStatus = useCallback(() => { void b.status().then((r) => { if (alive.current) setStatus(r.ok ? r.value : null); }); }, [b]);
  useEffect(() => { if (enabled) loadStatus(); else setStatus(null); }, [enabled, loadStatus]);

  const visible = useDocumentVisible();
  const ticking = visible && needsTick(list, now0);
  const now = useSecondTicker(ticking, now0);
  const mask = sharing ?? isMaskingContext(snap);
  const cards = useMemo(() => sortActivities(list).map((a) => maskActivity(a, mask)), [list, mask]);

  // Báo cho trình đọc màn hình khi một cảnh báo MỚI xuất hiện (tiêu đề đã che nếu riêng tư).
  const say = useLiveRegion();
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(cards.filter((c) => c.kind === "alert").map((c) => `${c.source}\u0000${c.id}`));
    if (seen.current) for (const c of cards) if (c.kind === "alert" && !seen.current.has(`${c.source}\u0000${c.id}`)) say(c.masked ? t("maskedTitle") : c.title, "polite");
    seen.current = ids;
  }, [cards, say, t]);

  const sending = useRef(new Set<string>());
  const onAction = useCallback((c: LiveCard, a: ViewAction) => {
    if (c.masked || a.disabled) return;
    const key = `${c.source}\u0000${c.id}\u0000${a.id}`;
    if (sending.current.has(key)) return;
    sending.current.add(key);
    void b.action(activityRef(c), a.id).finally(() => sending.current.delete(key)).then((r) => {
      if (!alive.current) return;
      setNotice(!r.ok ? t("actionFailed") : r.value.delivered ? t("actionSent", { label: a.label }) : t("actionNotDelivered"));
    });
  }, [b, t]);
  const onDismiss = useCallback((c: LiveCard) => {
    setList((l) => l.filter((x) => !(x.id === c.id && x.source === c.source)));
    void b.dismiss(activityRef(c)).then((r) => {
      if (r.ok || !alive.current) return;
      setNotice(t("actionFailed"));
      void b.activities().then((x) => { if (alive.current && x.ok) setList(x.value); });
    });
  }, [b, t]);

  const state: PanelState = !enabled && list.length === 0 ? "off" : status?.enabled && !status.listening && status.error ? "error" : list.length === 0 ? "empty" : "list";
  return <LivePanelView onOpenSettings={onOpenSettings} t={t} state={state} cards={cards} now={now} error={status?.error} notice={notice} onAction={onAction} onDismiss={onDismiss} onRetry={loadStatus} />;
}
export default LivePanel;

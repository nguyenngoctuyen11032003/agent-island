import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InboxFilter, InboxView } from "../core/inbox-ipc";
import { Button, EmptyState, ErrorState, IconButton, Skeleton } from "./design";
import { inbox } from "./inbox/client";
import { createDebouncer } from "./inbox/debounce";
import { ExplainPopover } from "./inbox/ExplainPopover";
import { HealthStrip } from "./inbox/HealthStrip";
import { SearchIcon } from "./inbox/icons";
import { useTi, type InboxKey } from "./inbox/i18n";
import { ItemRow, rowDomId, rowHeightFor } from "./inbox/ItemRow";
import { isFieldTarget, keyAction, moveSelection } from "./inbox/keys";
import { MissedCard } from "./inbox/MissedCard";
import { MoreMenu } from "./inbox/MoreMenu";
import { OtpStrip } from "./inbox/OtpStrip";
import { canSnooze, flattenGroups, groupByConversation, matchesFilter, primaryAction, sameText, whoOf, type FlatRow } from "./inbox/model";
import { useInbox } from "./inbox/useInbox";
import { VirtualList, type VirtualListHandle } from "./inbox/VirtualList";
import { ConfirmButton } from "./settings-ui";
import type { IslandTabProps } from "./tabs-registry";

export { InboxBadge } from "./inbox/InboxBadge";

const FILTERS: InboxFilter[] = ["all", "urgent", "people", "work", "other", "silenced"];
const SEARCH_DEBOUNCE_MS = 250;
const READ_DWELL_MS = 900;
const HOUR = 3_600_000;

/**
 * Tab "Hộp thư" (Gói 2, vùng M2-ui): một danh sách hợp nhất thay cho các tab thông báo/lịch rời rạc.
 * Bộ lọc, tìm kiếm (debounce), nhóm theo cuộc trò chuyện, danh sách ảo hóa (10.000 tin vẫn ~15 nút DOM),
 * phím tắt J/K/E/H/Enter chỉ khi tab đang giữ focus, Source Health, "Bạn đã bỏ lỡ", "Vì sao tôi thấy điều này".
 * M7 (ui-inbox): token --ai-*, thành phần design/, ba trạng thái (trống/đang tải/lỗi), hành động chính duy nhất ("Mở"/"Trả lời") + "Đã xử lý",
 * phần còn lại trong menu "…", IME không lọc khi đang soạn, aria-live báo số tin chưa đọc, chiều cao hàng theo --ai-text-scale.
 */
export function InboxTab({ now, setToast, focusSignal }: IslandTabProps) {
  const { t, lang } = useTi();
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [selKey, setSelKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [explainId, setExplainId] = useState<string | null>(null);
  const data = useInbox(filter, text);
  const list = useRef<VirtualListHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const lastIndex = useRef(-1);
  const composing = useRef(false);
  const [scale, setScale] = useState(1);
  const grabbed = useRef(false);
  const debounce = useRef(createDebouncer<string>((v) => setText(v.trim()), SEARCH_DEBOUNCE_MS));
  useEffect(() => () => debounce.current.cancel(), []);

  // t ổn định theo ngôn ngữ để ItemRow (memo) không dựng lại vô cớ.
  const tr = useMemo(() => t, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => (data.result?.items ?? []).filter((x) => matchesFilter(x, filter)), [data.result, filter]);
  const groups = useMemo(() => groupByConversation(items), [items]);
  const rows = useMemo(() => flattenGroups(groups, expanded), [groups, expanded]);

  // Hàng đang chọn theo khóa; hàng vừa biến mất (đã xử lý/hoãn) thì giữ vị trí cũ, kẹp trong danh sách mới.
  let selIndex = selKey ? rows.findIndex((r) => r.rowKey === selKey) : -1;
  if (selKey && selIndex < 0 && rows.length) selIndex = Math.min(lastIndex.current, rows.length - 1);
  if (selIndex >= 0) lastIndex.current = selIndex;
  const sel: FlatRow | undefined = selIndex >= 0 ? rows[selIndex] : undefined;

  useEffect(() => { if (focusSignal > 0) list.current?.focus(); }, [focusSignal]);
  // Phóng chữ (--ai-text-scale) làm hàng cao lên: hàng ảo hóa có chiều cao cố định nên phải nhân theo cùng hệ số, nếu không chữ bị cắt.
  useEffect(() => {
    const el = root.current;
    const v = el ? parseFloat(getComputedStyle(el).getPropertyValue("--ai-text-scale")) : NaN;
    const n = Number.isFinite(v) && v > 0 ? v : 1;
    if (n !== scale) setScale(n);
  });
  const rowHeight = rowHeightFor(scale);

  const fail = useCallback(() => setToast(t("actionFailed")), [setToast, t]);
  const idsOf = (r: FlatRow): string[] => (r.type === "group" && !expanded.has(r.group.key) ? r.group.items.map((x) => x.id) : [r.item.id]);

  // Xem một tin = đã đọc: bấm vào hàng đánh dấu ngay; chọn bằng bàn phím (J/K, mũi tên) đánh dấu sau khi dừng lại một nhịp, để lướt qua không làm mất tin chưa đọc.
  const readTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { if (readTimer.current) clearTimeout(readTimer.current); }, []);
  const reloadRef = useRef(data.reload);
  reloadRef.current = data.reload;
  const markRead = useCallback((r: FlatRow) => {
    const ids = (r.type === "group" ? r.group.items : [r.item]).filter((x) => x.state === "new" || x.state === "seen").map((x) => x.id);
    if (ids.length === 0) return;
    const p = ids.length > 1 ? inbox.markAll("read", ids).then((n) => n > 0) : inbox.mark(ids[0]!, "read");
    void p.then((ok) => { if (ok) reloadRef.current(); }, () => undefined);
  }, []);
  const select = (i: number) => {
    const r = rows[i];
    if (!r) return;
    setSelKey(r.rowKey);
    lastIndex.current = i;
    list.current?.reveal(i);
    if (readTimer.current) clearTimeout(readTimer.current);
    readTimer.current = setTimeout(() => markRead(r), READ_DWELL_MS);
  };
  const toggleGroup = (key: string) => setExpanded((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const open = (x: InboxView) => void inbox.open(x.id).then((ok) => { if (!ok) setToast(t("openFailed")); }, () => setToast(t("openFailed")));
  const handled = (r: FlatRow) => {
    const ids = idsOf(r);
    const p = ids.length > 1 ? inbox.markAll("handled", ids).then((n) => n > 0) : inbox.mark(ids[0]!, "handled");
    void p.then((ok) => { setToast(t(ok ? "handledToast" : "actionFailed")); data.reload(); }, fail);
  };
  const snooze = (r: FlatRow) => {
    if (!canSnooze(r.item)) return;
    void inbox.snooze(idsOf(r), Date.now() + HOUR).then((ok) => { setToast(t(ok ? "snoozedToast" : "actionFailed")); data.reload(); }, fail);
  };

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const act = keyAction({ key: e.key, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, inField: isFieldTarget(e.target), repeat: e.repeat });
    if (!act) return;
    // Phím chữ trong menu "…" / hộp thoại là của menu, không phải của danh sách.
    if (e.target !== e.currentTarget && (e.target as HTMLElement).closest?.("[role=menu], [role=dialog]") && act !== "next" && act !== "prev") return;
    // Enter trên một nút là bấm nút đó, không phải "mở tin".
    if (act === "open" && e.target !== e.currentTarget && (e.target as HTMLElement).closest?.("button")) return;
    if (explainId && act !== "next" && act !== "prev") return;
    e.preventDefault();
    if (act === "next" || act === "prev") { select(moveSelection(selIndex, act === "next" ? 1 : -1, rows.length)); return; }
    if (!sel) return;
    if (act === "handled") handled(sel);
    else if (act === "snooze") snooze(sel);
    else if (sel.type === "group" && sel.group.items.length > 1 && !expanded.has(sel.group.key)) toggleGroup(sel.group.key);
    else if (primaryAction(sel.item)) open(sel.item);
  };
  const onPick = useCallback((i: number, r: FlatRow) => {
    setSelKey(r.rowKey);
    lastIndex.current = i;
    if (r.type === "group" && r.group.items.length > 1) toggleGroup(r.group.key);
    markRead(r);
  }, [markRead]);

  // Island mặc định không nhận bàn phím (không cướp focus app khác): chỉ xin khi người dùng bấm vào tab, trả khi focus rời tab.
  // Sau khi cửa sổ nhận bàn phím mới focus được: ô nhập thì focus ô nhập, chỗ khác thì focus danh sách (để J/K chạy ngay).
  const grab = (e: React.MouseEvent) => {
    if (grabbed.current) return;
    grabbed.current = true;
    const target = e.target as HTMLElement;
    void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => {
      if (isFieldTarget(target)) target.focus();
      else if (!target.closest?.("button, [role=dialog]")) list.current?.focus();
    }, 40), () => { grabbed.current = false; });
  };
  const release = (e: React.FocusEvent) => {
    if (grabbed.current && !root.current?.contains(e.relatedTarget as Node | null)) { grabbed.current = false; void window.island.invoke("island:keyboard", false).catch(() => {}); }
  };

  const setF = (f: InboxFilter) => { setFilter(f); setSelKey(null); lastIndex.current = -1; list.current?.toTop(); };
  // Đóng thẻ "Bạn đã bỏ lỡ" CÓ ghi nhớ ở main (không thì lần hỏi 60 s sau thẻ lại hiện); lỗi IPC chỉ làm thẻ hiện lại, không phải lỗi người dùng.
  const dismissDigest = () => { void inbox.dismissDigest().catch(() => undefined); data.dropDigest(); };
  const markAllRead = () => void inbox.markAll("read").then((n) => { setToast(t("missedReadDone", { n })); data.reload(); }, fail);
  const seeAll = () => { setQuery(""); setText(""); debounce.current.cancel(); setF("all"); dismissDigest(); };
  const digestIds = data.digest?.groups.flatMap((g) => g.itemIds) ?? [];
  const readAll = () => { void inbox.dismissDigest().catch(() => undefined); void inbox.markAll("read", digestIds).then((n) => { setToast(t("missedReadDone", { n })); data.dropDigest(); data.reload(); }, fail); };
  const snoozeDigest = () => { void inbox.dismissDigest().catch(() => undefined); void inbox.snooze(digestIds, Date.now() + HOUR).then((ok) => { setToast(t(ok ? "snoozedToast" : "actionFailed")); if (ok) data.dropDigest(); data.reload(); }, fail); };
  const openNotifySettings = () => void window.island.invoke("app:settings", "#notify").catch(() => setToast(t("actionFailed")));
  const wipe = () => inbox.wipe().then((ok) => { setToast(t(ok ? "wipeDone" : "actionFailed")); setSelKey(null); data.reload(); }, fail);

  const counts = data.result?.counts;
  const badgeFor = (f: InboxFilter) => (f === "urgent" ? counts?.urgentUnread : f === "silenced" ? counts?.silenced : undefined) || undefined;
  const primary = sel ? primaryAction(sel.item) : null;
  const detailWho = sel ? whoOf(sel.item, [sel.item.title, sel.item.sourceLabel, sel.item.preview]) : "";

  return (
    <div ref={root} className="inb" onKeyDown={onKey} onMouseDown={grab} onBlur={release}>
      {/* Hộp thư trống hoàn toàn: ô tìm và bộ lọc không có gì để lọc. */}
      {!(counts && counts.total === 0 && filter === "all" && !query && !text) && <div className="inb-top">
        <label className="inb-search">
          <SearchIcon size={14} />
          <span className="inb-sr">{t("search")}</span>
          <input type="search" value={query} placeholder={t("searchPh")} spellCheck={false} maxLength={200}
            onChange={(e) => { setQuery(e.target.value); if (!composing.current && !(e.nativeEvent as InputEvent).isComposing) debounce.current.call(e.target.value); }}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={(e) => { composing.current = false; debounce.current.call(e.currentTarget.value); }}
            onKeyDown={(e) => {
              if (composing.current || e.nativeEvent.isComposing) return; // IME đang soạn: Esc/mũi tên thuộc về bộ gõ
              if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); debounce.current.cancel(); setText(""); }
              if (e.key === "ArrowDown") { e.preventDefault(); list.current?.focus(); select(moveSelection(selIndex, 1, rows.length)); }
            }} />
          {query && <IconButton icon="x" label={t("clearSearch")} size={14} onClick={() => { setQuery(""); debounce.current.cancel(); setText(""); }} />}
        </label>
        <div className="inb-filters" role="group" aria-label={t("filterLabel")}>
          {FILTERS.map((f) => (
            <button key={f} type="button" className={`inb-filter${filter === f ? " on" : ""}`} aria-pressed={filter === f} onClick={() => setF(f)}>
              {t(`f_${f}` as InboxKey)}{badgeFor(f) ? <em>{badgeFor(f)}</em> : null}
            </button>
          ))}
        </div>
      </div>}

      <span className="inb-sr" role="status" aria-live="polite" aria-atomic="true">{counts && counts.unread > 0 ? t("badge", { n: counts.unread }) : ""}</span>

      {counts && counts.unread > 0 && (
        <div className="inb-bulk">
          <span className="inb-bulk-n">{t("unreadN", { n: counts.unread })}</span>
          <button type="button" className="inb-bulk-btn" onClick={markAllRead}>{t("markAllRead")}</button>
        </div>
      )}

      <OtpStrip onToast={setToast} />

      <HealthStrip health={data.health} now={now} quiet={rows.length > 0} onToast={setToast} />

      {data.digest && <MissedCard digest={data.digest} onSeeAll={seeAll} onReadAll={readAll} onSnooze={snoozeDigest} onDismiss={dismissDigest} />}

      {data.status === "loading" ? <div className="inb-skel"><Skeleton rows={4} label={t("loading")} /></div>
        : data.status === "error" ? (
          <ErrorState title={t("errorLoad")} detail={t("errorHint")} fix={t("errorFix")} retryLabel={t("retry")} onRetry={data.reload} />
        ) : rows.length === 0 ? (
          text ? <EmptyState icon="inbox" title={t("emptySearch", { q: text })} hint={t("emptySearchHint")} action={{ label: t("showAll"), onClick: seeAll }} />
            : filter !== "all" ? <EmptyState icon="inbox" title={t("emptyFilter")} hint={t("emptyFilterHint")} action={{ label: t("showAll"), onClick: () => setF("all") }} />
            : <EmptyState icon="inbox" title={t("empty")} hint={t("emptyHint")} action={{ label: t("emptyAction"), onClick: openNotifySettings }} />
        ) : (
          <VirtualList ref={list} count={rows.length} rowHeight={rowHeight} label={t("listLabel")} activeId={sel ? rowDomId(sel.rowKey) : undefined}
            onNearEnd={data.loadMore}
            renderRow={(i, style) => {
              const r = rows[i]!;
              return <ItemRow key={r.rowKey} row={r} index={i} setSize={rows.length} selected={i === selIndex} expanded={expanded.has(r.group.key)} now={now} style={style} t={tr} onPick={onPick} />;
            }} />
        )}
      {data.status === "ready" && data.refreshing && data.hasMore && <p className="inb-more" role="status">{t("loadingMore")}</p>}

      {sel && data.status === "ready" && rows.length > 0 && (sel.item.preview || (sel.item.revealed && sel.item.title)) && (
        <div className="inb-detail sens" role="region" aria-label={t("detailLabel")}>
          {sel.item.title && <b>{sel.item.title}</b>}
          {sel.item.preview && !sameText(sel.item.preview, sel.item.title) && <span>{sel.item.preview}</span>}
          {detailWho && <span className="inb-detail-who">{"\n"}{detailWho}</span>}
        </div>
      )}

      {sel && data.status === "ready" && rows.length > 0 && (
        <div className="inb-actbar" role="toolbar" aria-label={t("selectedActions")}>
          {primary && (
            <Button variant="primary" size="sm" icon={primary === "reply" ? "chat" : "link"} onClick={() => open(sel.item)} title={t(primary === "reply" ? "replyHint" : primary === "openConversation" ? "openConversationHint" : "open")}>
              {t(primary)}
            </Button>
          )}
          <Button size="sm" icon="tick" onClick={() => handled(sel)} aria-keyshortcuts="E">{t("markHandled")}</Button>
          <span className="grow" />
          <MoreMenu label={t("moreActions")} placement="up" items={[
            ...(canSnooze(sel.item) ? [{ id: "snooze", label: t("snooze1h"), icon: "snooze", shortcut: "H", onSelect: () => snooze(sel) }] : []),
            { id: "why", label: t("why"), icon: "info", onSelect: () => setExplainId(sel.item.id) },
          ]} />
        </div>
      )}

      {explainId && <ExplainPopover id={explainId} muteScope={items.find((x) => x.id === explainId)?.muteScope} onClose={() => setExplainId(null)} onToast={setToast} />}

      {!(counts && counts.total === 0) && <footer className="inb-foot">
        <span className="inb-hint">{t("shortcuts")}</span>
        <ConfirmButton className="inb-wipe" label={t("wipe")} confirm={t("wipeConfirm")} onConfirm={wipe} />
      </footer>}
    </div>
  );
}

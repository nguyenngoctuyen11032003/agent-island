import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InboxFilter, InboxView } from "../core/inbox-ipc";
import { Icon } from "./icons";
import { inbox } from "./inbox/client";
import { createDebouncer } from "./inbox/debounce";
import { ExplainPopover } from "./inbox/ExplainPopover";
import { HealthStrip } from "./inbox/HealthStrip";
import { SearchIcon } from "./inbox/icons";
import { useTi, type InboxKey } from "./inbox/i18n";
import { ItemRow, ROW_HEIGHT, rowDomId } from "./inbox/ItemRow";
import { isFieldTarget, keyAction, moveSelection } from "./inbox/keys";
import { MissedCard } from "./inbox/MissedCard";
import { canSnooze, flattenGroups, groupByConversation, matchesFilter, primaryAction, type FlatRow } from "./inbox/model";
import { useInbox } from "./inbox/useInbox";
import { VirtualList, type VirtualListHandle } from "./inbox/VirtualList";
import { ConfirmButton } from "./settings-ui";
import type { IslandTabProps } from "./tabs-registry";

export { InboxBadge } from "./inbox/InboxBadge";

const FILTERS: InboxFilter[] = ["all", "urgent", "people", "work", "other", "silenced"];
const SEARCH_DEBOUNCE_MS = 250;
const HOUR = 3_600_000;

/**
 * Tab "Hộp thư" (Gói 2, vùng M2-ui): một danh sách hợp nhất thay cho các tab thông báo/lịch rời rạc.
 * Bộ lọc, tìm kiếm (debounce), nhóm theo cuộc trò chuyện, danh sách ảo hóa (10.000 tin vẫn ~15 nút DOM),
 * phím tắt J/K/E/H/Enter chỉ khi tab đang giữ focus, Source Health, "Bạn đã bỏ lỡ", "Vì sao tôi thấy điều này".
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

  const fail = useCallback(() => setToast(t("actionFailed")), [setToast, t]);
  const idsOf = (r: FlatRow): string[] => (r.type === "group" && !expanded.has(r.group.key) ? r.group.items.map((x) => x.id) : [r.item.id]);

  const select = (i: number) => {
    const r = rows[i];
    if (!r) return;
    setSelKey(r.rowKey);
    lastIndex.current = i;
    list.current?.reveal(i);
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
    const act = keyAction({ key: e.key, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, inField: isFieldTarget(e.target) });
    if (!act) return;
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
  }, []);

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
  const seeAll = () => { setQuery(""); setText(""); debounce.current.cancel(); setF("all"); data.dropDigest(); };
  const digestIds = data.digest?.groups.flatMap((g) => g.itemIds) ?? [];
  const readAll = () => void inbox.markAll("read", digestIds).then((n) => { setToast(t("missedReadDone", { n })); data.dropDigest(); data.reload(); }, fail);
  const snoozeDigest = () => void inbox.snooze(digestIds, Date.now() + HOUR).then((ok) => { setToast(t(ok ? "snoozedToast" : "actionFailed")); if (ok) data.dropDigest(); data.reload(); }, fail);
  const wipe = () => inbox.wipe().then((ok) => { setToast(t(ok ? "wipeDone" : "actionFailed")); setSelKey(null); data.reload(); }, fail);

  const counts = data.result?.counts;
  const badgeFor = (f: InboxFilter) => (f === "urgent" ? counts?.urgentUnread : f === "silenced" ? counts?.silenced : undefined) || undefined;
  const primary = sel ? primaryAction(sel.item) : null;

  return (
    <div ref={root} className="inb" onKeyDown={onKey} onMouseDown={grab} onBlur={release}>
      <div className="inb-top">
        <label className="inb-search">
          <SearchIcon size={14} />
          <span className="inb-sr">{t("search")}</span>
          <input type="search" value={query} placeholder={t("searchPh")} spellCheck={false} maxLength={200}
            onChange={(e) => { setQuery(e.target.value); debounce.current.call(e.target.value); }}
            onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); debounce.current.cancel(); setText(""); } if (e.key === "ArrowDown") { e.preventDefault(); list.current?.focus(); select(moveSelection(selIndex, 1, rows.length)); } }} />
          {query && <button type="button" className="icon-btn round" onClick={() => { setQuery(""); debounce.current.cancel(); setText(""); }} aria-label={t("clearSearch")} title={t("clearSearch")}><Icon name="x" size={12} /></button>}
        </label>
        <div className="inb-filters" role="group" aria-label={t("filterLabel")}>
          {FILTERS.map((f) => (
            <button key={f} type="button" className={`inb-filter${filter === f ? " on" : ""}`} aria-pressed={filter === f} onClick={() => setF(f)}>
              {t(`f_${f}` as InboxKey)}{badgeFor(f) ? <em>{badgeFor(f)}</em> : null}
            </button>
          ))}
        </div>
      </div>

      <HealthStrip health={data.health} now={now} onToast={setToast} />

      {data.digest && <MissedCard digest={data.digest} onSeeAll={seeAll} onReadAll={readAll} onSnooze={snoozeDigest} onDismiss={data.dropDigest} />}

      {data.status === "loading" ? <Skeleton label={t("loading")} />
        : data.status === "error" ? (
          <State icon="warn" tone="warn" title={t("errorLoad")} hint={t("errorHint")} role="alert"
            action={<button type="button" className="btn small" onClick={data.reload}><Icon name="history" size={12} />{t("retry")}</button>} />
        ) : rows.length === 0 ? (
          text ? <State icon="bell" title={t("emptySearch", { q: text })} action={<button type="button" className="btn small" onClick={seeAll}>{t("showAll")}</button>} />
            : filter !== "all" ? <State icon="bell" title={t("emptyFilter")} hint={t("emptyFilterHint")} action={<button type="button" className="btn small" onClick={() => setF("all")}>{t("showAll")}</button>} />
            : <State icon="bell" title={t("empty")} hint={t("emptyHint")} />
        ) : (
          <VirtualList ref={list} count={rows.length} rowHeight={ROW_HEIGHT} label={t("listLabel")} activeId={sel ? rowDomId(sel.rowKey) : undefined}
            onNearEnd={data.loadMore}
            renderRow={(i, style) => {
              const r = rows[i]!;
              return <ItemRow key={r.rowKey} row={r} index={i} setSize={rows.length} selected={i === selIndex} expanded={expanded.has(r.group.key)} now={now} style={style} t={tr} onPick={onPick} />;
            }} />
        )}
      {data.status === "ready" && data.refreshing && data.hasMore && <p className="inb-more" role="status">{t("loadingMore")}</p>}

      {sel && data.status === "ready" && rows.length > 0 && (
        <div className="inb-actbar" role="toolbar" aria-label={t("moreActions")}>
          {primary && (
            <button type="button" className="btn small primary" onClick={() => open(sel.item)} title={t(primary === "reply" ? "replyHint" : primary === "openConversation" ? "openConversationHint" : "open")}>
              <Icon name={primary === "reply" ? "chat" : "link"} size={12} />{t(primary)}
            </button>
          )}
          <button type="button" className="btn small" onClick={() => handled(sel)} aria-keyshortcuts="E"><Icon name="tick" size={12} />{t("markHandled")}</button>
          {canSnooze(sel.item) && <button type="button" className="btn small" onClick={() => snooze(sel)} aria-keyshortcuts="H"><Icon name="timer" size={12} />{t("snooze1h")}</button>}
          <span className="grow" />
          <button type="button" className="icon-btn round" onClick={() => setExplainId(sel.item.id)} aria-label={t("why")} title={t("why")} aria-haspopup="dialog" aria-expanded={explainId === sel.item.id}>
            <Icon name="sparkle" size={14} />
          </button>
        </div>
      )}

      {explainId && <ExplainPopover id={explainId} onClose={() => setExplainId(null)} onToast={setToast} />}

      <footer className="inb-foot">
        <span className="inb-hint">{t("shortcuts")}</span>
        <ConfirmButton className="btn small inb-wipe" label={t("wipe")} confirm={t("wipeConfirm")} onConfirm={wipe} />
      </footer>
    </div>
  );
}

function State({ icon, tone, title, hint, action, role = "status" }: { icon: string; tone?: "warn"; title: string; hint?: string; action?: React.ReactNode; role?: "status" | "alert" }) {
  return (
    <div className="inb-state" role={role}>
      <span className={`gicon${tone ? ` ${tone}` : ""}`} aria-hidden="true"><Icon name={icon} size={18} /></span>
      <p className="inb-state-title">{title}</p>
      {hint && <p className="inb-state-hint">{hint}</p>}
      {action}
    </div>
  );
}

function Skeleton({ label }: { label: string }) {
  return (
    <div className="inb-skel" role="status" aria-busy="true" aria-label={label}>
      {[0, 1, 2, 3].map((i) => <div key={i} className="inb-skel-row"><i /><span><i /><i /></span></div>)}
    </div>
  );
}

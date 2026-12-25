// Bảng agent theo PHIÊN: mỗi tab/cửa sổ AI bạn mở = một dòng, đúng một trạng thái (Cần bạn / Đang chạy / Xong / Rảnh).
// Agent phụ gộp vào phiên cha; phiên chạy nền ẩn (đếm riêng). Thuần trình bày: nhận dữ liệu + callback (test dựng bằng react-dom/server).
// G2: tìm không dấu, sắp xếp/nhóm theo dự án, điều hướng bàn phím (roving tabindex), thao tác hàng loạt, nhắc lại sau, nhãn nhánh/thời gian mở.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { AgentBoard, BoardItem, BoardStatus } from "../../../core/agent-board";
import type { TurnSummary } from "../../../core/agent-types";
import { AgentAvatar, FocusIcon, HideIcon, Icon } from "../../icons";
import type { Lang } from "../../i18n";
import { useKeyboardGrab } from "../../keyboard";
import { useListMotion } from "../../design/list-motion";
import { useHover } from "../../hold";
import { PencilIcon } from "../icons";
import { RenameField } from "../SessionList";
import { renameChanged } from "../session-model";
import type { Te } from "../i18n";
import type { Bt } from "./i18n";
import { arrange, flatIds, holdSections, oldDone, SNOOZE_MINUTES, stepId, unseenDone, type ItemMeta, type MetaOf, type Section, type SortMode, SORT_MODES } from "./arrange";
import { isSearchShortcut, isTypingTarget, rowKeyAction, searchKeyAction } from "./keys";
import { avatarState, clockText, iconSource, placeText, statusLine, summaryAria, timeText, uptimeText, type BoardFilter } from "./model";

type Stop = { stopPropagation(): void };

export interface BoardActions {
  open(sessionId: string): void;
  focus(sessionId: string, e?: Stop): void;
  hide(sessionId: string, e?: Stop): void;
  pin(sessionId: string, on: boolean): void | Promise<unknown>;
  rename(sessionId: string, name: string): Promise<boolean>;
  /** Hẹn nhắc lại phiên Cần bạn sau `minutes` phút (0 = bỏ hẹn). Thiếu = không có nút nhắc lại. */
  snooze?(sessionId: string, minutes: number): void | Promise<unknown>;
  /** Đánh dấu đã xem nhiều phiên Xong. */
  ackMany?(sessionIds: string[]): void | Promise<unknown>;
  /** Ẩn nhiều phiên khỏi danh sách. */
  hideMany?(sessionIds: string[]): void | Promise<unknown>;
  /** Hiện lại mọi phiên đã ẩn. Thiếu = không có nút. */
  unhide?(): void;
}

export interface BoardViewProps {
  board: AgentBoard;
  now: number;
  bt: Bt;
  te: Te;
  lang: Lang;
  filter: BoardFilter;
  onFilter(f: BoardFilter): void;
  pinned: ReadonlySet<string>;
  /** Tên người dùng đã đặt (để ô đổi tên mở sẵn đúng tên). */
  renamed: ReadonlySet<string>;
  showBackground: boolean;
  onToggleBackground(): void;
  actions: BoardActions;
  /** Tóm tắt lượt vừa xong (file đổi, lệnh, kết quả) theo phiên. */
  summaries?: ReadonlyMap<string, TurnSummary>;
  /** Cách xếp (mặc định theo trạng thái) và hàm đổi. */
  sort?: SortMode;
  onSort?(m: SortMode): void;
  /** Dữ liệu phụ của phiên (dự án thật, nhánh git, hẹn nhắc lại…). */
  meta?: MetaOf;
  /** Truy vấn khởi tạo (test). */
  initialQuery?: string;
  /** Phiên đang được đưa cửa sổ lên: nút của nó quay để biết đã nhận cú bấm. */
  jumping?: string | null;
  /** Vừa đưa cửa sổ lên nhưng không chắc tab: nói rõ giới hạn + nút sao chép tên phiên để tự chọn tab. */
  focusNote?: { name: string } | null;
  onDismissFocusNote?(): void;
  onCopyName?(name: string): void;
}

/** Một hai phiên thì hàng nút lọc chỉ là khung thừa; đang lọc thì luôn giữ để còn đường quay lại "Tất cả". */
export const FILTER_MIN = 3;
/** Dưới mức này nhìn là thấy hết: không hiện ô tìm + cách xếp (phím "/" hoặc Ctrl+F vẫn gọi ra được). */
export const TOOLS_MIN = 6;
/** Số hàng từ đó dùng content-visibility để chỉ vẽ hàng nhìn thấy (ít phiên: giữ nguyên hành vi cũ). */
export const MANY_ROWS = 30;

function SnoozeMenu({ name, bt, active, onPick, onClose }: { name: string; bt: Bt; active: boolean; onPick(minutes: number): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLButtonElement>("button")?.focus(); }, []);
  const items = (): HTMLButtonElement[] => [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
  return (
    <div ref={ref} className="ab-menu" role="menu" aria-orientation="horizontal" aria-label={bt("snoozeMenuAria", { name })} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        const els = items(), i = els.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === "Escape") { e.preventDefault(); onClose(); }
        else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
      }}
      onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node | null)) onClose(); }}>
      {SNOOZE_MINUTES.map((m) => <button key={m} type="button" role="menuitem" className="ab-chipbtn" onClick={() => onPick(m)}>{m === 60 ? bt("snoozeHour") : bt("snoozeMin", { n: m })}</button>)}
      {active && <button type="button" role="menuitem" className="ab-chipbtn ab-chipbtn-off" onClick={() => onPick(0)}>{bt("snoozeCancel")}</button>}
    </div>
  );
}

export interface RowNav {
  /** Hàng này là điểm dừng Tab duy nhất của danh sách (roving tabindex). */
  tabStop: boolean;
  onFocusRow(id: string): void;
  onNav(id: string, dir: 1 | -1 | "first" | "last"): void;
}
const NO_NAV: RowNav = { tabStop: true, onFocusRow: () => undefined, onNav: () => undefined };

export function BoardRow({ it, now, bt, te, lang, pinned, renamed, actions, summary, meta, nav = NO_NAV, jumping = false, gone = false, defaultEditing = false }: { it: BoardItem; now: number; bt: Bt; te: Te; lang: Lang; pinned: boolean; renamed: boolean; actions: BoardActions; summary?: TurnSummary; meta?: ItemMeta; nav?: RowNav; jumping?: boolean; /** Đã biến mất trong lúc đang trỏ: chỉ còn giữ chỗ. */ gone?: boolean; defaultEditing?: boolean }) {
  const [editing, setEditing] = useState(defaultEditing);
  const [err, setErr] = useState(false);
  const [menu, setMenu] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);
  const line = statusLine(it, bt);
  const place = placeText(it, lang);
  const name = it.dup ? `${it.name} #${it.dup}` : it.name;
  const time = timeText(it, now, bt);
  const snoozedAt = it.status === "needs" && meta?.snoozedUntil !== undefined && meta.snoozedUntil > now ? meta.snoozedUntil : undefined;
  const up = uptimeText(meta?.startedAt ?? it.startedAt, now);
  // Lượt vừa xong: số file đã đổi (từ tóm tắt lượt), gọn trong dòng trạng thái thay vì một khối riêng.
  const extra = it.status === "done" && summary?.filesChanged ? te("sumFiles", { n: summary.filesChanged }) : "";
  const commit = async (v: string | null) => {
    setEditing(false);
    if (v === null || !renameChanged(v, it.name, renamed)) return;
    setErr(!(await actions.rename(it.sessionId, v)));
  };
  const aria = [name, place, bt(it.status === "needs" ? "needs" : it.status), line.head, line.text, it.unseen && it.status !== "needs" ? bt("newAria") : "", time, snoozedAt ? bt("snoozedAria", { t: clockText(snoozedAt, lang) }) : ""].filter(Boolean).join(". ");
  const canSnooze = it.status === "needs" && !!actions.snooze;
  const closeMenu = (refocus: boolean) => { setMenu(false); if (refocus) mainRef.current?.focus(); };
  const pick = (m: number) => { closeMenu(true); void actions.snooze?.(it.sessionId, m); };
  const onMainKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const a = rowKeyAction(e, { onRow: e.target === e.currentTarget, needs: canSnooze });
    if (!a) return;
    e.preventDefault();
    switch (a.type) {
      case "nav": nav.onNav(it.sessionId, a.dir); break;
      case "open": actions.open(it.sessionId); break;
      case "pin": void actions.pin(it.sessionId, !pinned); break;
      case "hide": nav.onNav(it.sessionId, 1); actions.hide(it.sessionId); break; // tiêu điểm sang hàng kế trước khi hàng này biến mất
      case "jump": actions.focus(it.sessionId); break;
      case "rename": setEditing(true); break;
      case "snooze": setMenu(true); break;
    }
  };
  return (
    <li data-lm={it.sessionId} className={`ab-row ab-${it.status}${it.need ? ` ab-n-${it.need}` : ""}${it.unseen ? " ab-unseen" : ""}${pinned ? " ab-pinned" : ""}${snoozedAt ? " ab-snoozed" : ""}${gone ? " ab-gone" : ""}${editing ? " ab-editing" : ""}`}
      onKeyDown={(e) => { if (e.key === "F2" && !e.defaultPrevented && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); setEditing(true); } }}>
      <div ref={mainRef} className="ab-main" role="button" tabIndex={nav.tabStop ? 0 : -1} data-sid={it.sessionId} aria-label={aria} aria-keyshortcuts="P H O R Z"
        onFocus={(e) => { if (e.target === e.currentTarget) nav.onFocusRow(it.sessionId); }} onClick={() => actions.open(it.sessionId)} onKeyDown={onMainKey}>
        <AgentAvatar state={avatarState(it)} label={bt(it.status === "needs" ? "needs" : it.status)} source={iconSource(it)} />
        <div className="ab-body">
          <div className="ab-l1">
            {editing ? <RenameField initial={renamed ? it.name : ""} te={te} onDone={(v) => void commit(v)} /> : <span className="ab-name" title={name}>{name}</span>}
            {it.unseen && it.status === "done" && <span className="ab-new">{bt("newTag")}</span>}
            {snoozedAt && <span className="ab-snz" title={bt("snoozedNote")}><Icon name="clock" size={12} />{bt("snoozedUntil", { t: clockText(snoozedAt, lang) })}</span>}
            {pinned && <Icon name="pin" size={12} />}
            <span className="ab-gap" />
            {(it.context !== undefined || time) && <span className="ab-when">
              {it.context !== undefined && <span className={`ab-ctx ${it.context >= 85 ? "hot" : it.context >= 70 ? "warm" : ""}`} title={bt("ctxTitle", { n: Math.round(it.context) })}>{Math.round(it.context)}%</span>}
              {time && <span className="ab-time">{time}</span>}
            </span>}
          </div>
          <div className="ab-l2">
            <span className="ab-head">{line.head}</span>
            {extra && <span className="ab-extra">{extra}</span>}
            {line.text && <span className="ab-text sens" title={line.text}>{it.need === "reply" || it.asked ? `“${line.text}”` : line.text}</span>}
          </div>
          <div className="ab-l3">
            {it.project && <span className="ab-proj" title={it.project}><Icon name="folder" size={12} />{it.project}</span>}
            {meta?.branch && <span className="ab-branch sens" title={bt("branchTitle", { b: meta.branch })}><Icon name="branch" size={12} />{meta.branch}</span>}
            {place && <span className="ab-place">{place}</span>}
            {up && <span className="ab-up" title={bt("upTitle", { t: up })}>{bt("up", { t: up })}</span>}
            {it.helpers > 0 && <span className="ab-helpers">{bt("helpers", { n: it.helpers })}</span>}
            {it.task && <span className="ab-task sens" title={it.task}>{it.task}</span>}
          </div>
          {err && <div className="ax-err" role="alert">{te("renameFail")}</div>}
        </div>
      </div>
      <div className="ab-acts">
        {/* Nút phụ nổi trên hàng, không chiếm chỗ: thời gian nằm sát nút mở thay vì cách một khoảng trống. Ẩn nằm xa nút mở nhất. */}
        <span className="ab-more" data-overlap-ok="nằm trên phần chữ đã che mờ bằng mask (board.css)">
          <button type="button" tabIndex={-1} className="ab-btn ab-soft" aria-label={te("renameAria", { name })} title={te("rename")} onClick={(e) => { e.stopPropagation(); setEditing(true); }}><PencilIcon size={14} /></button>
          <button type="button" tabIndex={-1} className="ab-btn ab-soft" aria-label={bt("hideAria", { name })} title={bt("hide")} onClick={(e) => actions.hide(it.sessionId, e)}><HideIcon /></button>
          {canSnooze && <button type="button" tabIndex={-1} className={`ab-btn ab-soft ${snoozedAt ? "on" : ""}`} aria-haspopup="menu" aria-expanded={menu} aria-label={bt("snoozeAria", { name })} title={bt("snooze")}
            onClick={(e) => { e.stopPropagation(); setMenu((v) => !v); }}><Icon name="clock" size={14} /></button>}
          <button type="button" tabIndex={-1} className={`ab-btn ab-soft ${pinned ? "on" : ""}`} aria-pressed={pinned} aria-label={te(pinned ? "unpinAria" : "pinAria", { name })} title={te(pinned ? "unpin" : "pin")}
            onClick={(e) => { e.stopPropagation(); void actions.pin(it.sessionId, !pinned); }}><Icon name="pin" size={14} /></button>
        </span>
        <button type="button" tabIndex={-1} className={`ab-btn ab-jump ${it.status === "needs" ? "hot" : ""}`} aria-busy={jumping} aria-label={bt("jumpAria", { name })} title={bt("jump")} onClick={(e) => { e.stopPropagation(); actions.focus(it.sessionId, e); }}>{jumping ? <span className="ai-spin" aria-hidden="true" /> : <FocusIcon size={16} />}</button>
      </div>
      {menu && canSnooze && <SnoozeMenu name={name} bt={bt} active={!!snoozedAt} onPick={pick} onClose={() => closeMenu(false)} />}
    </li>
  );
}

export function BoardFilterBar({ board, filter, onFilter, bt }: { board: AgentBoard; filter: BoardFilter; onFilter(f: BoardFilter): void; bt: Bt }) {
  const opts: Array<{ f: BoardFilter; n: number; dot?: boolean }> = [
    { f: "all", n: board.items.length },
    { f: "needs", n: board.counts.needs },
    { f: "running", n: board.counts.running },
    { f: "done", n: board.counts.done, dot: board.counts.unseen > 0 },
  ];
  return (
    <div className="ab-filter" role="radiogroup" aria-label={`${bt("filterAria")}. ${summaryAria(board, bt)}`} onClick={(e) => e.stopPropagation()}>
      {opts.map((o) => (
        <button key={o.f} type="button" role="radio" aria-checked={filter === o.f} className={`ab-seg ab-seg-${o.f}${filter === o.f ? " on" : ""}${o.n === 0 && o.f !== "all" ? " zero" : ""}`} onClick={() => onFilter(o.f)}>
          <span>{bt(o.f === "all" ? "all" : o.f)}</span>
          <b className="ab-seg-n">{o.n}</b>
          {o.dot && <i className="ab-seg-dot" aria-label={bt("newAria")} />}
        </button>
      ))}
    </div>
  );
}

/** Ô tìm + chọn cách xếp. "/" hoặc Ctrl+F (ở tab Agent) đưa tiêu điểm vào ô; Esc xóa. */
function BoardTools({ query, onQuery, sort, onSort, bt, inputRef, onToFirst }: { query: string; onQuery(q: string): void; sort: SortMode; onSort?(m: SortMode): void; bt: Bt; inputRef: React.RefObject<HTMLInputElement | null>; onToFirst(): void }) {
  const grab = useKeyboardGrab(inputRef);
  return (
    <div className="ab-tools" onClick={(e) => e.stopPropagation()}>
      <div className={`ab-search${query ? " has" : ""}`}>
        <Icon name="search" size={14} />
        <input ref={inputRef} type="text" role="searchbox" value={query} maxLength={80} spellCheck={false} autoComplete="off" aria-label={bt("searchLabel")} placeholder={bt("searchPlaceholder")} aria-keyshortcuts="/ Control+F"
          onMouseDown={grab} onChange={(e) => onQuery(e.target.value)} onBlur={() => void window.island?.invoke("island:keyboard", false)}
          onKeyDown={(e) => {
            const a = searchKeyAction(e, query);
            if (!a) return;
            e.preventDefault(); // tiêu thụ phím: island không thu lại vì Esc này
            if (a === "clear") onQuery("");
            else if (a === "blur") e.currentTarget.blur();
            else onToFirst();
          }} />
        {query && <button type="button" className="ab-search-x" aria-label={bt("searchClear")} title={bt("searchClear")} onClick={() => { onQuery(""); inputRef.current?.focus(); }}><Icon name="x" size={12} /></button>}
      </div>
      {onSort && (
        <label className="ab-sort">
          <span className="ax-sr">{bt("sortLabel")}</span>
          <select value={sort} aria-label={bt("sortLabel")} onChange={(e) => onSort(e.target.value as SortMode)}>
            {SORT_MODES.map((m) => <option key={m} value={m}>{bt(`sort_${m}` as const)}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

function SectionHead({ s, bt, extra }: { s: Section; bt: Bt; /** Thao tác hàng loạt của chính mục này (đã xem tất cả, ẩn phiên cũ). */ extra?: React.ReactNode }) {
  if (s.kind === "project") {
    const title = s.project ?? bt("projectNone");
    return (
      <h3 className="ab-sec-h ab-grp-h" data-lm={`#${s.key}`}><Icon name="folder" size={12} /><span className="ab-grp-t" title={title}>{title}</span><span className="ab-sec-n">{s.items.length}</span>{s.needs > 0 && <span className="ab-grp-needs">{bt("groupNeeds", { n: s.needs })}</span>}</h3>
    );
  }
  const st = s.status as BoardStatus;
  const head = <h3 className="ab-sec-h" data-lm={`#${s.key}`}><span>{bt(st)}</span><span className="ab-sec-n">{s.items.length}</span></h3>;
  return extra ? <div className="ab-sec-top">{head}{extra}</div> : head;
}

export function BoardView(p: BoardViewProps) {
  const { board, bt } = p;
  const sort = p.sort ?? "status";
  const [query, setQuery] = useState(p.initialQuery ?? "");
  const [active, setActive] = useState<string | undefined>();
  const [confirmHide, setConfirmHide] = useState(false);
  const [note, setNote] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const grab = useKeyboardGrab(searchRef);

  const arranged = useMemo(() => arrange(board, { filter: p.filter, query, sort, pinned: p.pinned, lang: p.lang, ...(p.meta ? { meta: p.meta } : {}), now: p.now }), [board, p.filter, query, sort, p.pinned, p.lang, p.meta, p.now]);
  // AG-06: đang trỏ/focus vào bảng thì hàng không đổi chỗ và không có nút nào chen lên trên chúng. Bạn tự đổi lọc/xếp/tìm/ghim thì xếp lại.
  const [over, hover] = useHover();
  const holdKey = `${p.filter}|${sort}|${query}|${[...p.pinned].join()}|${p.showBackground}`;
  const last = useRef<{ key: string; sections: readonly Section[]; filterBar: boolean; tools: boolean; bulk: boolean; bulkInHead: boolean } | null>(null);
  const frozen = over && last.current?.key === holdKey && last.current.sections.length > 0 ? last.current : null;
  const hidden = useRef(new Set<string>()); // hàng bạn vừa bấm Ẩn: rút hẳn, không giữ chỗ
  const kept = frozen && hidden.current.size ? frozen.sections.map((s) => ({ ...s, items: s.items.filter((i) => !hidden.current.has(i.sessionId)) })).filter((s) => s.items.length) : frozen?.sections ?? null;
  const { sections, gone } = holdSections(kept, arranged.sections);
  if (!frozen) hidden.current.clear();
  const ids = useMemo(() => flatIds(sections).filter((id) => !gone.has(id)), [sections, gone]);
  const tabId = active !== undefined && ids.includes(active) ? active : ids[0];
  const searching = query.trim().length > 0;

  const focusRow = (id: string | null) => {
    if (!id) return;
    const el = [...(rootRef.current?.querySelectorAll<HTMLElement>(".ab-main") ?? [])].find((x) => x.dataset.sid === id);
    el?.focus();
  };
  const nav: Omit<RowNav, "tabStop"> = {
    onFocusRow: (id) => setActive(id),
    onNav: (id, dir) => focusRow(stepId(ids, id, dir)),
  };

  // "/" hoặc Ctrl+F trong tab: tới ô tìm (không cướp khi đang gõ ở ô nhập khác).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isSearchShortcut(e, isTypingTarget(e.target as HTMLElement | null))) return;
      e.preventDefault();
      setToolsOpen(true);
      grab();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [grab]);
  useEffect(() => { if (!confirmHide) return; const t = setTimeout(() => setConfirmHide(false), 8000); return () => clearTimeout(t); }, [confirmHide]);

  // Phiên đổi nhóm/thêm/bớt thì trượt tới chỗ mới. Đang gõ tìm thì đổi tức thì (mỗi phím một lượt trượt sẽ rối).
  useListMotion(rootRef, searching ? "?" : sections.map((s) => `#${s.key}:${s.items.map((i) => i.sessionId).join()}`).join("|"));
  const unseen = useMemo(() => unseenDone(board), [board]);
  const old = useMemo(() => oldDone(board, p.now, p.pinned), [board, p.now, p.pinned]);
  const actions: BoardActions = {
    ...p.actions,
    hide: (id, e) => { hidden.current.add(id); p.actions.hide(id, e); },
    ...(p.actions.hideMany ? { hideMany: (list: string[]) => { for (const id of list) hidden.current.add(id); return p.actions.hideMany!(list); } } : {}),
  };
  const rowProps = { now: p.now, bt, te: p.te, lang: p.lang, actions };
  const row = (it: BoardItem) => <BoardRow key={it.sessionId} it={it} pinned={p.pinned.has(it.sessionId)} renamed={p.renamed.has(it.sessionId)} summary={p.summaries?.get(it.sessionId)} meta={p.meta?.(it.sessionId)} jumping={p.jumping === it.sessionId} gone={gone.has(it.sessionId)} nav={{ ...nav, tabStop: it.sessionId === tabId }} {...rowProps} />;
  const markSeen = () => { const n = unseen.length; void p.actions.ackMany?.(unseen.map((i) => i.sessionId)); setNote(bt("markedSeen", { n })); };
  const hideOld = () => { const n = old.length; void actions.hideMany?.(old.map((i) => i.sessionId)); setConfirmHide(false); setNote(bt("hiddenOld", { n })); };
  const hasBulk = !!(p.actions.ackMany && unseen.length > 0) || !!(p.actions.hideMany && old.length > 0);
  const showTools = board.items.length >= TOOLS_MIN || (board.items.length > 0 && (toolsOpen || query.length > 0 || sort !== "status"));
  const many = arranged.shown > MANY_ROWS;

  // Nằm cùng dòng tiêu đề mục "Xong" (đúng nơi nó tác động); không có mục đó thì đứng riêng một dòng.
  const bulkInHead = frozen ? frozen.bulkInHead : hasBulk && sections.some((x) => x.kind === "status" && x.status === "done");
  const filterBar = frozen ? frozen.filterBar : board.items.length >= FILTER_MIN || p.filter !== "all";
  const tools = frozen ? frozen.tools : showTools;
  const bulkOn = frozen ? frozen.bulk : hasBulk;
  if (!frozen) last.current = { key: holdKey, sections, filterBar, tools, bulk: hasBulk, bulkInHead };
  const bulk = bulkOn && (
    <div className="ab-bulk" role="group" aria-label={bt("bulkAria")} onClick={(e) => e.stopPropagation()}>
      {p.actions.ackMany && unseen.length > 0 && <button type="button" className="ab-chipbtn" aria-label={bt("markAllSeenAria", { n: unseen.length })} onClick={markSeen}><Icon name="tick" size={12} />{bt("markAllSeen", { n: unseen.length })}</button>}
      {p.actions.hideMany && old.length > 0 && !confirmHide && <button type="button" className="ab-chipbtn" aria-label={bt("hideOldAria", { n: old.length })} onClick={() => setConfirmHide(true)}><HideIcon />{bt("hideOld", { n: old.length })}</button>}
      {p.actions.hideMany && old.length > 0 && confirmHide && (
        <span className="ab-confirm" role="alertdialog" aria-label={bt("hideOldConfirm", { n: old.length })}>
          <span>{bt("hideOldConfirm", { n: old.length })}</span>
          <button type="button" className="ab-chipbtn ab-chipbtn-warn" onClick={hideOld}>{bt("hideOldYes")}</button>
          <button type="button" className="ab-chipbtn" onClick={() => setConfirmHide(false)}>{bt("hideOldNo")}</button>
        </span>
      )}
    </div>
  );

  return (
    <section ref={rootRef} className={`ab-board${many ? " ab-many" : ""}`} aria-label={summaryAria(board, bt)} {...hover}>
      {filterBar && <BoardFilterBar board={board} filter={p.filter} onFilter={p.onFilter} bt={bt} />}
      {tools && <BoardTools query={query} onQuery={setQuery} sort={sort} onSort={p.onSort} bt={bt} inputRef={searchRef} onToFirst={() => focusRow(ids[0] ?? null)} />}
      {!bulkInHead && bulk}
      {p.focusNote && (
        <div className="ab-focusnote" role="status" onClick={(e) => e.stopPropagation()}>
          <span>{bt("tabUnknown", { name: p.focusNote.name })}</span>
          {p.onCopyName && <button type="button" className="ab-chipbtn" onClick={() => p.onCopyName!(p.focusNote!.name)}>{bt("copyName")}</button>}
          {p.onDismissFocusNote && <button type="button" className="ab-search-x" aria-label={bt("dismiss")} title={bt("dismiss")} onClick={p.onDismissFocusNote}><Icon name="x" size={12} /></button>}
        </div>
      )}
      <span id={hintId} className="ax-sr">{bt("kbdHint")}</span>
      <div className="ax-sr" role="status" aria-live="polite">{note || (searching ? bt("searchResult", { n: arranged.shown, total: arranged.total }) : "")}</div>
      {sections.map((s) => (
        <div key={s.key} className={`ab-sec ${s.kind === "status" ? `ab-sec-${s.status}` : s.kind === "project" ? "ab-sec-project" : "ab-sec-flat"}`}
          aria-label={s.kind === "project" ? bt("groupAria", { title: s.project ?? bt("projectNone"), n: s.items.length, needs: s.needs }) : s.kind === "status" ? bt("sectionAria", { title: bt(s.status as BoardStatus), n: s.items.length }) : undefined}>
          {s.kind !== "flat" && <SectionHead s={s} bt={bt} extra={bulkInHead && s.kind === "status" && s.status === "done" ? bulk : undefined} />}
          <ul className="ab-rows" aria-describedby={hintId}>{s.items.map(row)}</ul>
        </div>
      ))}
      {arranged.shown === 0 && board.items.length > 0 && (
        <div className="ab-empty" role="status">
          {searching ? bt("noMatch", { q: query.trim() }) : bt("emptyFilter")}
          {searching ? <button type="button" className="ab-link" onClick={() => { setQuery(""); searchRef.current?.focus(); }}>{bt("searchClear")}</button> : <button type="button" className="ab-link" onClick={() => p.onFilter("all")}>{bt("showAll")}</button>}
        </div>
      )}
      {board.hidden > 0 && p.actions.unhide && (
        <div className="ab-bg-note">
          <button type="button" className="ab-link" onClick={(e) => { e.stopPropagation(); p.actions.unhide!(); }}>{bt("hiddenShow", { n: board.hidden })}</button>
        </div>
      )}
      {(board.background > 0 || p.showBackground) && (
        <div className="ab-bg-note">
          <span>{board.background > 0 ? bt("background", { n: board.background }) : ""}</span>
          <button type="button" className="ab-link" onClick={(e) => { e.stopPropagation(); p.onToggleBackground(); }}>{p.showBackground ? bt("hideBackground") : bt("showBackground")}</button>
        </div>
      )}
    </section>
  );
}

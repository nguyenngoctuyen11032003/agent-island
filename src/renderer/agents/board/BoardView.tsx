// Bảng agent theo PHIÊN: mỗi tab/cửa sổ AI bạn mở = một dòng, đúng một trạng thái (Cần bạn / Đang chạy / Xong / Rảnh).
// Agent phụ gộp vào phiên cha; phiên chạy nền ẩn (đếm riêng). Thuần trình bày: nhận dữ liệu + callback (test dựng bằng react-dom/server).
import { useState } from "react";
import type { AgentBoard, BoardItem, BoardStatus } from "../../../core/agent-board";
import type { TurnSummary } from "../../../core/agent-types";
import { AgentAvatar, FocusIcon, HideIcon, Icon } from "../../icons";
import type { Lang } from "../../i18n";
import { isRealKey } from "../../i18n/ime";
import { PencilIcon } from "../icons";
import { RosterIcon, type RosterIconName } from "../roster/icons";
import { RenameField } from "../SessionList";
import { renameChanged } from "../session-model";
import type { Te } from "../i18n";
import type { Bt } from "./i18n";
import { avatarState, filterItems, iconSource, placeText, statusLine, summaryAria, timeText, type BoardFilter } from "./model";

export interface BoardActions {
  open(sessionId: string): void;
  focus(sessionId: string, e: React.MouseEvent): void;
  hide(sessionId: string, e: React.MouseEvent): void;
  pin(sessionId: string, on: boolean): void | Promise<unknown>;
  rename(sessionId: string, name: string): Promise<boolean>;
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
}

const SECTIONS: readonly BoardStatus[] = ["needs", "running", "done", "idle"];

function lineIcon(it: BoardItem): RosterIconName | null {
  if (it.status === "needs") return it.need === "reply" ? "reply" : it.need!;
  if (it.status === "running") return it.quietMs !== undefined && it.quietMs >= 60_000 ? "silent" : "running";
  if (it.status === "done") return it.failed ? "failed" : it.asked ? "reply" : "done";
  return null;
}

export function BoardRow({ it, now, bt, te, lang, pinned, renamed, actions, summary, defaultEditing = false }: { it: BoardItem; now: number; bt: Bt; te: Te; lang: Lang; pinned: boolean; renamed: boolean; actions: BoardActions; summary?: TurnSummary; defaultEditing?: boolean }) {
  const [editing, setEditing] = useState(defaultEditing);
  const [err, setErr] = useState(false);
  const line = statusLine(it, bt);
  const icon = lineIcon(it);
  const place = placeText(it, lang);
  const name = it.dup ? `${it.name} #${it.dup}` : it.name;
  const time = timeText(it, now, bt);
  // Lượt vừa xong: số file đã đổi (từ tóm tắt lượt), gọn trong dòng trạng thái thay vì một khối riêng.
  const extra = it.status === "done" && summary?.filesChanged ? te("sumFiles", { n: summary.filesChanged }) : "";
  const commit = async (v: string | null) => {
    setEditing(false);
    if (v === null || !renameChanged(v, it.name, renamed)) return;
    setErr(!(await actions.rename(it.sessionId, v)));
  };
  const aria = [name, place, bt(it.status === "needs" ? "needs" : it.status), line.head, line.text, it.unseen && it.status !== "needs" ? bt("newAria") : "", time].filter(Boolean).join(". ");
  return (
    <li className={`ab-row ab-${it.status}${it.need ? ` ab-n-${it.need}` : ""}${it.unseen ? " ab-unseen" : ""}${pinned ? " ab-pinned" : ""}`}
      onKeyDown={(e) => { if (e.key === "F2" && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); setEditing(true); } }}>
      <div className="ab-main" role="button" tabIndex={0} aria-label={aria} onClick={() => actions.open(it.sessionId)}
        onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (isRealKey(e) || e.key === " ") { e.preventDefault(); actions.open(it.sessionId); } }}>
        <AgentAvatar state={avatarState(it)} label={bt(it.status === "needs" ? "needs" : it.status)} source={iconSource(it)} />
        <div className="ab-body">
          <div className="ab-l1">
            {editing ? <RenameField initial={renamed ? it.name : ""} te={te} onDone={(v) => void commit(v)} /> : <span className="ab-name" title={name}>{name}</span>}
            {it.unseen && it.status === "done" && <span className="ab-new">{bt("newTag")}</span>}
            {pinned && <Icon name="pin" size={11} />}
            <span className="ab-gap" />
            {it.context !== undefined && it.context >= 70 && <span className={`ab-ctx ${it.context >= 85 ? "hot" : ""}`} title="context">{Math.round(it.context)}%</span>}
            {time && <span className="ab-time">{time}</span>}
          </div>
          <div className="ab-l2">
            {icon && <RosterIcon name={icon} size={14} />}
            <span className="ab-head">{line.head}</span>
            {extra && <span className="ab-extra">{extra}</span>}
            {line.text && <span className="ab-text sens" title={line.text}>{it.need === "reply" || it.asked ? `“${line.text}”` : line.text}</span>}
          </div>
          <div className="ab-l3">
            {it.project && <span className="ab-proj" title={it.project}><Icon name="folder" size={11} />{it.project}</span>}
            {place && <span className="ab-place">{place}</span>}
            {it.helpers > 0 && <span className="ab-helpers">{bt("helpers", { n: it.helpers })}</span>}
            {it.task && <span className="ab-task sens" title={it.task}>{it.task}</span>}
          </div>
          {err && <div className="ax-err" role="alert">{te("renameFail")}</div>}
        </div>
      </div>
      <div className="ab-acts">
        <button type="button" className={`ab-btn ab-soft ${pinned ? "on" : ""}`} aria-pressed={pinned} aria-label={te(pinned ? "unpinAria" : "pinAria", { name })} title={te(pinned ? "unpin" : "pin")}
          onClick={(e) => { e.stopPropagation(); void actions.pin(it.sessionId, !pinned); }}><Icon name="pin" size={14} /></button>
        <button type="button" className="ab-btn ab-soft" aria-label={te("renameAria", { name })} title={te("rename")} onClick={(e) => { e.stopPropagation(); setEditing(true); }}><PencilIcon size={14} /></button>
        <button type="button" className="ab-btn ab-soft" aria-label={bt("hideAria", { name })} title={bt("hide")} onClick={(e) => actions.hide(it.sessionId, e)}><HideIcon /></button>
        <button type="button" className={`ab-btn ab-jump ${it.status === "needs" ? "hot" : ""}`} aria-label={bt("jumpAria", { name })} title={bt("jump")} onClick={(e) => { e.stopPropagation(); actions.focus(it.sessionId, e); }}><FocusIcon size={15} /></button>
      </div>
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

/** Danh sách ghim lên đầu MỖI mục (giữ thứ tự của lõi trong phần còn lại). */
const pinFirst = (list: BoardItem[], pinned: ReadonlySet<string>) => [...list.filter((i) => pinned.has(i.sessionId)), ...list.filter((i) => !pinned.has(i.sessionId))];

export function BoardView(p: BoardViewProps) {
  const { board, bt } = p;
  const rowProps = { now: p.now, bt, te: p.te, lang: p.lang, actions: p.actions };
  const row = (it: BoardItem) => <BoardRow key={it.sessionId} it={it} pinned={p.pinned.has(it.sessionId)} renamed={p.renamed.has(it.sessionId)} summary={p.summaries?.get(it.sessionId)} {...rowProps} />;
  const list = filterItems(board, p.filter);
  return (
    <section className="ab-board" aria-label={summaryAria(board, bt)}>
      {board.items.length > 0 && <BoardFilterBar board={board} filter={p.filter} onFilter={p.onFilter} bt={bt} />}
      {p.filter === "all"
        ? SECTIONS.map((st) => {
            const items = pinFirst(board.items.filter((i) => i.status === st), p.pinned);
            if (!items.length) return null;
            return (
              <div key={st} className={`ab-sec ab-sec-${st}`} aria-label={bt("sectionAria", { title: bt(st), n: items.length })}>
                <h3 className="ab-sec-h"><span>{bt(st)}</span><span className="ab-sec-n">{items.length}</span></h3>
                <ul className="ab-rows">{items.map(row)}</ul>
              </div>
            );
          })
        : list.length > 0
          ? <ul className="ab-rows">{pinFirst(list, p.pinned).map(row)}</ul>
          : board.items.length > 0 && <div className="ab-empty" role="status">{bt("emptyFilter")}<button type="button" className="ab-link" onClick={() => p.onFilter("all")}>{bt("showAll")}</button></div>}
      {(board.background > 0 || p.showBackground) && (
        <div className="ab-bg-note">
          <span>{board.background > 0 ? bt("background", { n: board.background }) : ""}</span>
          <button type="button" className="ab-link" onClick={(e) => { e.stopPropagation(); p.onToggleBackground(); }}>{p.showBackground ? bt("hideBackground") : bt("showBackground")}</button>
        </div>
      )}
    </section>
  );
}

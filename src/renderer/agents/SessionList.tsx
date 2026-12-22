// Danh sách phiên M6: nhóm theo dự án, ghim, đổi tên tại chỗ (F2/nút), chip môi trường từ xa và chip agent, bộ lọc "cần tôi", ẩn phiên cũ.
// Bản thuần (nhận `te`, hành động qua props) + hàng có trạng thái nhỏ (đang đổi tên). Dữ liệu dựng ở session-model.ts.
import { useEffect, useId, useRef, useState } from "react";
import type { TurnSummary } from "../../core/agent-types";
import { actionText, elapsed, SOURCE_LABEL } from "../format";
import { useT } from "../i18n";
import { AgentAvatar, FocusIcon, HideIcon, Icon } from "../icons";
import { grabKeyboard } from "./client";
import { PencilIcon } from "./icons";
import { useTe, type Te } from "./i18n";
import { HIDE_OLD_CHOICES, renameChanged, renameKeyAction, rowKeyAction, type Group, type Row } from "./session-model";
import { TurnSummaryLineView } from "./TurnSummaryLine";
import { isImeKey } from "../i18n/ime";

// ---------------------------------------------------------------- thanh công cụ

export interface SessionToolbarProps {
  te: Te;
  groupByProject: boolean;
  onlyNeedsMe: boolean;
  needsCount: number;
  hideOlderHours: number;
  hiddenOld: number;
  onGroup(v: boolean): void;
  onNeeds(v: boolean): void;
  onHideOld(hours: number): void;
}

export function SessionToolbarView(p: SessionToolbarProps) {
  const { te } = p;
  // Giá trị cài đặt ngoài danh sách chọn (đặt tay trong Cài đặt) vẫn hiện đúng thay vì nhảy về "Không ẩn".
  const choices = HIDE_OLD_CHOICES.includes(p.hideOlderHours) ? HIDE_OLD_CHOICES : [...HIDE_OLD_CHOICES, p.hideOlderHours].sort((a, b) => a - b);
  return (
    <div className="ax-bar" role="toolbar" aria-label={te("toolbar")} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={`ax-toggle ${p.groupByProject ? "on" : ""}`} aria-pressed={p.groupByProject} onClick={() => p.onGroup(!p.groupByProject)}>{te("groupBy")}</button>
      <button type="button" className={`ax-toggle ${p.onlyNeedsMe ? "on" : ""}`} aria-pressed={p.onlyNeedsMe} title={te("onlyNeedsTip")} onClick={() => p.onNeeds(!p.onlyNeedsMe)}>
        {te("onlyNeeds")}{p.needsCount > 0 && <span className="ax-badge">{p.needsCount}</span>}
      </button>
      <label className="ax-sel">
        <span>{te("hideOldLabel")}</span>
        <select value={p.hideOlderHours} onChange={(e) => p.onHideOld(Number(e.target.value))}>
          {choices.map((h) => <option key={h} value={h}>{h === 0 ? te("hideOldOff") : te("hideOldAfter", { n: h })}</option>)}
        </select>
      </label>
      {p.hiddenOld > 0 && <span className="ax-hidden-note">{te("hiddenOld", { n: p.hiddenOld })}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- chip

/** Chip agent (chỉ khi không phải Claude, hoặc khi danh sách có nhiều loại agent) và chip môi trường từ xa. */
export function RowChips({ row, showAgent, te }: { row: Row; showAgent: boolean; te: Te }) {
  return (
    <>
      {(showAgent || row.agent !== "claude") && <span className={`ax-chip ax-agent ax-agent-${row.agent}`} aria-label={te("agentAria", { agent: row.agentName })}>{row.agentName}</span>}
      {row.env && <span className="ax-chip ax-env" aria-label={te("envAria", { env: row.env })} title={row.env}>{row.env}</span>}
      {row.s.source === "unknown" && <span className="src">{SOURCE_LABEL.unknown}</span>}
    </>
  );
}

// ---------------------------------------------------------------- đổi tên tại chỗ

export function RenameField({ initial, te, onDone }: { initial: string; te: Te; onDone(value: string | null): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const hintId = useId();
  useEffect(() => {
    grabKeyboard(true);
    const t = setTimeout(() => { ref.current?.focus(); ref.current?.select(); }, 40);
    return () => { clearTimeout(t); grabKeyboard(false); };
  }, []);
  const finish = (v: string | null) => { if (done.current) return; done.current = true; onDone(v); };
  return (
    <span className="ax-rn" onClick={(e) => e.stopPropagation()}>
      <input ref={ref} className="ax-rename" defaultValue={initial} maxLength={60} aria-label={te("renameField")} aria-describedby={hintId} spellCheck={false}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation(); // không để Enter/Space/F2 chạm vào phím tắt của hàng
          const a = renameKeyAction(e.key, isImeKey(e));
          if (a === "commit") { e.preventDefault(); finish(e.currentTarget.value); } else if (a === "cancel") { e.preventDefault(); finish(null); }
        }}
        onBlur={(e) => finish(e.currentTarget.value)} />
      <span id={hintId} className="ax-sr">{te("renameHint")}</span>
    </span>
  );
}

// ---------------------------------------------------------------- hàng phiên

export interface RowActions {
  open(sessionId: string): void;
  focus(row: Row, e: React.MouseEvent): void;
  hide(sessionId: string, e: React.MouseEvent): void;
  pin(sessionId: string, on: boolean): void | Promise<unknown>;
  rename(sessionId: string, name: string): Promise<boolean>;
}

export interface AgentRowProps {
  row: Row;
  now: number;
  summary?: TurnSummary;
  showAgent: boolean;
  actions: RowActions;
  /** Chỉ để test: mở sẵn ô đổi tên. */
  defaultEditing?: boolean;
}

export function AgentRow({ row, now, summary, showAgent, actions, defaultEditing = false }: AgentRowProps) {
  const t = useT();
  const { te } = useTe();
  const [editing, setEditing] = useState(defaultEditing);
  const [err, setErr] = useState(false);
  const s = row.s;
  const commit = async (v: string | null) => {
    setEditing(false);
    if (v === null || !renameChanged(v, row.name, row.renamed)) return;
    setErr(!(await actions.rename(s.id, v)));
  };
  const text = actionText(s, now, t);
  return (
    <li className={`row agent-row ax-row ${s.state} ${row.pinned ? "ax-pinned" : ""}`} onClick={() => actions.open(s.id)}
      onKeyDown={(e) => { if (e.key === "F2" && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); setEditing(true); } }}>
      <div className="ax-row-main" role="button" tabIndex={0} aria-label={`${row.name}: ${t(s.state)}. ${text}`}
        onKeyDown={(e) => { if (e.target !== e.currentTarget) return; const a = rowKeyAction(e.key, true); if (a === "open") { e.preventDefault(); actions.open(s.id); } }}>
        <AgentAvatar state={s.state} label={t(s.state)} source={s.source} />
        <div className="grow">
          <div className="title">
            {editing ? <RenameField initial={row.renamed ? row.name : ""} te={te} onDone={(v) => void commit(v)} /> : <span className="nm">{row.name}</span>}
            {row.pinned && <span className="ax-chip ax-pin-tag">{te("pinnedTag")}</span>}
            <RowChips row={row} showAgent={showAgent} te={te} />
          </div>
          <div className="sub sens" title={text}>{text}</div>
          {s.state === "done" && summary && <TurnSummaryLineView summary={summary} te={te} />}
          {err && <div className="ax-err" role="alert">{te("renameFail")}</div>}
        </div>
        <div className="meta"><span className="time">{elapsed(s, now)}</span>{s.context !== undefined && <span className={`ctx ${s.context >= 85 ? "hot" : ""}`} title={t("contextFull")}>{Math.round(s.context)}%</span>}</div>
      </div>
      <div className="row-acts">
        <button type="button" className={`icon-btn round ax-pin-btn ${row.pinned ? "on" : "hide-btn"}`} aria-pressed={row.pinned} aria-label={te(row.pinned ? "unpinAria" : "pinAria", { name: row.name })} title={te(row.pinned ? "unpin" : "pin")}
          onClick={(e) => { e.stopPropagation(); void actions.pin(s.id, !row.pinned); }}><Icon name="pin" size={14} /></button>
        <button type="button" className="icon-btn round hide-btn ax-rename-btn" aria-label={te("renameAria", { name: row.name })} title={te("rename")}
          onClick={(e) => { e.stopPropagation(); setEditing(true); }}><PencilIcon size={14} /></button>
        <button type="button" className="icon-btn round hide-btn" onClick={(e) => actions.hide(s.id, e)} aria-label={t("hide")} title={t("hide")}><HideIcon /></button>
        <button type="button" className="icon-btn round" onClick={(e) => actions.focus(row, e)} aria-label={t("focus")} title={t("focus")}><FocusIcon size={15} /></button>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- nhóm

export interface SessionGroupsProps {
  groups: Group[];
  now: number;
  summaries: Map<string, TurnSummary>;
  mixedAgents: boolean;
  actions: RowActions;
  te: Te;
}

export function SessionGroups({ groups, now, summaries, mixedAgents, actions, te }: SessionGroupsProps) {
  return (
    <>
      {groups.map((g) => (
        <section key={g.key} className={`ax-group ${g.pinnedGroup ? "pinned" : ""}`} aria-label={g.pinnedGroup ? te("pinnedTag") : g.title ? te("groupAria", { name: g.title, n: g.rows.length }) : undefined}>
          {/* Nhóm một phiên trùng tên dự án: hàng phiên đã nói đủ (tên nhóm vẫn ở aria-label). */}
          {(g.pinnedGroup || (g.title && !(g.rows.length === 1 && g.rows[0]!.name === g.title))) && <h3 className="ax-group-h">{g.pinnedGroup ? <><Icon name="pin" size={12} />{te("pinnedTag")}</> : g.title}<span className="ax-count">{g.rows.length}</span></h3>}
          <ul className="rows">
            {g.rows.map((r) => <AgentRow key={r.s.id} row={r} now={now} summary={summaries.get(r.s.id)} showAgent={mixedAgents} actions={actions} />)}
          </ul>
        </section>
      ))}
    </>
  );
}

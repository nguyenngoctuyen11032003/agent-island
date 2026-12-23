// Các mảnh giao diện của Launcher: dòng kết quả (memo), danh sách theo nhóm, chip chế độ, dòng hướng dẫn, màn bản nháp.
import { memo, useId, type RefObject } from "react";
import type { LauncherDraft, LauncherGroup, LauncherMode, LauncherRow } from "../../core/m8-types";
import { Button, IconButton } from "../design";
import { Icon } from "../icons";
import { fieldLabel, GROUP_KEY, type Lt } from "./i18n";
import { GUIDE, iconFor, MODE_KEY, rowEqual } from "./model";
import { isRealKey } from "../i18n/ime";

// ───────────────────────── Dòng kết quả ─────────────────────────
export interface LncRowProps {
  row: LauncherRow;
  /** Vị trí trong danh sách phẳng; cũng là phần đuôi id của option (aria-activedescendant). */
  index: number;
  selected: boolean;
  /** Nhãn phím cho gợi ý hành động (chuỗi nguyên thủy để so sánh nông được). */
  enterLabel: string;
  altLabel: string;
  onPick(index: number): void;
  onHover(index: number): void;
}
/** Chỉ vẽ lại khi dòng đổi nội dung, đổi vị trí, hoặc đổi trạng thái chọn: gõ phím/mũi tên chỉ chạm tối đa 2 dòng. */
export const rowPropsEqual = (a: LncRowProps, b: LncRowProps): boolean =>
  a.index === b.index && a.selected === b.selected && a.enterLabel === b.enterLabel && a.altLabel === b.altLabel && a.onPick === b.onPick && a.onHover === b.onHover && (a.row === b.row || rowEqual(a.row, b.row));

export const optionId = (index: number): string => `lnc-opt-${index}`;

function RowImpl({ row, index, selected, enterLabel, altLabel, onPick, onHover }: LncRowProps) {
  const ic = iconFor(row);
  return (
    <div id={optionId(index)} role="option" aria-selected={selected} className={`lnc-row${selected ? " is-on" : ""}`}
      tabIndex={-1} onMouseMove={selected ? undefined : () => onHover(index)} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(index)}
      onKeyDown={(e) => { if (isRealKey(e) || e.key === " ") { e.preventDefault(); onPick(index); } }}>
      <span className="lnc-ic" aria-hidden="true">{ic.kind === "ext" ? <span className="lnc-ext">{ic.text}</span> : <Icon name={ic.name} size={16} />}</span>
      <span className="lnc-t">
        <span className="lnc-title" title={row.title}>{row.title}</span>
        {row.sub && <span className="lnc-sub" title={row.sub}>{row.sub}</span>}
      </span>
      {selected && (row.hint || row.altHint) && (
        <span className="lnc-hints">
          {row.hint && <span className="lnc-hint"><kbd>{enterLabel}</kbd>{row.hint}</span>}
          {row.altHint && <span className="lnc-hint"><kbd>{altLabel}</kbd>{row.altHint}</span>}
        </span>
      )}
    </div>
  );
}
const LncRow = memo(RowImpl, rowPropsEqual);

// ───────────────────────── Danh sách theo nhóm ─────────────────────────
export interface ResultListProps {
  groups: readonly LauncherGroup[];
  sel: number;
  t: Lt;
  onPick(index: number): void;
  onHover(index: number): void;
}
function ResultListImpl({ groups, sel, t, onPick, onHover }: ResultListProps) {
  const base = useId();
  const enterLabel = t("keyEnter"), altLabel = t("keyCtrlEnter");
  let offset = 0;
  return (
    <>
      {groups.map((g) => {
        const start = offset;
        offset += g.rows.length;
        const hid = `${base}-g-${g.id}`;
        return (
          <div key={g.id} role="group" aria-labelledby={hid} className="lnc-group">
            <div id={hid} className="lnc-group-title">{g.label || t(GROUP_KEY[g.id] ?? "groupCommands")}</div>
            {g.rows.map((r, i) => <LncRow key={r.id} row={r} index={start + i} selected={start + i === sel} enterLabel={enterLabel} altLabel={altLabel} onPick={onPick} onHover={onHover} />)}
          </div>
        );
      })}
    </>
  );
}
export const ResultList = memo(ResultListImpl);

// ───────────────────────── Chip chế độ ─────────────────────────
export function ModeChip({ mode, t, onClear }: { mode: Exclude<LauncherMode, "search">; t: Lt; onClear(): void }) {
  const name = t(MODE_KEY[mode]);
  return (
    <span className="lnc-mode">
      <span className="lnc-mode-name">{name}</span>
      <IconButton icon="x" size={12} label={t("modeClear", { mode: name })} onMouseDown={(e) => e.preventDefault()} onClick={onClear} />
    </span>
  );
}

// ───────────────────────── Dòng hướng dẫn khi ô rỗng ─────────────────────────
export function Guide({ t, onFill }: { t: Lt; onFill(text: string): void }) {
  return (
    <div className="lnc-guide" role="group" aria-label={t("guide")}>
      <span className="lnc-guide-title">{t("guide")}</span>
      <span className="lnc-guide-list">
        {GUIDE.map((g) => (
          <button key={g.prefix} type="button" className="lnc-guide-btn" aria-label={t("guideUse", { p: g.prefix, what: t(g.key) })} onMouseDown={(e) => e.preventDefault()} onClick={() => onFill(g.fill)}>
            <kbd>{g.prefix}</kbd><span>{t(g.key)}</span>
          </button>
        ))}
      </span>
    </div>
  );
}

// ───────────────────────── Bản nháp ─────────────────────────
export interface DraftCardProps {
  draft: LauncherDraft;
  t: Lt;
  /** Bản nháp đang hiện đúng là của câu đang gõ (mới được xác nhận). */
  ready: boolean;
  busy: boolean;
  confirmRef: RefObject<HTMLButtonElement | null>;
  onConfirm(): void;
  onEdit(): void;
}
/** "2026-12-24" thành "Thứ Năm, 24 tháng 12, 2026": viết đủ thứ và tháng để nhìn là biết app hiểu đúng ngày chưa (3/4 không còn mơ hồ). */
function longDate(iso: string, t: Lt): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Intl.DateTimeFormat(t("dateLocale"), { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(+m[1]!, +m[2]! - 1, +m[3]!)) : iso;
}
/** Các dòng [nhãn, giá trị] để HIỂN THỊ. Sự kiện gộp ngày + giờ + bắt đầu thành một dòng Thời gian; trường gửi đi vẫn giữ nguyên. */
export function draftRows(draft: LauncherDraft, t: Lt): Array<[string, string]> {
  const f = draft.fields;
  if (draft.kind !== "event") return Object.entries(f).filter(([, v]) => v !== "").map(([k, v]) => [fieldLabel(t, k), v]);
  const [d = "", h = ""] = f.date ? [f.date, f.time ?? ""] : (f.start ?? "").split("T");
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(f)) {
    if (v === "" || k === "date" || k === "time" || k === "start") continue;
    out.push(k === "durationMin" ? [fieldLabel(t, "duration"), t("minutes", { n: v })] : [fieldLabel(t, k), v]);
    if (k === "title" && d) out.push([fieldLabel(t, "when"), h ? `${h}, ${longDate(d, t)}` : `${longDate(d, t)} (${t("allDay")})`]);
  }
  return out;
}
export function DraftCard({ draft, t, ready, busy, confirmRef, onConfirm, onEdit }: DraftCardProps) {
  const id = useId();
  const entries = draftRows(draft, t);
  const mail = draft.kind === "mail";
  /** Sự kiện chưa có ngày thì không tạo được: nói ngay ở đây thay vì để bấm rồi mới báo lỗi. */
  const noWhen = !mail && entries.length > 0 && !draft.fields.date && !draft.fields.start;
  return (
    <section className="lnc-draft" aria-labelledby={`${id}-h`} aria-describedby={`${id}-n`}>
      <h2 id={`${id}-h`} className="lnc-draft-title">{t(mail ? "draftMail" : "draftEvent")}</h2>
      <p id={`${id}-n`} className="lnc-draft-note">{t(mail ? "draftMailNote" : "draftEventNote")}</p>
      {entries.length === 0
        ? <p className="lnc-draft-empty">{t("draftEmpty")}</p>
        : <dl className="lnc-fields">{entries.map(([k, v]) => <div key={k} className="lnc-field"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {noWhen && <p className="lnc-draft-note" role="status">{t("draftNoWhen")}</p>}
      {!ready && <p className="lnc-draft-note" role="status">{t("draftPending")}</p>}
      <div className="lnc-draft-actions">
        <Button ref={confirmRef} variant="primary" icon="check" disabled={!ready || busy || entries.length === 0 || noWhen} loading={busy} onMouseDown={(e) => e.preventDefault()} onClick={onConfirm}>{t(mail ? "confirmMail" : "confirmEvent")}</Button>
        <Button variant="ghost" onClick={onEdit}>{t("editDraft")}</Button>
      </div>
    </section>
  );
}

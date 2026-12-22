import { useEffect, useRef, useState } from "react";
import type { DeadlineItem, StudyState } from "../../core/ent-types";
import { ConfirmIcon } from "../ConfirmIcon";
import { ErrorState, Skeleton } from "../design";
import { ConfirmButton } from "../settings-ui";
import { clipText } from "./format";
import type { LoadStatus } from "./hooks";
import { useTe, type EntKey } from "./i18n";
import { CARD_MAX, countdown, focusMinutes, gradeForKey, GRADES, isFlipKey, parseLocalInput, sortDeadlines, submitThenClear, TITLE_MAX, validCard, validDeadline, type Grade, type Review } from "./study-model";

export interface StudyActions {
  setActive(id: string | null): void;
  addDeadline(title: string, at: number, subject?: string): Promise<boolean>;
  removeDeadline(key: string): void;
  startReview(): void;
  flip(): void;
  grade(g: Grade): void;
  removeCard(): void;
  stopReview(): void;
  addCard(q: string, a: string, subject?: string): Promise<boolean>;
  importNotes(): void;
  openSettings(): void;
  retry(): void;
}

export interface StudyViewProps {
  status: LoadStatus;
  data: StudyState | null;
  now: number;
  review: Review;
  actions: StudyActions;
  /** Kết quả "Nhập từ ghi chú" gần nhất (null = chưa nhập). */
  importResult?: number | null;
  /** Đang chờ main phản hồi một thao tác (khóa nút gửi). */
  busy?: boolean;
}

function ReviewPanel({ review, actions }: { review: Review; actions: StudyActions }) {
  const { t } = useTe();
  const ref = useRef<HTMLDivElement>(null);
  const phase = review.phase;
  useEffect(() => { if (phase === "question" || phase === "answer") ref.current?.focus(); }, [phase]);
  if (review.phase === "idle") return null;
  if (review.phase === "loading") return <div className="ent-rv"><Skeleton rows={3} label={t("rvLoading")} /></div>;
  if (review.phase === "error") return <div className="ent-rv"><ErrorState title={t("rvError")} fix={t("loadErrorFix")} retryLabel={t("retry")} onRetry={actions.startReview} /></div>;
  if (review.phase === "done") return <div className="ent-rv" role="status"><b>{t("rvDone", { n: review.reviewed })}</b><button type="button" className="ent-b" onClick={actions.stopReview}>{t("close")}</button></div>;
  const { card } = review;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (review.phase === "question" && isFlipKey(e.key) && e.target === e.currentTarget) { e.preventDefault(); actions.flip(); return; }
    if (review.phase === "answer") { const g = gradeForKey(e.key); if (g !== null) { e.preventDefault(); actions.grade(g); } }
    if (e.key === "Escape") { e.stopPropagation(); actions.stopReview(); }
  };
  return (
    <div className="ent-rv live" ref={ref} tabIndex={0} role="group" aria-label={t("rvAria", { n: review.reviewed + 1 })} onKeyDown={onKey}>
      <div className="ent-rv-q sens"><span className="ent-rv-l">{t("rvQuestion")}</span>{card.q}</div>
      {review.phase === "answer" && <div className="ent-rv-a sens" aria-live="polite"><span className="ent-rv-l">{t("rvAnswer")}</span>{card.a}</div>}
      {review.phase === "question" ? (
        <div className="ent-rv-act"><button type="button" className="ent-b ent-b-ok" onClick={actions.flip}>{t("rvFlip")}</button><span className="ent-hint">{t("rvFlipKey")}</span></div>
      ) : (
        <div className="ent-rv-grades" role="group" aria-label={t("rvGradeAria")}>
          {GRADES.map((g) => <button key={g.grade} type="button" className={`ent-b ent-g${g.grade}`} aria-keyshortcuts={g.key} onClick={() => actions.grade(g.grade)}><kbd>{g.key}</kbd>{t(g.label)}</button>)}
        </div>
      )}
      <div className="ent-rv-foot">
        <ConfirmButton className="ent-b ent-b-text" label={t("rvRemove")} confirm={t("removeConfirm")} onConfirm={actions.removeCard} />
        <button type="button" className="ent-b ent-b-text" onClick={actions.stopReview}>{t("rvStop")}</button>
      </div>
    </div>
  );
}

function AddCardForm({ subjects, onAdd, busy }: { subjects: StudyState["subjects"]; onAdd(q: string, a: string, subject?: string): Promise<boolean>; busy?: boolean }) {
  const { t } = useTe();
  const [q, setQ] = useState(""), [a, setA] = useState(""), [s, setS] = useState("");
  const ok = validCard(q, a);
  return (
    <form className="ent-form" onSubmit={(e) => { e.preventDefault(); if (!ok || busy) return; void submitThenClear(() => onAdd(q.trim(), a.trim(), s || undefined), () => { setQ(""); setA(""); }); }}>
      <label className="ent-f"><span>{t("cardQ")}</span><textarea rows={2} maxLength={CARD_MAX} value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <label className="ent-f"><span>{t("cardA")}</span><textarea rows={2} maxLength={CARD_MAX} value={a} onChange={(e) => setA(e.target.value)} /></label>
      <div className="ent-f-row">
        {subjects.length > 0 && <label className="ent-f ent-f-inline"><span>{t("cardSubject")}</span><select value={s} onChange={(e) => setS(e.target.value)}><option value="">{t("noSubject")}</option>{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        <button type="submit" className="ent-b ent-b-ok" disabled={!ok || busy}>{t("cardAdd")}</button>
      </div>
    </form>
  );
}

function AddDeadlineForm({ subjects, onAdd, busy }: { subjects: StudyState["subjects"]; onAdd(title: string, at: number, subject?: string): Promise<boolean>; busy?: boolean }) {
  const { t } = useTe();
  const [title, setTitle] = useState(""), [when, setWhen] = useState(""), [s, setS] = useState("");
  const at = parseLocalInput(when);
  const ok = validDeadline(title, at);
  return (
    <form className="ent-form" onSubmit={(e) => { e.preventDefault(); if (!ok || busy || at === null) return; void submitThenClear(() => onAdd(title.trim(), at, s || undefined), () => { setTitle(""); setWhen(""); }); }}>
      <label className="ent-f"><span>{t("dlTitle")}</span><input type="text" maxLength={TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <div className="ent-f-row">
        <label className="ent-f ent-f-inline"><span>{t("dlWhen")}</span><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
        {subjects.length > 0 && <label className="ent-f ent-f-inline"><span>{t("cardSubject")}</span><select value={s} onChange={(e) => setS(e.target.value)}><option value="">{t("noSubject")}</option>{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        <button type="submit" className="ent-b ent-b-ok" disabled={!ok || busy}>{t("dlAdd")}</button>
      </div>
    </form>
  );
}

function DeadlineRow({ d, now, subjectName, color, onRemove }: { d: DeadlineItem; now: number; subjectName?: string; color?: string; onRemove(): void }) {
  const { lang, t } = useTe();
  const c = countdown(d.at, now);
  const when = new Date(d.at).toLocaleString(lang === "vi" ? "vi-VN" : "en-US", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <li className={`ent-dl ${c.tone}`}>
      <div className="ent-dl-main">
        <span className="ent-dl-t sens" title={d.title}>{clipText(d.title, 60)}</span>
        <span className="ent-dl-m">
          {subjectName && <span className="ent-dl-s"><i className="ent-dot" style={{ background: color }} aria-hidden="true" />{subjectName}</span>}
          <span>{when}</span>{d.fromCalendar && <span className="ent-tag">{t("fromCalendar")}</span>}
        </span>
      </div>
      <span className="ent-dl-c">{t(c.key as EntKey, c.vars)}</span>
      {!d.fromCalendar && <ConfirmIcon icon="trash" label={t("dlRemoveAria", { name: d.title })} confirm={t("dlRemove")} onConfirm={onRemove} />}
    </li>
  );
}

/** Tab "Học tập" (thuần): môn đang học, hạn nộp đếm ngược, thẻ ghi nhớ (ôn/thêm/nhập). Dữ liệu và hành động do người gọi truyền (StudyTab). */
export function StudyView({ status, data, now, review, actions, importResult, busy }: StudyViewProps) {
  const { t } = useTe();
  if (status === "loading" && !data) return <div className="ent-study" aria-busy="true"><Skeleton rows={4} label={t("loading")} /></div>;
  if (!data) return <div className="ent-study"><ErrorState title={t("loadError")} fix={t("loadErrorFix")} retryLabel={t("retry")} onRetry={actions.retry} /></div>;
  const subj = new Map(data.subjects.map((s) => [s.id, s]));
  const deadlines = sortDeadlines(data.deadlines, now);
  const reviewing = review.phase !== "idle";
  return (
    <div className="ent-study">
      <section className="ent-sec" aria-labelledby="ent-st-subj">
        <h3 id="ent-st-subj" className="ent-sec-h">{t("subjectsTitle")}</h3>
        {data.subjects.length === 0 ? (
          <div className="ent-empty"><span>{t("subjectsEmpty")}</span><button type="button" className="ent-b" onClick={actions.openSettings}>{t("openSettings")}</button></div>
        ) : (
          <>
            <div className="ent-subj" role="group" aria-label={t("subjectsTitle")}>
              {data.subjects.map((s) => {
                const on = data.activeSubject === s.id, mins = focusMinutes(data.todayFocusMsBySubject[s.id] ?? 0);
                return (
                  <button key={s.id} type="button" className={`ent-subj-chip${on ? " on" : ""}`} aria-pressed={on} title={on ? t("subjectOff") : t("subjectOn", { name: s.name })} onClick={() => actions.setActive(on ? null : s.id)}>
                    <i className="ent-dot" style={{ background: s.color }} aria-hidden="true" />
                    <span className="ent-clip">{s.name}</span>
                    {mins > 0 && <span className="ent-subj-m">{t("focusMin", { n: mins })}</span>}
                  </button>
                );
              })}
            </div>
            <p className="ent-hint">{t(data.activeSubject && subj.has(data.activeSubject) ? "subjectHintOn" : "subjectHintOff")}</p>
          </>
        )}
      </section>

      <section className="ent-sec" aria-labelledby="ent-st-dl">
        <h3 id="ent-st-dl" className="ent-sec-h">{t("deadlinesTitle")}</h3>
        {deadlines.length === 0 ? <div className="ent-hint" role="status">{t("deadlinesEmpty")}</div> : (
          <ul className="ent-dl-list">
            {deadlines.map((d) => { const s = d.subject ? subj.get(d.subject) : undefined; return <DeadlineRow key={d.key} d={d} now={now} {...(s ? { subjectName: s.name, color: s.color } : {})} onRemove={() => actions.removeDeadline(d.key)} />; })}
          </ul>
        )}
        <details className="ent-add"><summary>{t("dlAddTitle")}</summary><AddDeadlineForm subjects={data.subjects} onAdd={actions.addDeadline} busy={busy} /></details>
      </section>

      <section className="ent-sec" aria-labelledby="ent-st-cards">
        <h3 id="ent-st-cards" className="ent-sec-h">{t("cardsTitle")}</h3>
        <p className="ent-hint" role="status">{t("cardsCount", { due: data.dueCards, total: data.totalCards })}</p>
        {!reviewing && (
          data.totalCards === 0 ? <div className="ent-hint">{t("cardsEmpty")}</div>
            : <div className="ent-rv-act"><button type="button" className="ent-b ent-b-ok" disabled={data.dueCards === 0} onClick={actions.startReview}>{t("rvStart", { n: data.dueCards })}</button>{data.dueCards === 0 && <span className="ent-hint">{t("cardsNoneDue")}</span>}</div>
        )}
        <ReviewPanel review={review} actions={actions} />
        <div className="ent-cards-tools">
          <button type="button" className="ent-b" disabled={busy} onClick={actions.importNotes}>{t("importNotes")}</button>
          {typeof importResult === "number" && <span className="ent-hint" role="status">{t(importResult > 0 ? "importDone" : "importNone", { n: importResult })}</span>}
        </div>
        <p className="ent-hint">{t("importHint")}</p>
        <details className="ent-add"><summary>{t("cardAddTitle")}</summary><AddCardForm subjects={data.subjects} onAdd={actions.addCard} busy={busy} /></details>
      </section>
    </div>
  );
}

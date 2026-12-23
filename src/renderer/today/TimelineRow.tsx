import { memo } from "react";
import type { Lang } from "../i18n";
import { Icon } from "../icons";
import { timeOf } from "../calendar/format";
import { stageKey, type TaskEntry } from "../calendar/m3-model";
import type { Tc } from "../calendar/i18n";
import type { TimelineEntry } from "../../core/calendar-types";

interface RowProps { e: TimelineEntry; now: number; lang: Lang; t: Tc; onJoin(key: string): void; onComplete(e: TaskEntry): void }

/** Một dòng của dòng thời gian "Hôm nay": sự kiện (có Tham gia, nhãn trùng giờ), việc (hộp tích), nhắc. Cao tối thiểu 44 px. */
function Row({ e, now, lang, t, onJoin, onComplete }: RowProps) {
  if (e.type === "event") {
    const live = !e.allDay && e.at <= now && now < e.end;
    const past = !e.allDay && e.end <= now;
    const title = e.title || t("untitled");
    return (
      <li className={`today-row is-event${live ? " is-live" : ""}${past ? " is-past" : ""}${e.response === "declined" ? " is-declined" : ""}`} style={{ ["--cal-c" as string]: e.color }}>
        <span className="today-when">{e.allDay ? t("allDay") : timeOf(e.at, lang)}</span>
        <span className="cal-dot" aria-hidden="true" />
        <span className="today-what">
          <span className="today-title sens" title={title}>{title}</span>
          <span className="today-sub">
            {!e.allDay && <span>{timeOf(e.at, lang)} – {timeOf(e.end, lang)}</span>}
            {e.conflict && <span className="today-badge warn"><Icon name="warn" size={12} />{t("conflictBadge")}</span>}
            {e.tentative && <span className="today-badge">{t("tentative")}</span>}
            {e.response === "needsAction" && <span className="today-badge">{t("needsReply")}</span>}
            {e.response === "declined" && <span className="today-badge">{t("declined")}</span>}
          </span>
        </span>
        {e.join && !past && (
          <button type="button" className="cal-join-ic" onClick={() => onJoin(e.key)} aria-label={`${t("join")}: ${title}`} title={t("join")}><Icon name="camera" size={14} /></button>
        )}
      </li>
    );
  }
  if (e.type === "task") {
    const label = e.done ? t("taskDoneLabel", { title: e.title }) : t("taskComplete", { title: e.title });
    return (
      <li className={`today-row is-task${e.done ? " is-done" : ""}`}>
        <span className="today-when">{e.at !== null ? timeOf(e.at, lang) : ""}</span>
        <button type="button" className="today-check" role="checkbox" aria-checked={e.done} aria-label={label} disabled={e.done} onClick={() => onComplete(e)}>
          {e.done && <Icon name="tick" size={12} />}
        </button>
        <span className="today-what">
          <span className="today-title sens" title={e.title}>{e.title}</span>
          {e.list && <span className="today-sub"><span>{e.list}</span></span>}
        </span>
      </li>
    );
  }
  return (
    <li className="today-row is-reminder">
      <span className="today-when">{timeOf(e.at, lang)}</span>
      <span className="today-ic" aria-hidden="true"><Icon name="bell" size={14} /></span>
      <span className="today-what">
        <span className="today-title sens" title={e.title}>{e.title}</span>
        <span className="today-sub"><span>{t(stageKey(e.stage))}</span></span>
      </span>
    </li>
  );
}
export const TimelineRow = memo(Row);

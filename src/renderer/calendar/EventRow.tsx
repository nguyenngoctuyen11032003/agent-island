import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useContext, useId } from "react";
import type { CalItem } from "../../core/calendar-model";
import { LangContext, useT } from "../i18n";
import { Icon } from "../icons";
import { SERVICE_LABEL, rangeOf, timeOf } from "./format";

/** Một sự kiện trong danh sách; bấm để mở chi tiết ngay tại chỗ (không dùng hộp thoại). */
export function EventRow({ x, now, open, onToggle, onJoin, calName }: {
  x: CalItem; now: number; open: boolean; onToggle(): void; onJoin(key: string): void; calName?: string;
}) {
  const t = useT();
  const lang = useContext(LangContext);
  const reduce = useReducedMotion();
  const id = useId();
  const live = !x.allDay && x.start <= now && now < x.end;
  const past = x.end <= now;
  return (
    <li className={`cal-row${live ? " is-live" : ""}${past ? " is-past" : ""}${open ? " is-open" : ""}`} style={{ ["--cal-c" as string]: x.color }}>
      <div className="cal-row-main">
        <button className="cal-row-btn" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <span className="cal-when">{x.allDay ? t("calendar.allDay") : timeOf(x.start, lang)}</span>
          <span className="cal-dot" aria-hidden="true" />
          <span className="cal-what">
            <span className="cal-title">{x.title || "—"}</span>
            {(x.location || x.join) && <span className="cal-sub">{x.join ? SERVICE_LABEL[x.join.service] : x.location}</span>}
          </span>
        </button>
        {x.join && !past && (
          <button className="cal-join-ic" onClick={() => onJoin(x.key)} aria-label={`${t("calendar.join")}: ${x.title}`} title={t("calendar.join")}>
            <Icon name="camera" size={14} />
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div id={id} className="cal-detail" role="region" aria-label={t("calendar.details")}
            initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 560, damping: 40, mass: 0.9 }}>
            <dl>
              <dt>{t("calendar.time")}</dt><dd>{x.allDay ? t("calendar.allDay") : rangeOf(x, lang)}</dd>
              {x.location && <><dt>{t("calendar.where")}</dt><dd>{x.location}</dd></>}
              {calName && <><dt>{t("calendar.source")}</dt><dd>{calName}</dd></>}
              <dt>{t("calendar.via")}</dt><dd>{x.join ? SERVICE_LABEL[x.join.service] : t("calendar.noLink")}</dd>
            </dl>
            {x.join && !past && <button className="btn primary small cal-join" onClick={() => onJoin(x.key)}><Icon name="camera" size={13} />{t("calendar.join")}</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

import { AnimatePresence, motion } from "motion/react";
import { useContext, useId } from "react";
import type { CalItem } from "../../core/calendar-model";
import { Button, DUR, EASE, useMotionPrefs } from "../design";
import { LangContext, useT } from "../i18n";
import { Icon } from "../icons";
import { SERVICE_LABEL, rangeOf, timeOf } from "./format";

/** Một sự kiện trong danh sách; bấm để mở chi tiết ngay tại chỗ (không dùng hộp thoại). */
export function EventRow({ x, now, open, onToggle, onJoin, calName }: {
  x: CalItem; now: number; open: boolean; onToggle(): void; onJoin(key: string): void; calName?: string;
}) {
  const t = useT();
  const lang = useContext(LangContext);
  const reduce = useMotionPrefs().reduced;
  const id = useId();
  const live = !x.allDay && x.start <= now && now < x.end;
  const past = x.end <= now;
  const title = x.title || t("calendar.untitled");
  const sub = x.join ? SERVICE_LABEL[x.join.service] : x.location;
  return (
    <li className={`cal-row${live ? " is-live" : ""}${past ? " is-past" : ""}${open ? " is-open" : ""}`} style={{ ["--cal-c" as string]: x.color }}>
      <div className="cal-row-main">
        <button className="cal-row-btn" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <span className="cal-when">{x.allDay ? t("calendar.allDay") : timeOf(x.start, lang)}</span>
          <span className="cal-dot" aria-hidden="true" />
          <span className="cal-what">
            <span className="cal-title" title={title}>{title}</span>
            {sub && <span className="cal-sub" title={sub}>{sub}</span>}
          </span>
        </button>
        {x.join && !past && (
          <button className="cal-join-ic" onClick={() => onJoin(x.key)} aria-label={`${t("calendar.join")}: ${title}`} title={t("calendar.join")}>
            <Icon name="camera" size={14} />
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div id={id} className="cal-detail" role="region" aria-label={t("calendar.details")}
            // Chỉ mờ dần (opacity): cửa sổ dựng bằng CPU nên không kéo giãn chiều cao theo từng khung hình.
            initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0 } }}
            transition={reduce ? { duration: 0 } : { duration: DUR.base / 1000, ease: EASE.out }}>
            <dl>
              {title.length > 40 && <><dt>{t("calendar.event")}</dt><dd>{title}</dd></>}
              <dt>{t("calendar.time")}</dt><dd>{x.allDay ? t("calendar.allDay") : rangeOf(x, lang)}</dd>
              {x.location && <><dt>{t("calendar.where")}</dt><dd className="sens">{x.location}</dd></>}
              {calName && <><dt>{t("calendar.source")}</dt><dd>{calName}</dd></>}
              <dt>{t("calendar.via")}</dt><dd>{x.join ? SERVICE_LABEL[x.join.service] : t("calendar.noLink")}</dd>
            </dl>
            {x.join && !past && <Button variant="primary" size="sm" icon="camera" className="cal-join" onClick={() => onJoin(x.key)}>{t("calendar.join")}</Button>}
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

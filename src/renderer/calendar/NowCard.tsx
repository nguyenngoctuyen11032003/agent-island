import { useContext } from "react";
import type { CalItem } from "../../core/calendar-model";
import { LangContext, useT } from "../i18n";
import { Icon } from "../icons";
import { SERVICE_LABEL, minutesUntil, rangeOf } from "./format";

/**
 * Thẻ nổi bật: buổi đang diễn ra (thanh tiến độ thời gian) hoặc buổi sắp bắt đầu đang được nhắc (đếm ngược + Bỏ qua).
 * Nút Tham gia luôn là hành động chính.
 */
export function NowCard({ x, now, reminding, onJoin, onDismiss }: {
  x: CalItem; now: number; reminding: boolean; onJoin(key: string): void; onDismiss(key: string): void;
}) {
  const t = useT();
  const lang = useContext(LangContext);
  const live = x.start <= now && now < x.end;
  const pct = live ? Math.min(100, ((now - x.start) / Math.max(1, x.end - x.start)) * 100) : 0;
  const title = x.title || t("calendar.untitled");
  const sub = x.join ? SERVICE_LABEL[x.join.service] : x.location;
  const mins = live ? minutesUntil(x.end, now) : minutesUntil(x.start, now);
  const lead = live ? t("calendar.now") : `${t("calendar.startsIn")} ${mins} ${t("calendar.min")}`;
  return (
    <section className={`cal-now${live ? " is-live" : " is-soon"}`} style={{ ["--cal-c" as string]: x.color }} aria-live="polite" aria-label={lead}>
      <div className="cal-now-top">
        <span className="cal-now-lead">{live && <span className="cal-pulse" aria-hidden="true" />}{lead}</span>
        <span className="cal-now-time">{rangeOf(x, lang)}</span>
      </div>
      <div className="cal-now-title" title={title}>{title}</div>
      {sub && <div className="cal-now-sub" title={sub}>{sub}</div>}
      {live && (
        <div className="cal-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-valuetext={`${mins} ${t("calendar.min")} ${t("calendar.left")}`}>
          <i style={{ transform: `scaleX(${pct / 100})` }} />
        </div>
      )}
      <div className="cal-now-acts">
        {x.join && <button className="btn primary small" onClick={() => onJoin(x.key)}><Icon name="camera" size={13} />{t("calendar.join")}</button>}
        {reminding && <button className="btn small" onClick={() => onDismiss(x.key)}>{t("calendar.dismiss")}</button>}
      </div>
    </section>
  );
}

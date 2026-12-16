import { useContext, useMemo, useState } from "react";
import { dayBuckets, type CalItem } from "../core/calendar-model";
import { EventRow } from "./calendar/EventRow";
import { NowCard } from "./calendar/NowCard";
import { dayLabel, timeOf } from "./calendar/format";
import { useCalendar } from "./calendar/useCalendar";
import { LangContext, useT } from "./i18n";
import { Icon } from "./icons";
import { api } from "./ipc-ns";
import type { IslandTabProps } from "./tabs-registry";

/** Tab Lịch trên island: hôm nay / ngày mai, buổi đang diễn ra nổi bật, bấm xem chi tiết, nút Tham gia. */
export function CalendarTab({ now, setToast, snap }: IslandTabProps) {
  const t = useT();
  const lang = useContext(LangContext);
  const { state, failed, reload } = useCalendar();
  const [open, setOpen] = useState<string | null>(null);
  const cal = api("calendar");

  const joinFailed = () => setToast(t("calendar.joinFailed"));
  const join = (key: string) => { void cal.join(key).then((ok) => { if (!ok) joinFailed(); }, joinFailed); };
  const dismiss = (key: string) => { void cal.dismiss(key).catch(() => {}); };
  const refresh = () => { void cal.refresh().catch(() => setToast(t("calendar.errorLoad"))); };
  const names = useMemo(() => new Map(state?.calendars.map((c) => [c.id, c.name]) ?? []), [state]);
  const buckets = useMemo(() => dayBuckets(state?.items ?? [], now), [state, now]);

  if (failed) return <Empty icon="warn" tone="warn" title={t("calendar.errorLoad")} action={<button className="btn small" onClick={reload}>{t("calendar.retry")}</button>} />;
  if (!state) return <Skeleton label={t("calendar.loading")} />;
  if (!state.calendars.length) {
    return <Empty icon="calendar" title={t("calendar.emptyNoCal")} hint={t("calendar.emptyNoCalHint")}
      action={<button className="btn primary small" onClick={() => void window.island.invoke("app:settings", "#calendar")}><Icon name="plus" size={13} />{t("calendar.openSettings")}</button>} />;
  }

  const enabled = state.calendars.filter((c) => c.enabled);
  const firstLoad = enabled.length > 0 && enabled.every((c) => c.lastOk === undefined) && (state.loading || enabled.some((c) => c.status === "idle"));
  const broken = enabled.filter((c) => c.status === "error");
  const stale = enabled.filter((c) => c.stale && c.lastOk !== undefined);
  const oldest = stale.reduce<number | undefined>((m, c) => (m === undefined || (c.lastOk ?? 0) < m ? c.lastOk : m), undefined);
  const reminding = new Set(state.reminders ?? []);
  const meeting = state.meetingKey ? state.items.find((x) => x.key === state.meetingKey) : undefined;
  const soon = state.items.find((x) => reminding.has(x.key) && x.key !== meeting?.key);
  const hero = meeting ?? soon;
  const moduleOff = snap.settings.modules.calendar !== true;
  const list = (items: CalItem[]) => (
    <ul className="cal-list">
      {items.map((x) => (
        <EventRow key={x.key} x={x} now={now} open={open === x.key} onToggle={() => setOpen(open === x.key ? null : x.key)} onJoin={join} calName={names.get(x.calId)} />
      ))}
    </ul>
  );

  return (
    <div className="cal">
      <header className="cal-head">
        <div className="cal-head-tx">
          <h2>{t("calendar.today")}</h2>
          <span className="cal-date">{dayLabel(now, lang)}</span>
        </div>
        <button className="icon-btn round cal-refresh" onClick={refresh} aria-label={t("calendar.refresh")} title={t("calendar.refresh")} disabled={state.loading} aria-busy={state.loading}>
          <Icon name="history" size={15} />
        </button>
      </header>

      {(moduleOff || broken.length > 0 || oldest !== undefined) && (
        <div className="cal-notes" role="status">
          {moduleOff && <p className="cal-note"><Icon name="moon" size={12} />{t("calendar.moduleOff")}</p>}
          {broken.map((c) => (
            <p key={c.id} className="cal-note warn"><Icon name="warn" size={12} />
              <span><b>{c.name || t("calendar.source")}</b>: {t(`calendar.err_${c.error ?? "network"}` as const)}{c.error === "http" && c.httpStatus ? ` (${c.httpStatus})` : ""}</span>
            </p>
          ))}
          {oldest !== undefined && <p className="cal-note"><Icon name="timer" size={12} />{t("calendar.staleAt")} {timeOf(oldest, lang)}</p>}
        </div>
      )}

      {firstLoad ? <Skeleton label={t("calendar.loading")} /> : (
        <>
          {hero && <NowCard x={hero} now={now} reminding={reminding.has(hero.key)} onJoin={join} onDismiss={dismiss} />}
          <section className="cal-day" aria-label={t("calendar.today")}>
            {buckets.today.length ? list(buckets.today) : <p className="cal-none">{t("calendar.emptyToday")}</p>}
          </section>
          <section className="cal-day" aria-labelledby="cal-tmr">
            <h3 id="cal-tmr">{t("calendar.tomorrow")}</h3>
            {buckets.tomorrow.length ? list(buckets.tomorrow) : <p className="cal-none">{t("calendar.emptyDay")}</p>}
          </section>
        </>
      )}
    </div>
  );
}

function Empty({ icon, tone, title, hint, action }: { icon: string; tone?: "warn"; title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="cal-empty" role="status">
      <span className={`gicon${tone ? ` ${tone}` : ""}`} aria-hidden="true"><Icon name={icon} size={18} /></span>
      <p className="cal-empty-title">{title}</p>
      {hint && <p className="cal-empty-hint">{hint}</p>}
      {action}
    </div>
  );
}

function Skeleton({ label }: { label: string }) {
  return (
    <div className="cal-skel" role="status" aria-busy="true" aria-label={label}>
      {[0, 1, 2].map((i) => <div key={i} className="cal-skel-row"><i /><i /></div>)}
    </div>
  );
}

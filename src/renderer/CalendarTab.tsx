import { useContext, useMemo, useRef, useState } from "react";
import { InVhead } from "./tabs/InVhead";
import { dayBuckets, type CalItem } from "../core/calendar-model";
import { AccountNotes } from "./calendar/AccountNotes";
import { createActions, type ToastKey } from "./calendar/actions";
import { calendarClient } from "./calendar/client";
import { ConflictList } from "./calendar/ConflictList";
import { EventRow } from "./calendar/EventRow";
import { useTc } from "./calendar/i18n";
import { calendarNames, conflictLines, conflictPartners, conflictsSoon, hasCalendarSource, mergeM3State, notMeetingTarget, offlineInfo, reminderFor } from "./calendar/m3-model";
import { MissedCards } from "./calendar/MissedCards";
import { NowCard, nowEventOf } from "./calendar/NowCard";
import { Empty, Skeleton } from "./calendar/Placeholders";
import { TzBanner } from "./calendar/TzBanner";
import { DateLabel } from "./calendar/DateLabel";
import { timeOf } from "./calendar/format";
import { useCalendar } from "./calendar/useCalendar";
import { Button, ErrorState, IconButton } from "./design";
import { LangContext, useT } from "./i18n";
import { navigateFocus } from "./inbox/keys";
import { Icon } from "./icons";
import { api } from "./ipc-ns";
import type { IslandTabProps } from "./tabs-registry";

/** Tab Lịch trên island: hôm nay / ngày mai, buổi đang diễn ra nổi bật, bấm xem chi tiết, nút Tham gia. */
export function CalendarTab({ now, setToast, snap }: IslandTabProps) {
  const t = useT();
  const lang = useContext(LangContext);
  const { state, failed, reload } = useCalendar();
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const cal = api("calendar");
  const { t: tc } = useTc();
  const actions = useMemo(() => createActions(calendarClient, { toast: (k: ToastKey) => setToast(tc(k)), reload }), [setToast, tc, reload]);

  const join = (key: string) => { void actions.join(key); };
  const dismiss = (key: string) => { void actions.dismiss(key); };
  const refresh = () => { void cal.refresh().catch(() => setToast(t("calendar.errorLoad"))); };
  const names = useMemo(() => calendarNames(state), [state]);
  const buckets = useMemo(() => dayBuckets(state?.items ?? [], now), [state, now]);

  if (failed) return <ErrorState title={t("calendar.errorLoad")} detail={tc("todayErrorHint")} fix={tc("errorFix")} retryLabel={t("calendar.retry")} onRetry={reload} />;
  if (!state) return <Skeleton label={t("calendar.loading")} />;
  // Có tài khoản Google/Microsoft/CalDAV mà không có lịch iCal vẫn là có nguồn lịch (sự kiện nằm trong state.items).
  if (!hasCalendarSource(state)) {
    return <Empty icon="calendar" title={t("calendar.emptyNoCal")} hint={t("calendar.emptyNoCalHint")}
      action={<Button variant="primary" size="sm" icon="plus" onClick={() => void window.island.invoke("app:settings", "#calendar")}>{t("calendar.openSettings")}</Button>} />;
  }

  const enabled = state.calendars.filter((c) => c.enabled);
  const firstLoad = enabled.length > 0 && enabled.every((c) => c.lastOk === undefined) && (state.loading || enabled.some((c) => c.status === "idle"));
  const broken = enabled.filter((c) => c.status === "error");
  const stale = enabled.filter((c) => c.stale && c.lastOk !== undefined);
  const oldest = stale.reduce<number | undefined>((m, c) => (m === undefined || (c.lastOk ?? 0) < m ? c.lastOk : m), undefined);
  // Lịch iCal hỏng/cũ đã có dòng riêng ngay bên dưới: ở đây chỉ xét tài khoản.
  const accounts = offlineInfo({ ...state, calendars: [] });
  const reminding = new Set(state.reminders ?? []);
  const meeting = state.meetingKey ? state.items.find((x) => x.key === state.meetingKey) : undefined;
  const soon = state.items.find((x) => reminding.has(x.key) && x.key !== meeting?.key);
  const hero = meeting ?? soon;
  const m3 = mergeM3State(state, {});
  const heroReminding = !!hero && reminding.has(hero.key);
  const lines = conflictLines(m3.conflicts, state.items);
  const soonIds = new Set(conflictLines(conflictsSoon(m3.conflicts, now), state.items).map((l) => l.id));
  const moduleOff = snap.settings.modules.calendar !== true;
  const list = (items: CalItem[]) => (
    <ul className="cal-list">
      {items.map((x) => (
        <EventRow key={x.key} x={x} now={now} open={open === x.key} onToggle={() => setOpen(open === x.key ? null : x.key)} onJoin={join} calName={names.get(x.calId)} />
      ))}
    </ul>
  );

  return (
    <div ref={root} className="cal" onKeyDown={(e) => {
      // Danh sách sự kiện: ↑/↓/Home/End đổi dòng; Esc đóng chi tiết đang mở (focus ở lại dòng).
      if (navigateFocus(e, root.current, ".cal-row-btn")) return;
      if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(null); }
    }}>
      <InVhead><header className="cal-head">
        <div className="cal-head-tx">
          <h2>{t("calendar.today")}</h2>
          <DateLabel ms={now} lang={lang} />
        </div>
        <IconButton className="cal-refresh" icon="refresh" label={t("calendar.refresh")} onClick={refresh} loading={state.loading} />
      </header></InVhead>

      {(moduleOff || broken.length > 0 || oldest !== undefined || accounts.offline || accounts.needsAuth.length > 0) && (
        <div className="cal-notes" role="status">
          {moduleOff && <p className="cal-note"><Icon name="moon" size={12} />{t("calendar.moduleOff")}</p>}
          {broken.map((c) => (
            <p key={c.id} className="cal-note warn"><Icon name="warn" size={12} />
              <span><b>{c.name || t("calendar.source")}</b>: {t(`calendar.err_${c.error ?? "network"}` as const)}{c.error === "http" && c.httpStatus ? ` (${c.httpStatus})` : ""}</span>
            </p>
          ))}
          {oldest !== undefined && <p className="cal-note"><Icon name="timer" size={12} />{t("calendar.staleAt")} {timeOf(oldest, lang)}</p>}
          <AccountNotes info={accounts} onOpenSettings={() => void window.island.invoke("app:settings", "#calendar")} />
        </div>
      )}

      {m3.tz && <TzBanner change={m3.tz} onDismiss={() => void actions.dismissTz()} />}
      <MissedCards items={m3.missed} onJoin={join} onDismiss={(k) => void actions.dismissMissed(k)} />

      {firstLoad ? <Skeleton label={t("calendar.loading")} /> : (
        <>
          {hero && (
            <NowCard x={nowEventOf(hero)} now={now} reminding={heroReminding} onJoin={join} onDismiss={dismiss}
              reminder={reminderFor(state, hero.key)} conflicts={conflictPartners(hero.key, m3.conflicts, state.items)}
              onSnooze={heroReminding ? (c) => void actions.snooze(hero.key, c) : undefined}
              onNotMeeting={notMeetingTarget(state) === hero.key ? () => void actions.notMeeting(hero.key) : undefined} />
          )}
          <ConflictList lines={lines} soon={soonIds} />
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

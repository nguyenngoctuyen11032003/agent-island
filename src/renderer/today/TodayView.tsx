import { useMemo, useState } from "react";
import type { CalendarState, CalItem } from "../../core/calendar-model";
import type { Conflict, MissedMeeting, PrepareCard, SnoozeChoice, TimelineEntry, TimezoneChange } from "../../core/calendar-types";
import { AfterMeetingHint } from "../calendar/AfterMeetingHint";
import { ConflictList } from "../calendar/ConflictList";
import { dayLabel, timeOf } from "../calendar/format";
import { useTc } from "../calendar/i18n";
import {
  afterMeeting, conflictLines, conflictPartners, conflictsSoon, groupTimeline, notMeetingTarget, offlineInfo, pickHero, reminderFor, shouldPrepare,
  type TaskEntry, type TodayStatus,
} from "../calendar/m3-model";
import { MissedCards } from "../calendar/MissedCards";
import { NowCard, nowEventOfEntry } from "../calendar/NowCard";
import { Empty, Skeleton } from "../calendar/Placeholders";
import { PrepareCardView } from "../calendar/PrepareCardView";
import { TzBanner } from "../calendar/TzBanner";
import { Button, ErrorState, IconButton } from "../design";
import { Icon } from "../icons";
import { InVhead } from "../tabs/InVhead";
import { TimelineRow } from "./TimelineRow";

/** Hành động mà TodayView cần (tập con của createActions; test truyền hàm giả). */
export interface TodayActions {
  join(key: string): Promise<boolean>;
  snooze(key: string, c: SnoozeChoice): Promise<boolean>;
  notMeeting(key: string): Promise<boolean>;
  dismiss(key: string): Promise<boolean>;
  dismissMissed(key: string): Promise<boolean>;
  dismissTz(): Promise<boolean>;
  completeTask(accountId: string, id: string): Promise<boolean>;
  openLink(url: string): Promise<boolean>;
  saveMeetingNote(title: string, when: string, body: string): Promise<boolean>;
  createTask(title: string): Promise<boolean>;
}

export interface TodayViewProps {
  now: number;
  status: TodayStatus;
  entries: readonly TimelineEntry[];
  state: CalendarState | null;
  missed: readonly MissedMeeting[];
  conflicts: readonly Conflict[];
  tz: TimezoneChange | null;
  prepare: PrepareCard | null;
  moduleOff: boolean;
  prepareEnabled: boolean;
  afterHints: boolean;
  actions: TodayActions;
  onRetry(): void;
  onRefresh(): void;
  onOpenSettings(): void;
}

/** Giao diện thuần của tab "Hôm nay" (không hook IPC) để dựng/ test độc lập với main. */
export function TodayView(p: TodayViewProps) {
  const { t, lang } = useTc();
  const { now, state, actions } = p;
  const [showPast, setShowPast] = useState(false);
  const [prepDismissed, setPrepDismissed] = useState<string | null>(null);
  const [afterDismissed, setAfterDismissed] = useState<ReadonlySet<string>>(new Set());

  const groups = useMemo(() => groupTimeline(p.entries, now), [p.entries, now]);
  const items: readonly CalItem[] = state?.items ?? [];
  const lines = useMemo(() => conflictLines(p.conflicts, items), [p.conflicts, items]);
  const soonIds = useMemo(() => new Set(conflictLines(conflictsSoon(p.conflicts, now), items).map((l) => l.id)), [p.conflicts, now, items]);
  const hero = useMemo(() => pickHero(p.entries, state, now), [p.entries, state, now]);
  // Sự kiện đang ở thẻ lớn phía trên thì không lặp lại trong dòng thời gian.
  const rest = useMemo(() => [...groups.live, ...groups.upcoming].filter((e) => e.type !== "event" || e.key !== hero?.entry.key), [groups, hero]);
  const offline = offlineInfo(state);
  const header = (
    <header className="cal-head">
      <div className="cal-head-tx">
        <h2>{t("today")}</h2>
        <span className="cal-date">{dayLabel(now, lang)}</span>
      </div>
      <IconButton className="cal-refresh" icon="history" label={t("refresh")} onClick={p.onRefresh} loading={!!state?.loading} />
    </header>
  );

  if (p.status === "loading") return <div className="cal today"><InVhead>{header}</InVhead><Skeleton label={t("loading")} /></div>;
  if (p.status === "error") {
    return (
      <div className="cal today">
        <InVhead>{header}</InVhead>
        <ErrorState title={t("todayError")} detail={t("todayErrorHint")} fix={t("errorFix")} retryLabel={t("retry")} onRetry={p.onRetry} />
      </div>
    );
  }

  const hasSource = (state?.calendars.length ?? 0) > 0 || (state?.accounts?.length ?? 0) > 0;
  const empty = p.entries.length === 0;
  const heroItem = hero ? items.find((x) => x.key === hero.entry.key) : undefined;
  const heroPartners = hero ? conflictPartners(hero.entry.key, p.conflicts, items) : [];
  const reminding = hero ? (state?.reminders ?? []).includes(hero.entry.key) : false;
  const guess = hero && notMeetingTarget(state) === hero.entry.key;
  const prep = p.prepareEnabled && p.prepare && p.prepare.key !== prepDismissed && shouldPrepare(p.prepare.start, now) ? p.prepare : null;
  const after = p.afterHints ? afterMeeting(p.entries, now, afterDismissed) : undefined;
  const dismissAfter = (key: string) => setAfterDismissed((s) => new Set(s).add(key));
  const list = (es: readonly TimelineEntry[], past = false) => (
    <ol className={`today-tl${past ? " is-past-list" : ""}`}>
      {es.map((e) => <TimelineRow key={e.type === "task" ? `task:${e.accountId}:${e.id}` : `${e.type}:${e.key}`} e={e} now={now} lang={lang} t={t} onJoin={(k) => void actions.join(k)} onComplete={(task: TaskEntry) => void actions.completeTask(task.accountId, task.id)} />)}
    </ol>
  );

  return (
    <div className="cal today">
      <InVhead>{header}</InVhead>
      {p.tz && <TzBanner change={p.tz} onDismiss={() => void actions.dismissTz()} />}

      {(p.moduleOff || offline.offline || offline.needsAuth.length > 0) && (
        <div className="cal-notes" role="status">
          {p.moduleOff && <p className="cal-note"><Icon name="moon" size={12} />{t("moduleOff")}</p>}
          {offline.offline && <p className="cal-note warn"><Icon name="warn" size={12} /><span>{t("offlineNote")}{offline.since !== undefined ? ` ${t("offlineSince", { time: timeOf(offline.since, lang) })}` : ""}</span></p>}
          {offline.needsAuth.map((a) => (
            <p key={a.id} className="cal-note warn"><Icon name="warn" size={12} /><span>{t("needsAuthNote", { name: a.label })}</span>
              <Button size="sm" onClick={p.onOpenSettings}>{t("fixInSettings")}</Button></p>
          ))}
        </div>
      )}

      <MissedCards items={p.missed} onJoin={(k) => void actions.join(k)} onDismiss={(k) => void actions.dismissMissed(k)} />

      {hero && (
        <NowCard x={nowEventOfEntry(hero.entry, heroItem)} now={now} reminding={reminding} onJoin={(k) => void actions.join(k)} onDismiss={(k) => void actions.dismiss(k)}
          reminder={reminderFor(state, hero.entry.key)} conflicts={heroPartners}
          onSnooze={reminding ? (c) => void actions.snooze(hero.entry.key, c) : undefined}
          onNotMeeting={guess ? () => void actions.notMeeting(hero.entry.key) : undefined} />
      )}

      {prep && <PrepareCardView card={prep} conflicts={conflictPartners(prep.key, p.conflicts, items)} onOpenLink={(u) => void actions.openLink(u)} onDismiss={() => setPrepDismissed(prep.key)} />}
      <ConflictList lines={lines} soon={soonIds} />
      {after && (
        <AfterMeetingHint title={after.title || t("untitled")} onDismiss={() => dismissAfter(after.key)}
          onSaveNote={(body) => actions.saveMeetingNote(after.title || t("untitled"), `${timeOf(after.at, lang)} – ${timeOf(after.end, lang)}`, body)}
          onCreateTask={async () => { const ok = await actions.createTask(t("followUpTitle", { title: after.title || t("untitled") })); if (ok) dismissAfter(after.key); return ok; }} />
      )}

      {empty ? (
        hasSource
          ? <Empty icon="calendar" title={t("todayEmpty")} hint={t("todayEmptyHint")} />
          : <Empty icon="calendar" title={t("emptyNoCal")} hint={t("emptyNoCalHint")} action={<Button variant="primary" size="sm" icon="plus" onClick={p.onOpenSettings}>{t("openSettings")}</Button>} />
      ) : (
        <section className="today-tl-wrap" aria-label={t("timelineLabel")}>
          {groups.allDay.length > 0 && (
            <ul className="today-allday" aria-label={t("allDay")}>
              {groups.allDay.map((e) => <li key={e.key} style={{ ["--cal-c" as string]: e.color }}><span className="cal-dot" aria-hidden="true" /><span title={e.title}>{e.title || t("untitled")}</span></li>)}
            </ul>
          )}
          {groups.past.length > 0 && (
            <button type="button" className="today-past-toggle" aria-expanded={showPast} onClick={() => setShowPast((s) => !s)}>
              <Icon name="chev" size={12} />{t("pastN", { n: groups.past.length })}
            </button>
          )}
          {showPast && groups.past.length > 0 && list(groups.past, true)}
          {rest.length > 0 && list(rest)}
          {groups.live.length === 0 && groups.upcoming.length === 0 && groups.allDay.length + groups.anytime.length === 0 && <p className="cal-none">{t("todayNothingLeft")}</p>}
          {groups.anytime.length > 0 && (
            <>
              <h3 className="today-sec">{t("anytime")}</h3>
              {list(groups.anytime)}
            </>
          )}
        </section>
      )}
    </div>
  );
}

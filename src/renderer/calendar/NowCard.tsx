import { useContext } from "react";
import type { CalItem } from "../../core/calendar-model";
import type { ActiveReminder, SnoozeChoice } from "../../core/calendar-types";
import { Button } from "../design";
import { LangContext, useT } from "../i18n";
import { Icon } from "../icons";
import { MoreMenu, type MoreMenuItem } from "../inbox/MoreMenu";
import { SERVICE_LABEL, minutesUntil, timeOf } from "./format";
import { useTc } from "./i18n";
import { Track } from "../viz";
import { stageKey, type EventEntry } from "./m3-model";
import { SnoozeMenu } from "./SnoozeMenu";

/** Dữ liệu tối thiểu của thẻ nổi bật: lấy được từ CalItem (tab Lịch) hoặc TimelineEntry (tab Hôm nay). */
export interface NowEvent { key: string; title: string; start: number; end: number; color: string; sub?: string; joinable: boolean }

export const nowEventOf = (x: CalItem): NowEvent => ({ key: x.key, title: x.title, start: x.start, end: x.end, color: x.color, sub: x.join ? SERVICE_LABEL[x.join.service] : x.location, joinable: !!x.join });
/** `item` (nếu có trong state.items) cho biết dịch vụ họp và địa điểm; entry chỉ biết có link hay không. */
export const nowEventOfEntry = (e: EventEntry, item?: CalItem): NowEvent => ({
  key: e.key, title: e.title, start: e.at, end: e.end, color: e.color, sub: item ? (item.join ? SERVICE_LABEL[item.join.service] : item.location) : undefined, joinable: e.join,
});

/**
 * Thẻ nổi bật: buổi đang diễn ra (thanh tiến độ thời gian) hoặc buổi sắp bắt đầu đang được nhắc (đếm ngược).
 * Nút Tham gia luôn là hành động chính (MỘT nút nổi bật); Hoãn (1/5/10 phút/khi rảnh) là nút phụ; "Bỏ qua" và "Tôi không họp" nằm trong menu "…".
 * M3: chip giai đoạn nhắc, cảnh báo trùng giờ;
 * mọi phần M3 chỉ hiện khi cha truyền dữ liệu/hàm tương ứng (state bản cũ vẫn dựng như trước).
 */
export function NowCard({ x, now, reminding, onJoin, onDismiss, reminder, onSnooze, onNotMeeting, conflicts, moreOpen }: {
  x: NowEvent; now: number; reminding: boolean; onJoin(key: string): void; onDismiss(key: string): void;
  reminder?: ActiveReminder; onSnooze?(choice: SnoozeChoice): void; onNotMeeting?(): void; conflicts?: readonly string[];
  /** Chỉ cho test dựng tĩnh: mở sẵn menu "…". */
  moreOpen?: boolean;
}) {
  const t = useT();
  const { t: tc } = useTc();
  const lang = useContext(LangContext);
  const live = x.start <= now && now < x.end;
  const pct = live ? Math.min(100, ((now - x.start) / Math.max(1, x.end - x.start)) * 100) : 0;
  const title = x.title || t("calendar.untitled");
  const mins = live ? minutesUntil(x.end, now) : minutesUntil(x.start, now);
  const lead = live ? t("calendar.now") : `${t("calendar.startsIn")} ${mins} ${t("calendar.min")}`;
  const chips: string[] = [];
  if (reminder) {
    chips.push(tc(stageKey(reminder.stage)));
    if (reminder.presence === "hold") chips.push(tc("chipHold"));
    if (reminder.breaksQuiet) chips.push(tc("chipBreaksQuiet"));
    if (reminder.travelMin > 0) chips.push(tc("chipTravel", { n: reminder.travelMin }));
  }
  const more: MoreMenuItem[] = [];
  if (reminding) more.push({ id: "dismiss", label: t("calendar.dismiss"), icon: "x", onSelect: () => onDismiss(x.key) });
  if (onNotMeeting) more.push({ id: "notMeeting", label: tc("notMeeting"), icon: "moon", onSelect: onNotMeeting });
  const clash = (conflicts ?? []).map((c) => c || tc("untitled")).join(", ");
  return (
    <section className={`cal-now${live ? " is-live" : " is-soon"}`} style={{ ["--cal-c" as string]: x.color }} aria-live="polite" aria-label={lead}>
      <div className="cal-now-top">
        <span className="cal-now-lead">{live && <span className="cal-pulse" aria-hidden="true" />}{lead}</span>
        <span className="cal-now-time">{`${timeOf(x.start, lang)} – ${timeOf(x.end, lang)}`}</span>
      </div>
      <div className="cal-now-title sens" title={title}>{title}</div>
      {x.sub && <div className="cal-now-sub" title={x.sub}>{x.sub}</div>}
      {chips.length > 0 && <ul className="cal-chips" aria-label={tc("reminderState")}>{chips.map((c) => <li key={c} className="cal-chip">{c}</li>)}</ul>}
      {clash && <p className="cal-now-clash"><Icon name="warn" size={12} />{tc("conflictWith", { name: clash })}</p>}
      {live && (
        <div className="cal-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-valuetext={`${mins} ${t("calendar.min")} ${t("calendar.left")}`}>
          <Track value={pct / 100} />
        </div>
      )}
      {!live && mins <= 60 && <Track value={1 - mins / 60} />}
      <div className="cal-now-acts">
        {x.joinable && <Button variant="primary" size="sm" icon="camera" onClick={() => onJoin(x.key)}>{t("calendar.join")}</Button>}
        {onSnooze && <SnoozeMenu onPick={onSnooze} />}
        {more.length > 0 && <MoreMenu label={tc("moreActions")} items={more} placement="up" align="start" defaultOpen={moreOpen} />}
      </div>
    </section>
  );
}

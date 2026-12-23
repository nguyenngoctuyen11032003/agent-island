import { useCallback, useEffect, useRef, useState } from "react";
import type { CalendarState } from "../../core/calendar-model";
import type { Conflict, MissedMeeting, PrepareCard, TimelineEntry, TimezoneChange } from "../../core/calendar-types";
import { calendarClient } from "../calendar/client";
import { createTaskApi } from "../tasks/api";
import { todayStatus, type TodayStatus } from "../calendar/m3-model";
import { setVisibleInterval } from "../visible-interval";

/** Gom các `calendar:changed` dồn dập (đồng bộ nhiều lịch) thành một lần tải. */
const THROTTLE_MS = 300;
/** Làm mới định kỳ phòng khi main không đẩy sự kiện. */
const POLL_MS = 5 * 60_000;

export interface TodayData {
  status: TodayStatus;
  entries: TimelineEntry[];
  /** Phần tải riêng khi CalendarState (bản cũ) không mang kèm trường M3 tương ứng. */
  fetched: { missed?: MissedMeeting[]; conflicts?: Conflict[]; tz?: TimezoneChange | null };
  prepare: PrepareCard | null;
  reload(): void;
}

/**
 * Dữ liệu tab "Hôm nay": today() + (nếu state thiếu) missed/conflicts/tzChange, và prepare(key) một lần cho sự kiện cần chuẩn bị.
 * Phản hồi cũ (đổi state giữa chừng) bị bỏ. Lỗi khi làm mới nền giữ dữ liệu cũ; lỗi lần đầu → status "error".
 */
export function useToday(state: CalendarState | undefined, stateFailed: boolean, prepareKey: string | null): TodayData {
  const [entries, setEntries] = useState<TimelineEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [fetched, setFetched] = useState<TodayData["fetched"]>({});
  const [prepare, setPrepare] = useState<PrepareCard | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const first = useRef(true);
  const needMissed = state?.missed === undefined, needConflicts = state?.conflicts === undefined, needTz = state?.tzChange === undefined;

  useEffect(() => {
    const my = ++seq.current;
    const delay = first.current ? 0 : THROTTLE_MS;
    first.current = false;
    const timer = setTimeout(() => {
      calendarClient.today().then((e) => { if (my === seq.current) { setEntries(e); setFailed(false); } }, () => { if (my === seq.current) setFailed(true); });
      if (needMissed) calendarClient.missed().then((m) => { if (my === seq.current) setFetched((f) => ({ ...f, missed: m })); }, () => {});
      if (needConflicts) calendarClient.conflicts().then((c) => { if (my === seq.current) setFetched((f) => ({ ...f, conflicts: c })); }, () => {});
      if (needTz) calendarClient.tzChange().then((z) => { if (my === seq.current) setFetched((f) => ({ ...f, tz: z })); }, () => {});
    }, delay);
    return () => clearTimeout(timer);
  }, [state, tick, needMissed, needConflicts, needTz]);

  useEffect(() => setVisibleInterval(() => setTick((x) => x + 1), POLL_MS), []);
  // Thêm/xong/sửa việc: dòng thời gian tải lại ngay.
  useEffect(() => createTaskApi().onChanged(() => setTick((x) => x + 1)), []);

  useEffect(() => {
    if (!prepareKey) { setPrepare(null); return; }
    let live = true;
    calendarClient.prepare(prepareKey).then((c) => { if (live) setPrepare(c); }, () => { if (live) setPrepare(null); });
    return () => { live = false; };
  }, [prepareKey]);

  const reload = useCallback(() => setTick((x) => x + 1), []);
  return { status: todayStatus({ loaded: entries !== null, failed: failed || (stateFailed && entries === null) }), entries: entries ?? [], fetched, prepare, reload };
}

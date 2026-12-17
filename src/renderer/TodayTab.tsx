import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TimelineEntry } from "../core/calendar-types";
import { createActions, type ToastKey } from "./calendar/actions";
import { calendarClient } from "./calendar/client";
import { useTc } from "./calendar/i18n";
import { useKeyboardGrab } from "./calendar/keyboard";
import { mergeM3State, shouldPrepare } from "./calendar/m3-model";
import { mergeM3 } from "./calendar/settings-model";
import { useCalendar } from "./calendar/useCalendar";
import { TodayView, type TodayActions } from "./today/TodayView";
import { useToday } from "./today/useToday";
import type { IslandTabProps } from "./tabs-registry";

/**
 * Tab "Hôm nay" (Gói 3, vùng M3-ui): dòng thời gian gọn của lịch, việc và nhắc + thẻ nổi bật (đang họp / sắp họp), thẻ "Bạn lỡ",
 * thẻ Chuẩn bị, cảnh báo trùng giờ, banner đổi múi giờ, gợi ý sau họp. Mọi dữ liệu qua client có kiểu (calendar/client.ts).
 */
export function TodayTab({ now, setToast, snap, focusSignal }: IslandTabProps) {
  const { t } = useTc();
  const { state, failed, reload: reloadState } = useCalendar();
  const m3 = useMemo(() => mergeM3(snap.settings.features.calendar), [snap.settings.features.calendar]);
  const root = useRef<HTMLDivElement>(null);
  const grab = useKeyboardGrab(root);
  useEffect(() => { if (focusSignal > 0) root.current?.focus(); }, [focusSignal]);

  // Sự kiện sắp họp cần thẻ Chuẩn bị: lấy từ state.items (có giờ, chưa hết) trong cửa sổ 5 phút trước giờ.
  const prepareKey = useMemo(() => {
    const x = (state?.items ?? []).filter((i) => !i.allDay && shouldPrepare(i.start, now)).sort((a, b) => a.start - b.start)[0];
    return m3.prepareCard && x ? x.key : null;
  }, [state, now, m3.prepareCard]);
  const data = useToday(state, failed, prepareKey);

  const [doneNow, setDoneNow] = useState<ReadonlySet<string>>(new Set());
  const reloadAll = useCallback(() => { reloadState(); data.reload(); }, [reloadState, data.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const base = useMemo(() => createActions(calendarClient, { toast: (k: ToastKey) => setToast(t(k)), reload: reloadAll }), [setToast, t, reloadAll]);
  // Tích hoàn thành lạc quan: hiện ngay, hoàn tác nếu main từ chối.
  const actions: TodayActions = useMemo(() => ({
    ...base,
    completeTask: async (accountId: string, id: string) => {
      const k = `${accountId}:${id}`;
      setDoneNow((s) => new Set(s).add(k));
      const ok = await base.completeTask(accountId, id);
      if (!ok) setDoneNow((s) => { const n = new Set(s); n.delete(k); return n; });
      return ok;
    },
  }), [base]);

  const entries: TimelineEntry[] = useMemo(() => data.entries.map((e) => (e.type === "task" && !e.done && doneNow.has(`${e.accountId}:${e.id}`) ? { ...e, done: true } : e)), [data.entries, doneNow]);
  const extras = mergeM3State(state, data.fetched);

  return (
    <div ref={root} tabIndex={-1} className="today-root" onMouseDown={grab.onMouseDown} onBlur={grab.onBlur}>
      <TodayView
        now={now} status={data.status} entries={entries} state={state ?? null} missed={extras.missed} conflicts={extras.conflicts} tz={extras.tz} prepare={data.prepare}
        moduleOff={snap.settings.modules.calendar !== true} prepareEnabled={m3.prepareCard} afterHints={m3.afterMeetingHints}
        actions={actions} onRetry={() => { reloadState(); data.reload(); }} onRefresh={() => { void calendarClient.refresh().catch(() => setToast(t("actionFailed"))); }}
        onOpenSettings={() => void window.island.invoke("app:settings", "#calendar")} />
    </div>
  );
}

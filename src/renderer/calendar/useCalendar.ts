import { useCallback, useEffect, useState } from "react";
import type { CalendarState } from "../../core/calendar-model";
import { api, onEvent } from "../ipc-ns";

const isState = (s: unknown): s is CalendarState => !!s && Array.isArray((s as CalendarState).calendars) && Array.isArray((s as CalendarState).items);

/** Trạng thái lịch từ main: tải một lần rồi nghe `calendar:changed`. `failed` khi IPC chưa sẵn sàng (feature lỗi). */
export function useCalendar() {
  const [state, setState] = useState<CalendarState | undefined>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    // Trả lời thiếu / sai dạng (feature chưa đăng ký kênh) cũng là lỗi: không để khung chờ quay mãi.
    Promise.resolve().then(() => api("calendar").state()).then((s) => { if (isState(s)) { setState(s); setFailed(false); } else setFailed(true); }, () => setFailed(true));
  }, []);
  useEffect(() => {
    reload();
    return onEvent("calendar", "changed", (s) => { if (isState(s)) { setState(s); setFailed(false); } });
  }, [reload]);
  return { state, failed, reload };
}

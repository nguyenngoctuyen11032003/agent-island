import { useCallback, useEffect, useState } from "react";
import type { CalendarState } from "../../core/calendar-model";
import { api, onEvent } from "../ipc-ns";

/** Trạng thái lịch từ main: tải một lần rồi nghe `calendar:changed`. `failed` khi IPC chưa sẵn sàng (feature lỗi). */
export function useCalendar() {
  const [state, setState] = useState<CalendarState | undefined>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    api("calendar").state().then((s) => { setState(s); setFailed(false); }, () => setFailed(true));
  }, []);
  useEffect(() => {
    reload();
    return onEvent("calendar", "changed", (s) => { setState(s); setFailed(false); });
  }, [reload]);
  return { state, failed, reload };
}

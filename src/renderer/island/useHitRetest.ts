import { useEffect } from "react";
import { scheduleHitRetest } from "../../core/hit-retest";

/** Tên sự kiện cửa sổ: nghe ở App (xét lại hit bằng vị trí con trỏ thật từ main). */
export const HIT_RETEST_EVENT = "ai:hit-retest";

/** Mỗi khi `deps` đổi (chế độ/cỡ island), hẹn vài lần xét lại vùng hit (xem core/hit-retest). */
export function useHitRetest(...deps: ReadonlyArray<string | number | boolean>): void {
  useEffect(() => scheduleHitRetest(() => window.dispatchEvent(new Event(HIT_RETEST_EVENT))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    deps);
}

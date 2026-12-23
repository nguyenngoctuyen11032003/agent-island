import type { SessionStore } from "../store";
import { shiftAcks } from "./notice-state";
import { snoozer } from "./snooze-state";

/**
 * Giờ máy vừa bị chỉnh: kho phiên dời mốc của các tin (core/reducer.shiftClock), nên dấu "đã xem" và hẹn nhắc lại phải dời theo cùng mức;
 * không thì tin đã xem hiện lại như mới và lời hẹn không bao giờ nổ. Gọi MỘT lần lúc mở app.
 */
export function followClock(store: SessionStore): void {
  store.onClockShift = (d) => {
    if (d < 0) shiftAcks(d); // giờ TỚI: mốc của tin giữ nguyên
    snoozer.shift(d);
  };
}

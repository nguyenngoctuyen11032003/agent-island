import { useCallback, useEffect, useRef, useState } from "react";
import type { InboxOtpView } from "../../core/inbox-ipc";
import { inboxOtp, onInboxChanged } from "./client";
import { setVisibleInterval } from "../visible-interval";

/** Khi đang có mã chờ: hỏi lại main mỗi 2 giây để thấy ngay lúc bắt đầu/kết thúc chia sẻ màn hình (mã bị ẩn/hiện lại). */
export const OTP_POLL_MS = 2_000;
/** Trễ nhỏ sau thời điểm hết hạn để main đã xóa mã trước khi hỏi lại. */
const EXPIRE_SLACK_MS = 150;

export interface OtpData {
  items: InboxOtpView[];
  /** Giờ (ms) dùng để tính "còn mấy phút"; cập nhật theo nhịp hỏi. */
  now: number;
  reload(): void;
}

/**
 * Danh sách mã xác thực đang chờ (chỉ trong RAM của main). Không có mã → KHÔNG có bộ hẹn giờ nào chạy:
 * chỉ lắng nghe sự kiện "changed" của hộp thư. Có mã → một nhịp hỏi 2 giây + một hẹn giờ đúng lúc mã sớm nhất hết hạn.
 */
export function useOtp(): OtpData {
  const [items, setItems] = useState<InboxOtpView[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);

  const reload = useCallback(() => {
    const my = ++seq.current;
    inboxOtp.otp().then((r) => {
      if (my !== seq.current) return;
      setItems(Array.isArray(r) ? r : []);
      setNow(Date.now());
    }, () => { if (my === seq.current) setItems([]); });
  }, []);

  useEffect(() => { reload(); return onInboxChanged(() => reload()); }, [reload]);
  useEffect(() => () => { seq.current++; }, []);

  const earliest = items.length ? Math.min(...items.map((x) => x.expiresAt)) : 0;
  useEffect(() => {
    if (!items.length) return undefined;
    const stopPoll = setVisibleInterval(reload, OTP_POLL_MS);
    const wait = Math.max(0, earliest - Date.now()) + EXPIRE_SLACK_MS;
    const expire = setTimeout(reload, wait);
    return () => { stopPoll(); clearTimeout(expire); };
  }, [items.length, earliest, reload]);

  return { items, now, reload };
}

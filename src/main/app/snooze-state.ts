import { createSnoozer, needStamp } from "../../core/snooze";

/**
 * Hẹn "nhắc lại sau N phút" của phiên Cần bạn (chỉ RAM; lõi ở core/snooze.ts). Tệp này không phụ thuộc gì khác (snapshot.ts đọc `snoozedUntil`
 * mà không tạo vòng phụ thuộc); notices.ts đăng ký `dueHandlers` để hiện lại + kêu chuông đúng hạn.
 */
export const dueHandlers: Array<(sessionId: string, stamp: number) => void> = [];

export const snoozer = createSnoozer({
  now: () => Date.now(),
  setTimer: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  onDue: (id, stamp) => { for (const h of dueHandlers) { try { h(id, stamp); } catch { /* một bên lỗi không được làm mất lời nhắc của bên khác */ } } },
});

/** Mốc hết hạn nếu tin đang Cần bạn của phiên này đang được hẹn nhắc lại. */
export const snoozedUntil = (s: Parameters<typeof needStamp>[0] & { id: string }): number | undefined => snoozer.until(s.id, needStamp(s));

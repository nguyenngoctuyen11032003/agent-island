/**
 * "Nhắc lại sau N phút" cho phiên đang Cần bạn (thuần: đồng hồ và bộ hẹn giờ được đưa vào; chỉ RAM, mất khi thoát app là an toàn
 * vì khi đó tin hiện lại như bình thường).
 *
 * Bất biến an toàn (G2): hẹn nhắc lại CHỈ tắt popup/chuông của đúng tin đó trong thời gian hẹn.
 *  - Gắn với MỐC của tin (`needStamp`): tin mới của cùng phiên (mốc khác) không bị nuốt — `until()` trả undefined ngay.
 *  - Hết hạn thì gọi `onDue` đúng một lần; chủ gọi quyết định hiện lại + kêu chuông nếu phiên vẫn cần bạn với đúng mốc đó.
 *  - Mỗi phiên một hẹn; tối đa 200 mục; số phút kẹp trong [1, 180].
 */
export const MIN_SNOOZE_MIN = 1;
export const MAX_SNOOZE_MIN = 180;
const MAX_ENTRIES = 200;

export interface SnoozeDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  onDue(sessionId: string, stamp: number): void;
}

export interface Snoozer {
  /** Hẹn nhắc lại; trả mốc hết hạn (ms) hoặc null nếu tham số không hợp lệ. */
  snooze(sessionId: string, stamp: number, minutes: number): number | null;
  cancel(sessionId: string): void;
  /** Mốc hết hạn nếu phiên đang được hẹn CHO ĐÚNG tin có mốc `stamp` và chưa tới hạn; ngược lại undefined. */
  until(sessionId: string, stamp: number | undefined): number | undefined;
  /** Giờ máy vừa bị chỉnh `d` ms: hạn dời theo (bộ hẹn giờ chạy theo thời gian thật); mốc của tin chỉ dời khi giờ LÙI (như core/reducer.shiftClock). */
  shift(d: number): void;
  clear(): void;
  readonly size: number;
}

interface Entry { stamp: number; until: number; timer: unknown }

export function createSnoozer(d: SnoozeDeps): Snoozer {
  const map = new Map<string, Entry>();
  const drop = (id: string) => { const e = map.get(id); if (e) { d.clearTimer(e.timer); map.delete(id); } };
  return {
    snooze(id, stamp, minutes) {
      if (!id || typeof id !== "string" || !Number.isFinite(stamp) || typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) return null;
      const m = Math.min(MAX_SNOOZE_MIN, Math.max(MIN_SNOOZE_MIN, minutes));
      drop(id);
      const until = d.now() + m * 60_000;
      const timer = d.setTimer(() => { const e = map.get(id); if (e !== entry) return; map.delete(id); d.onDue(id, entry.stamp); }, m * 60_000);
      const entry: Entry = { stamp, until, timer };
      map.set(id, entry);
      while (map.size > MAX_ENTRIES) drop(map.keys().next().value as string);
      return until;
    },
    cancel: drop,
    until(id, stamp) {
      const e = map.get(id);
      if (!e || stamp === undefined || e.stamp !== stamp || e.until <= d.now()) return undefined;
      return e.until;
    },
    shift(d) { for (const e of map.values()) { e.until += d; if (d < 0) e.stamp += d; } },
    clear() { for (const id of [...map.keys()]) drop(id); },
    get size() { return map.size; },
  };
}

/** Mốc của tin đang cần bạn: chờ → `waitingSince`; xong có câu hỏi/lỗi → `doneAt`. Không cần bạn → undefined. */
export function needStamp(s: { state: string; waitingSince?: number; lastEventAt: number; doneAt?: number; followUp?: unknown; failure?: unknown }): number | undefined {
  if (s.state === "waiting") return s.waitingSince ?? s.lastEventAt;
  if (s.state === "done" && (s.followUp || s.failure)) return s.doneAt ?? s.lastEventAt;
  return undefined;
}

/**
 * Vị trí phát từ timeline của SMTC. `Position` KHÔNG tự chạy: nó là ảnh chụp tại `LastUpdatedTime`, và trình phát chỉ ghi lại
 * khi muốn (Chrome: lúc phát / dừng / tua / đổi bài). Nên khi đang phát: vị trí = Position + (bây giờ − LastUpdatedTime) × tốc độ.
 * Mỗi phiên giữ một "mốc"; gửi lại cùng ảnh chụp không bao giờ làm đồng hồ chạy lại.
 */
import { positionAt } from "./lyrics-lrc";

/** Một lần đọc phiên: `pos`/`dur` giây, `upd` = LastUpdatedTime (ms UTC; 0/thiếu = chưa từng ghi). */
export interface TimelineReading { title: string; status: string; pos: number; dur: number; upd?: number; rate?: number }

export interface TimelineAnchor {
  title: string;
  status: string;
  dur: number;
  rate: number;
  /** Ảnh chụp gốc của trình phát, để biết nó có ghi mốc mới hay không. */
  rawPos: number;
  upd: number;
  /** Vị trí `pos` đúng tại thời điểm `at` (ms). */
  pos: number;
  at: number;
  /** false = Windows chưa cho vị trí dùng được: giao diện không được hiện như thật. */
  known: boolean;
}

/** Tên bài đổi mà ảnh chụp y nguyên: mốc còn mới hơn ngần này là của bài mới (mốc tới trước tên), cũ hơn là sót của bài trước. */
const FRESH_MS = 10_000;

/** Máy ngủ thì tiếng đứng nhưng trình phát không ghi lại mốc: bỏ khoảng ngủ khỏi đồng hồ. Mốc ghi sau lúc ngủ thì để nguyên. */
export function skipSleep(a: TimelineAnchor, sleptAt: number, now: number): TimelineAnchor {
  return a.status === "Playing" && a.at <= sleptAt && now > sleptAt ? { ...a, at: a.at + (now - sleptAt) } : a;
}

export function nextAnchor(prev: TimelineAnchor | undefined, r: TimelineReading, now: number): TimelineAnchor {
  const upd = r.upd !== undefined && r.upd > 0 ? r.upd : 0;
  const rate = r.rate !== undefined && r.rate > 0 && r.rate <= 16 ? r.rate : 1;
  const playing = r.status === "Playing";
  const same = !!prev && r.pos === prev.rawPos && upd === prev.upd;
  const head = { title: r.title, status: r.status, dur: r.dur, rate, rawPos: r.pos, upd };

  if (prev && same && prev.title === r.title) {
    // Chưa rõ thì vẫn chưa rõ cho tới khi có ảnh chụp mới; đang rõ và không đổi gì thì giữ nguyên mốc.
    if (!prev.known || (prev.status === r.status && prev.rate === rate)) return { ...prev, ...head };
    // Dừng / phát tiếp / đổi tốc độ mà trình phát không ghi mốc mới: chốt tại chỗ đang tính được.
    return { ...head, pos: positionAt(prev, now), at: now, known: true };
  }
  const leftover = !!prev && same && !(upd > 0 && now - upd < FRESH_MS);
  if (leftover || (upd === 0 && !(r.pos > 0))) return { ...head, pos: 0, at: now, known: false };
  let at = now;
  if (playing && upd > 0) {
    at = Math.min(upd, now);
    // Mốc ghi trong lúc đang dừng: chỉ tính từ khi thấy phát tiếp.
    if (prev && prev.status !== "Playing" && at < prev.at) at = now;
  }
  return { ...head, pos: Math.max(0, r.pos), at, known: true };
}

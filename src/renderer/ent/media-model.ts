// Mô hình thuần của thẻ nhạc M5: nút theo `caps`, bộ chuyển phiên, lệch lời. Test: tests/ent-ui/media-model.test.ts.
import type { MediaCap, MediaSessionBrief } from "../../core/ent-types";
import { clipText } from "./format";
import { LYRICS_OFFSET_MAX } from "./settings-model";

export interface Controls { prev: boolean; toggle: boolean; next: boolean; seek: boolean }

/**
 * Nút nào hiện. Thiếu `caps` (module cũ) = nhóm cơ bản như trước: trước/phát-dừng/sau, tua khi biết thời lượng.
 * Có `caps` thì chỉ hiện nút trình phát thật sự hỗ trợ: phát/dừng hiện khi có "toggle" hoặc lệnh đúng với trạng thái hiện tại
 * ("pause" khi đang phát, "play" khi đang dừng); tua (thanh kéo và ±10 s) cần "seek" và biết thời lượng.
 */
export function controlsFor(caps: readonly MediaCap[] | undefined, playing: boolean, hasDuration: boolean): Controls {
  if (!caps) return { prev: true, toggle: true, next: true, seek: hasDuration };
  const has = (c: MediaCap) => caps.includes(c);
  return { prev: has("prev"), next: has("next"), toggle: has("toggle") || (playing ? has("pause") : has("play")), seek: has("seek") && hasDuration };
}

export interface SessionChip { id: string; label: string; title: string; playing: boolean; active: boolean }

/** Danh sách chip phiên: chỉ khi có > 1 phiên. `activeId` là phiên đang là chính. Nhãn "ứng dụng · bài" cắt gọn, `title` giữ đủ cho gợi ý. */
export function sessionChips(sessions: readonly MediaSessionBrief[] | undefined, activeId: string | undefined): SessionChip[] {
  if (!sessions || sessions.length < 2) return [];
  return sessions.map((s) => {
    const full = [s.app, s.title].filter(Boolean).join(" · ") || s.id;
    return { id: s.id, label: clipText(s.app || s.title || s.id, 16), title: full, playing: s.playing, active: s.id === activeId };
  });
}

export const OFFSET_STEP = 500;

/** Bước ±0,5 s, kẹp -10 s..+10 s. */
export function stepOffset(cur: number, dir: -1 | 1): number {
  const v = Math.round((Number(cur) || 0) + dir * OFFSET_STEP);
  return Math.max(-LYRICS_OFFSET_MAX, Math.min(LYRICS_OFFSET_MAX, v));
}

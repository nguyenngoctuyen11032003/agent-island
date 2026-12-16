import { lineIndexAt, positionAt, type LrcLine } from "../../core/lyrics-lrc";

/** Logic thuần của khung lời bài hát (test ở tests/peeks-media/lyrics-view.test.ts). */

export interface TrackLike { title: string; artist: string; status: string; pos: number; dur: number; at: number }

/** Khóa bài để biết khi nào cần tra lời mới: đổi tên/nghệ sĩ hoặc thời lượng đổi sang khoảng 5 s khác (SMTC hay báo lệch 1 s). */
export function trackKey(m: TrackLike | undefined): string {
  if (!m || !m.title) return "";
  return `${m.title}\u0001${m.artist}\u0001${Math.round((m.dur || 0) / 5)}`;
}

/** Dòng đang hát và dòng kế tại thời điểm `now` (ms), có nội suy vị trí và xử lý tua/tạm dừng. */
export function currentLines(lines: readonly LrcLine[], m: TrackLike, now: number): { index: number; current?: LrcLine; next?: LrcLine; progress: number } {
  const pos = positionAt(m, now);
  const index = lineIndexAt(lines, pos);
  const current = index >= 0 ? lines[index] : undefined;
  const next = lines[index + 1];
  // Tiến độ trong dòng hiện tại (0..1) để tô dần; dòng cuối dùng 4 s.
  const start = current?.t ?? 0, end = next?.t ?? start + 4;
  const progress = current && end > start ? Math.min(1, Math.max(0, (pos - start) / (end - start))) : 0;
  return { index, ...(current ? { current } : {}), ...(next ? { next } : {}), progress };
}

export type LyricsView =
  | { kind: "nothing" }
  | { kind: "consent" }
  | { kind: "off" }
  | { kind: "loading" }
  | { kind: "synced"; lines: LrcLine[] }
  | { kind: "plain"; text: string }
  | { kind: "message"; key: "notFound" | "instrumental" | "error" | "busy"; retry: boolean };

/** Đổi kết quả IPC media:lyrics thành trạng thái hiển thị. */
export function viewOf(hasTrack: boolean, r: { status: string; lines?: LrcLine[]; plain?: string } | null | undefined): LyricsView {
  if (!hasTrack) return { kind: "nothing" };
  if (!r) return { kind: "loading" };
  switch (r.status) {
    case "ok":
      if (r.lines?.length) return { kind: "synced", lines: r.lines };
      if (r.plain?.trim()) return { kind: "plain", text: r.plain };
      return { kind: "message", key: "notFound", retry: false };
    case "consent": return { kind: "consent" };
    case "off": return { kind: "off" };
    case "instrumental": return { kind: "message", key: "instrumental", retry: false };
    case "notfound": return { kind: "message", key: "notFound", retry: false };
    case "busy": return { kind: "message", key: "busy", retry: true };
    default: return { kind: "message", key: "error", retry: true };
  }
}

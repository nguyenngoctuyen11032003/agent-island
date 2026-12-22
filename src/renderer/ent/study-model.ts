// Mô hình thuần của tab Học tập: đếm ngược hạn nộp, máy trạng thái ôn thẻ, kiểm tra nhập. Test: tests/ent-ui/study-model.test.ts.
import type { DeadlineItem, Flashcard } from "../../core/ent-types";

export type CountdownTone = "overdue" | "urgent" | "soon" | "later";
export interface Countdown {
  tone: CountdownTone;
  /** Khóa i18n và biến để dựng câu (xem i18n/ent.ts: cd_*). */
  key: "cd_now" | "cd_left_dh" | "cd_left_hm" | "cd_left_m" | "cd_over_dh" | "cd_over_hm" | "cd_over_m";
  vars: { d?: number; h?: number; m?: number };
}

const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;

/** Đếm ngược tới hạn: ≥ 1 ngày "N ngày H giờ", ≥ 1 giờ "H giờ M phút", còn lại "M phút". Quá hạn dùng cùng cách chia. Dưới 1 phút → "Đến hạn ngay". */
export function countdown(at: number, now: number): Countdown {
  const diff = at - now, abs = Math.abs(diff);
  if (abs < MIN) return { tone: diff < 0 ? "overdue" : "urgent", key: "cd_now", vars: {} };
  const over = diff < 0;
  const d = Math.floor(abs / DAY), h = Math.floor((abs % DAY) / HOUR), m = Math.floor((abs % HOUR) / MIN);
  const tone: CountdownTone = over ? "overdue" : abs < 3 * HOUR ? "urgent" : abs < DAY ? "soon" : "later";
  if (d >= 1) return { tone, key: over ? "cd_over_dh" : "cd_left_dh", vars: { d, h } };
  if (h >= 1) return { tone, key: over ? "cd_over_hm" : "cd_left_hm", vars: { h, m } };
  return { tone, key: over ? "cd_over_m" : "cd_left_m", vars: { m } };
}

/** Hạn gần nhất trước; quá hạn quá 7 ngày không hiện (đã bỏ lỡ từ lâu, chỉ gây nhiễu). */
export function sortDeadlines(list: readonly DeadlineItem[], now: number): DeadlineItem[] {
  return list.filter((d) => now - d.at < 7 * DAY).sort((a, b) => a.at - b.at);
}

// ---- ôn thẻ ----
export type Grade = 0 | 1 | 2 | 3;
export type Review =
  | { phase: "idle" }
  | { phase: "loading"; reviewed: number }
  | { phase: "question"; card: Flashcard; reviewed: number }
  | { phase: "answer"; card: Flashcard; reviewed: number }
  | { phase: "done"; reviewed: number }
  | { phase: "error"; reviewed: number };
export type ReviewAction = { type: "start" } | { type: "loaded"; card: Flashcard | null } | { type: "flip" } | { type: "graded" } | { type: "removed" } | { type: "fail" } | { type: "reset" };

export const reviewedOf = (s: Review): number => (s.phase === "idle" ? 0 : s.reviewed);

/** Hỏi → lật → chấm → thẻ kế (hoặc xong). Hành động sai pha bị bỏ qua (nhấn phím nhầm không làm hỏng luồng). */
export function reviewReducer(s: Review, a: ReviewAction): Review {
  switch (a.type) {
    case "start": return { phase: "loading", reviewed: 0 };
    case "reset": return { phase: "idle" };
    case "loaded":
      if (s.phase !== "loading") return s;
      return a.card ? { phase: "question", card: a.card, reviewed: s.reviewed } : { phase: "done", reviewed: s.reviewed };
    case "flip": return s.phase === "question" ? { phase: "answer", card: s.card, reviewed: s.reviewed } : s;
    case "graded": return s.phase === "answer" ? { phase: "loading", reviewed: s.reviewed + 1 } : s;
    /** Xóa thẻ đang ôn: lấy thẻ kế, không tính là đã ôn. */
    case "removed": return s.phase === "question" || s.phase === "answer" ? { phase: "loading", reviewed: s.reviewed } : s;
    case "fail": return s.phase === "idle" ? s : { phase: "error", reviewed: reviewedOf(s) };
  }
}

/** Phím 1–4 → mức chấm 0..3 (quên, khó, được, dễ). */
export const gradeForKey = (key: string): Grade | null => (key === "1" ? 0 : key === "2" ? 1 : key === "3" ? 2 : key === "4" ? 3 : null);
export const isFlipKey = (key: string) => key === " " || key === "Enter";
export const GRADES: ReadonlyArray<{ grade: Grade; key: "1" | "2" | "3" | "4"; label: "gr_again" | "gr_hard" | "gr_good" | "gr_easy" }> = [
  { grade: 0, key: "1", label: "gr_again" }, { grade: 1, key: "2", label: "gr_hard" }, { grade: 2, key: "3", label: "gr_good" }, { grade: 3, key: "4", label: "gr_easy" },
];

export const CARD_MAX = 500;
export const TITLE_MAX = 120;
export function validCard(q: string, a: string): boolean {
  const x = q.trim(), y = a.trim();
  return x.length > 0 && y.length > 0 && x.length <= CARD_MAX && y.length <= CARD_MAX;
}
export function validDeadline(title: string, atMs: number | null): boolean {
  const x = title.trim();
  return x.length > 0 && x.length <= TITLE_MAX && atMs !== null && Number.isFinite(atMs);
}
/** Giá trị <input type="datetime-local"> ("2026-01-05T09:30", giờ máy) → ms; trống/sai → null. */
export function parseLocalInput(v: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}
export function toLocalInput(ms: number): string {
  const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const focusMinutes = (ms: number) => Math.round(Math.max(0, Number(ms) || 0) / MIN);

/** Chỉ xóa ô nhập khi main xác nhận đã lưu; thất bại thì giữ nguyên chữ đã gõ. */
export async function submitThenClear(add: () => Promise<boolean>, clear: () => void): Promise<void> {
  try { if (await add()) clear(); } catch { /* giữ chữ */ }
}

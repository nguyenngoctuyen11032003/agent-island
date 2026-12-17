/**
 * Học tập (M5): lặp ngắt quãng kiểu SM-2 rút gọn, rút thẻ từ ghi chú Markdown, hạn nộp bài từ lịch,
 * thời gian tập trung theo môn. THUẦN: không I/O, không Electron, không đọc đồng hồ (mọi hàm nhận `now`).
 */
import type { DeadlineItem, Flashcard, StudySubject } from "./ent-types";

const MIN = 60_000;
const DAY = 86_400_000;

// ---------------------------------------------------------------- Băm và chuẩn hóa

/** Băm cyrb53 (53 bit, không mật mã): đủ để nhận biết trùng nội dung thẻ. Trả về chuỗi hex. */
export function hashText(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/** Bỏ dấu tiếng Việt, hạ chữ thường, gộp khoảng trắng: dùng để so khớp từ khóa/tên môn. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Ngày địa phương yyyy-mm-dd (không theo UTC). */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- SM-2 rút gọn

export const DEFAULT_EASE = 2.5;
export const MIN_EASE = 1.3;
export const MAX_EASE = 3;
/** Khoảng lặp tối đa (ngày). */
export const MAX_INTERVAL_DAYS = 365;
/** Thẻ vừa quên được hỏi lại sau chừng này. */
export const RELEARN_MS = 10 * MIN;
/** Số thẻ mới tối đa mỗi ngày (mặc định). */
export const DEFAULT_MAX_NEW_PER_DAY = 10;

export type Grade = 0 | 1 | 2 | 3;

/** Thẻ mới: chưa từng chấm. `interval` tính bằng NGÀY; `due` = 0 nghĩa là chưa lên lịch. */
export function newCard(q: string, a: string, opts: { id?: string; subject?: string; src?: string } = {}): Flashcard {
  const c: Flashcard = { id: opts.id ?? "c" + hashText(fold(q) + "\u0001" + fold(a)), q, a, due: 0, interval: 0, ease: DEFAULT_EASE, reps: 0 };
  if (opts.subject) c.subject = opts.subject;
  if (opts.src) c.src = opts.src;
  return c;
}

/** Chưa từng chấm (thẻ vừa quên có `due` > 0 nên KHÔNG phải thẻ mới). */
export const isNew = (c: Flashcard): boolean => c.reps === 0 && c.interval === 0 && c.due <= 0;

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Chấm một thẻ: 0 quên, 1 khó, 2 được, 3 dễ. Trả về thẻ MỚI (không sửa thẻ cũ).
 * - 0: về đầu, ease −0.2 (sàn 1.3), hỏi lại sau 10 phút.
 * - 1: ease −0.15; khoảng = lần đầu 1 ngày, sau đó ×1.2 (ít nhất 1 ngày).
 * - 2: lần 1 → 1 ngày, lần 2 → 3 ngày, sau đó × ease.
 * - 3: ease +0.15; lần 1 → 3 ngày, lần 2 → 6 ngày, sau đó × ease × 1.3.
 */
export function gradeCard(card: Flashcard, grade: number, now: number): Flashcard {
  if (!Number.isInteger(grade) || grade < 0 || grade > 3) throw new RangeError("grade phải là số nguyên 0..3");
  let { ease, interval, reps } = card;
  if (!Number.isFinite(ease)) ease = DEFAULT_EASE;
  if (!Number.isFinite(interval) || interval < 0) interval = 0;
  if (grade === 0) {
    return { ...card, reps: 0, interval: 0, ease: round2(Math.max(MIN_EASE, ease - 0.2)), due: now + RELEARN_MS };
  }
  if (grade === 1) {
    ease = ease - 0.15;
    interval = reps === 0 ? 1 : Math.max(1, interval * 1.2);
  } else if (grade === 2) {
    interval = reps === 0 ? 1 : reps === 1 ? 3 : interval * ease;
  } else {
    ease = ease + 0.15;
    interval = reps === 0 ? 3 : reps === 1 ? 6 : interval * ease * 1.3;
  }
  ease = round2(clamp(ease, MIN_EASE, MAX_EASE));
  interval = round2(Math.min(MAX_INTERVAL_DAYS, interval));
  return { ...card, reps: reps + 1, interval, ease, due: now + Math.round(interval * DAY) };
}

export interface PickOptions {
  /** Số thẻ mới tối đa mỗi ngày. */
  maxNew?: number;
  /** Số thẻ mới đã học hôm nay. */
  newToday?: number;
  /** Chỉ lấy thẻ của môn này. */
  subject?: string;
}

/** Thẻ đến hạn trước (quá hạn lâu nhất trước), rồi thẻ mới theo thứ tự tạo, trong hạn mức thẻ mới/ngày. */
export function pickNext(cards: readonly Flashcard[], now: number, opts: PickOptions = {}): Flashcard | null {
  const maxNew = opts.maxNew ?? DEFAULT_MAX_NEW_PER_DAY;
  const newToday = opts.newToday ?? 0;
  let best: Flashcard | null = null;
  let firstNew: Flashcard | null = null;
  for (const c of cards) {
    if (opts.subject !== undefined && c.subject !== opts.subject) continue;
    if (isNew(c)) { if (!firstNew) firstNew = c; continue; }
    if (c.due <= now && (!best || c.due < best.due)) best = c;
  }
  if (best) return best;
  return newToday < maxNew ? firstNew : null;
}

/** Số thẻ có thể ôn ngay (đến hạn + thẻ mới còn trong hạn mức). */
export function countDue(cards: readonly Flashcard[], now: number, opts: PickOptions = {}): number {
  const maxNew = opts.maxNew ?? DEFAULT_MAX_NEW_PER_DAY;
  let due = 0, fresh = 0;
  for (const c of cards) {
    if (opts.subject !== undefined && c.subject !== opts.subject) continue;
    if (isNew(c)) fresh++; else if (c.due <= now) due++;
  }
  return due + Math.max(0, Math.min(fresh, maxNew - (opts.newToday ?? 0)));
}

// ---------------------------------------------------------------- Rút thẻ từ ghi chú

export const MAX_Q_CHARS = 300;
export const MAX_A_CHARS = 600;
export const MAX_EXTRACT_CARDS = 500;

export interface ExtractedCard { id: string; q: string; a: string; src: string }

const BLANK = "[…]";
const CLOZE = /\{\{\s*(?:c\d+\s*::\s*)?([^{}]+?)\s*\}\}/g;
const CLOZE_ANY = /\{\{\s*(?:c\d+\s*::\s*)?[^{}]+?\s*\}\}/;
const QA_Q = /^(?:q|hỏi|hoi|câu hỏi|cau hoi|question)\s*:(?!:)\s*(.+)$/iu;
const QA_A = /^(?:a|đáp|dap|đáp án|dap an|trả lời|tra loi|answer)\s*:(?!:)\s*(.+)$/iu;
const SEP = /^(.+?)\s*::\s+(.+)$/u;

/** Bỏ ký hiệu đầu dòng (danh sách, trích dẫn, đánh số) và định dạng đậm quanh nhãn. */
function stripLead(line: string): string {
  let s = line.trim();
  for (;;) {
    const t = s.replace(/^(?:>+|[-*+]|\d{1,3}[.)])\s+/, "");
    if (t === s) break;
    s = t;
  }
  return s.replace(/^\*\*([^*]+)\*\*/, "$1").replace(/^__([^_]+)__/, "$1").trim();
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Rút thẻ từ văn bản Markdown. Nhận dạng (mỗi dòng):
 * 1. `{{cloze}}` hoặc `{{c1::cloze}}`: hỏi = dòng với chỗ trống `[…]`, đáp = các chỗ trống nối bằng ", ".
 * 2. `hỏi :: đáp` / `Q:: A` (sau `::` phải có khoảng trắng nên `std::string` không bị nhận nhầm).
 * 3. `Q: ...` rồi dòng liền sau `A: ...` (cũng `Hỏi:`/`Đáp:`).
 * Bỏ khối code (``` hoặc ~~~) và front matter YAML. Thẻ có hỏi > 300 hoặc đáp > 600 ký tự bị bỏ.
 * Bỏ trùng theo băm nội dung (không phân biệt hoa/thường, dấu). Tối đa `max` thẻ.
 */
export function extractCards(markdown: string, src: string, max = MAX_EXTRACT_CARDS): ExtractedCard[] {
  const out: ExtractedCard[] = [];
  const seen = new Set<string>();
  const push = (q: string, a: string) => {
    q = clean(q); a = clean(a);
    if (!q || !a || q.length > MAX_Q_CHARS || a.length > MAX_A_CHARS) return;
    const id = "c" + hashText(fold(q) + "\u0001" + fold(a));
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, q, a, src });
  };

  const lines = markdown.replace(/^﻿/, "").split(/\r?\n/);
  let i = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, k) => k > 0 && (l.trim() === "---" || l.trim() === "..."));
    if (end > 0) i = end + 1;
  }
  let fence: string | null = null;
  for (; i < lines.length && out.length < max; i++) {
    const raw = lines[i] ?? "";
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (f) {
      const ch = f[1]?.[0] ?? "`";
      if (fence === null) fence = ch; else if (fence === ch) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const line = stripLead(raw);
    if (!line) continue;

    if (line.includes("{{") && CLOZE_ANY.test(line)) {
      const answers: string[] = [];
      const q = line.replace(CLOZE, (_m, x: string) => { answers.push(x.trim()); return BLANK; });
      push(q, answers.join(", "));
      continue;
    }

    const sep = SEP.exec(line);
    if (sep) { push(sep[1] ?? "", sep[2] ?? ""); continue; }

    const qm = QA_Q.exec(line);
    if (qm && i + 1 < lines.length) {
      const am = QA_A.exec(stripLead(lines[i + 1] ?? ""));
      if (am) { push(qm[1] ?? "", am[1] ?? ""); i++; }
    }
  }
  return out;
}

// ---------------------------------------------------------------- Hạn nộp bài

/** Phần của mục lịch mà `deadlinesFrom` cần (CalItem thỏa kiểu này). */
export interface CalendarLike { key: string; title: string; start: number; end?: number; allDay?: boolean }

/** Từ khóa hạn nộp, đã bỏ dấu; so khớp theo ranh giới từ (vd "due" không khớp "overdue"). */
const DEADLINE_RE = /(?:^|[^a-z0-9])(?:deadlines?|han nop|due|nop bai|assignments?|bai tap)(?![a-z0-9])/;
export const isDeadlineTitle = (title: string): boolean => DEADLINE_RE.test(fold(title));

export interface DeadlineOptions {
  /** Vẫn giữ mục quá hạn tối đa chừng này (ms). Mặc định 0: quá hạn là biến mất. */
  overdueGraceMs?: number;
  /** Chỉ lấy mục trong vòng chừng này tới (ms). Mặc định 120 ngày. */
  horizonMs?: number;
  /** Số mục tối đa. Mặc định 30. */
  max?: number;
}

/** Môn có tên (đã bỏ dấu) xuất hiện trong tiêu đề; nhiều môn khớp thì lấy tên dài nhất. */
export function matchSubject(title: string, subjects: readonly StudySubject[]): string | undefined {
  const t = fold(title);
  let best: StudySubject | undefined, bestLen = 0;
  for (const s of subjects) {
    const n = fold(s.name);
    if (n.length < 2 || n.length <= bestLen) continue;
    if (t.includes(n)) { best = s; bestLen = n.length; }
  }
  return best?.id;
}

/**
 * Chọn mục lịch có từ khóa hạn nộp, cộng mục thủ công, loại trùng khóa, sắp theo thời điểm tăng dần.
 * Mục cả ngày tính hạn là hết ngày (end − 1) nếu có `end`, để "hạn hôm nay" không biến mất lúc 00:01.
 * Mục thủ công giữ môn người dùng chọn; mục lịch được gắn môn theo tên xuất hiện trong tiêu đề.
 */
export function deadlinesFrom(
  calendarItems: readonly CalendarLike[],
  manual: readonly DeadlineItem[],
  now: number,
  subjects: readonly StudySubject[] = [],
  opts: DeadlineOptions = {},
): DeadlineItem[] {
  const grace = opts.overdueGraceMs ?? 0;
  const horizon = opts.horizonMs ?? 120 * DAY;
  const max = opts.max ?? 30;
  const map = new Map<string, DeadlineItem>();
  const keep = (at: number) => Number.isFinite(at) && at >= now - grace && at <= now + horizon;

  for (const m of manual) {
    if (!keep(m.at) || map.has(m.key)) continue;
    map.set(m.key, { key: m.key, title: m.title, at: m.at, subject: m.subject ?? matchSubject(m.title, subjects), fromCalendar: false });
  }
  for (const it of calendarItems) {
    if (!isDeadlineTitle(it.title) || map.has(it.key)) continue;
    const at = it.allDay && it.end !== undefined && it.end > it.start ? it.end - 1 : it.start;
    if (!keep(at)) continue;
    map.set(it.key, { key: it.key, title: it.title, at, subject: matchSubject(it.title, subjects), fromCalendar: true });
  }
  const list = [...map.values()].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
  for (const d of list) if (d.subject === undefined) delete d.subject;
  return list.slice(0, max);
}

// ---------------------------------------------------------------- Thời gian tập trung theo môn

/** ngày (yyyy-mm-dd) → môn → mili-giây tập trung. */
export type FocusLog = Record<string, Record<string, number>>;
/** Một phiên không thể dài hơn thế (chặn dữ liệu bẩn). */
export const MAX_FOCUS_SESSION_MS = 24 * 60 * 60_000;

/** Cộng `ms` vào (ngày của `at`, môn). Không có môn hoặc ms không hợp lệ thì trả về nguyên log. Trả về log MỚI. */
export function addFocus(log: FocusLog, at: number, subject: string | undefined, ms: number): FocusLog {
  if (!subject || !Number.isFinite(ms) || ms <= 0 || !Number.isFinite(at)) return log;
  const day = dayKey(at);
  const add = Math.min(ms, MAX_FOCUS_SESSION_MS);
  const cur = log[day] ?? {};
  return { ...log, [day]: { ...cur, [subject]: Math.round((cur[subject] ?? 0) + add) } };
}

/** Tổng thời gian tập trung của MỘT ngày, theo môn. */
export function focusBySubject(log: FocusLog, at: number): Record<string, number> {
  return { ...(log[dayKey(at)] ?? {}) };
}

/** Giữ lại `keepDays` ngày gần nhất (tính từ `now`) để file không phình mãi. */
export function pruneFocus(log: FocusLog, now: number, keepDays = 90): FocusLog {
  const min = dayKey(now - keepDays * DAY);
  const out: FocusLog = {};
  for (const [d, v] of Object.entries(log)) if (d >= min) out[d] = v;
  return out;
}

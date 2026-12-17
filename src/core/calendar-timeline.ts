/**
 * Dòng thời gian "Hôm nay" (Prompt 7.6), thẻ Chuẩn bị 5 phút trước họp và gợi ý sau họp (7.4). Thuần.
 * Dữ liệu vào đã lọc ở nơi khác; nơi đây chỉ sắp xếp, đánh dấu và LÀM SẠCH những gì sắp hiện ra (link, tên).
 */
import type { CalItem } from "./calendar-model";
import type { ActiveReminder, Conflict, PrepareCard, TaskItem, TimelineEntry } from "./calendar-types";

const MIN = 60_000;
const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Thẻ Chuẩn bị hiện trong 5 phút trước giờ họp. */
export const PREPARE_LEAD_MS = 5 * MIN;
/** Gợi ý sau họp còn hiệu lực 10 phút sau khi kết thúc. */
export const AFTER_MEETING_MS = 10 * MIN;
export const MAX_PREPARE_LINKS = 5;
export const MAX_PREPARE_HINTS = 5;
const MAX_STR = 300;
const MAX_LABEL = 80;

const localDayStart = (t: number): number => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------- Dòng thời gian

export interface TimelineArgs {
  items: readonly CalItem[];
  tasks: readonly TaskItem[];
  /** Lời nhắc đang áp dụng (planReminders().active). */
  reminders: readonly ActiveReminder[];
  conflicts: readonly Conflict[];
  now: number;
  /** Đầu ngày địa phương của một thời điểm (mặc định: múi giờ máy). */
  dayStartOf?: (t: number) => number;
}

/**
 * Các mục của HÔM NAY: sự kiện cả ngày ở đầu; sau đó sự kiện, nhắc, việc có hạn xen theo giờ (cùng giờ: sự kiện, nhắc, việc;
 * việc quá hạn chưa xong nằm đầu phần có giờ); việc không hạn ở cuối (chưa xong trước). Sự kiện đã xong trong ngày vẫn
 * có mặt (giao diện tự làm mờ); sự kiện đã từ chối vẫn có mặt với response "declined".
 */
export function buildTimeline(a: TimelineArgs): TimelineEntry[] {
  const dayStartOf = a.dayStartOf ?? localDayStart;
  const d0 = dayStartOf(a.now);
  const d1 = dayStartOf(d0 + DAY + 3 * HOUR); // +3 giờ để ngày đổi giờ dài 25 giờ vẫn sang đúng ngày kế
  const inConflict = new Set<string>();
  for (const c of a.conflicts) { inConflict.add(c.a); inConflict.add(c.b); }

  const today = a.items.filter((x) => (x.end > x.start ? x.start < d1 && x.end > d0 : x.start >= d0 && x.start < d1));
  const byKey = new Map(today.map((x) => [x.key, x]));
  const evEntry = (x: CalItem): TimelineEntry => ({
    type: "event", key: x.key, at: x.start, end: x.end, title: x.title, allDay: x.allDay, color: x.color, join: !!x.join,
    conflict: inConflict.has(x.key), tentative: x.tentative === true || x.response === "tentative", response: x.response ?? "none",
  });

  const allDay = today.filter((x) => x.allDay).sort((p, q) => cmp(p.title, q.title) || cmp(p.key, q.key)).map(evEntry);

  interface Row { at: number; order: number; id: string; end: number; e: TimelineEntry }
  const rows: Row[] = [];
  for (const x of today) if (!x.allDay) rows.push({ at: x.start, order: 0, id: x.key, end: x.end, e: evEntry(x) });
  for (const r of a.reminders) {
    const it = byKey.get(r.key);
    if (!it || it.allDay) continue;
    const at = r.offsetMin >= 0 ? it.start - Math.round((r.travelMin + r.offsetMin) * MIN) : it.start;
    rows.push({ at, order: 1, id: r.key, end: 0, e: { type: "reminder", key: r.key, at, title: it.title, stage: r.stage } });
  }
  const noDue: TaskItem[] = [];
  for (const t of a.tasks) {
    if (t.due === null) { noDue.push(t); continue; }
    if ((t.due >= d0 && t.due < d1) || (t.due < d0 && !t.done)) rows.push({ at: t.due, order: 2, id: t.id, end: 0, e: taskEntry(t) });
  }
  rows.sort((p, q) => p.at - q.at || p.order - q.order || p.end - q.end || cmp(p.id, q.id));
  noDue.sort((p, q) => Number(p.done) - Number(q.done) || cmp(p.title, q.title) || cmp(p.id, q.id));
  return [...allDay, ...rows.map((r) => r.e), ...noDue.map(taskEntry)];
}
const taskEntry = (t: TaskItem): TimelineEntry => ({ type: "task", id: t.id, accountId: t.accountId, at: t.due, title: t.title, done: t.done, list: t.list });

// ---------------------------------------------------------------- Thẻ Chuẩn bị

/** Tên tham số thường chứa bí mật: link chứa chúng không được hiện/lưu. */
const SECRET_PARAMS = new Set(["token", "access_token", "id_token", "refresh_token", "auth", "authorization", "password", "passwd", "pwd", "pass", "secret", "client_secret", "sig", "signature", "apikey", "api_key", "key", "code", "sas", "x-amz-signature", "x-goog-signature"]);

/** Link an toàn để hiện: https, không userinfo, không ký tự điều khiển/khoảng trắng, không quá 300 ký tự, không tham số bí mật. */
function safeLink(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw || raw.length > MAX_STR) return;
  if (/[\s\\\u0000-\u001f\u007f]/.test(raw) || !/^https:\/\//i.test(raw)) return;
  let u: URL;
  try { u = new URL(raw); } catch { return; }
  if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return;
  for (const k of u.searchParams.keys()) if (SECRET_PARAMS.has(k.toLowerCase())) return;
  return u.href.length <= MAX_STR ? u.href : undefined;
}
function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  const s = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

/**
 * Thẻ Chuẩn bị: người tham dự, tài liệu đính kèm (link đã lọc, tối đa 5, bỏ trùng), tin gần đây trong Hộp thư
 * (đã làm sạch, tối đa 5). Chỉ dữ liệu cục bộ.
 */
export function buildPrepareCard(item: CalItem, src: { inboxHints: ReadonlyArray<{ senderName: string; unread: number }>; links: ReadonlyArray<{ label: string; url: string }> }): PrepareCard {
  const links: PrepareCard["links"] = [];
  const seen = new Set<string>();
  for (const l of src.links) {
    if (links.length >= MAX_PREPARE_LINKS) break;
    if (!l || typeof l.label === "string" && l.label.length > MAX_STR) continue;
    const url = safeLink(l.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    links.push({ label: cleanText(l.label, MAX_LABEL) || new URL(url).hostname, url });
  }
  const inboxHints: PrepareCard["inboxHints"] = [];
  for (const h of src.inboxHints) {
    if (inboxHints.length >= MAX_PREPARE_HINTS) break;
    const name = cleanText(h?.senderName, MAX_LABEL);
    const unread = typeof h?.unread === "number" && Number.isFinite(h.unread) ? Math.floor(h.unread) : 0;
    if (name && unread > 0) inboxHints.push({ senderName: name, unread });
  }
  return { key: item.key, title: item.title, start: item.start, attendees: Math.max(0, item.attendees ?? 0), links, inboxHints };
}

/** Đến lúc hiện thẻ Chuẩn bị: sự kiện có giờ, không từ chối, trong 5 phút trước giờ bắt đầu. */
export function prepareCardDue(item: CalItem, now: number): boolean {
  return !item.allDay && item.response !== "declined" && now >= item.start - PREPARE_LEAD_MS && now < item.start;
}

// ---------------------------------------------------------------- Sau họp

const meetingLike = (x: CalItem): boolean => !x.allDay && x.response !== "declined" && (x.busy || !!x.join);

export interface AfterMeetingHint { key: string; title: string; endedAt: number; /** hết hiệu lực */ until: number }
/** Gợi ý "Ghi chú nhanh" / "Tạo việc cần làm" trong 10 phút sau khi họp kết thúc; null ngoài khoảng đó. */
export function afterMeetingHint(item: CalItem, now: number): AfterMeetingHint | null {
  if (!meetingLike(item) || now < item.end || now >= item.end + AFTER_MEETING_MS) return null;
  return { key: item.key, title: item.title, endedAt: item.end, until: item.end + AFTER_MEETING_MS };
}
/** Thời điểm kế tiếp gợi ý sau họp đổi (có họp kết thúc, hoặc một gợi ý hết hạn). */
export function afterMeetingWakeAt(items: readonly CalItem[], now: number): number | undefined {
  let t: number | undefined;
  for (const x of items) {
    if (!meetingLike(x)) continue;
    for (const c of [x.end, x.end + AFTER_MEETING_MS]) if (c > now && (t === undefined || c < t)) t = c;
  }
  return t;
}

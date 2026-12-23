/**
 * Mô hình lịch thuần: chuẩn hóa/che link iCal, rút gọn sự kiện (chỉ tiêu đề, giờ, địa điểm, link họp), lịch nhắc,
 * cờ "đang họp", chia ngày, dữ liệu cho Trợ lý, backoff. Không I/O, không Electron.
 */
import type { Occurrence } from "./ical";
import type { ActiveReminder, CalendarAccountSummary, CalItemExtra, Conflict, MeetingCertainty, MissedMeeting, TimezoneChange } from "./calendar-types";
import { findMeetingLink, type MeetingLink, type MeetingService } from "./meeting-link";

const MIN = 60_000;
const DAY = 86_400_000;
export const MAX_ICAL_URL = 2048;
/** Sau giờ bắt đầu bao lâu vẫn còn nhắc "Tham gia". */
export const REMIND_GRACE_MS = 10 * MIN;
/**
 * Từ T-2 phút, nhắc họp lên mức 4 (khẩn): vượt Không làm phiền (thủ công, Pomodoro…), island bung và GIỮ bung
 * kèm nút Tham gia tới khi bấm Tham gia / Bỏ qua hoặc hết REMIND_GRACE_MS sau giờ bắt đầu.
 * Trước đó (T-remindMin → T-2) là mức 2: bung ngắn rồi về viên thuốc có đếm ngược.
 */
export const URGENT_MIN = 2;

/** Một lần xuất hiện đã rút gọn: dữ liệu duy nhất rời khỏi bộ parser. */
export interface CalItem extends CalItemExtra {
  /** `${calId}|${uid}|${start}` — đổi giờ thì đổi khóa. */
  key: string;
  calId: string;
  uid: string;
  start: number;
  end: number;
  allDay: boolean;
  title: string;
  location: string;
  color: string;
  busy: boolean;
  join?: MeetingLink;
}

export type UrlError = "empty" | "too_long" | "scheme" | "invalid" | "credentials";

/** webcal(s):// → https://; chỉ nhận https, không userinfo. */
export function normalizeIcalUrl(input: string): { ok: true; url: string } | { ok: false; error: UrlError } {
  if (typeof input !== "string") return { ok: false, error: "invalid" };
  let s = input.trim();
  if (!s) return { ok: false, error: "empty" };
  if (s.length > MAX_ICAL_URL) return { ok: false, error: "too_long" };
  s = s.replace(/^webcals?:\/\//i, "https://");
  if (!/^https:\/\//i.test(s)) return { ok: false, error: "scheme" };
  if (/[\s\u0000-\u001f\u007f\\]/.test(s)) return { ok: false, error: "invalid" };
  let u: URL;
  try { u = new URL(s); } catch { return { ok: false, error: "invalid" }; }
  if (u.protocol !== "https:" || !u.hostname) return { ok: false, error: "invalid" };
  if (u.username || u.password) return { ok: false, error: "credentials" };
  return { ok: true, url: u.href };
}

/** Che link để hiển thị: chỉ giữ host và tên tệp chung chung (basic.ics, calendar.ics). */
export function maskUrl(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return "••••"; }
  const last = u.pathname.split("/").filter(Boolean).pop() ?? "";
  const tail = /^[a-z]{1,20}\.ics$/i.test(last) ? `/${last}` : "";
  return `${u.protocol}//${u.host}/••••${tail}`;
}

export function toItems(occ: readonly Occurrence[], calId: string, color: string): CalItem[] {
  return occ.map((o) => {
    const join = findMeetingLink([o.conference, o.url, o.location, o.description]);
    const it: CalItem = {
      key: `${calId}|${o.uid}|${o.start}`, calId, uid: o.uid, start: o.start, end: o.end, allDay: o.allDay,
      title: o.title.slice(0, 200), location: (o.location.split("\n")[0] ?? "").slice(0, 200), color, busy: o.busy,
      provider: "ical", response: o.response ?? "none",
    };
    if (o.alarms?.length) it.alarms = o.alarms.slice(0, 10);
    if (o.attendees > 0) it.attendees = o.attendees;
    if (o.tentative) it.tentative = true;
    if (o.starred) it.starred = true;
    if (o.physicalLocation) it.physicalLocation = true;
    if (join) it.join = join;
    return it;
  });
}

/**
 * Cùng một cuộc họp có thể có mặt trong nhiều lịch (iCal bí mật + tài khoản Google, hoặc hai lịch cùng được mời).
 * Gộp theo (uid, start) CHÉO lịch; giữ bản nhiều thông tin hơn (đã biết trả lời, có link họp/người dự/địa điểm, từ tài khoản).
 * uid rỗng không gộp. Giữ thứ tự bản được giữ đầu tiên. Thuần.
 */
export function dedupeCrossCalendar(items: readonly CalItem[]): CalItem[] {
  const info = (x: CalItem): number =>
    (x.response && x.response !== "none" ? 4 : 0) + (x.join ? 3 : 0) + (x.attendees ? 2 : 0) + (x.alarms?.length ? 1 : 0)
    + (x.location ? 1 : 0) + (x.provider && x.provider !== "ical" ? 2 : 0) + (x.links?.length ? 1 : 0);
  const best = new Map<string, CalItem>();
  const order: Array<string | CalItem> = [];
  for (const it of items) {
    if (!it.uid) { order.push(it); continue; }
    const k = `${it.uid}\u0000${it.start}`;
    const cur = best.get(k);
    if (!cur) { best.set(k, it); order.push(k); }
    else if (info(it) > info(cur)) best.set(k, it);
  }
  return order.map((o) => (typeof o === "string" ? best.get(o)! : o));
}

const timed = (x: CalItem) => !x.allDay;

export function activeReminders(items: readonly CalItem[], now: number, remindMin: number, dismissed: ReadonlySet<string>): CalItem[] {
  if (!(remindMin > 0)) return [];
  return items.filter((x) => timed(x) && !dismissed.has(x.key) && x.start - remindMin * MIN <= now && now < x.start + REMIND_GRACE_MS)
    .sort((a, b) => a.start - b.start);
}

/** Mức ưu tiên của lời nhắc: 4 từ T-URGENT_MIN với sự kiện bận hoặc có link họp, còn lại 2. */
export function reminderPriority(x: CalItem, now: number): 2 | 4 {
  return (x.busy || !!x.join) && now >= x.start - URGENT_MIN * MIN ? 4 : 2;
}

/** Buổi họp đang diễn ra (có giờ, bận); ưu tiên buổi có link họp, rồi buổi bắt đầu muộn nhất. */
export function currentMeeting(items: readonly CalItem[], now: number): CalItem | undefined {
  const live = items.filter((x) => timed(x) && x.busy && x.start <= now && now < x.end);
  live.sort((a, b) => Number(!!b.join) - Number(!!a.join) || b.start - a.start);
  return live[0];
}

/** Thời điểm kế tiếp trạng thái nhắc / đang họp có thể đổi. */
export function nextWakeAt(items: readonly CalItem[], now: number, remindMin: number): number | undefined {
  let t: number | undefined;
  const take = (x: number) => { if (x > now && (t === undefined || x < t)) t = x; };
  for (const x of items) {
    if (!timed(x)) continue;
    if (remindMin > 0) { take(x.start - remindMin * MIN); take(x.start - URGENT_MIN * MIN); }
    take(x.start); take(x.start + REMIND_GRACE_MS); take(x.end);
  }
  return t;
}

export function pruneDismissed(keys: ReadonlySet<string>, now: number): Set<string> {
  const out = new Set<string>();
  for (const k of keys) {
    const start = Number(k.slice(k.lastIndexOf("|") + 1));
    if (k.includes("|") && Number.isFinite(start) && start > now - DAY) out.add(k);
  }
  return out;
}

const localDayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function dayBuckets(items: readonly CalItem[], now: number, dayStartOf: (t: number) => number = localDayStart): { today: CalItem[]; tomorrow: CalItem[] } {
  const d0 = dayStartOf(now);
  const d1 = dayStartOf(d0 + DAY + 3 * 3600_000); // +3 h cho ngày đổi giờ dài 25 h
  const d2 = dayStartOf(d1 + DAY + 3 * 3600_000);
  const overlaps = (x: CalItem, a: number, b: number) => x.start < b && (x.end > a || x.start >= a);
  const sorted = [...items].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);
  return {
    today: sorted.filter((x) => overlaps(x, d0, d1) && (x.end > now || (x.end === x.start && x.start >= now))),
    // Buổi có giờ bắt đầu hôm nay và kéo qua nửa đêm chỉ nằm ở "hôm nay".
    tomorrow: sorted.filter((x) => overlaps(x, d1, d2) && (x.allDay || x.start >= d1)),
  };
}

export interface UpcomingEvent { title: string; start: number; end: number; allDay: boolean; location: string; joinService?: MeetingService }

/** Dữ liệu tối thiểu cho Trợ lý: sự kiện chưa kết thúc và bắt đầu trong `hours` giờ tới. */
export function upcoming(items: readonly CalItem[], now: number, hours: number): UpcomingEvent[] {
  const until = now + Math.max(0, Math.min(24 * 14, hours)) * 3600_000;
  return items.filter((x) => x.end > now && x.start < until).sort((a, b) => a.start - b.start)
    .map((x) => ({ title: x.title, start: x.start, end: x.end, allDay: x.allDay, location: x.location, joinService: x.join?.service }));
}

export function applyPrivacy(items: CalItem[], hide: boolean, placeholder: string): CalItem[] {
  return hide ? items.map((x) => ({ ...x, title: placeholder, location: "" })) : items;
}

/** Chu kỳ tải kế tiếp: bình thường `baseMin` phút; lỗi liên tiếp n lần → 2^(n−1) phút, tối đa 60. */
export function nextBackoffMs(failures: number, baseMin: number): number {
  if (failures <= 0) return baseMin * MIN;
  return Math.min(60, 2 ** Math.min(10, failures - 1)) * MIN;
}

// ---------- Kiểu trạng thái dùng chung main ↔ renderer ----------

export type FetchErrorCode = "http" | "timeout" | "too_large" | "redirect" | "network" | "not_calendar";
export type CalStatus = "idle" | "loading" | "ok" | "error";
export type CalErrorCode = FetchErrorCode | "decrypt";
export type AddError = UrlError | "encryption" | "limit" | "disk";

export interface CalendarSummary {
  id: string; name: string; color: string; enabled: boolean;
  /** Link đã che (không bao giờ là bản rõ). */
  masked: string;
  status: CalStatus; error?: CalErrorCode; httpStatus?: number;
  /** Lần tải thành công gần nhất. */
  lastOk?: number;
  /** Đang hiển thị dữ liệu cũ (lỗi tải / quá hạn). */
  stale: boolean;
  count: number;
}

export interface CalendarState {
  calendars: CalendarSummary[];
  /** Sự kiện của các lịch đang bật (đã áp riêng tư), sắp theo giờ. */
  items: CalItem[];
  /** Khóa sự kiện đang được nhắc. */
  reminders: string[];
  inMeeting: boolean;
  meetingKey?: string;
  loading: boolean;
  /** Kho khóa hệ điều hành (safeStorage) dùng được. */
  encryption: boolean;
  /** Module nền đang chạy (tải định kỳ + nhắc). */
  running: boolean;
  now: number;
  // ---- M3 (tùy chọn: bản cũ không có; renderer phải chịu được thiếu) ----
  /** Chi tiết lời nhắc đang hiện (giai đoạn, mức, có giữ không). `reminders` ở trên vẫn là danh sách khóa. */
  activeReminders?: ActiveReminder[];
  meetingCertainty?: MeetingCertainty;
  /** Cuộc họp đã lỡ (máy ngủ/tắt), chưa bị bỏ qua. */
  missed?: MissedMeeting[];
  conflicts?: Conflict[];
  /** Múi giờ máy đổi và người dùng chưa bấm bỏ qua. */
  tzChange?: TimezoneChange | null;
  accounts?: CalendarAccountSummary[];
}

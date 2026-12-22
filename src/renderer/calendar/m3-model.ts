/**
 * Mô hình thuần của giao diện lịch M3 (không React, không IPC): chia dòng thời gian, chọn thẻ nổi bật, xung đột,
 * "Tôi không họp", thẻ Chuẩn bị, gợi ý sau họp, trạng thái offline. Mọi hàm nhận `now` để test được.
 */
import type { CalendarState, CalItem } from "../../core/calendar-model";
import type {
  ActiveReminder, CalendarAccountSummary, Conflict, MissedMeeting, ReminderStage, SnoozeChoice, TimelineEntry, TimezoneChange,
} from "../../core/calendar-types";

const MIN = 60_000;
/** Thẻ Chuẩn bị hiện từ 5 phút trước giờ họp tới 2 phút sau giờ họp. */
export const PREPARE_LEAD_MS = 5 * MIN;
export const PREPARE_TAIL_MS = 2 * MIN;
/** Cảnh báo xung đột trước giờ họp 10 phút (Prompt 7.5). */
export const CONFLICT_LEAD_MS = 10 * MIN;
/** Gợi ý "Ghi chú nhanh"/"Tạo việc" trong 15 phút sau khi họp kết thúc. */
export const AFTER_MEETING_MS = 15 * MIN;
/** Thẻ nổi bật cho buổi sắp bắt đầu trong vòng 30 phút (hoặc đang được nhắc). */
export const HERO_SOON_MS = 30 * MIN;
/** Nhắc vừa tới giờ còn hiện thêm 10 phút (khớp REMIND_GRACE_MS). */
export const REMINDER_KEEP_MS = 10 * MIN;

export type EventEntry = Extract<TimelineEntry, { type: "event" }>;
export type TaskEntry = Extract<TimelineEntry, { type: "task" }>;
export type ReminderEntry = Extract<TimelineEntry, { type: "reminder" }>;

export const isHttps = (url: unknown): url is string => {
  if (typeof url !== "string" || url.length > 2048 || /[\s\u0000-\u001f\u007f\\]/.test(url)) return false;
  try { const u = new URL(url); return u.protocol === "https:" && !!u.hostname && !u.username && !u.password; } catch { return false; }
};

// ---------------------------------------------------------------- dòng thời gian

export const entryKey = (e: TimelineEntry): string => (e.type === "task" ? `task:${e.accountId}:${e.id}` : `${e.type}:${e.key}`);
export const entryAt = (e: TimelineEntry): number | null => e.at;

export interface TimelineGroups {
  allDay: EventEntry[];
  past: TimelineEntry[];
  live: EventEntry[];
  upcoming: TimelineEntry[];
  /** Việc không có giờ. */
  anytime: TaskEntry[];
}

export function groupTimeline(entries: readonly TimelineEntry[], now: number): TimelineGroups {
  const g: TimelineGroups = { allDay: [], past: [], live: [], upcoming: [], anytime: [] };
  for (const e of entries) {
    if (e.type === "event") {
      if (e.allDay) g.allDay.push(e);
      else if (e.end <= now) g.past.push(e);
      else if (e.at <= now) g.live.push(e);
      else g.upcoming.push(e);
    } else if (e.type === "task") {
      if (e.at === null) g.anytime.push(e);
      else if (e.done && e.at < now) g.past.push(e);
      else g.upcoming.push(e);        // quá hạn mà chưa xong: vẫn thấy để làm
    } else if (e.at + REMINDER_KEEP_MS < now) g.past.push(e);
    else g.upcoming.push(e);
  }
  const byTime = (a: TimelineEntry, b: TimelineEntry) => (a.at ?? 0) - (b.at ?? 0) || entryKey(a).localeCompare(entryKey(b));
  g.allDay.sort(byTime); g.past.sort(byTime); g.live.sort(byTime); g.upcoming.sort(byTime);
  g.anytime.sort((a, b) => a.title.localeCompare(b.title));
  return g;
}

export type HeroPhase = "live" | "soon";
export interface Hero { entry: EventEntry; phase: HeroPhase }

/** Thẻ nổi bật: buổi state.meetingKey → buổi đang diễn ra (ưu tiên có link) → buổi sắp bắt đầu (≤30 phút hoặc đang được nhắc). */
export function pickHero(entries: readonly TimelineEntry[], state: CalendarState | null, now: number): Hero | null {
  const events = entries.filter((e): e is EventEntry => e.type === "event" && !e.allDay);
  const live = events.filter((e) => e.at <= now && now < e.end);
  const pinned = state?.meetingKey ? live.find((e) => e.key === state.meetingKey) : undefined;
  if (pinned) return { entry: pinned, phase: "live" };
  const best = [...live].sort((a, b) => Number(b.join) - Number(a.join) || b.at - a.at)[0];
  if (best) return { entry: best, phase: "live" };
  const reminding = new Set(state?.reminders ?? []);
  const soon = events.filter((e) => e.at > now && (e.at - now <= HERO_SOON_MS || reminding.has(e.key))).sort((a, b) => a.at - b.at)[0];
  return soon ? { entry: soon, phase: "soon" } : null;
}

export const shouldPrepare = (start: number, now: number): boolean => now >= start - PREPARE_LEAD_MS && now <= start + PREPARE_TAIL_MS;

/** Họp vừa kết thúc trong 15 phút, chưa bị bỏ qua (không tính sự kiện cả ngày). */
export function afterMeeting(entries: readonly TimelineEntry[], now: number, dismissed: ReadonlySet<string>, windowMs = AFTER_MEETING_MS): EventEntry | undefined {
  return entries
    .filter((e): e is EventEntry => e.type === "event" && !e.allDay && e.end <= now && now - e.end <= windowMs && !dismissed.has(e.key))
    .sort((a, b) => b.end - a.end)[0];
}

// ---------------------------------------------------------------- nhắc, hoãn, "Tôi không họp"

export const SNOOZE_CHOICES: readonly SnoozeChoice[] = [1, 5, 10, "free"];
export const snoozeKey = (c: SnoozeChoice) => `snooze_${c}` as const;
export const stageKey = (s: ReminderStage) => `stage_${s}` as const;

export function reminderFor(state: CalendarState | null | undefined, key: string): ActiveReminder | undefined {
  return state?.activeReminders?.find((r) => r.key === key);
}

/** Khóa sự kiện mà "Tôi không họp" áp dụng: chỉ khi đang đoán họp (possible/certain; bản cũ thì theo inMeeting). */
export function notMeetingTarget(state: CalendarState | null | undefined): string | null {
  if (!state?.meetingKey) return null;
  const c = state.meetingCertainty ?? (state.inMeeting ? "possible" : "none");
  return c === "none" ? null : state.meetingKey;
}

/** "12 phút trước": vừa xong / n phút / h giờ m phút. */
export function agoParts(min: number): { unit: "now" | "min" | "hm"; h: number; m: number } {
  const n = Math.max(0, Math.floor(min));
  if (n < 1) return { unit: "now", h: 0, m: 0 };
  if (n < 60) return { unit: "min", h: 0, m: n };
  return { unit: "hm", h: Math.floor(n / 60), m: n % 60 };
}

// ---------------------------------------------------------------- xung đột

export interface ConflictLine { id: string; aTitle: string; bTitle: string; start: number; end: number }

export function conflictLines(cs: readonly Conflict[], items: ReadonlyArray<Pick<CalItem, "key" | "title">>): ConflictLine[] {
  const title = new Map(items.map((x) => [x.key, x.title]));
  return cs.map((c) => ({ id: `${c.a}|${c.b}`, aTitle: title.get(c.a) ?? "", bTitle: title.get(c.b) ?? "", start: c.overlapStart, end: c.overlapEnd }));
}

/** Xung đột đang diễn ra hoặc bắt đầu trong `lead` tới (mặc định 10 phút); bỏ cái đã hết. */
export function conflictsSoon(cs: readonly Conflict[], now: number, lead = CONFLICT_LEAD_MS): Conflict[] {
  return cs.filter((c) => c.overlapEnd > now && c.overlapStart - now <= lead);
}

/** Tên các sự kiện trùng giờ với `key` (rỗng nếu không biết tên). */
export function conflictPartners(key: string, cs: readonly Conflict[], items: ReadonlyArray<Pick<CalItem, "key" | "title">>): string[] {
  const title = new Map(items.map((x) => [x.key, x.title]));
  const out: string[] = [];
  for (const c of cs) {
    const other = c.a === key ? c.b : c.b === key ? c.a : null;
    if (other !== null) out.push(title.get(other) ?? "");
  }
  return out;
}

// ---------------------------------------------------------------- thẻ Chuẩn bị

export interface SafeLink { label: string; url: string; host: string }

/** Chỉ https, bỏ trùng, tối đa 5; hiển thị nhãn + tên miền, KHÔNG bao giờ hiển thị đường dẫn/token. */
export function safeLinks(links: ReadonlyArray<{ label: string; url: string }> | undefined): SafeLink[] {
  const seen = new Set<string>();
  const out: SafeLink[] = [];
  for (const l of links ?? []) {
    if (!l || !isHttps(l.url) || seen.has(l.url)) continue;
    seen.add(l.url);
    const host = new URL(l.url).hostname;
    out.push({ label: (typeof l.label === "string" ? l.label.trim() : "").slice(0, 60) || host, url: l.url, host });
    if (out.length >= 5) break;
  }
  return out;
}

// ---------------------------------------------------------------- trạng thái chung

export type TodayStatus = "loading" | "ready" | "error";
export const todayStatus = (s: { loaded: boolean; failed: boolean }): TodayStatus => (s.loaded ? "ready" : s.failed ? "error" : "loading");

export interface OfflineInfo { offline: boolean; since?: number; needsAuth: CalendarAccountSummary[] }

/** Offline = tài khoản đang dùng bản cache, hoặc lịch iCal lỗi mạng nhưng còn dữ liệu cũ. */
export function offlineInfo(state: CalendarState | null | undefined): OfflineInfo {
  const accounts = state?.accounts ?? [];
  const cached = accounts.filter((a) => a.status === "offline-cache");
  const icalOff = (state?.calendars ?? []).filter((c) => c.enabled && c.status === "error" && c.error === "network" && c.lastOk !== undefined);
  const times = [...cached.map((a) => a.lastSyncAt), ...icalOff.map((c) => c.lastOk)].filter((t): t is number => typeof t === "number");
  return {
    offline: cached.length > 0 || icalOff.length > 0,
    ...(times.length ? { since: Math.min(...times) } : {}),
    needsAuth: accounts.filter((a) => a.status === "needs-auth"),
  };
}

export interface M3Extras { missed: MissedMeeting[]; conflicts: Conflict[]; tz: TimezoneChange | null }

/** Ưu tiên trường có trong CalendarState (main đẩy kèm); không có thì dùng dữ liệu tải riêng; không có nữa thì rỗng. */
export function mergeM3State(state: CalendarState | null | undefined, fetched: Partial<M3Extras>): M3Extras {
  return {
    missed: state?.missed ?? fetched.missed ?? [],
    conflicts: state?.conflicts ?? fetched.conflicts ?? [],
    tz: state && state.tzChange !== undefined ? state.tzChange : fetched.tz ?? null,
  };
}

/** Đã có ít nhất một nguồn lịch: lịch iCal (`calendars`) HOẶC tài khoản Google/Microsoft/CalDAV (`accounts`, sự kiện của chúng nằm trong `items`). */
export function hasCalendarSource(state: CalendarState | null | undefined): boolean {
  return (state?.calendars.length ?? 0) > 0 || (state?.accounts?.length ?? 0) > 0;
}

/** calId → tên lịch, gồm cả lịch của tài khoản (để dòng sự kiện hiện đúng tên lịch). */
export function calendarNames(state: CalendarState | null | undefined): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of state?.calendars ?? []) m.set(c.id, c.name);
  for (const a of state?.accounts ?? []) for (const c of a.calendars) m.set(c.id, c.name);
  return m;
}

/**
 * Lõi nhắc lịch THUẦN (Prompt mục 7.2): mốc nhắc, giai đoạn, mức ưu tiên, hoãn, bù khi máy ngủ.
 * Không Electron, không I/O, không Date.now(): mọi hàm nhận `now` (epoch ms UTC). Cùng đầu vào → cùng đầu ra, không đổi đầu vào.
 *
 * Mô hình: mỗi sự kiện có một dãy "mốc nhắc" (điểm thời gian). Lời nhắc đang hiện = mốc gần nhất đã qua, cho tới
 * `start + REMIND_GRACE_MS`. Giai đoạn/mức/kiểu hiện là hàm CHỈ của (mốc đang áp dụng, thời điểm) nên kết quả không đổi
 * giữa hai thời điểm đổi, và `wakeAt` (thời điểm đổi kế tiếp) chính xác tới mili-giây.
 */
import { REMIND_GRACE_MS, URGENT_MIN, type CalItem } from "./calendar-model";
import {
  DEFAULT_REMINDER_SETTINGS, type ActiveReminder, type EventOverride, type MissedMeeting, type ReminderPresence, type ReminderSettings,
  type ReminderStage, type SnoozeChoice,
} from "./calendar-types";

const MIN = 60_000;
const HOUR = 3_600_000;
/** Sau giờ bắt đầu bao lâu còn gọi là "đúng giờ" (now) trước khi thành "started". */
export const NOW_WINDOW_MS = MIN;
/** Mốc leo thang (phút trước giờ bắt đầu): bung ngắn, nổi, bung giữ kèm âm. */
export const ESCALATION_OFFSETS = [15, 5, 1] as const;
/** Mốc <= giá trị này (phút) là "soon" (nổi ở Compact khi leo thang). */
export const SOON_MIN = 5;
/** Mốc lớn nhất nhận (7 ngày). */
export const MAX_OFFSET_MIN = 7 * 24 * 60;
/** Họp đã kết thúc quá lâu thì không báo "lỡ". */
export const MISSED_MAX_AGE_MS = 2 * HOUR;
/** Ngủ lâu hơn mức này thì thẻ "lỡ" chỉ giữ buổi còn đang diễn ra. */
export const MISSED_LONG_SLEEP_MS = 24 * HOUR;

export type OverrideMap = ReadonlyMap<string, EventOverride> | Readonly<Record<string, EventOverride | undefined>>;
/** Khóa ghi đè/đã học: calId|uid (không gồm giờ để dời giờ vẫn giữ). */
export const overrideKey = (it: Pick<CalItem, "calId" | "uid">): string => `${it.calId}|${it.uid}`;
function overrideOf(map: OverrideMap | undefined, it: CalItem): EventOverride | undefined {
  if (!map) return undefined;
  const k = overrideKey(it);
  return map instanceof Map ? map.get(k) : Object.prototype.hasOwnProperty.call(map, k) ? (map as Record<string, EventOverride | undefined>)[k] : undefined;
}

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** Mốc hợp lệ: hữu hạn, 0..MAX, bỏ trùng, giảm dần. */
function cleanOffsets(xs: readonly unknown[] | undefined): number[] {
  if (!Array.isArray(xs)) return [];
  const out = new Set<number>();
  for (const x of xs) if (fin(x) && x >= 0 && x <= MAX_OFFSET_MIN) out.add(x);
  return [...out].sort((a, b) => b - a);
}
const clampMin = (x: unknown): number => (fin(x) && x > 0 ? Math.min(x, 24 * 60) : 0);
const ms = (min: number): number => Math.round(min * MIN);

/** Điền mặc định cho trường thiếu (dữ liệu cài đặt cũ). */
function fill(s: Partial<ReminderSettings> | undefined): ReminderSettings {
  return { ...DEFAULT_REMINDER_SETTINGS, ...(s ?? {}), perCalendar: s?.perCalendar ?? DEFAULT_REMINDER_SETTINGS.perCalendar };
}

const isTentative = (it: CalItem): boolean => it.tentative === true || it.response === "tentative";
const isDeclined = (it: CalItem): boolean => it.response === "declined";
/** "Họp": bận hoặc có link họp (và không phải tentative). */
const isMeeting = (it: CalItem): boolean => (it.busy || !!it.join) && !isTentative(it);
/** Quan trọng: từ 3 người, có link họp, hoặc gắn sao (cả qua ghi đè). */
export function isImportant(it: CalItem, ov?: EventOverride): boolean {
  return (it.attendees ?? 0) >= 3 || !!it.join || !!(ov?.starred ?? it.starred);
}

/** Leo thang khi bật, không tentative, quan trọng, và người dùng không ghi đè mốc rõ ràng cho sự kiện này. */
const isEscalated = (it: CalItem, S: ReminderSettings, ov: EventOverride | undefined): boolean =>
  S.escalate && !isTentative(it) && isImportant(it, ov) && !(ov && ov.offsets !== undefined);

function baseOffsets(it: CalItem, S: ReminderSettings, ov: EventOverride | undefined): number[] {
  if (ov && ov.offsets !== undefined) return cleanOffsets(ov.offsets);
  if (S.respectAlarms && it.alarms && it.alarms.length) return cleanOffsets(it.alarms);
  const pc = Object.prototype.hasOwnProperty.call(S.perCalendar, it.calId) ? S.perCalendar[it.calId] : undefined;
  if (Array.isArray(pc)) return cleanOffsets(pc);
  return cleanOffsets(S.offsets);
}
const travelOf = (it: CalItem, S: ReminderSettings, ov: EventOverride | undefined): number =>
  it.physicalLocation ? clampMin(ov && ov.travelMin !== undefined ? ov.travelMin : S.travelMin) : 0;

/**
 * Các mốc nhắc cơ bản của một sự kiện (epoch ms, tăng dần), chưa gồm leo thang:
 * (VALARM nếu respectAlarms và có) hoặc perCalendar[calId] hoặc offsets; ghi đè theo sự kiện thắng tất cả;
 * trừ thêm thời gian di chuyển khi có địa điểm vật lý. Sự kiện cả ngày: không có.
 */
export function fireTimes(item: CalItem, settings: ReminderSettings, override?: EventOverride): number[] {
  if (item.allDay) return [];
  const S = fill(settings);
  const trav = travelOf(item, S, override);
  return baseOffsets(item, S, override).map((o) => item.start - ms(trav + o)).sort((a, b) => a - b);
}

export interface ReminderPoint { /** phút trước giờ bắt đầu (không tính di chuyển) */ offset: number; /** epoch ms */ at: number; /** mốc do leo thang thêm vào */ escalation: boolean }

/** Mọi mốc nhắc (gồm mốc leo thang 15/5/1 cho sự kiện quan trọng), tăng dần theo thời gian. */
export function reminderPoints(item: CalItem, settings: ReminderSettings, override?: EventOverride): ReminderPoint[] {
  if (item.allDay) return [];
  const S = fill(settings);
  const base = baseOffsets(item, S, override);
  if (!base.length) return [];
  const trav = travelOf(item, S, override);
  const escalated = isEscalated(item, S, override);
  const all = new Map<number, boolean>(base.map((o) => [o, false]));
  if (escalated) for (const o of ESCALATION_OFFSETS) if (!all.has(o)) all.set(o, true);
  return [...all].map(([offset, escalation]) => ({ offset, escalation, at: item.start - ms(trav + offset) })).sort((a, b) => a.at - b.at);
}

// ---------------------------------------------------------------- Kế hoạch nhắc

interface ItemPlan { it: CalItem; pts: ReminderPoint[]; travel: number; escalated: boolean; meeting: boolean }

function makePlan(it: CalItem, S: ReminderSettings, ov: EventOverride | undefined): ItemPlan | undefined {
  const pts = reminderPoints(it, S, ov);
  if (!pts.length) return undefined;
  return { it, pts, travel: travelOf(it, S, ov), escalated: isEscalated(it, S, ov), meeting: isMeeting(it) };
}

const PRESENCE_RANK: Record<ReminderPresence, number> = { brief: 0, floating: 1, hold: 2 };

/** Lời nhắc của một sự kiện tại thời điểm t (null = không nhắc). `back` = đã từng bị hoãn và vừa quay lại. */
function evalAt(p: ItemPlan, t: number, S: ReminderSettings, snoozeAt: number | undefined, free: boolean, quietNow: boolean): ActiveReminder | null {
  const { it } = p;
  if (t >= it.start + REMIND_GRACE_MS) return null;
  let pt: ReminderPoint | undefined;
  for (const q of p.pts) { if (q.at <= t) pt = q; else break; }
  if (!pt) return null;
  let back = false;
  if (snoozeAt !== undefined) { if (t < snoozeAt) return null; back = true; }
  if (free) { if (quietNow) return null; back = true; }
  const o = pt.offset;
  const started = t >= it.start;
  let stage: ReminderStage;
  if (started) stage = o === 0 && t < it.start + NOW_WINDOW_MS ? "now" : "started";
  else if (o === 0) stage = "now";
  else if (o <= URGENT_MIN || t >= it.start - URGENT_MIN * MIN) stage = "imminent";
  else if (o <= SOON_MIN) stage = "soon";
  else stage = "early";

  const esc = p.escalated, urgent = p.meeting;
  let priority: 2 | 3 | 4, presence: ReminderPresence, sound = false;
  if (stage === "early") { priority = 2; presence = "brief"; }
  else if (stage === "soon") { priority = esc ? 3 : 2; presence = esc ? "floating" : "brief"; }
  else if (urgent) {
    priority = 4; presence = "hold";
    sound = stage === "now" || (stage === "imminent" && esc && o <= 1);
  } else {
    priority = 3;
    const hold = esc && (stage !== "imminent" || o <= 1);
    presence = hold ? "hold" : "floating";
    sound = esc && (stage === "now" || (stage === "imminent" && o <= 1));
  }
  if (back) { if (priority < 3) priority = 3; if (PRESENCE_RANK[presence] < 1) presence = "floating"; }
  const breaksQuiet = S.meetingBreaksProfiles && p.meeting && t >= it.start - URGENT_MIN * MIN;
  return { key: it.key, stage, offsetMin: stage === "started" ? -1 : o, priority, presence, sound, breaksQuiet, travelMin: p.travel };
}

const sameReminder = (a: ActiveReminder | null, b: ActiveReminder | null): boolean =>
  a === b || (!!a && !!b && a.stage === b.stage && a.offsetMin === b.offsetMin && a.priority === b.priority && a.presence === b.presence
    && a.sound === b.sound && a.breaksQuiet === b.breaksQuiet && a.travelMin === b.travelMin);

/** Thời điểm sớm nhất sau `now` mà lời nhắc của sự kiện này đổi (undefined nếu không bao giờ đổi). */
function firstChange(p: ItemPlan, now: number, cur: ActiveReminder | null, S: ReminderSettings, snoozeAt: number | undefined, free: boolean, quietNow: boolean): number | undefined {
  const { start } = p.it;
  const end = start + REMIND_GRACE_MS;
  const cand = new Set<number>();
  for (const q of p.pts) cand.add(q.at);
  cand.add(start - URGENT_MIN * MIN); cand.add(start); cand.add(start + NOW_WINDOW_MS); cand.add(end);
  if (snoozeAt !== undefined) cand.add(snoozeAt);
  for (const c of [...cand].filter((x) => x > now && x <= end).sort((a, b) => a - b)) {
    if (!sameReminder(evalAt(p, c, S, snoozeAt, free, quietNow), cur)) return c;
  }
  return undefined;
}

export interface PlanArgs {
  items: readonly CalItem[];
  now: number;
  settings: ReminderSettings;
  /** Ghi đè theo calId|uid. */
  overrides?: OverrideMap;
  /** Khóa sự kiện đã bỏ qua / bấm Tham gia. */
  dismissed?: ReadonlySet<string>;
  /** Khóa → thời điểm hết hoãn. */
  snoozedUntil?: ReadonlyMap<string, number>;
  /** Khóa hoãn kiểu "nhắc lại khi tôi rảnh" (tới hết hồ sơ yên lặng). */
  freeSnoozed?: ReadonlySet<string>;
  /** Hồ sơ yên lặng đang bật. */
  quietNow?: boolean;
}
const NO_SET: ReadonlySet<string> = new Set();
const NO_MAP: ReadonlyMap<string, number> = new Map();

/**
 * Lời nhắc đang hiện + thời điểm sớm nhất kết quả này có thể đổi (`wakeAt`, chính xác tới mili-giây; người gọi đặt timer
 * tới đó rồi gọi lại). `active` đã sắp: mức giảm dần, giờ bắt đầu, khóa. Khi `quietNow`, lời nhắc KHÔNG `breaksQuiet` vẫn nằm
 * trong `active`; người tích hợp dùng `deliverable()` để hoãn chúng tới hết yên lặng.
 */
export function planReminders(args: PlanArgs): { active: ActiveReminder[]; wakeAt?: number } {
  const S = fill(args.settings);
  const now = args.now;
  const dismissed = args.dismissed ?? NO_SET, snoozed = args.snoozedUntil ?? NO_MAP, free = args.freeSnoozed ?? NO_SET;
  const quietNow = args.quietNow === true;
  let gMax = 0;
  for (const o of S.offsets) if (fin(o) && o > gMax) gMax = o;
  for (const k of Object.keys(S.perCalendar)) for (const o of S.perCalendar[k] ?? []) if (fin(o) && o > gMax) gMax = o;
  gMax = Math.min(MAX_OFFSET_MIN, Math.max(gMax, ESCALATION_OFFSETS[0]));
  const found: Array<{ r: ActiveReminder; start: number }> = [];
  let best = Infinity;
  for (const it of args.items) {
    if (it.allDay || isDeclined(it) || dismissed.has(it.key)) continue;
    if (now >= it.start + REMIND_GRACE_MS) continue;
    const ov = overrideOf(args.overrides, it);
    // Cận dưới rẻ của mốc nhắc đầu tiên: sự kiện còn xa thì không cần dựng kế hoạch đầy đủ.
    let lead = gMax;
    if (ov?.offsets) for (const o of ov.offsets) if (fin(o) && o > lead) lead = Math.min(o, MAX_OFFSET_MIN);
    if (it.alarms) for (const a of it.alarms) if (fin(a) && a > lead) lead = Math.min(a, MAX_OFFSET_MIN);
    const tr = Math.max(clampMin(S.travelMin), ov && ov.travelMin !== undefined ? clampMin(ov.travelMin) : 0);
    const earliest = it.start - ms(lead + tr);
    if (earliest > now && earliest >= best) continue;
    const p = makePlan(it, S, ov);
    if (!p) continue;
    const sn = snoozed.get(it.key);
    const fr = free.has(it.key);
    const cur = evalAt(p, now, S, sn, fr, quietNow);
    if (cur) found.push({ r: cur, start: it.start });
    const w = firstChange(p, now, cur, S, sn, fr, quietNow);
    if (w !== undefined && w < best) best = w;
  }
  found.sort((a, b) => b.r.priority - a.r.priority || a.start - b.start || (a.r.key < b.r.key ? -1 : a.r.key > b.r.key ? 1 : 0));
  const active = found.map((x) => x.r);
  return best === Infinity ? { active } : { active, wakeAt: best };
}

/** Khi hồ sơ yên lặng bật: chỉ lời nhắc `breaksQuiet` được hiện, còn lại hoãn tới hết yên lặng. */
export function deliverable(active: readonly ActiveReminder[], quietNow: boolean): { show: ActiveReminder[]; deferred: ActiveReminder[] } {
  if (!quietNow) return { show: [...active], deferred: [] };
  return { show: active.filter((a) => a.breaksQuiet), deferred: active.filter((a) => !a.breaksQuiet) };
}

// ---------------------------------------------------------------- Hoãn

/** Hạn hoãn: 1, 5, 10 phút; "free" (và giá trị lạ) → undefined: người gọi dùng freeSnoozed. */
export function snoozeUntil(choice: SnoozeChoice, now: number): number | undefined {
  return choice === 1 || choice === 5 || choice === 10 ? now + choice * MIN : undefined;
}

const startOfKey = (key: string): number => Number(key.slice(key.lastIndexOf("|") + 1));

/**
 * Gọi khi hồ sơ yên lặng đổi. Hết yên lặng (`quietNow=false`): giải phóng mọi khóa; `released` là khóa → `now`, người
 * tích hợp gộp vào snoozedUntil để lời nhắc quay lại ở mức nổi (không lặng lẽ bung ngắn). Còn yên lặng: giữ khóa, bỏ khóa
 * đã quá hạn nhắc. Không đổi đầu vào.
 */
export function releaseFreeSnoozes(free: ReadonlySet<string>, quietNow: boolean, now: number): { free: Set<string>; released: Map<string, number> } {
  const keep = new Set<string>(), released = new Map<string, number>();
  for (const k of free) {
    const st = startOfKey(k);
    if (Number.isFinite(st) && st + REMIND_GRACE_MS <= now) continue; // quá hạn: bỏ hẳn
    if (quietNow) keep.add(k); else released.set(k, now);
  }
  return { free: keep, released };
}

// ---------------------------------------------------------------- Máy ngủ

/**
 * Họp đã qua trong lúc máy ngủ/tắt (Prompt 7.2). Gọi khi máy dậy (powerMonitor "resume") với lastCheckAt = lần kiểm tra
 * cuối trước đó. Một sự kiện là "lỡ" khi: có giờ, chưa xử lý (handled = đã bỏ qua/Tham gia/đóng thẻ), không từ chối,
 * giờ nhắc đầu tiên hoặc giờ bắt đầu rơi vào (lastCheckAt, now], đã quá thời gian giữ lời nhắc (`start + REMIND_GRACE_MS`;
 * trước đó lời nhắc "started" của planReminders vẫn hiện nên không báo trùng) và chưa kết thúc quá 2 giờ.
 * Ngủ > 24 giờ: chỉ giữ buổi còn đang diễn ra. Sắp theo giờ bắt đầu.
 */
export function missedOnWake(args: {
  items: readonly CalItem[]; lastCheckAt: number; now: number; handled: ReadonlySet<string>; settings?: ReminderSettings; overrides?: OverrideMap;
}): MissedMeeting[] {
  const { items, lastCheckAt, now, handled } = args;
  if (!(now > lastCheckAt)) return [];
  const S = fill(args.settings);
  const long = now - lastCheckAt > MISSED_LONG_SLEEP_MS;
  const inRange = (t: number) => t > lastCheckAt && t <= now;
  const out: MissedMeeting[] = [];
  for (const it of items) {
    if (it.allDay || isDeclined(it) || handled.has(it.key)) continue;
    if (now < it.start + REMIND_GRACE_MS) continue;
    if (now - it.end > MISSED_MAX_AGE_MS) continue;
    const ongoing = now < it.end;
    if (long && !ongoing) continue;
    const first = fireTimes(it, S, overrideOf(args.overrides, it))[0];
    if (!inRange(it.start) && !(first !== undefined && inRange(first))) continue;
    out.push({ key: it.key, title: it.title, start: it.start, end: it.end, minutesAgo: Math.floor((now - it.start) / MIN), ongoing, joinable: !!it.join });
  }
  return out.sort((a, b) => a.start - b.start || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

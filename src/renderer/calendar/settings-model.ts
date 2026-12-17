import type { AddError, CalendarSummary } from "../../core/calendar-model";
import type { AccountStatus, CalendarM3Settings, WorkHours } from "../../core/calendar-types";
import { DEFAULT_REMINDER_SETTINGS, DEFAULT_WORK_HOURS } from "../../core/calendar-types";

/** Bảng màu gợi ý cho lịch (hex 6 chữ số, khớp COLOR_RE của main). */
export const CAL_PALETTE = ["#4f8cff", "#ff6b6b", "#3ddc84", "#ffb347", "#b07cff", "#2ec4d6", "#ff7ab8", "#9aa5b8"] as const;

/** Màu đầu tiên trong bảng chưa lịch nào dùng; dùng hết thì quay vòng theo số lịch. */
export function nextColor(used: readonly string[]): string {
  const lower = used.map((c) => c.toLowerCase());
  return CAL_PALETTE.find((c) => !lower.includes(c)) ?? CAL_PALETTE[used.length % CAL_PALETTE.length]!;
}

/** Khóa chuỗi lỗi khi thêm lịch (calendar.e_*). */
export function addErrorKey(err: AddError | "invalid"): `calendar.e_${AddError}` {
  return `calendar.e_${err === "invalid" ? "invalid" : err}` as `calendar.e_${AddError}`;
}

export type StatusTone = "muted" | "ok" | "warn" | "err";
type T = (k: string) => string;

/** Dòng trạng thái dưới tên lịch: đang tải / lỗi (kèm mã HTTP) / cập nhật lúc … · n sự kiện / dữ liệu cũ. */
export function statusLine(c: CalendarSummary, t: T, time: (ms: number) => string): { text: string; tone: StatusTone } {
  if (c.status === "loading") return { text: t("calendar.s_loading"), tone: "muted" };
  if (c.status === "error" && c.error) {
    const why = t(`calendar.err_${c.error}`) + (c.error === "http" && c.httpStatus ? ` (${c.httpStatus})` : "");
    const old = c.lastOk ? ` · ${t("calendar.staleAt")} ${time(c.lastOk)}` : "";
    return { text: why + old, tone: c.lastOk ? "warn" : "err" };
  }
  if (!c.lastOk) return { text: t("calendar.s_never"), tone: "muted" };
  const base = `${t("calendar.s_updated")} ${time(c.lastOk)} · ${c.count} ${t("calendar.s_events")}`;
  return c.stale ? { text: `${t("calendar.staleAt")} ${time(c.lastOk)} · ${c.count} ${t("calendar.s_events")}`, tone: "warn" } : { text: base, tone: "ok" };
}

// ======================================================================= M3: nhắc, giờ làm việc, tài khoản

/** Mặc định của các trường M3 trong settings.features.calendar (người tích hợp dùng cùng giá trị ở fragment). */
export const DEFAULT_M3: CalendarM3Settings = {
  reminders: { ...DEFAULT_REMINDER_SETTINGS, offsets: [...DEFAULT_REMINDER_SETTINGS.offsets], perCalendar: {} },
  workHours: { ...DEFAULT_WORK_HOURS, days: [...DEFAULT_WORK_HOURS.days] },
  googleClientId: "", googleClientSecret: "", msClientId: "",
  prepareCard: true, afterMeetingHints: true,
};

export const MAX_OFFSETS = 8;
export const MAX_OFFSET_MIN = 1440;
export const MAX_TRAVEL_MIN = 240;

/** Mốc nhắc: số nguyên 0..1440, bỏ trùng, giảm dần, tối đa 8. Giá trị không phải số bị loại. */
export function normalizeOffsets(list: readonly unknown[]): number[] {
  const set = new Set<number>();
  for (const v of list) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const n = Math.round(v);
    if (n >= 0 && n <= MAX_OFFSET_MIN) set.add(n);
  }
  return [...set].sort((a, b) => b - a).slice(0, MAX_OFFSETS);
}
export const addOffset = (offsets: readonly number[], n: number): number[] => normalizeOffsets([...offsets, n]);
export const removeOffset = (offsets: readonly number[], n: number): number[] => offsets.filter((x) => x !== n);

const rec = (x: unknown): Record<string, unknown> => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
const flag = (x: unknown, d: boolean) => (typeof x === "boolean" ? x : d);
const clampInt = (x: unknown, lo: number, hi: number, d: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : d);
const text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");

export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

function mergeWork(raw: unknown): WorkHours {
  const r = rec(raw);
  const days = Array.isArray(r.days) ? [...new Set((r.days as unknown[]).filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))] : null;
  const startMin = clampInt(r.startMin, 0, 1439, -1);
  const endMin = clampInt(r.endMin, 1, 1440, -1);
  if (!days || startMin < 0 || endMin < 0 || endMin <= startMin) return { ...DEFAULT_M3.workHours, days: [...DEFAULT_M3.workHours.days] };
  return { days: DAY_ORDER.filter((d) => days.includes(d)), startMin, endMin };
}

/** Đọc settings.features.calendar (có thể thiếu/sai dạng) thành phần M3 đầy đủ; không bao giờ ném. */
export function mergeM3(raw: unknown): CalendarM3Settings {
  const r = rec(raw);
  const re = rec(r.reminders);
  const d = DEFAULT_M3.reminders;
  const offsets = Array.isArray(re.offsets) ? normalizeOffsets(re.offsets) : [...d.offsets];
  const perCalendar: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(rec(re.perCalendar))) if (Array.isArray(v)) perCalendar[k] = normalizeOffsets(v);
  return {
    reminders: {
      offsets, perCalendar,
      respectAlarms: flag(re.respectAlarms, d.respectAlarms), escalate: flag(re.escalate, d.escalate),
      meetingBreaksProfiles: flag(re.meetingBreaksProfiles, d.meetingBreaksProfiles),
      travelMin: clampInt(re.travelMin, 0, MAX_TRAVEL_MIN, d.travelMin),
    },
    workHours: mergeWork(r.workHours),
    googleClientId: text(r.googleClientId, 256), googleClientSecret: text(r.googleClientSecret, 256), msClientId: text(r.msClientId, 256),
    prepareCard: flag(r.prepareCard, DEFAULT_M3.prepareCard), afterMeetingHints: flag(r.afterMeetingHints, DEFAULT_M3.afterMeetingHints),
  };
}

export function parseHHMM(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h <= 23 && mi <= 59 ? h * 60 + mi : null;
}
export const fmtHHMM = (min: number): string => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export function checkWorkHours(w: WorkHours): "wh_days" | "wh_order" | null {
  if (!w.days.length) return "wh_days";
  return w.endMin > w.startMin ? null : "wh_order";
}
export function toggleDay(days: readonly number[], d: number): number[] {
  const set = new Set(days);
  if (set.has(d)) set.delete(d); else set.add(d);
  return DAY_ORDER.filter((x) => set.has(x));
}

/** Nhãn + mức màu cho trạng thái tài khoản (luôn có chữ, không chỉ màu). */
export function accountTone(status: AccountStatus): { tone: StatusTone; key: "acc_ok" | "acc_syncing" | "acc_needs_auth" | "acc_error" | "acc_offline_cache" } {
  switch (status) {
    case "ok": return { tone: "ok", key: "acc_ok" };
    case "syncing": return { tone: "muted", key: "acc_syncing" };
    case "needs-auth": return { tone: "err", key: "acc_needs_auth" };
    case "error": return { tone: "err", key: "acc_error" };
    default: return { tone: "warn", key: "acc_offline_cache" };
  }
}
export function scopeKeys(scopes: ReadonlyArray<"read" | "write" | "tasks">): Array<"scope_read" | "scope_write" | "scope_tasks"> {
  const out: Array<"scope_read" | "scope_write" | "scope_tasks"> = ["scope_read"];
  if (scopes.includes("write")) out.push("scope_write");
  if (scopes.includes("tasks")) out.push("scope_tasks");
  return out;
}

export type ConnectError = "c_clientId" | "c_clientSecret" | "c_url" | "c_user" | "c_password";
const ID_RE = /^\S{1,256}$/;
/** Kiểm biểu mẫu kết nối trước khi gọi main (main vẫn kiểm lại). */
export function checkConnect(provider: "google" | "graph" | "caldav", f: { clientId?: string; clientSecret?: string; serverUrl?: string; username?: string; password?: string }): ConnectError | null {
  if (provider === "caldav") {
    if (!/^https:\/\/[^\s/]+/i.test((f.serverUrl ?? "").trim())) return "c_url";
    if (!(f.username ?? "").trim()) return "c_user";
    return (f.password ?? "") ? null : "c_password";
  }
  if (!ID_RE.test((f.clientId ?? "").trim())) return "c_clientId";
  if (provider === "google" && !(f.clientSecret ?? "").trim()) return "c_clientSecret";
  return null;
}

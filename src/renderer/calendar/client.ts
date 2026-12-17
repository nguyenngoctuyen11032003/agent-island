// Client IPC có kiểu cho các kênh lịch M3 (CALENDAR_CHANNELS_M3) và vài kênh có sẵn của app (open:link, notes:save).
// Quy ước:
//  - Đọc/ghi mà main trả rỗng hoặc sai dạng (module tắt, kênh chưa đăng ký) → giá trị an toàn: [] / false / null.
//  - Lời gọi bị reject (kênh không tồn tại, main lỗi) được GIỮ NGUYÊN để giao diện phân biệt "lỗi" với "rỗng".
//  - Không bao giờ ghi link/secret vào nhật ký hay chuỗi lỗi ở đây.
import type { CalendarState } from "../../core/calendar-model";
import type {
  CalendarAccountSummary, Conflict, EventOverride, MissedMeeting, PrepareCard, SnoozeChoice, TaskItem, TimelineEntry, TimezoneChange,
} from "../../core/calendar-types";
import { isHttps } from "./m3-model";

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;
/** Gọi kênh gốc của app (không thuộc namespace calendar): window.island.invoke. */
export type RootInvoke = (channel: string, ...args: unknown[]) => Promise<unknown>;

export type ConnectProvider = "google" | "graph" | "caldav";
/** Tùy chọn kết nối. Client ID/secret là của CHÍNH người dùng; không có giá trị mặc định đóng gói sẵn. */
export interface ConnectOpts { clientId?: string; clientSecret?: string; serverUrl?: string; username?: string; password?: string; label?: string }
export type ConnectResult = { ok: true; accountId: string } | { ok: false; error: string };

export interface CalendarClient {
  // kênh cũ
  state(): Promise<CalendarState | null>;
  join(key: string): Promise<boolean>;
  dismiss(key: string): Promise<boolean>;
  refresh(id?: string): Promise<boolean>;
  // kênh M3
  snooze(key: string, choice: SnoozeChoice): Promise<boolean>;
  notMeeting(key: string): Promise<boolean>;
  missed(): Promise<MissedMeeting[]>;
  dismissMissed(key: string): Promise<boolean>;
  today(): Promise<TimelineEntry[]>;
  conflicts(): Promise<Conflict[]>;
  prepare(key: string): Promise<PrepareCard | null>;
  override(key: string, ov: EventOverride | null): Promise<boolean>;
  accounts(): Promise<CalendarAccountSummary[]>;
  connect(provider: ConnectProvider, opts?: ConnectOpts): Promise<ConnectResult>;
  disconnect(accountId: string): Promise<boolean>;
  toggleCalendar(accountId: string, calendarId: string, enabled: boolean): Promise<boolean>;
  tasks(): Promise<TaskItem[]>;
  completeTask(accountId: string, id: string): Promise<boolean>;
  tzChange(): Promise<TimezoneChange | null>;
  dismissTz(): Promise<boolean>;
  /** ĐỀ XUẤT (chưa có trong CALENDAR_CHANNELS_M3): tạo việc mới. Main chưa có thì reject. */
  addTask(title: string): Promise<boolean>;
  // kênh gốc của app
  openLink(url: string): Promise<boolean>;
  saveNote(text: string): Promise<boolean>;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";
const str = (x: unknown) => typeof x === "string";
const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const list = <T>(x: unknown, ok: (e: unknown) => boolean): T[] => (Array.isArray(x) ? (x.filter(ok) as T[]) : []);

const isMissed = (e: unknown) => isObj(e) && str(e.key) && !!e.key && str(e.title) && num(e.start) && num(e.end);
const isEntry = (e: unknown) => {
  if (!isObj(e)) return false;
  if (e.type === "event") return str(e.key) && num(e.at) && num(e.end) && str(e.title);
  if (e.type === "task") return str(e.id) && str(e.accountId) && str(e.title);
  if (e.type === "reminder") return str(e.key) && num(e.at) && str(e.title);
  return false;
};
const isConflict = (e: unknown) => isObj(e) && str(e.a) && str(e.b) && num(e.overlapStart) && num(e.overlapEnd);
const isAccount = (e: unknown) => isObj(e) && str(e.id) && str(e.provider) && str(e.status) && Array.isArray(e.calendars) && Array.isArray(e.scopes);
const isTask = (e: unknown) => isObj(e) && str(e.id) && str(e.accountId) && str(e.title);

export function createCalendarClient(invoke: Invoke, root?: RootInvoke): CalendarClient {
  const ok = async (name: string, ...a: unknown[]) => (await invoke(name, ...a)) === true;
  const rootInvoke: RootInvoke = root ?? (() => Promise.reject(new Error("bridge missing")));
  return {
    async state() { const s = await invoke("state"); return isObj(s) && Array.isArray(s.calendars) && Array.isArray(s.items) ? (s as unknown as CalendarState) : null; },
    join: (key) => ok("join", key),
    dismiss: (key) => ok("dismiss", key),
    refresh: (id) => (id === undefined ? ok("refresh") : ok("refresh", id)),
    snooze: (key, choice) => ok("snooze", key, choice),
    notMeeting: (key) => ok("notMeeting", key),
    async missed() { return list<MissedMeeting>(await invoke("missed"), isMissed); },
    dismissMissed: (key) => ok("dismissMissed", key),
    async today() { return list<TimelineEntry>(await invoke("today"), isEntry); },
    async conflicts() { return list<Conflict>(await invoke("conflicts"), isConflict); },
    async prepare(key) { const p = await invoke("prepare", key); return isObj(p) && str(p.key) ? (p as unknown as PrepareCard) : null; },
    override: (key, ov) => ok("override", key, ov),
    async accounts() { return list<CalendarAccountSummary>(await invoke("accounts"), isAccount); },
    async connect(provider, opts) {
      const r = await (opts === undefined ? invoke("connect", provider) : invoke("connect", provider, opts));
      if (isObj(r) && r.ok === true && str(r.accountId)) return { ok: true, accountId: r.accountId as string };
      if (isObj(r) && r.ok === false && str(r.error)) return { ok: false, error: r.error as string };
      return { ok: false, error: "unavailable" };
    },
    disconnect: (id) => ok("disconnect", id),
    toggleCalendar: (accountId, calendarId, enabled) => ok("toggleCalendar", accountId, calendarId, enabled),
    async tasks() { return list<TaskItem>(await invoke("tasks"), isTask); },
    completeTask: (accountId, id) => ok("completeTask", accountId, id),
    async tzChange() { const z = await invoke("tzChange"); return isObj(z) && str(z.from) && str(z.to) && num(z.at) ? (z as unknown as TimezoneChange) : null; },
    dismissTz: () => ok("dismissTz"),
    addTask: (title) => ok("addTask", title),
    // Chỉ https; main (open:link) kiểm lại lần nữa và dùng shell.openExternal. Renderer KHÔNG window.open.
    async openLink(url) { return isHttps(url) && (await rootInvoke("open:link", url)) === true; },
    async saveNote(text) { const r = await rootInvoke("notes:save", text); return isObj(r) && r.ok === true; },
  };
}

type Bridge = { calendar?: IslandNsBridge; invoke?: (channel: string, ...args: unknown[]) => Promise<unknown> };
const bridge = (): Bridge | undefined => (globalThis as unknown as { window?: { island?: Bridge } }).window?.island;

/** Client dùng cầu thật của preload; thiếu cầu → mọi lời gọi reject (giao diện hiện trạng thái lỗi, không vỡ). */
export const calendarClient: CalendarClient = createCalendarClient(
  (name, ...args) => { const b = bridge()?.calendar; return b ? b.invoke(name, ...args) : Promise.reject(new Error("calendar bridge missing")); },
  (ch, ...args) => { const b = bridge(); return b?.invoke ? b.invoke(ch, ...args) : Promise.reject(new Error("bridge missing")); },
);

/** Nghe `calendar:changed` (CalendarState); thiếu cầu → không làm gì. */
export function onCalendarChanged(cb: (s: unknown) => void): () => void {
  const b = bridge()?.calendar;
  return b ? b.on("changed", cb) : () => {};
}

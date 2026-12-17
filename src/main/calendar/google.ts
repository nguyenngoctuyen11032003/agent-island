/**
 * Google Calendar API v3 + Google Tasks (tasks/v1). Chỉ đọc (và PATCH hoàn thành việc khi có scope ghi).
 * Đồng bộ tăng dần bằng syncToken, `singleEvents=true`, 410 → đồng bộ lại toàn bộ. Không lưu mô tả sự kiện.
 */
import type { CalItem } from "../../core/calendar-model";
import type { CalResponse } from "../../core/calendar-types";
import { findMeetingLink } from "../../core/meeting-link";
import { throwForStatus } from "./authed";
import {
  asArray, clampStr, COLOR_RE, DEFAULT_COLOR, firstLine, isObj, isPhysicalLocation, localMidnight, normAlarms, parseJson, ProviderError,
  SYNC_AHEAD_MS, SYNC_PAST_MS, type AuthedFetch, type CalendarInfo, type DeltaResult,
} from "./types";
import type { TaskItem } from "../../core/calendar-types";

export interface GoogleEnv { calendarBase: string; tasksBase: string }
export const GOOGLE_ENV: GoogleEnv = { calendarBase: "https://www.googleapis.com/calendar/v3", tasksBase: "https://tasks.googleapis.com/tasks/v1" };
export const GOOGLE_HOSTS = ["www.googleapis.com", "tasks.googleapis.com", "accounts.google.com", "oauth2.googleapis.com"];
const MAX_PAGES = 50;
const enc = encodeURIComponent;

export interface GoogleMapCtx { calId: string; color: string; defaultAlarms?: number[] }

const RESPONSES: Record<string, CalResponse> = { accepted: "accepted", declined: "declined", tentative: "tentative", needsAction: "needsAction" };

function timeOf(v: unknown): { ms: number; allDay: boolean } | undefined {
  if (!isObj(v)) return undefined;
  if (typeof v.dateTime === "string") { const ms = Date.parse(v.dateTime); return Number.isFinite(ms) ? { ms, allDay: false } : undefined; }
  if (typeof v.date === "string") { const ms = localMidnight(v.date); return ms === undefined ? undefined : { ms, allDay: true }; }
  return undefined;
}

/** Sự kiện Google → CalItem. undefined nếu bị hủy, không có giờ, hoặc là loại không phải lịch họp (workingLocation). */
export function mapGoogleEvent(raw: unknown, c: GoogleMapCtx): CalItem | undefined {
  if (!isObj(raw)) return undefined;
  if (raw.status === "cancelled" || raw.eventType === "workingLocation") return undefined;
  const id = typeof raw.id === "string" ? raw.id : "";
  const s = timeOf(raw.start), e = timeOf(raw.end);
  if (!id || !s) return undefined;
  const end = e ? e.ms : s.allDay ? localMidnight(new Date(s.ms + 36 * 3600_000).toISOString().slice(0, 10)) ?? s.ms : s.ms;
  const uid = clampStr(typeof raw.iCalUID === "string" && raw.iCalUID ? raw.iCalUID : id, 200);

  const entry = asArray<Record<string, unknown>>(isObj(raw.conferenceData) ? raw.conferenceData.entryPoints : undefined).filter(isObj);
  const entryUris = [...entry.filter((x) => x.entryPointType === "video"), ...entry.filter((x) => x.entryPointType !== "video")].map((x) => (typeof x.uri === "string" ? x.uri : undefined));
  const location = typeof raw.location === "string" ? raw.location : "";
  const join = findMeetingLink([...entryUris, typeof raw.hangoutLink === "string" ? raw.hangoutLink : undefined, location, typeof raw.description === "string" ? raw.description : undefined]);

  const attendees = asArray<Record<string, unknown>>(raw.attendees).filter(isObj);
  const self = attendees.find((a) => a.self === true);
  const others = attendees.filter((a) => a.self !== true && a.resource !== true).length;
  const selfStatus = self && typeof self.responseStatus === "string" ? self.responseStatus : "";

  let alarms: number[] = [];
  const rem = isObj(raw.reminders) ? raw.reminders : undefined;
  if (rem) {
    if (rem.useDefault === true) alarms = normAlarms(c.defaultAlarms ?? []);
    else alarms = normAlarms(asArray<Record<string, unknown>>(rem.overrides).map((o) => (isObj(o) ? o.minutes : undefined)));
  }

  const it: CalItem = {
    key: `${c.calId}|${uid}|${s.ms}`, calId: c.calId, uid, start: s.ms, end: Math.max(s.ms, end), allDay: s.allDay,
    title: clampStr(raw.summary, 200), location: firstLine(location), color: c.color, busy: raw.transparency !== "transparent",
    provider: "google", alarms, attendees: others, response: RESPONSES[selfStatus] ?? "none",
  };
  if (join) it.join = join;
  if (selfStatus === "tentative" || raw.status === "tentative") it.tentative = true;
  if (isPhysicalLocation(location, !!findMeetingLink([location]))) it.physicalLocation = true;
  return it;
}

async function getJson(f: AuthedFetch, url: string): Promise<unknown> {
  const res = await f({ url, headers: { Accept: "application/json" } });
  throwForStatus(res);
  return parseJson(res.body);
}

export async function listGoogleCalendars(f: AuthedFetch, env: GoogleEnv = GOOGLE_ENV): Promise<CalendarInfo[]> {
  const out: CalendarInfo[] = [];
  let page: string | undefined;
  for (let i = 0; i < 10; i++) {
    const j = await getJson(f, `${env.calendarBase}/users/me/calendarList?maxResults=250&minAccessRole=reader${page ? `&pageToken=${enc(page)}` : ""}`);
    if (!isObj(j)) throw new ProviderError("invalid-response", "calendarList");
    for (const x of asArray(j.items)) {
      if (!isObj(x) || typeof x.id !== "string") continue;
      const primary = x.primary === true;
      const role = typeof x.accessRole === "string" ? x.accessRole : "";
      out.push({
        id: x.id, name: clampStr(x.summaryOverride || x.summary || x.id, 60), color: typeof x.backgroundColor === "string" && COLOR_RE.test(x.backgroundColor) ? x.backgroundColor : DEFAULT_COLOR,
        primary, selected: primary || x.selected === true,
        defaultAlarms: normAlarms(asArray<Record<string, unknown>>(x.defaultReminders).map((r) => (isObj(r) ? r.minutes : undefined))),
        canWrite: role === "owner" || role === "writer",
      });
    }
    page = typeof j.nextPageToken === "string" ? j.nextPageToken : undefined;
    if (!page) return out;
  }
  throw new ProviderError("invalid-response", "too-many-pages");
}

export interface GoogleSyncParams { calendarId: string; calId: string; color: string; cursor?: string; now: number; defaultAlarms?: number[] }

export async function syncGoogleCalendar(f: AuthedFetch, p: GoogleSyncParams, env: GoogleEnv = GOOGLE_ENV): Promise<DeltaResult> {
  const base = `${env.calendarBase}/calendars/${enc(p.calendarId)}/events`;
  const ctx: GoogleMapCtx = { calId: p.calId, color: p.color, defaultAlarms: p.defaultAlarms };
  const run = async (syncToken: string | undefined): Promise<DeltaResult | "gone"> => {
    const params = new URLSearchParams({ singleEvents: "true", maxResults: "250" });
    if (syncToken) params.set("syncToken", syncToken);
    else { params.set("timeMin", new Date(p.now - SYNC_PAST_MS).toISOString()); params.set("timeMax", new Date(p.now + SYNC_AHEAD_MS).toISOString()); }
    const upserts = new Map<string, CalItem>();
    const removed = new Set<string>();
    let page: string | undefined, next: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      if (page) params.set("pageToken", page);
      const res = await f({ url: `${base}?${params.toString()}`, headers: { Accept: "application/json" } });
      if (res.status === 410 && syncToken) return "gone";
      throwForStatus(res);
      const j = parseJson(res.body);
      if (!isObj(j)) throw new ProviderError("invalid-response", "events");
      for (const raw of asArray(j.items)) {
        if (!isObj(raw) || typeof raw.id !== "string") continue;
        const item = mapGoogleEvent(raw, ctx);
        if (item) { upserts.set(raw.id, item); removed.delete(raw.id); } else { upserts.delete(raw.id); removed.add(raw.id); }
      }
      page = typeof j.nextPageToken === "string" ? j.nextPageToken : undefined;
      if (typeof j.nextSyncToken === "string") next = j.nextSyncToken;
      if (!page) return { upserts: [...upserts].map(([id, item]) => ({ id, item })), removed: [...removed], cursor: next, full: !syncToken };
    }
    throw new ProviderError("invalid-response", "too-many-pages");
  };
  const r = await run(p.cursor);
  return r === "gone" ? (await run(undefined)) as DeltaResult : r;
}

// ---------------------------------------------------------------- Google Tasks

const dueOf = (v: unknown): number | null => (typeof v === "string" ? localMidnight(v.slice(0, 10)) ?? null : null);

export async function listGoogleTasks(f: AuthedFetch, p: { accountId: string }, env: GoogleEnv = GOOGLE_ENV): Promise<TaskItem[]> {
  const lists = await getJson(f, `${env.tasksBase}/users/@me/lists?maxResults=20`);
  if (!isObj(lists)) throw new ProviderError("invalid-response", "task-lists");
  const out: TaskItem[] = [];
  for (const l of asArray(lists.items).slice(0, 20)) {
    if (!isObj(l) || typeof l.id !== "string") continue;
    let page: string | undefined;
    for (let i = 0; i < 3; i++) {
      const j = await getJson(f, `${env.tasksBase}/lists/${enc(l.id)}/tasks?showCompleted=false&showHidden=false&maxResults=100${page ? `&pageToken=${enc(page)}` : ""}`);
      if (!isObj(j)) throw new ProviderError("invalid-response", "tasks");
      for (const t of asArray(j.items)) {
        if (!isObj(t) || typeof t.id !== "string") continue;
        out.push({ id: `${l.id}/${t.id}`, accountId: p.accountId, list: clampStr(l.title, 60), title: clampStr(t.title, 200), due: dueOf(t.due), done: t.status === "completed", updatedAt: typeof t.updated === "string" ? Date.parse(t.updated) || 0 : 0 });
      }
      page = typeof j.nextPageToken === "string" ? j.nextPageToken : undefined;
      if (!page) break;
    }
  }
  return out;
}

export const splitTaskId = (id: string): [string, string] => {
  const i = id.indexOf("/");
  if (i <= 0 || i === id.length - 1) throw new ProviderError("invalid-response", "task-id");
  return [id.slice(0, i), id.slice(i + 1)];
};

export async function completeGoogleTask(f: AuthedFetch, id: string, env: GoogleEnv = GOOGLE_ENV): Promise<void> {
  const [list, task] = splitTaskId(id);
  const res = await f({ url: `${env.tasksBase}/lists/${enc(list)}/tasks/${enc(task)}`, method: "PATCH", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ status: "completed" }) });
  throwForStatus(res);
}

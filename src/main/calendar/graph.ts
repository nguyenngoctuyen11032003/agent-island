/**
 * Microsoft Graph: me/calendars, calendarView/delta (UTC), Microsoft To Do. Theo @odata.nextLink/@odata.deltaLink
 * (chỉ khi cùng origin với base: không bao giờ gửi token tới host lạ), @removed/isCancelled → removed,
 * 410/syncStateNotFound → đồng bộ lại toàn bộ. Không lưu nội dung thư/mô tả.
 */
import type { CalItem } from "../../core/calendar-model";
import type { CalResponse, TaskItem } from "../../core/calendar-types";
import { findMeetingLink } from "../../core/meeting-link";
import { throwForStatus } from "./authed";
import { splitTaskId } from "./google";
import {
  asArray, clampStr, COLOR_RE, DEFAULT_COLOR, firstLine, isObj, isPhysicalLocation, localMidnight, normAlarms, parseJson, ProviderError,
  SYNC_AHEAD_MS, SYNC_PAST_MS, type AuthedFetch, type CalendarInfo, type DeltaResult,
} from "./types";

export interface GraphEnv { base: string }
export const GRAPH_ENV: GraphEnv = { base: "https://graph.microsoft.com/v1.0" };
export const GRAPH_HOSTS = ["graph.microsoft.com", "login.microsoftonline.com"];
const MAX_PAGES = 100;
const enc = encodeURIComponent;
const PREFER = 'outlook.timezone="UTC", odata.maxpagesize=50';

const COLOR_NAMES: Record<string, string> = {
  lightBlue: "#6cb8f6", lightGreen: "#7ed56f", lightOrange: "#f5a962", lightGray: "#b0b0b0", lightYellow: "#f6e05e", lightTeal: "#5fd1c6",
  lightPink: "#f48fb1", lightBrown: "#c1a089", lightRed: "#f27b7b", maxColor: "#4f8cff", auto: "#0078d4",
};
const RESP: Record<string, CalResponse> = { accepted: "accepted", organizer: "accepted", declined: "declined", tentativelyAccepted: "tentative", notResponded: "needsAction", none: "none" };

/** "2026-12-18T02:00:00.0000000" + timeZone UTC → ms. Bất kỳ timeZone nào khác cũng bị coi là UTC vì ta luôn gửi Prefer UTC. */
function graphTime(v: unknown): number | undefined {
  if (!isObj(v) || typeof v.dateTime !== "string") return undefined;
  const s = v.dateTime;
  const ms = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(s) ? s : s + "Z");
  return Number.isFinite(ms) ? ms : undefined;
}

export interface GraphMapCtx { calId: string; color: string; selfAddress?: string }

export function mapGraphEvent(raw: unknown, c: GraphMapCtx): CalItem | undefined {
  if (!isObj(raw) || raw.isCancelled === true || typeof raw.id !== "string") return undefined;
  const allDay = raw.isAllDay === true;
  const sv = raw.start, ev = raw.end;
  let start = graphTime(sv), end = graphTime(ev);
  if (start === undefined) return undefined;
  if (allDay) {
    const d = (v: unknown) => (isObj(v) && typeof v.dateTime === "string" ? localMidnight(v.dateTime) : undefined);
    start = d(sv); end = d(ev);
    if (start === undefined) return undefined;
    end ??= start + 86_400_000;
  }
  end ??= start;
  const uid = clampStr(typeof raw.iCalUId === "string" && raw.iCalUId ? raw.iCalUId : raw.id, 200);
  const loc = isObj(raw.location) && typeof raw.location.displayName === "string" ? raw.location.displayName : "";
  const om = isObj(raw.onlineMeeting) ? raw.onlineMeeting : undefined;
  const join = findMeetingLink([om && typeof om.joinUrl === "string" ? om.joinUrl : undefined, typeof raw.onlineMeetingUrl === "string" ? raw.onlineMeetingUrl : undefined, loc, typeof raw.bodyPreview === "string" ? raw.bodyPreview : undefined]);
  const self = c.selfAddress?.toLowerCase();
  const attendees = asArray<Record<string, unknown>>(raw.attendees).filter(isObj)
    .filter((a) => !self || !(isObj(a.emailAddress) && typeof a.emailAddress.address === "string" && a.emailAddress.address.toLowerCase() === self)).length;
  const rr = isObj(raw.responseStatus) && typeof raw.responseStatus.response === "string" ? raw.responseStatus.response : "";
  const showAs = typeof raw.showAs === "string" ? raw.showAs : "busy";
  const alarms = raw.isReminderOn === false ? [] : normAlarms(typeof raw.reminderMinutesBeforeStart === "number" ? [raw.reminderMinutesBeforeStart] : []);
  const it: CalItem = {
    key: `${c.calId}|${uid}|${start}`, calId: c.calId, uid, start, end: Math.max(start, end), allDay,
    title: clampStr(raw.subject, 200), location: firstLine(loc), color: c.color, busy: showAs !== "free" && showAs !== "workingElsewhere",
    provider: "graph", alarms, attendees, response: RESP[rr] ?? "none",
  };
  if (join) it.join = join;
  if (showAs === "tentative" || rr === "tentativelyAccepted") it.tentative = true;
  if (isPhysicalLocation(loc, !!findMeetingLink([loc]))) it.physicalLocation = true;
  return it;
}

async function getJson(f: AuthedFetch, url: string): Promise<Record<string, unknown>> {
  const res = await f({ url, headers: { Accept: "application/json" } });
  throwForStatus(res);
  const j = parseJson(res.body);
  if (!isObj(j)) throw new ProviderError("invalid-response", "graph");
  return j;
}

export async function listGraphCalendars(f: AuthedFetch, env: GraphEnv = GRAPH_ENV): Promise<CalendarInfo[]> {
  const out: CalendarInfo[] = [];
  let url: string | undefined = `${env.base}/me/calendars?$top=100`;
  const origin = new URL(env.base).origin;
  for (let i = 0; i < 10 && url; i++) {
    const j = await getJson(f, url);
    for (const x of asArray(j.value)) {
      if (!isObj(x) || typeof x.id !== "string") continue;
      const hex = typeof x.hexColor === "string" && COLOR_RE.test(x.hexColor) ? x.hexColor : undefined;
      out.push({
        id: x.id, name: clampStr(x.name || x.id, 60), color: hex ?? COLOR_NAMES[String(x.color)] ?? DEFAULT_COLOR,
        primary: x.isDefaultCalendar === true, selected: true, canWrite: x.canEdit === true,
      });
    }
    const nl = j["@odata.nextLink"];
    url = typeof nl === "string" ? nl : undefined;
    if (url && new URL(url).origin !== origin) throw new ProviderError("invalid-response", "foreign-link");
  }
  return out;
}

export async function fetchGraphProfile(f: AuthedFetch, env: GraphEnv = GRAPH_ENV): Promise<string> {
  const j = await getJson(f, `${env.base}/me?$select=mail,userPrincipalName`);
  return clampStr(j.mail || j.userPrincipalName, 120);
}

export interface GraphSyncParams { calendarId: string; calId: string; color: string; cursor?: string; now: number; selfAddress?: string }

const RESYNC = /syncStateNotFound|ResyncRequired|resyncRequired/;

export async function syncGraphCalendar(f: AuthedFetch, p: GraphSyncParams, env: GraphEnv = GRAPH_ENV): Promise<DeltaResult> {
  const origin = new URL(env.base).origin;
  const sameOrigin = (l: string) => { try { return new URL(l).origin === origin; } catch { return false; } };
  const ctx: GraphMapCtx = { calId: p.calId, color: p.color, selfAddress: p.selfAddress };
  const initialUrl = `${env.base}/me/calendars/${enc(p.calendarId)}/calendarView/delta?startDateTime=${enc(new Date(p.now - SYNC_PAST_MS).toISOString())}&endDateTime=${enc(new Date(p.now + SYNC_AHEAD_MS).toISOString())}`;

  const run = async (cursor: string | undefined): Promise<DeltaResult | "gone"> => {
    const incremental = !!cursor && sameOrigin(cursor);
    let url: string | undefined = incremental ? cursor : initialUrl;
    const upserts = new Map<string, CalItem>();
    const removed = new Set<string>();
    for (let i = 0; i < MAX_PAGES && url; i++) {
      const res = await f({ url, headers: { Accept: "application/json", Prefer: PREFER } });
      if (incremental && (res.status === 410 || ((res.status === 400 || res.status === 404) && RESYNC.test(res.body.slice(0, 2048))))) return "gone";
      throwForStatus(res);
      const j = parseJson(res.body);
      if (!isObj(j)) throw new ProviderError("invalid-response", "delta");
      for (const raw of asArray(j.value)) {
        if (!isObj(raw) || typeof raw.id !== "string") continue;
        const item = raw["@removed"] ? undefined : mapGraphEvent(raw, ctx);
        if (item) { upserts.set(raw.id, item); removed.delete(raw.id); } else { upserts.delete(raw.id); removed.add(raw.id); }
      }
      const nl = j["@odata.nextLink"], dl = j["@odata.deltaLink"];
      if (typeof nl === "string") {
        if (!sameOrigin(nl)) throw new ProviderError("invalid-response", "foreign-link");
        url = nl; continue;
      }
      if (typeof dl !== "string") throw new ProviderError("invalid-response", "no-delta-link");
      if (!sameOrigin(dl)) throw new ProviderError("invalid-response", "foreign-link");
      return { upserts: [...upserts].map(([id, item]) => ({ id, item })), removed: [...removed], cursor: dl, full: !incremental };
    }
    throw new ProviderError("invalid-response", "too-many-pages");
  };
  const r = await run(p.cursor);
  return r === "gone" ? (await run(undefined)) as DeltaResult : r;
}

// ---------------------------------------------------------------- Microsoft To Do

export async function listGraphTasks(f: AuthedFetch, p: { accountId: string }, env: GraphEnv = GRAPH_ENV): Promise<TaskItem[]> {
  const lists = await getJson(f, `${env.base}/me/todo/lists?$top=20`);
  const origin = new URL(env.base).origin;
  const out: TaskItem[] = [];
  for (const l of asArray(lists.value).slice(0, 20)) {
    if (!isObj(l) || typeof l.id !== "string") continue;
    let url: string | undefined = `${env.base}/me/todo/lists/${enc(l.id)}/tasks?$top=100&$filter=${enc("status ne 'completed'")}`;
    for (let i = 0; i < 3 && url; i++) {
      const j = await getJson(f, url);
      for (const t of asArray(j.value)) {
        if (!isObj(t) || typeof t.id !== "string") continue;
        const dd = isObj(t.dueDateTime) && typeof t.dueDateTime.dateTime === "string" ? localMidnight(t.dueDateTime.dateTime.slice(0, 10)) : undefined;
        out.push({
          id: `${l.id}/${t.id}`, accountId: p.accountId, list: clampStr(l.displayName, 60), title: clampStr(t.title, 200), due: dd ?? null,
          done: t.status === "completed", updatedAt: typeof t.lastModifiedDateTime === "string" ? Date.parse(t.lastModifiedDateTime) || 0 : 0,
        });
      }
      const nl = j["@odata.nextLink"];
      url = typeof nl === "string" ? nl : undefined;
      if (url && new URL(url).origin !== origin) throw new ProviderError("invalid-response", "foreign-link");
    }
  }
  return out;
}

export async function completeGraphTask(f: AuthedFetch, id: string, env: GraphEnv = GRAPH_ENV): Promise<void> {
  const [list, task] = splitTaskId(id);
  const res = await f({ url: `${env.base}/me/todo/lists/${enc(list)}/tasks/${enc(task)}`, method: "PATCH", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ status: "completed" }) });
  throwForStatus(res);
}

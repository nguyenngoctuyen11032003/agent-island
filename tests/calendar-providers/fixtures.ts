import { sendText } from "./helpers";
import type { Seen } from "./helpers";

const D = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"';
export const ms = (body: string) => `<?xml version="1.0" encoding="utf-8"?><d:multistatus ${D}>${body}</d:multistatus>`;
export const resp = (href: string, props: string) => `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;

export const ics = (uid: string, start: string, extra = "") => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//T//EN\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20261201T000000Z\r\nDTSTART:${start}\r\nDTEND:${start.replace(/T(\d\d)/, (_m, h) => "T" + String(Number(h) + 1).padStart(2, "0"))}\r\nSUMMARY:Họp ${uid}\r\n${extra}END:VEVENT\r\nEND:VCALENDAR\r\n`;


export function caldavHandler(calData: () => string[]) {
  return (r: Seen, res: import("node:http").ServerResponse) => {
    const send = (body: string, status = 207) => sendText(res, status, body, { "Content-Type": "application/xml; charset=utf-8" });
    if (r.method === "PROPFIND" && r.path === "/") return send(ms(resp("/", "<d:current-user-principal><d:href>/principals/u1/</d:href></d:current-user-principal>")));
    if (r.method === "PROPFIND" && r.path === "/principals/u1/") return send(ms(resp("/principals/u1/", "<c:calendar-home-set><d:href>/cal/u1/</d:href></c:calendar-home-set>")));
    if (r.method === "PROPFIND" && r.path === "/cal/u1/") {
      return send(ms(
        resp("/cal/u1/", "<d:displayname>Home</d:displayname><d:resourcetype><d:collection/></d:resourcetype>") +
        resp("/cal/u1/work/", '<d:displayname>Công việc</d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set><a:calendar-color>#FF8800FF</a:calendar-color>') +
        resp("/cal/u1/inbox/", "<d:displayname>Inbox</d:displayname><d:resourcetype><d:collection/><c:schedule-inbox/></d:resourcetype>") +
        resp("/cal/u1/todo/", '<d:displayname>Todo</d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>'),
      ));
    }
    if (r.method === "REPORT" && r.path === "/cal/u1/work/") {
      return send(ms(calData().map((c, i) => resp(`/cal/u1/work/${i}.ics`, `<d:getetag>"e${i}"</d:getetag><c:calendar-data><![CDATA[${c}]]></c:calendar-data>`)).join("")));
    }
    sendText(res, 404, "");
  };
}


// ---------------------------------------------------------------- "Thế giới" Google/Graph giả cho test engine

import type { ServerResponse } from "node:http";
import { sendJson } from "./helpers";

export const gEvent = (id: string, title: string, o: Record<string, unknown> = {}) => ({
  id, iCalUID: `${id}@g`, status: "confirmed", summary: title,
  start: { dateTime: "2026-12-18T09:00:00Z" }, end: { dateTime: "2026-12-18T10:00:00Z" }, ...o,
});

export interface GWorld {
  calendars: unknown[]; events: Record<string, unknown[]>; delta: unknown[]; gone: boolean; eventsStatus: number;
  tasks: unknown[]; scope: string; expiresIn: number; refreshInvalid: boolean; tokenStatus: number;
  access: Set<string>; n: number; tokenCalls: number; revoked: string[]; patches: string[]; eventCalls: string[]; forbidden: Set<string>;
}
export const READ_SCOPE = "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/tasks.readonly";
export const WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/tasks";
export function newGWorld(): GWorld {
  return {
    calendars: [{ id: "me@example.test", summary: "Của tôi", primary: true, backgroundColor: "#112233", accessRole: "owner", defaultReminders: [{ method: "popup", minutes: 10 }] }],
    events: { "me@example.test": [gEvent("a", "Họp nhóm"), gEvent("b", "Họp khách hàng")] }, delta: [], gone: false, eventsStatus: 200,
    tasks: [{ id: "t1", title: "Mua sữa", status: "needsAction", updated: "2026-12-16T10:00:00.000Z" }],
    scope: READ_SCOPE, expiresIn: 3600, refreshInvalid: false, tokenStatus: 200,
    access: new Set(), n: 0, tokenCalls: 0, revoked: [], patches: [], eventCalls: [], forbidden: new Set(),
  };
}
export function googleHandler(w: GWorld) {
  return (r: Seen, res: ServerResponse) => {
    if (r.path === "/token") {
      const f = new URLSearchParams(r.body);
      if (w.tokenStatus !== 200) return sendJson(res, w.tokenStatus, { error: "invalid_grant" });
      if (f.get("grant_type") === "refresh_token") { w.tokenCalls++; if (w.refreshInvalid) return sendJson(res, 400, { error: "invalid_grant", error_description: "Token has been expired or revoked." }); }
      const at = `AT-${++w.n}-SECRETACCESS`;
      w.access.add(at);
      return sendJson(res, 200, { access_token: at, refresh_token: f.get("grant_type") === "authorization_code" ? "RT-SECRET-REFRESH" : undefined, expires_in: w.expiresIn, scope: w.scope, token_type: "Bearer" });
    }
    if (r.path === "/revoke") { w.revoked.push(new URLSearchParams(r.body).get("token") ?? ""); return sendJson(res, 200, {}); }
    const bearer = (r.headers["authorization"] ?? "").replace(/^Bearer /, "");
    if (!w.access.has(bearer)) return sendJson(res, 401, { error: { code: 401 } });
    if (r.path === "/calendar/v3/users/me/calendarList") return sendJson(res, 200, { items: w.calendars });
    const m = /^\/calendar\/v3\/calendars\/([^/]+)\/events$/.exec(r.path);
    if (m) {
      w.eventCalls.push(decodeURIComponent(m[1]!));
      if (w.forbidden.has(decodeURIComponent(m[1]!))) return sendJson(res, 403, { error: { errors: [{ reason: "forbidden" }] } });
      if (w.eventsStatus !== 200) return sendJson(res, w.eventsStatus, {});
      if (r.query.has("syncToken")) return w.gone ? sendJson(res, 410, {}) : sendJson(res, 200, { items: w.delta, nextSyncToken: "S2" });
      return sendJson(res, 200, { items: w.events[decodeURIComponent(m[1]!)] ?? [], nextSyncToken: "S1" });
    }
    if (r.path === "/tasks/v1/users/@me/lists") return sendJson(res, 200, { items: [{ id: "L1", title: "Việc nhà" }] });
    if (r.path === "/tasks/v1/lists/L1/tasks" && r.method === "GET") return sendJson(res, 200, { items: w.tasks });
    if (r.method === "PATCH") { w.patches.push(r.path); return sendJson(res, 200, {}); }
    sendJson(res, 404, {});
  };
}

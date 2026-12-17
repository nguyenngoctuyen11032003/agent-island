/**
 * CalDAV (iCloud, Nextcloud, Fastmail), tùy chọn: Basic auth với MẬT KHẨU ỨNG DỤNG, khám phá
 * current-user-principal → calendar-home-set → danh sách lịch (PROPFIND), REPORT calendar-query có time-range.
 * Dữ liệu iCalendar đi qua parseIcs + expand + toItems có sẵn. Luôn lấy lại toàn bộ cửa sổ (chưa dùng ctag/sync-collection).
 */
import { toItems, type CalItem } from "../../core/calendar-model";
import { expand, parseIcs } from "../../core/ical";
import { findMeetingLink } from "../../core/meeting-link";
import { throwForStatus, type AuthSource } from "./authed";
import { childText, findAll, parseXml, type XmlNode } from "./xml";
import { COLOR_RE, DEFAULT_COLOR, isPhysicalLocation, ProviderError, SYNC_AHEAD_MS, SYNC_PAST_MS, type AuthedFetch, type CalendarInfo, type DeltaResult } from "./types";

export const CALDAV_PRESETS = {
  icloud: "https://caldav.icloud.com/",
  fastmail: "https://caldav.fastmail.com/dav/",
  /** Nextcloud: https://<máy-chủ>/remote.php/dav/ (người dùng nhập). */
} as const;

const DAV = "DAV:", CAL = "urn:ietf:params:xml:ns:caldav", APPLE = "http://apple.com/ns/ical/";
const MAX_RESOURCES = 2000, MAX_ITEMS = 3000, MAX_ICS = 1024 * 1024;

export function basicAuthSource(username: string, password: string): AuthSource {
  const h = "Basic " + Buffer.from(`${username}:${password}`, "utf8").toString("base64");
  return { header: async () => h, refresh: async () => { throw new ProviderError("auth", "basic-rejected"); } };
}

interface Msg { href: string; props: XmlNode[] }

function parseMultistatus(body: string): Msg[] {
  const root = parseXml(body);
  if (root.ns !== DAV || root.name !== "multistatus") throw new ProviderError("invalid-response", "not-multistatus");
  const out: Msg[] = [];
  for (const r of root.children.filter((c) => c.ns === DAV && c.name === "response")) {
    const props: XmlNode[] = [];
    for (const ps of r.children.filter((c) => c.ns === DAV && c.name === "propstat")) {
      const code = Number(/\s(\d{3})\b/.exec(childText(ps, DAV, "status"))?.[1] ?? 200);
      if (code < 200 || code >= 300) continue;
      for (const p of ps.children.filter((c) => c.ns === DAV && c.name === "prop")) props.push(...p.children);
    }
    out.push({ href: childText(r, DAV, "href"), props });
  }
  return out;
}

async function dav(f: AuthedFetch, url: string, method: "PROPFIND" | "REPORT", depth: "0" | "1", body: string): Promise<Msg[]> {
  const res = await f({ url, method, body, headers: { Depth: depth, "Content-Type": "application/xml; charset=utf-8", Accept: "application/xml, text/xml" } });
  throwForStatus(res);
  return parseMultistatus(res.body);
}

const XML_HEAD = '<?xml version="1.0" encoding="utf-8"?>';
const propfind = (props: string) => `${XML_HEAD}<d:propfind xmlns:d="DAV:" xmlns:c="${CAL}" xmlns:a="${APPLE}"><d:prop>${props}</d:prop></d:propfind>`;
const resolve = (href: string, base: string): string => {
  try { return new URL(href, base).href; } catch { throw new ProviderError("invalid-response", "bad-href"); }
};
const propHref = (msgs: Msg[], ns: string, name: string): string => {
  for (const m of msgs) for (const p of m.props) if (p.ns === ns && p.name === name) { const h = childText(p, DAV, "href"); if (h) return h; }
  return "";
};

export async function discoverCalDav(f: AuthedFetch, server: string): Promise<{ home: string; calendars: CalendarInfo[] }> {
  const principal = propHref(await dav(f, server, "PROPFIND", "0", propfind("<d:current-user-principal/>")), DAV, "current-user-principal");
  if (!principal) throw new ProviderError("invalid-response", "no-principal");
  const principalUrl = resolve(principal, server);
  const homeHref = propHref(await dav(f, principalUrl, "PROPFIND", "0", propfind("<c:calendar-home-set/>")), CAL, "calendar-home-set");
  if (!homeHref) throw new ProviderError("invalid-response", "no-home-set");
  const home = resolve(homeHref, principalUrl);
  const list = await dav(f, home, "PROPFIND", "1", propfind("<d:displayname/><d:resourcetype/><c:supported-calendar-component-set/><a:calendar-color/>"));
  const calendars: CalendarInfo[] = [];
  for (const m of list) {
    const href = resolve(m.href, home);
    if (href === home) continue;
    const prop = (ns: string, name: string) => m.props.find((p) => p.ns === ns && p.name === name);
    const rt = prop(DAV, "resourcetype");
    if (!rt || !rt.children.some((c) => c.ns === CAL && c.name === "calendar")) continue;
    const comps = findAll(prop(CAL, "supported-calendar-component-set") ?? rt, CAL, "comp").map((c) => c.attrs["name"]?.toUpperCase());
    if (comps.length && !comps.includes("VEVENT")) continue;
    const colorRaw = prop(APPLE, "calendar-color")?.text.trim() ?? "";
    const color = COLOR_RE.test(colorRaw.slice(0, 7)) ? colorRaw.slice(0, 7) : DEFAULT_COLOR;
    const last = decodeURIComponent(new URL(href).pathname.split("/").filter(Boolean).pop() ?? "");
    calendars.push({ id: href, name: (prop(DAV, "displayname")?.text.trim() || last).slice(0, 60), color, primary: false, selected: true, canWrite: false, href });
  }
  return { home, calendars };
}

const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

export interface CalDavSyncParams { href: string; calId: string; color: string; now: number; localZone?: string }

export async function syncCalDavCalendar(f: AuthedFetch, p: CalDavSyncParams): Promise<DeltaResult> {
  const from = p.now - SYNC_PAST_MS, to = p.now + SYNC_AHEAD_MS;
  const body = `${XML_HEAD}<c:calendar-query xmlns:d="DAV:" xmlns:c="${CAL}"><d:prop><d:getetag/><c:calendar-data/></d:prop>` +
    `<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}" end="${stamp(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  const msgs = await dav(f, p.href, "REPORT", "1", body);
  const items = new Map<string, CalItem>();
  for (const m of msgs.slice(0, MAX_RESOURCES)) {
    const cd = m.props.find((x) => x.ns === CAL && x.name === "calendar-data");
    if (!cd || !cd.text || cd.text.length > MAX_ICS) continue;
    try {
      const occ = expand(parseIcs(cd.text), from, to, p.localZone ? { localZone: p.localZone } : {});
      for (const it of toItems(occ, p.calId, p.color)) {
        it.provider = "caldav";
        if (isPhysicalLocation(it.location, !!findMeetingLink([it.location]))) it.physicalLocation = true;
        items.set(it.key, it);
      }
    } catch { /* một tài nguyên hỏng không làm hỏng cả lịch */ }
    if (items.size >= MAX_ITEMS) break;
  }
  return { upserts: [...items].map(([id, item]) => ({ id, item })), removed: [], full: true };
}


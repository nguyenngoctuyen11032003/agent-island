/**
 * Parser iCalendar (RFC 5545) tự viết, không phụ thuộc thư viện ngoài. Thuần (chỉ dùng Intl cho múi giờ IANA).
 *
 * Hỗ trợ: dòng gập, escape TEXT, tham số có ngoặc kép; VEVENT (UID, SUMMARY, LOCATION, DESCRIPTION, URL, DTSTART, DTEND,
 * DURATION, RRULE, EXDATE, RDATE, RECURRENCE-ID, STATUS, TRANSP, X-GOOGLE-CONFERENCE, X-MICROSOFT-SKYPETEAMSMEETINGURL, CONFERENCE);
 * VTIMEZONE cơ bản (STANDARD/DAYLIGHT + TZOFFSETTO + RRULE/RDATE); TZID IANA, tên Windows, tiền tố /mozilla.org/.
 * RRULE: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY, INTERVAL, COUNT, UNTIL, BYDAY (kể cả thứ tự ±n), BYMONTHDAY, BYMONTH, BYSETPOS, WKST.
 * Quy tắc dùng phần không hỗ trợ (FREQ khác, BYHOUR, BYWEEKNO, BYYEARDAY…) → chỉ giữ lần đầu (DTSTART).
 *
 * Quy ước thời gian: "wall" = giờ tường mã hóa như mili-giây UTC (Date.UTC(năm, tháng, ngày, giờ…)); mở rộng lặp trên giờ tường
 * rồi đổi sang UTC theo múi giờ → giữ đúng giờ tường qua ngày đổi giờ (DST).
 */

const DAY = 86_400_000;
const MAX_EVENTS = 20_000;
const MAX_PERIODS = 50_000;

// ---------- Kiểu ----------

export type DateVal =
  | { kind: "utc"; ms: number }
  /** Giờ tường; tzid undefined = "floating" (theo giờ máy). */
  | { kind: "local"; wall: number; tzid?: string }
  /** Cả ngày (VALUE=DATE): wall = nửa đêm. */
  | { kind: "date"; wall: number };

export interface RawEvent {
  uid: string;
  summary: string;
  location: string;
  description: string;
  url: string;
  conference: string;
  status: string;
  transparent: boolean;
  dtstart?: DateVal;
  dtend?: DateVal;
  durationMs?: number;
  rrule?: string;
  exdates: DateVal[];
  rdates: DateVal[];
  recurrenceId?: DateVal;
}

interface TzComp { wall: number; from: number; to: number; rule?: Rule; rdates: number[] }
export interface VTimezone { tzid: string; comps: TzComp[] }

export interface ParsedCalendar { name?: string; events: RawEvent[]; zones: Record<string, VTimezone> }

export interface Occurrence {
  uid: string;
  /** Mili-giây UTC. */
  start: number;
  end: number;
  allDay: boolean;
  title: string;
  location: string;
  url: string;
  conference: string;
  description: string;
  /** TRANSP khác TRANSPARENT. */
  busy: boolean;
}

export interface Zone { offset(utcMs: number): number }

// ---------- Dòng nội dung ----------

export function unfoldLines(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r\n|\n|\r/)) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length) out[out.length - 1] += line.slice(1);
    else if (line.length) out.push(line);
  }
  return out;
}

interface ContentLine { name: string; params: Record<string, string>; value: string }

/** Tách `NAME;P1=a;P2="b:c":value`. Trả undefined nếu sai cú pháp. */
export function parseContentLine(line: string): ContentLine | undefined {
  let i = 0;
  const n = line.length;
  while (i < n && line[i] !== ";" && line[i] !== ":") i++;
  const name = line.slice(0, i).trim().toUpperCase();
  if (!name || i >= n) return;
  const params: Record<string, string> = {};
  while (i < n && line[i] === ";") {
    i++;
    const k0 = i;
    while (i < n && line[i] !== "=" && line[i] !== ":" && line[i] !== ";") i++;
    const key = line.slice(k0, i).trim().toUpperCase();
    let val = "";
    if (line[i] === "=") {
      i++;
      const parts: string[] = [];
      for (;;) {
        if (line[i] === '"') {
          const close = line.indexOf('"', i + 1);
          if (close < 0) return;
          parts.push(line.slice(i + 1, close));
          i = close + 1;
        } else {
          const v0 = i;
          while (i < n && line[i] !== "," && line[i] !== ";" && line[i] !== ":") i++;
          parts.push(line.slice(v0, i));
        }
        if (line[i] === ",") { i++; continue; }
        break;
      }
      val = parts.join(",");
    }
    if (key) params[key] = val;
  }
  if (line[i] !== ":") return;
  return { name, params, value: line.slice(i + 1) };
}

export const unescapeText = (s: string) => s.replace(/\\([\\;,nN])/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));

// ---------- Giá trị ngày giờ ----------

export function parseDateVal(value: string, params: Record<string, string> = {}): DateVal | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo - 1)) return;
  const wallDay = Date.UTC(y, mo - 1, d);
  if (m[4] === undefined) return { kind: "date", wall: wallDay };
  const [h, mi, s] = [Number(m[4]), Number(m[5]), Math.min(59, Number(m[6]))];
  if (h > 23 || mi > 59) return;
  const wall = wallDay + ((h * 60 + mi) * 60 + s) * 1000;
  if (params.VALUE?.toUpperCase() === "DATE") return { kind: "date", wall: wallDay };
  if (m[7]) return { kind: "utc", ms: wall };
  const tzid = params.TZID?.trim();
  return { kind: "local", wall, tzid: tzid || undefined };
}

export function parseDuration(v: string): number | undefined {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m || v.trim().replace(/^[+-]?P/, "").replace(/^T$/, "") === "") return;
  const ms = (((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 24 + +(m[4] ?? 0)) * 60 + +(m[5] ?? 0)) * 60_000 + +(m[6] ?? 0) * 1000;
  return m[1] === "-" ? -ms : ms;
}

const daysInMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

// ---------- Múi giờ ----------

/** Bảng Windows → IANA (CLDR windowsZones.xml, lãnh thổ 001). */
export const WINDOWS_ZONES: Readonly<Record<string, string>> = {
  "Dateline Standard Time": "Etc/GMT+12", "UTC-11": "Etc/GMT+11", "Aleutian Standard Time": "America/Adak",
  "Hawaiian Standard Time": "Pacific/Honolulu", "Marquesas Standard Time": "Pacific/Marquesas", "Alaskan Standard Time": "America/Anchorage",
  "UTC-09": "Etc/GMT+9", "Pacific Standard Time (Mexico)": "America/Tijuana", "UTC-08": "Etc/GMT+8",
  "Pacific Standard Time": "America/Los_Angeles", "US Mountain Standard Time": "America/Phoenix",
  "Mountain Standard Time (Mexico)": "America/Mazatlan", "Mountain Standard Time": "America/Denver", "Yukon Standard Time": "America/Whitehorse",
  "Central America Standard Time": "America/Guatemala", "Central Standard Time": "America/Chicago", "Easter Island Standard Time": "Pacific/Easter",
  "Central Standard Time (Mexico)": "America/Mexico_City", "Canada Central Standard Time": "America/Regina",
  "SA Pacific Standard Time": "America/Bogota", "Eastern Standard Time (Mexico)": "America/Cancun", "Eastern Standard Time": "America/New_York",
  "Haiti Standard Time": "America/Port-au-Prince", "Cuba Standard Time": "America/Havana", "US Eastern Standard Time": "America/Indiana/Indianapolis",
  "Turks And Caicos Standard Time": "America/Grand_Turk", "Paraguay Standard Time": "America/Asuncion", "Atlantic Standard Time": "America/Halifax",
  "Venezuela Standard Time": "America/Caracas", "Central Brazilian Standard Time": "America/Cuiaba", "SA Western Standard Time": "America/La_Paz",
  "Pacific SA Standard Time": "America/Santiago", "Newfoundland Standard Time": "America/St_Johns", "Tocantins Standard Time": "America/Araguaina",
  "E. South America Standard Time": "America/Sao_Paulo", "SA Eastern Standard Time": "America/Cayenne",
  "Argentina Standard Time": "America/Argentina/Buenos_Aires", "Greenland Standard Time": "America/Nuuk",
  "Montevideo Standard Time": "America/Montevideo", "Magallanes Standard Time": "America/Punta_Arenas", "Saint Pierre Standard Time": "America/Miquelon",
  "Bahia Standard Time": "America/Bahia", "UTC-02": "Etc/GMT+2", "Mid-Atlantic Standard Time": "Etc/GMT+2", "Azores Standard Time": "Atlantic/Azores",
  "Cape Verde Standard Time": "Atlantic/Cape_Verde", "UTC": "Etc/UTC", "GMT Standard Time": "Europe/London",
  "Greenwich Standard Time": "Atlantic/Reykjavik", "Sao Tome Standard Time": "Africa/Sao_Tome", "Morocco Standard Time": "Africa/Casablanca",
  "W. Europe Standard Time": "Europe/Berlin", "Central Europe Standard Time": "Europe/Budapest", "Romance Standard Time": "Europe/Paris",
  "Central European Standard Time": "Europe/Warsaw", "W. Central Africa Standard Time": "Africa/Lagos", "Jordan Standard Time": "Asia/Amman",
  "GTB Standard Time": "Europe/Bucharest", "Middle East Standard Time": "Asia/Beirut", "Egypt Standard Time": "Africa/Cairo",
  "E. Europe Standard Time": "Europe/Chisinau", "Syria Standard Time": "Asia/Damascus", "West Bank Standard Time": "Asia/Hebron",
  "South Africa Standard Time": "Africa/Johannesburg", "FLE Standard Time": "Europe/Kiev", "Israel Standard Time": "Asia/Jerusalem",
  "South Sudan Standard Time": "Africa/Juba", "Kaliningrad Standard Time": "Europe/Kaliningrad", "Sudan Standard Time": "Africa/Khartoum",
  "Libya Standard Time": "Africa/Tripoli", "Namibia Standard Time": "Africa/Windhoek", "Arabic Standard Time": "Asia/Baghdad",
  "Turkey Standard Time": "Europe/Istanbul", "Arab Standard Time": "Asia/Riyadh", "Belarus Standard Time": "Europe/Minsk",
  "Russian Standard Time": "Europe/Moscow", "E. Africa Standard Time": "Africa/Nairobi", "Volgograd Standard Time": "Europe/Volgograd",
  "Iran Standard Time": "Asia/Tehran", "Arabian Standard Time": "Asia/Dubai", "Astrakhan Standard Time": "Europe/Astrakhan",
  "Azerbaijan Standard Time": "Asia/Baku", "Russia Time Zone 3": "Europe/Samara", "Mauritius Standard Time": "Indian/Mauritius",
  "Saratov Standard Time": "Europe/Saratov", "Georgian Standard Time": "Asia/Tbilisi", "Caucasus Standard Time": "Asia/Yerevan",
  "Afghanistan Standard Time": "Asia/Kabul", "West Asia Standard Time": "Asia/Tashkent", "Ekaterinburg Standard Time": "Asia/Yekaterinburg",
  "Pakistan Standard Time": "Asia/Karachi", "Qyzylorda Standard Time": "Asia/Qyzylorda", "India Standard Time": "Asia/Kolkata",
  "Sri Lanka Standard Time": "Asia/Colombo", "Nepal Standard Time": "Asia/Kathmandu", "Central Asia Standard Time": "Asia/Almaty",
  "Bangladesh Standard Time": "Asia/Dhaka", "Omsk Standard Time": "Asia/Omsk", "Myanmar Standard Time": "Asia/Yangon",
  "SE Asia Standard Time": "Asia/Bangkok", "Altai Standard Time": "Asia/Barnaul", "W. Mongolia Standard Time": "Asia/Hovd",
  "North Asia Standard Time": "Asia/Krasnoyarsk", "N. Central Asia Standard Time": "Asia/Novosibirsk", "Tomsk Standard Time": "Asia/Tomsk",
  "China Standard Time": "Asia/Shanghai", "North Asia East Standard Time": "Asia/Irkutsk", "Singapore Standard Time": "Asia/Singapore",
  "W. Australia Standard Time": "Australia/Perth", "Taipei Standard Time": "Asia/Taipei", "Ulaanbaatar Standard Time": "Asia/Ulaanbaatar",
  "Aus Central W. Standard Time": "Australia/Eucla", "Transbaikal Standard Time": "Asia/Chita", "Tokyo Standard Time": "Asia/Tokyo",
  "North Korea Standard Time": "Asia/Pyongyang", "Korea Standard Time": "Asia/Seoul", "Yakutsk Standard Time": "Asia/Yakutsk",
  "Cen. Australia Standard Time": "Australia/Adelaide", "AUS Central Standard Time": "Australia/Darwin", "E. Australia Standard Time": "Australia/Brisbane",
  "AUS Eastern Standard Time": "Australia/Sydney", "West Pacific Standard Time": "Pacific/Port_Moresby", "Tasmania Standard Time": "Australia/Hobart",
  "Vladivostok Standard Time": "Asia/Vladivostok", "Lord Howe Standard Time": "Australia/Lord_Howe", "Bougainville Standard Time": "Pacific/Bougainville",
  "Russia Time Zone 10": "Asia/Srednekolymsk", "Magadan Standard Time": "Asia/Magadan", "Norfolk Standard Time": "Pacific/Norfolk",
  "Sakhalin Standard Time": "Asia/Sakhalin", "Central Pacific Standard Time": "Pacific/Guadalcanal", "Russia Time Zone 11": "Asia/Kamchatka",
  "New Zealand Standard Time": "Pacific/Auckland", "UTC+12": "Etc/GMT-12", "Fiji Standard Time": "Pacific/Fiji", "Kamchatka Standard Time": "Asia/Kamchatka",
  "Chatham Islands Standard Time": "Pacific/Chatham", "UTC+13": "Etc/GMT-13", "Tonga Standard Time": "Pacific/Tongatapu", "Samoa Standard Time": "Pacific/Apia",
  "Line Islands Standard Time": "Pacific/Kiritimati", "Alberta Standard Time": "America/Edmonton", "British Columbia Standard Time": "America/Vancouver",
  "Manitoba Standard Time": "America/Winnipeg",
};
const WINDOWS_LOWER = new Map(Object.entries(WINDOWS_ZONES).map(([k, v]) => [k.toLowerCase(), v]));

export const windowsZoneToIana = (name: string): string | undefined => WINDOWS_LOWER.get(name.trim().toLowerCase());

const fmtCache = new Map<string, Intl.DateTimeFormat | null>();
function ianaFormatter(zone: string): Intl.DateTimeFormat | null {
  if (fmtCache.has(zone)) return fmtCache.get(zone)!;
  let f: Intl.DateTimeFormat | null = null;
  try {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", era: "short" });
  } catch { f = null; }
  if (fmtCache.size > 500) fmtCache.clear();
  fmtCache.set(zone, f);
  return f;
}

export const isIanaZone = (z: string) => !!z && ianaFormatter(z) !== null;

function ianaZone(f: Intl.DateTimeFormat): Zone {
  return {
    offset(utc) {
      const t = Math.floor(utc / 1000) * 1000;
      const p: Record<string, string> = {};
      for (const x of f.formatToParts(t)) p[x.type] = x.value;
      const num = (k: string) => Number(p[k] ?? 0);
      let y = num("year");
      if (p.era === "BC" || p.era === "B") y = 1 - y;
      const wall = Date.UTC(y, num("month") - 1, num("day"), num("hour") % 24, num("minute"), num("second"));
      return wall - t;
    },
  };
}

const UTC_ZONE: Zone = { offset: () => 0 };

/** Múi giờ máy (IANA) — chỉ để làm giá trị mặc định. */
export const systemZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

function vtimezoneZone(vt: VTimezone): Zone {
  const comps = vt.comps;
  const cache = new Map<number, Array<{ at: number; to: number }>>();
  const transitionsOf = (year: number) => {
    let list = cache.get(year);
    if (list) return list;
    list = [];
    const from = Date.UTC(year - 1, 0, 1), to = Date.UTC(year + 1, 0, 1);
    for (const c of comps) {
      const walls = c.rule ? expandRule(c.rule, c.wall, from, to, () => true) : [c.wall];
      for (const w of [...walls, ...c.rdates]) list.push({ at: w - c.from, to: c.to });
    }
    list.sort((a, b) => a.at - b.at);
    cache.set(year, list);
    return list;
  };
  const first = [...comps].sort((a, b) => a.wall - b.wall)[0];
  return {
    offset(utc) {
      const year = new Date(utc).getUTCFullYear();
      let best: { at: number; to: number } | undefined;
      for (const tr of transitionsOf(year)) if (tr.at <= utc) best = tr;
      if (best) return best.to;
      // Không có mốc trong 2 năm gần (quy tắc không RRULE): lấy mốc gần nhất trước đó.
      let last: TzComp | undefined;
      for (const c of comps) if (c.wall - c.from <= utc && (!last || c.wall > last.wall)) last = c;
      return last ? last.to : first ? first.from : 0;
    },
  };
}

/** Chọn múi giờ cho TZID: IANA → tên Windows → /mozilla.org/… → VTIMEZONE → giờ máy. */
export function resolveZone(tzid: string | undefined, zones: Record<string, VTimezone>, localZone: string): Zone {
  const local = () => { const f = ianaFormatter(localZone); return f ? ianaZone(f) : UTC_ZONE; };
  if (!tzid) return local();
  const id = tzid.trim();
  const direct = ianaFormatter(id);
  if (direct) return ianaZone(direct);
  const win = windowsZoneToIana(id);
  if (win && ianaFormatter(win)) return ianaZone(ianaFormatter(win)!);
  if (id.startsWith("/")) {
    const segs = id.split("/").filter(Boolean);
    for (let i = 1; i < segs.length; i++) { const f = ianaFormatter(segs.slice(i).join("/")); if (f) return ianaZone(f); }
  }
  const vt = zones[id];
  if (vt && vt.comps.length) return vtimezoneZone(vt);
  return local();
}

/** Giờ tường → UTC. Giờ lặp (lùi giờ) → lần đầu; giờ không tồn tại (nhảy giờ) → dùng offset trước khi nhảy (RFC 5545 §3.3.5). */
export function wallToUtc(wall: number, zone: Zone): number {
  const before = zone.offset(wall - DAY), after = zone.offset(wall + DAY);
  const valid: number[] = [];
  for (const o of before === after ? [before] : [before, after]) { const t = wall - o; if (zone.offset(t) === o) valid.push(t); }
  return valid.length ? Math.min(...valid) : wall - before;
}

// ---------- RRULE ----------

type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
interface Rule {
  freq: Freq; interval: number; count?: number; until?: DateVal;
  byday: Array<{ n: number; wd: number }>; bymonthday: number[]; bymonth: number[]; bysetpos: number[]; wkst: number;
}
const WD: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const UNSUPPORTED = new Set(["BYSECOND", "BYMINUTE", "BYHOUR", "BYWEEKNO", "BYYEARDAY"]);

export function parseRule(s: string): Rule | undefined {
  const r: Rule = { freq: "DAILY", interval: 1, byday: [], bymonthday: [], bymonth: [], bysetpos: [], wkst: 1 };
  let freq = "";
  const ints = (v: string, lo: number, hi: number) => v.split(",").map(Number).filter((n) => Number.isInteger(n) && n !== 0 && n >= lo && n <= hi);
  for (const part of s.split(";")) {
    const [k0, v = ""] = part.split("=");
    const k = (k0 ?? "").trim().toUpperCase();
    const val = v.trim().toUpperCase();
    if (UNSUPPORTED.has(k)) return;
    if (k === "FREQ") freq = val;
    else if (k === "INTERVAL") { const n = Number(val); if (Number.isInteger(n) && n > 0) r.interval = Math.min(n, 1000); }
    else if (k === "COUNT") { const n = Number(val); if (Number.isInteger(n) && n > 0) r.count = n; }
    else if (k === "UNTIL") r.until = parseDateVal(val);
    else if (k === "WKST") r.wkst = WD[val] ?? 1;
    else if (k === "BYMONTH") r.bymonth = ints(val, 1, 12);
    else if (k === "BYMONTHDAY") r.bymonthday = ints(val, -31, 31);
    else if (k === "BYSETPOS") r.bysetpos = ints(val, -366, 366);
    else if (k === "BYDAY") {
      for (const d of val.split(",")) {
        const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d.trim());
        if (m) r.byday.push({ n: m[1] ? Number(m[1]) : 0, wd: WD[m[2] ?? "MO"] ?? 1 });
      }
    }
  }
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") return;
  r.freq = freq;
  return r;
}

const wdOf = (wallDay: number) => new Date(wallDay).getUTCDay();
const mod = (a: number, b: number) => ((a % b) + b) % b;

/** Các ngày (wall nửa đêm) trong tháng thỏa BYMONTHDAY/BYDAY. */
function monthDays(r: Rule, y: number, m0: number, startDom: number): number[] {
  const len = daysInMonth(y, m0);
  const day = (d: number) => Date.UTC(y, m0, d);
  if (r.bymonthday.length) {
    let ds = r.bymonthday.map((n) => (n > 0 ? n : len + 1 + n)).filter((d) => d >= 1 && d <= len).map(day);
    if (r.byday.length) ds = ds.filter((d) => r.byday.some((b) => b.wd === wdOf(d)));
    return ds;
  }
  if (r.byday.length) {
    const out: number[] = [];
    for (const b of r.byday) {
      const all: number[] = [];
      for (let d = 1; d <= len; d++) if (wdOf(day(d)) === b.wd) all.push(day(d));
      if (!b.n) out.push(...all);
      else { const pick = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (pick !== undefined) out.push(pick); }
    }
    return out;
  }
  return startDom <= len ? [day(startDom)] : [];
}

function yearDaysByDay(r: Rule, y: number): number[] {
  const out: number[] = [];
  const first = Date.UTC(y, 0, 1), days = (Date.UTC(y + 1, 0, 1) - first) / DAY;
  for (const b of r.byday) {
    const all: number[] = [];
    for (let i = 0; i < days; i++) if (wdOf(first + i * DAY) === b.wd) all.push(first + i * DAY);
    if (!b.n) out.push(...all);
    else { const pick = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (pick !== undefined) out.push(pick); }
  }
  return out;
}

/**
 * Mở rộng quy tắc trên giờ tường. Luôn gồm `start` (lần đầu). Trả các lần có wall trong [fromWall, toWall].
 * `untilOk(wall)` kiểm UNTIL (cần múi giờ nên do người gọi cung cấp).
 */
export function expandRule(r: Rule, start: number, fromWall: number, toWall: number, untilOk: (wall: number) => boolean): number[] {
  const tod = mod(start, DAY);
  const startDay = start - tod;
  const sd = new Date(startDay);
  const [y0, m0, dom0] = [sd.getUTCFullYear(), sd.getUTCMonth(), sd.getUTCDate()];
  const out: number[] = [];
  let emitted = 0;
  const emit = (w: number) => { emitted++; if (w >= fromWall && w <= toWall) out.push(w); };
  emit(start);
  if (r.count === 1) return out;

  // Không COUNT → nhảy thẳng tới gần cửa sổ (an toàn cho DTSTART rất cũ).
  let p = 0;
  if (r.count === undefined && fromWall > start) {
    const gap = fromWall - startDay;
    const per = r.freq === "DAILY" ? r.interval * DAY : r.freq === "WEEKLY" ? r.interval * 7 * DAY : 0;
    if (per) p = Math.max(0, Math.floor(gap / per) - 1);
    else {
      const f = new Date(fromWall);
      const months = (f.getUTCFullYear() - y0) * 12 + (f.getUTCMonth() - m0);
      p = Math.max(0, Math.floor((r.freq === "MONTHLY" ? months : Math.floor(months / 12)) / r.interval) - 1);
    }
  }
  const ws0 = startDay - mod(wdOf(startDay) - r.wkst, 7) * DAY;

  for (let guard = 0; guard < MAX_PERIODS; guard++, p++) {
    let days: number[];
    let periodStart: number;
    if (r.freq === "DAILY") {
      periodStart = startDay + p * r.interval * DAY;
      const d = new Date(periodStart);
      const ok = (!r.bymonth.length || r.bymonth.includes(d.getUTCMonth() + 1))
        && (!r.bymonthday.length || monthDays({ ...r, byday: [] }, d.getUTCFullYear(), d.getUTCMonth(), 0).includes(periodStart))
        && (!r.byday.length || r.byday.some((b) => b.wd === d.getUTCDay()));
      days = ok ? [periodStart] : [];
    } else if (r.freq === "WEEKLY") {
      periodStart = ws0 + p * r.interval * 7 * DAY;
      const wds = r.byday.length ? [...new Set(r.byday.map((b) => b.wd))] : [wdOf(startDay)];
      days = wds.map((wd) => periodStart + mod(wd - r.wkst, 7) * DAY)
        .filter((d) => !r.bymonth.length || r.bymonth.includes(new Date(d).getUTCMonth() + 1));
    } else if (r.freq === "MONTHLY") {
      const mi = m0 + p * r.interval;
      const y = y0 + Math.floor(mi / 12), m = mod(mi, 12);
      periodStart = Date.UTC(y, m, 1);
      days = !r.bymonth.length || r.bymonth.includes(m + 1) ? monthDays(r, y, m, dom0) : [];
    } else {
      const y = y0 + p * r.interval;
      periodStart = Date.UTC(y, 0, 1);
      if (r.byday.length && !r.bymonth.length && !r.bymonthday.length) days = yearDaysByDay(r, y);
      else {
        const months = r.bymonth.length ? r.bymonth.map((x) => x - 1) : r.bymonthday.length ? [...Array(12).keys()] : [m0];
        days = months.flatMap((m) => monthDays(r, y, m, dom0));
      }
    }
    if (periodStart > toWall) break;
    let cands = [...new Set(days)].sort((a, b) => a - b);
    if (r.bysetpos.length) cands = r.bysetpos.map((i) => (i > 0 ? cands[i - 1] : cands[cands.length + i])).filter((x): x is number => x !== undefined).sort((a, b) => a - b);
    for (const d of cands) {
      const w = d + tod;
      if (w <= start) continue;
      if (w > toWall) return out;
      if (!untilOk(w)) return out;
      emit(w);
      if (r.count !== undefined && emitted >= r.count) return out;
    }
  }
  return out;
}

// ---------- Parser ----------

const emptyEvent = (): RawEvent => ({ uid: "", summary: "", location: "", description: "", url: "", conference: "", status: "", transparent: false, exdates: [], rdates: [] });

function parseOffset(v: string): number | undefined {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(v.trim());
  if (!m) return;
  const ms = ((Number(m[2]) * 60 + Number(m[3])) * 60 + Number(m[4] ?? 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

export function parseIcs(text: string): ParsedCalendar {
  const cal: ParsedCalendar = { events: [], zones: {} };
  const stack: string[] = [];
  let ev: RawEvent | undefined;
  let tz: VTimezone | undefined;
  let comp: (Partial<TzComp> & { rdates: number[] }) | undefined;

  for (const raw of unfoldLines(text)) {
    const cl = parseContentLine(raw);
    if (!cl) continue;
    const { name, params, value } = cl;
    if (name === "BEGIN") {
      const c = value.trim().toUpperCase();
      stack.push(c);
      if (c === "VEVENT") ev = emptyEvent();
      else if (c === "VTIMEZONE") tz = { tzid: "", comps: [] };
      else if ((c === "STANDARD" || c === "DAYLIGHT") && tz) comp = { rdates: [] };
      continue;
    }
    if (name === "END") {
      const c = value.trim().toUpperCase();
      const at = stack.lastIndexOf(c);
      if (at < 0) continue;
      // Thành phần mở mà không đóng (ví dụ VEVENT thiếu END) bị bỏ.
      const dropped = stack.splice(at);
      if (dropped.includes("VEVENT") && c !== "VEVENT") ev = undefined;
      if (c === "VEVENT" && ev) {
        if (ev.dtstart && cal.events.length < MAX_EVENTS) cal.events.push(ev);
        ev = undefined;
      } else if ((c === "STANDARD" || c === "DAYLIGHT") && tz && comp) {
        if (comp.wall !== undefined && comp.to !== undefined) tz.comps.push({ wall: comp.wall, from: comp.from ?? comp.to, to: comp.to, rule: comp.rule, rdates: comp.rdates });
        comp = undefined;
      } else if (c === "VTIMEZONE" && tz) {
        if (tz.tzid) cal.zones[tz.tzid] = tz;
        tz = undefined;
      }
      continue;
    }
    const top = stack[stack.length - 1];
    if (top === "VEVENT" && ev) assignEventProp(ev, name, params, value);
    else if (top === "VCALENDAR" && name === "X-WR-CALNAME") cal.name = unescapeText(value).trim().slice(0, 200) || undefined;
    else if (top === "VTIMEZONE" && tz && name === "TZID") tz.tzid = value.trim();
    else if ((top === "STANDARD" || top === "DAYLIGHT") && comp) {
      if (name === "DTSTART") { const d = parseDateVal(value); if (d) comp.wall = d.kind === "utc" ? d.ms : d.wall; }
      else if (name === "TZOFFSETFROM") comp.from = parseOffset(value);
      else if (name === "TZOFFSETTO") comp.to = parseOffset(value);
      else if (name === "RRULE") comp.rule = parseRule(value);
      else if (name === "RDATE") for (const v of value.split(",")) { const d = parseDateVal(v); if (d) comp.rdates.push(d.kind === "utc" ? d.ms : d.wall); }
    }
  }
  return cal;
}

function assignEventProp(ev: RawEvent, name: string, params: Record<string, string>, value: string) {
  switch (name) {
    case "UID": ev.uid = value.trim().slice(0, 500); break;
    case "SUMMARY": ev.summary = unescapeText(value).slice(0, 500); break;
    case "LOCATION": ev.location = unescapeText(value).slice(0, 2000); break;
    case "DESCRIPTION": ev.description = unescapeText(value).slice(0, 20_000); break;
    case "URL": ev.url = value.trim().slice(0, 2000); break;
    case "X-GOOGLE-CONFERENCE": case "X-MICROSOFT-SKYPETEAMSMEETINGURL": case "CONFERENCE":
      if (!ev.conference) ev.conference = value.trim().slice(0, 2000); break;
    case "STATUS": ev.status = value.trim().toUpperCase(); break;
    case "TRANSP": ev.transparent = value.trim().toUpperCase() === "TRANSPARENT"; break;
    case "DTSTART": ev.dtstart = parseDateVal(value, params); break;
    case "DTEND": ev.dtend = parseDateVal(value, params); break;
    case "DURATION": ev.durationMs = parseDuration(value); break;
    case "RRULE": ev.rrule = value.trim(); break;
    case "RECURRENCE-ID": ev.recurrenceId = parseDateVal(value, params); break;
    case "EXDATE": case "RDATE":
      for (const v of value.split(",")) {
        const d = parseDateVal(v.split("/")[0] ?? "", params);
        if (d && ev.exdates.length + ev.rdates.length < 5000) (name === "EXDATE" ? ev.exdates : ev.rdates).push(d);
      }
      break;
  }
}

// ---------- Mở rộng thành các lần xuất hiện ----------

export interface ExpandOptions { localZone?: string }

export function expand(cal: ParsedCalendar, from: number, to: number, opts: ExpandOptions = {}): Occurrence[] {
  const localZone = opts.localZone ?? systemZone();
  const zoneCache = new Map<string, Zone>();
  const zoneOf = (tzid?: string) => {
    const k = tzid ?? "";
    let z = zoneCache.get(k);
    if (!z) { z = resolveZone(tzid, cal.zones, localZone); zoneCache.set(k, z); }
    return z;
  };
  const toUtc = (d: DateVal) => (d.kind === "utc" ? d.ms : wallToUtc(d.wall, zoneOf(d.kind === "local" ? d.tzid : undefined)));

  const masters = new Map<string, RawEvent>();
  const overrides = new Map<string, Map<number, RawEvent>>();
  const orphans: RawEvent[] = [];
  for (const e of cal.events) {
    const uid = e.uid || `noid:${orphans.length}:${e.summary}`;
    if (e.recurrenceId) {
      let m = overrides.get(uid);
      if (!m) overrides.set(uid, (m = new Map()));
      m.set(toUtc(e.recurrenceId), e);
    } else if (!masters.has(uid)) masters.set(uid, e);
    else orphans.push(e);
  }

  const out: Occurrence[] = [];
  const make = (e: RawEvent, uid: string, start: number, end: number): Occurrence => ({
    uid, start, end, allDay: e.dtstart?.kind === "date", title: e.summary.trim(), location: e.location.trim(), url: e.url,
    conference: e.conference, description: e.description, busy: !e.transparent,
  });
  const inWindow = (s: number, e: number) => s < to && (e > from || (e === s && s >= from));
  const single = (e: RawEvent, uid: string) => {
    if (!e.dtstart || e.status === "CANCELLED") return;
    const s = toUtc(e.dtstart);
    const end = s + durationOf(e, toUtc);
    if (inWindow(s, end)) out.push(make(e, uid, s, end));
  };

  for (const [uid, m] of masters) {
    const ovs = overrides.get(uid) ?? new Map<number, RawEvent>();
    const used = new Set<number>();
    if (m.status !== "CANCELLED" && m.dtstart) {
      const ds = m.dtstart;
      const zone = ds.kind === "utc" ? { offset: () => 0 } : zoneOf(ds.kind === "local" ? ds.tzid : undefined);
      const startWall = ds.kind === "utc" ? ds.ms : ds.wall;
      const dur = durationOf(m, toUtc);
      const rule = m.rrule ? parseRule(m.rrule) : undefined;
      const fromWall = from - dur - 2 * DAY, toWall = to + 2 * DAY;
      let instants: number[];
      if (rule) {
        const until = rule.until;
        const untilOk = (w: number) => !until ? true
          : until.kind === "utc" ? wallToUtc(w, zone) <= until.ms
          : until.kind === "date" ? w - mod(w, DAY) <= until.wall
          : w <= until.wall;
        instants = expandRule(rule, startWall, fromWall, toWall, untilOk).map((w) => wallToUtc(w, zone));
      } else instants = startWall >= fromWall && startWall <= toWall ? [wallToUtc(startWall, zone)] : [];
      for (const r of m.rdates) instants.push(toUtc(r));
      const ex = new Set(m.exdates.map(toUtc));
      for (const s of [...new Set(instants)].sort((a, b) => a - b)) {
        if (ex.has(s)) continue;
        const ov = ovs.get(s);
        if (ov) { used.add(s); single(ov, uid); continue; }
        if (inWindow(s, s + dur)) out.push(make(m, uid, s, s + dur));
      }
    }
    // Buổi bị dời từ ngoài cửa sổ vào trong.
    for (const [rid, ov] of ovs) if (!used.has(rid)) single(ov, uid);
  }
  for (const [uid, ovs] of overrides) if (!masters.has(uid)) for (const ov of ovs.values()) single(ov, uid);
  for (const e of orphans) single(e, e.uid);

  // Bỏ trùng (cùng uid + giờ bắt đầu), sắp theo giờ.
  const seen = new Set<string>();
  return out.filter((o) => { const k = `${o.uid}|${o.start}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.start - b.start || a.end - b.end || a.title.localeCompare(b.title));
}

function durationOf(e: RawEvent, toUtc: (d: DateVal) => number): number {
  if (!e.dtstart) return 0;
  if (e.dtend) return Math.max(0, toUtc(e.dtend) - toUtc(e.dtstart));
  if (e.durationMs !== undefined) return Math.max(0, e.durationMs);
  return e.dtstart.kind === "date" ? DAY : 0;
}

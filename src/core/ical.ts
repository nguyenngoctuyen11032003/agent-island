/**
 * Parser iCalendar (RFC 5545) tự viết, không phụ thuộc thư viện ngoài. Thuần (chỉ dùng Intl cho múi giờ IANA).
 *
 * Hỗ trợ: BOM, dòng gập, escape TEXT, tham số có ngoặc kép; VEVENT (UID, SUMMARY, LOCATION, DESCRIPTION, URL, DTSTART, DTEND,
 * DURATION, RRULE, EXDATE, RDATE, RECURRENCE-ID (kể cả RANGE=THISANDFUTURE), STATUS, TRANSP, PRIORITY, ATTENDEE, VALARM,
 * X-MICROSOFT-CDO-BUSYSTATUS, X-GOOGLE-CONFERENCE, X-MICROSOFT-SKYPETEAMSMEETINGURL, CONFERENCE);
 * VTIMEZONE (STANDARD/DAYLIGHT + TZOFFSETFROM/TO + RRULE (có UNTIL/COUNT)/RDATE); TZID IANA, tên Windows, tiền tố /mozilla.org/.
 * RRULE: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY, INTERVAL, COUNT, UNTIL, BYDAY (kể cả thứ tự ±n), BYMONTHDAY, BYMONTH, BYSETPOS, WKST,
 * BYWEEKNO, BYYEARDAY.
 * Quy tắc dùng phần không hỗ trợ (FREQ=HOURLY/MINUTELY/SECONDLY, BYHOUR, BYMINUTE, BYSECOND) → chỉ giữ lần đầu (DTSTART).
 *
 * Quy ước thời gian: "wall" = giờ tường mã hóa như mili-giây UTC (Date.UTC(năm, tháng, ngày, giờ…)); mở rộng lặp trên giờ tường
 * rồi đổi sang UTC theo múi giờ → giữ đúng giờ tường qua ngày đổi giờ (DST).
 */

import { findMeetingLink } from "./meeting-link";

const DAY = 86_400_000;
const MIN = 60_000;
/** Số VEVENT tối đa giữ lại từ một tệp (tệp 5 MB thật chỉ cỡ vài chục nghìn). */
const MAX_EVENTS = 100_000;
const MAX_PERIODS = 50_000;
/**
 * Ngân sách "đơn vị công việc" cho MỘT lần expand() trên mọi chuỗi lặp (chống khuếch đại: N sự kiện × MAX_PERIODS —
 * 2.000 sự kiện WEEKLY;BYDAY=7 ngày;COUNT lớn từ năm 1 từng mất 152 s, MONTHLY;BYSETPOS 50 s). Mỗi chu kỳ tốn
 * `periodCost` đơn vị (xấp xỉ tỉ lệ thời gian CPU, ~1 µs/đơn vị đo trên máy dev) nên trường hợp xấu nhất ≈ vài giây.
 * Đếm bằng số học thuần, không dùng đồng hồ → kết quả tất định. Người dùng thật (vài trăm chuỗi COUNT, mỗi chuỗi ≤ vài trăm
 * chu kỳ trước cửa sổ) còn cách trần hàng chục lần.
 */
const MAX_TOTAL_WORK = 1_000_000;
/** Trần số lần xuất hiện của MỘT chuỗi lặp trong một lần mở rộng, và của cả lịch. */
const MAX_PER_EVENT = 10_000;
const MAX_OCCURRENCES = 100_000;
const MAX_ALARMS = 50;
const MAX_RAW_ALARMS = 200;
const MAX_ATTENDEES = 5_000;
const MAX_ALARM_MIN = 525_600; // 1 năm

/** Date.UTC chịu được năm 0–99 (Date.UTC thường đổi thành 1900–1999). 400 năm Gregorian = 146097 ngày chẵn. */
function utc(y: number, m0 = 0, d = 1, h = 0, mi = 0, s = 0): number {
  return y >= 0 && y < 100 ? Date.UTC(y + 400, m0, d, h, mi, s) - 146_097 * DAY : Date.UTC(y, m0, d, h, mi, s);
}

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
  /** X-MICROSOFT-CDO-BUSYSTATUS:FREE. */
  free: boolean;
  /** PRIORITY (0 = không đặt). */
  priority: number;
  /** Địa chỉ ATTENDEE đã chuẩn hóa (chữ thường), bỏ trùng. */
  attendees: Set<string>;
  /** PARTSTAT (chữ hoa) theo địa chỉ ATTENDEE; chỉ có khi nguồn ghi PARTSTAT. */
  partstat?: Map<string, string>;
  alarms: RawAlarm[];
  /** RECURRENCE-ID;RANGE=THISANDFUTURE. */
  thisAndFuture?: boolean;
  dtstart?: DateVal;
  dtend?: DateVal;
  durationMs?: number;
  rrule?: string;
  exdates: DateVal[];
  rdates: DateVal[];
  recurrenceId?: DateVal;
  /** Bộ nhớ đệm cho isPhysicalLocation (nội bộ). */
  physical?: boolean;
}

export type AlarmTrigger =
  | { kind: "rel"; ms: number; related: "START" | "END" }
  | { kind: "abs"; at: DateVal };
export interface RawAlarm { action: string; trigger?: AlarmTrigger }

interface TzComp { wall: number; from: number; to: number; rule?: Rule; rdates: number[] }
export interface VTimezone { tzid: string; comps: TzComp[] }

export interface ParsedCalendar {
  name?: string;
  events: RawEvent[];
  zones: Record<string, VTimezone>;
  /** Địa chỉ của chính chủ lịch (suy ra, chữ thường) để đọc PARTSTAT của mình; thiếu = không chắc (khi đó không đoán). */
  self?: string;
}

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
  /** TRANSP khác TRANSPARENT và BUSYSTATUS khác FREE. */
  busy: boolean;
  /** Số phút trước giờ bắt đầu của từng VALARM (nguyên ≥0, bỏ trùng, tăng dần, bỏ ACTION:NONE). */
  alarms: number[];
  /** Số ATTENDEE (bỏ trùng). */
  attendees: number;
  /** STATUS:TENTATIVE. */
  tentative: boolean;
  /** PARTSTAT của chính chủ lịch (khi suy ra được): accepted | declined | tentative | needsAction. Thiếu = không biết. */
  response?: "accepted" | "declined" | "tentative" | "needsAction";
  /** PRIORITY 1–4. */
  starred: boolean;
  /** LOCATION không rỗng, không phải URL, không phải link/nhãn họp trực tuyến. */
  physicalLocation: boolean;
}

export interface Zone { offset(utcMs: number): number }

// ---------- Dòng nội dung ----------

export function unfoldLines(text: string): string[] {
  const out: string[] = [];
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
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
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i.exec(value.trim());
  if (!m) return;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo - 1)) return;
  const wallDay = utc(y, mo - 1, d);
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

const daysInMonth = (y: number, m0: number) => new Date(utc(y, m0 + 1, 0)).getUTCDate();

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

const OFFSET_BLOCK = 6 * 3_600_000;
const zoneCache = new Map<Intl.DateTimeFormat, Zone>();

/** Zone IANA. Offset được nhớ theo khối 6 giờ khi đầu và cuối khối cùng offset (không có mốc đổi giờ lọt vào giữa). */
function ianaZone(f: Intl.DateTimeFormat): Zone {
  const hit = zoneCache.get(f);
  if (hit) return hit;
  const raw = (utcMs: number): number => {
    const t = Math.floor(utcMs / 1000) * 1000;
    const p: Record<string, string> = {};
    for (const x of f.formatToParts(t)) p[x.type] = x.value;
    const num = (k: string) => Number(p[k] ?? 0);
    let y = num("year");
    if (p.era === "BC" || p.era === "B") y = 1 - y;
    const wall = utc(y, num("month") - 1, num("day"), num("hour") % 24, num("minute"), num("second"));
    return wall - t;
  };
  const blocks = new Map<number, number | null>();
  const zone: Zone = {
    offset(utcMs) {
      if (!Number.isFinite(utcMs)) return 0;
      const b = Math.floor(utcMs / OFFSET_BLOCK);
      let c = blocks.get(b);
      if (c === undefined) {
        const a = raw(b * OFFSET_BLOCK), z = raw(b * OFFSET_BLOCK + OFFSET_BLOCK - 1);
        c = a === z ? a : null;
        if (blocks.size > 20_000) blocks.clear();
        blocks.set(b, c);
      }
      return c ?? raw(utcMs);
    },
  };
  if (zoneCache.size > 500) zoneCache.clear();
  zoneCache.set(f, zone);
  return zone;
}

const UTC_ZONE: Zone = { offset: () => 0 };

/** Múi giờ máy (IANA) — chỉ để làm giá trị mặc định. */
export const systemZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

function vtimezoneZone(vt: VTimezone): Zone {
  const comps = vt.comps;
  const cache = new Map<string, Array<{ at: number; to: number }>>();
  /** Các mốc đổi giờ trong [năm−span, năm+1). RRULE của thành phần phải tôn trọng UNTIL/COUNT (quy tắc cũ hết hạn). */
  const transitionsOf = (year: number, span: number) => {
    const key = `${year}:${span}`;
    let list = cache.get(key);
    if (list) return list;
    list = [];
    const from = utc(year - span, 0, 1), to = utc(year + 1, 0, 1);
    for (const c of comps) {
      const until = c.rule?.until;
      const untilOk = (w: number) => !until ? true
        : until.kind === "utc" ? w - c.from <= until.ms
        : until.kind === "date" ? w - mod(w, DAY) <= until.wall
        : w <= until.wall;
      const walls = c.rule ? expandRule(c.rule, c.wall, from, to, untilOk) : [c.wall];
      for (const w of [...walls, ...c.rdates]) list.push({ at: w - c.from, to: c.to });
    }
    list.sort((a, b) => a.at - b.at);
    if (cache.size > 200) cache.clear();
    cache.set(key, list);
    return list;
  };
  const first = [...comps].sort((a, b) => a.wall - b.wall)[0];
  return {
    offset(utcMs) {
      const year = new Date(utcMs).getUTCFullYear();
      // Gần trước: 2 năm quanh thời điểm; không có mốc nào thì nhìn xa hơn (quy tắc đã hết hạn từ lâu).
      for (const span of [1, 500]) {
        let best: { at: number; to: number } | undefined;
        for (const tr of transitionsOf(year, span)) if (tr.at <= utcMs) best = tr;
        if (best) return best.to;
      }
      // Không có mốc nào (quy tắc không RRULE): lấy thành phần bắt đầu gần nhất trước đó.
      let last: TzComp | undefined;
      for (const c of comps) if (c.wall - c.from <= utcMs && (!last || c.wall > last.wall)) last = c;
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
  byweekno: number[]; byyearday: number[];
}
const WD: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const UNSUPPORTED = new Set(["BYSECOND", "BYMINUTE", "BYHOUR"]);

export function parseRule(s: string): Rule | undefined {
  const r: Rule = { freq: "DAILY", interval: 1, byday: [], bymonthday: [], bymonth: [], bysetpos: [], wkst: 1, byweekno: [], byyearday: [] };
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
    else if (k === "BYWEEKNO") r.byweekno = ints(val, -53, 53);
    else if (k === "BYYEARDAY") r.byyearday = ints(val, -366, 366);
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
  const day = (d: number) => utc(y, m0, d);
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
  const first = utc(y, 0, 1), days = (utc(y + 1, 0, 1) - first) / DAY;
  for (const b of r.byday) {
    const all: number[] = [];
    for (let i = 0; i < days; i++) if (wdOf(first + i * DAY) === b.wd) all.push(first + i * DAY);
    if (!b.n) out.push(...all);
    else { const pick = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (pick !== undefined) out.push(pick); }
  }
  return out;
}

/** Các ngày (wall nửa đêm) của năm y theo BYYEARDAY (âm = đếm từ cuối năm). */
function yearDaysByYearday(r: Rule, y: number): number[] {
  const first = utc(y, 0, 1), len = (utc(y + 1, 0, 1) - first) / DAY;
  return r.byyearday.map((n) => (n > 0 ? n : len + 1 + n)).filter((n) => n >= 1 && n <= len).map((n) => first + (n - 1) * DAY);
}

/** Ngày đầu tuần 1 của năm y (tuần 1 = tuần đầu có ≥ 4 ngày của năm, tuần bắt đầu theo WKST) và số tuần của năm. */
function week1Start(y: number, wkst: number): number {
  const jan4 = utc(y, 0, 4);
  return jan4 - mod(wdOf(jan4) - wkst, 7) * DAY;
}

/** Các ngày của năm y thuộc tuần BYWEEKNO, thứ lấy từ BYDAY (mặc định thứ của DTSTART); chỉ giữ ngày nằm trong năm y. */
function yearDaysByWeekno(r: Rule, y: number, defaultWd: number): number[] {
  const w1 = week1Start(y, r.wkst);
  const weeks = Math.round((week1Start(y + 1, r.wkst) - w1) / (7 * DAY));
  const wds = r.byday.length ? [...new Set(r.byday.map((b) => b.wd))] : [defaultWd];
  const yStart = utc(y, 0, 1), yEnd = utc(y + 1, 0, 1);
  const out: number[] = [];
  for (const wn of r.byweekno) {
    const n = wn > 0 ? wn : weeks + 1 + wn;
    if (n < 1 || n > weeks) continue;
    const ws = w1 + (n - 1) * 7 * DAY;
    for (const wd of wds) { const d = ws + mod(wd - r.wkst, 7) * DAY; if (d >= yStart && d < yEnd) out.push(d); }
  }
  return out;
}

/**
 * Mở rộng quy tắc trên giờ tường. Luôn gồm `start` (lần đầu). Trả các lần có wall trong [fromWall, toWall].
 * `untilOk(wall)` kiểm UNTIL (cần múi giờ nên do người gọi cung cấp).
 */
export function expandRule(r: Rule, start: number, fromWall: number, toWall: number, untilOk: (wall: number) => boolean, limit = MAX_PER_EVENT, work?: { left: number }): number[] {
  const tod = mod(start, DAY);
  const startDay = start - tod;
  const sd = new Date(startDay);
  const [y0, m0, dom0] = [sd.getUTCFullYear(), sd.getUTCMonth(), sd.getUTCDate()];
  const out: number[] = [];
  let emitted = 0;
  const emit = (w: number) => { emitted++; if (w >= fromWall && w <= toWall && out.length < limit) out.push(w); };
  emit(start);
  if (r.count === 1) return out;

  // Không COUNT → nhảy thẳng tới gần cửa sổ (an toàn cho DTSTART rất cũ).
  // Có COUNT: vẫn nhảy được khi quy tắc "đơn giản" (DAILY/WEEKLY không BYxxx) vì mỗi chu kỳ cho đúng 1 lần
  // → số lần đã phát = chỉ số chu kỳ; tránh lặp tới MAX_PERIODS cho mỗi sự kiện (2.000 sự kiện DAILY;COUNT=999999
  // từ 1970 từng mất ~15 s — khuếch đại tuyến tính theo số sự kiện).
  const simple = (r.freq === "DAILY" || r.freq === "WEEKLY") && !r.byday.length && !r.bymonthday.length && !r.bymonth.length
    && !r.bysetpos.length && !r.byweekno.length && !r.byyearday.length;
  let p = 0;
  if ((r.count === undefined || simple) && fromWall > start) {
    const gap = fromWall - startDay;
    const per = r.freq === "DAILY" ? r.interval * DAY : r.freq === "WEEKLY" ? r.interval * 7 * DAY : 0;
    if (per) p = Math.max(0, Math.floor(gap / per) - 1);
    else {
      const f = new Date(fromWall);
      const months = (f.getUTCFullYear() - y0) * 12 + (f.getUTCMonth() - m0);
      p = Math.max(0, Math.floor((r.freq === "MONTHLY" ? months : Math.floor(months / 12)) / r.interval) - 1);
    }
  }
  if (r.count !== undefined && p >= 1) {
    // Các chu kỳ 1..p-1 đã bị bỏ qua (đều trước cửa sổ) → đã phát p lần (kể cả start).
    emitted = p;
    if (emitted >= r.count) return out;
  }
  const ws0 = startDay - mod(wdOf(startDay) - r.wkst, 7) * DAY;
  const periodCost = r.freq === "DAILY" ? 1 : r.freq === "WEEKLY" ? 1 + r.byday.length : r.freq === "MONTHLY" ? 2 + 7 * r.byday.length + (r.bymonthday.length ? 6 : 0) : 300;

  for (let guard = 0; guard < MAX_PERIODS; guard++, p++) {
    if (work && (work.left -= periodCost) < 0) return out; // hết ngân sách chung của lần expand() này
    let days: number[];
    let periodStart: number;
    if (r.freq === "DAILY") {
      periodStart = startDay + p * r.interval * DAY;
      const d = new Date(periodStart);
      const ok = (!r.bymonth.length || r.bymonth.includes(d.getUTCMonth() + 1))
        && (!r.byyearday.length || yearDaysByYearday(r, d.getUTCFullYear()).includes(periodStart))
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
      periodStart = utc(y, m, 1);
      days = !r.bymonth.length || r.bymonth.includes(m + 1) ? monthDays(r, y, m, dom0) : [];
    } else {
      const y = y0 + p * r.interval;
      periodStart = utc(y, 0, 1);
      if (r.byyearday.length) {
        days = yearDaysByYearday(r, y).filter((d) => {
          const dd = new Date(d);
          return (!r.bymonth.length || r.bymonth.includes(dd.getUTCMonth() + 1)) && (!r.byday.length || r.byday.some((b) => b.wd === dd.getUTCDay()))
            && (!r.bymonthday.length || monthDays({ ...r, byday: [] }, y, dd.getUTCMonth(), 0).includes(d));
        });
      } else if (r.byweekno.length) {
        days = yearDaysByWeekno(r, y, wdOf(startDay)).filter((d) => {
          const dd = new Date(d);
          return (!r.bymonth.length || r.bymonth.includes(dd.getUTCMonth() + 1))
            && (!r.bymonthday.length || monthDays({ ...r, byday: [] }, y, dd.getUTCMonth(), 0).includes(d));
        });
      } else if (r.byday.length && !r.bymonth.length && !r.bymonthday.length) days = yearDaysByDay(r, y);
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
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// ---------- Parser ----------

const emptyEvent = (): RawEvent => ({
  uid: "", summary: "", location: "", description: "", url: "", conference: "", status: "", transparent: false, free: false, priority: 0,
  attendees: new Set(), alarms: [], exdates: [], rdates: [],
});

function parseOffset(v: string): number | undefined {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(v.trim());
  if (!m) return;
  const ms = ((Number(m[2]) * 60 + Number(m[3])) * 60 + Number(m[4] ?? 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

function parseTrigger(value: string, params: Record<string, string>): AlarmTrigger | undefined {
  const v = value.trim();
  if (params.VALUE?.toUpperCase() === "DATE-TIME" || /^\d{8}T/i.test(v)) {
    const d = parseDateVal(v, params);
    return d && d.kind !== "date" ? { kind: "abs", at: d } : undefined;
  }
  const ms = parseDuration(v);
  if (ms === undefined) return;
  return { kind: "rel", ms, related: params.RELATED?.toUpperCase() === "END" ? "END" : "START" };
}

export function parseIcs(text: string): ParsedCalendar {
  const cal: ParsedCalendar = { events: [], zones: {} };
  const stack: string[] = [];
  let ev: RawEvent | undefined;
  let alarm: RawAlarm | undefined;
  let tz: VTimezone | undefined;
  let comp: (Partial<TzComp> & { rdates: number[] }) | undefined;

  for (const raw of unfoldLines(text)) {
    const cl = parseContentLine(raw);
    if (!cl) continue;
    const { name, params, value } = cl;
    if (name === "BEGIN") {
      const c = value.trim().toUpperCase();
      stack.push(c);
      if (c === "VEVENT") { ev = emptyEvent(); alarm = undefined; }
      else if (c === "VALARM") {
        alarm = { action: "" };
        if (ev && ev.alarms.length < MAX_RAW_ALARMS) ev.alarms.push(alarm);
      } else if (c === "VTIMEZONE") tz = { tzid: "", comps: [] };
      else if ((c === "STANDARD" || c === "DAYLIGHT") && tz) comp = { rdates: [] };
      continue;
    }
    if (name === "END") {
      const c = value.trim().toUpperCase();
      const at = stack.lastIndexOf(c);
      if (at < 0) continue;
      // Thành phần mở mà không đóng (ví dụ VEVENT thiếu END) bị bỏ.
      const dropped = stack.splice(at);
      if (dropped.includes("VALARM")) alarm = undefined;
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
    else if (top === "VALARM" && alarm) {
      if (name === "ACTION") alarm.action = value.trim().toUpperCase();
      else if (name === "TRIGGER") alarm.trigger = parseTrigger(value, params);
    }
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
  cal.self = inferSelf(cal);
  return cal;
}

const RESPONSE_OF: Record<string, NonNullable<Occurrence["response"]>> = {
  ACCEPTED: "accepted", DECLINED: "declined", TENTATIVE: "tentative", "NEEDS-ACTION": "needsAction",
};

/**
 * Suy ra địa chỉ của chính chủ lịch (iCal bí mật không nói "tôi là ai"). Thận trọng: sai nghĩa là giấu nhầm lời nhắc.
 *  1) X-WR-CALNAME là địa chỉ email có trong danh sách người dự (Google đặt tên lịch = email);
 *  2) địa chỉ có mặt ở ≥ 80% sự kiện có người dự (≥ 3 sự kiện) và là DUY NHẤT đạt ngưỡng.
 * Mơ hồ → undefined (không đọc PARTSTAT, mọi sự kiện vẫn nhắc như trước).
 */
function inferSelf(cal: ParsedCalendar): string | undefined {
  const withWho = new Map<string, Set<string>>(); // uid → địa chỉ
  for (const e of cal.events) {
    if (!e.attendees.size) continue;
    const k = e.uid || `${e.summary}|${e.dtstart ? JSON.stringify(e.dtstart) : ""}`;
    let set = withWho.get(k);
    if (!set) withWho.set(k, (set = new Set()));
    for (const a of e.attendees) set.add(a);
  }
  if (!withWho.size) return undefined;
  const name = (cal.name ?? "").trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(name)) for (const set of withWho.values()) if (set.has(name)) return name;
  if (withWho.size < 3) return undefined;
  const counts = new Map<string, number>();
  for (const set of withWho.values()) for (const a of set) counts.set(a, (counts.get(a) ?? 0) + 1);
  const need = Math.ceil(withWho.size * 0.8);
  const top = [...counts].filter(([, n]) => n >= need);
  return top.length === 1 ? top[0]![0] : undefined;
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
    case "X-MICROSOFT-CDO-BUSYSTATUS": ev.free = value.trim().toUpperCase() === "FREE"; break;
    case "PRIORITY": { const n = Number(value.trim()); ev.priority = Number.isInteger(n) && n >= 0 && n <= 9 ? n : 0; break; }
    case "ATTENDEE": {
      const who = value.trim().toLowerCase().replace(/^mailto:/, "");
      if (who && ev.attendees.size < MAX_ATTENDEES) {
        ev.attendees.add(who);
        const ps = params.PARTSTAT?.trim().toUpperCase();
        if (ps) (ev.partstat ??= new Map()).set(who, ps);
      }
      break;
    }
    case "DTSTART": ev.dtstart = parseDateVal(value, params); break;
    case "DTEND": ev.dtend = parseDateVal(value, params); break;
    case "DURATION": ev.durationMs = parseDuration(value); break;
    case "RRULE": ev.rrule = value.trim(); break;
    case "RECURRENCE-ID":
      ev.recurrenceId = parseDateVal(value, params);
      ev.thisAndFuture = params.RANGE?.toUpperCase() === "THISANDFUTURE";
      break;
    case "EXDATE": case "RDATE":
      for (const v of value.split(",")) {
        const d = parseDateVal(v.split("/")[0] ?? "", params);
        if (d && ev.exdates.length + ev.rdates.length < 5000) (name === "EXDATE" ? ev.exdates : ev.rdates).push(d);
      }
      break;
  }
}

// ---------- Địa điểm vật lý ----------

/** Nhãn "họp trực tuyến" Outlook/Google hay điền vào LOCATION khi chưa có địa điểm thật. */
const VIRTUAL_LOCATION = /^(?:(?:microsoft\s+)?teams(?:\s+(?:meeting|call))?|(?:zoom|webex|skype(?:\s+for\s+business)?|google\s+meet|meet|hangouts?|jitsi|bluejeans|gotomeeting)(?:\s+(?:meeting|call|video\s*call))?|(?:online|virtual|remote|phone|video|web|conference)(?:\s+(?:meeting|call|conference))?|dial[- ]?in|conference\s*call|họp\s+(?:trực\s+tuyến|online)|trực\s+tuyến)\.?$/i;

export function isPhysicalLocation(location: string): boolean {
  const s = location.trim();
  if (!s) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(s) || /^(?:tel|sip|sips|callto|mailto):/i.test(s)) return false;
  if (VIRTUAL_LOCATION.test(s)) return false;
  return !findMeetingLink([s]);
}

// ---------- Mở rộng thành các lần xuất hiện ----------

export interface ExpandOptions {
  localZone?: string;
  /** Trần số lần xuất hiện trả về (mặc định 100 000): chống chuỗi lặp vô hạn trên cửa sổ khổng lồ. */
  maxOccurrences?: number;
}

const hash32 = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

/** Số phút trước giờ bắt đầu của từng VALARM (nguyên ≥0, bỏ trùng, tăng dần). TRIGGER tuyệt đối chỉ tính khi `absOk`. */
function alarmMinutes(e: RawEvent, start: number, end: number, absOk: boolean, toUtc: (d: DateVal) => number): number[] {
  if (!e.alarms.length) return [];
  const set = new Set<number>();
  for (const a of e.alarms) {
    const t = a.trigger;
    if (!t || a.action === "NONE") continue;
    let min: number;
    if (t.kind === "rel") min = (start - ((t.related === "END" ? end : start) + t.ms)) / MIN;
    else if (absOk) min = (start - toUtc(t.at)) / MIN;
    else continue;
    const r = Math.round(min);
    if (!Number.isFinite(r) || r < 0 || r > MAX_ALARM_MIN) continue;
    set.add(r + 0); // +0: tránh -0
  }
  return [...set].sort((x, y) => x - y).slice(0, MAX_ALARMS);
}

/** Thời lượng theo NGÀY TƯỜNG của sự kiện cả ngày (đúng cả ngày đổi giờ dài 23/25 giờ); undefined nếu không phải cả ngày. */
function wallDurOf(e: RawEvent): number | undefined {
  const ds = e.dtstart;
  if (!ds || ds.kind !== "date") return;
  if (e.dtend) return e.dtend.kind === "date" ? Math.max(0, e.dtend.wall - ds.wall) : undefined;
  if (e.durationMs !== undefined) return Math.max(0, e.durationMs);
  return DAY;
}

interface Future { rid: number; ridWall?: number; ev: RawEvent }

export function expand(cal: ParsedCalendar, from: number, to: number, opts: ExpandOptions = {}): Occurrence[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
  const cap = Math.max(1, opts.maxOccurrences ?? MAX_OCCURRENCES);
  const localZone = opts.localZone ?? systemZone();
  const zoneCache = new Map<string, Zone>();
  const zoneOf = (tzid?: string) => {
    const k = tzid ?? "";
    let z = zoneCache.get(k);
    if (!z) { z = resolveZone(tzid, cal.zones, localZone); zoneCache.set(k, z); }
    return z;
  };
  const toUtc = (d: DateVal) => (d.kind === "utc" ? d.ms : wallToUtc(d.wall, zoneOf(d.kind === "local" ? d.tzid : undefined)));
  const uidOf = (e: RawEvent) => e.uid || `noid:${hash32(`${e.summary}|${e.location}|${e.rrule ?? ""}`)}:${e.dtstart ? toUtc(e.dtstart) : 0}`;

  const masters = new Map<string, RawEvent>();
  const overrides = new Map<string, Map<number, RawEvent>>();
  const futures = new Map<string, Future[]>();
  const orphans: RawEvent[] = [];
  for (const e of cal.events) {
    const uid = uidOf(e);
    if (e.recurrenceId) {
      let m = overrides.get(uid);
      if (!m) overrides.set(uid, (m = new Map()));
      const rid = toUtc(e.recurrenceId);
      m.set(rid, e);
      if (e.thisAndFuture) {
        let f = futures.get(uid);
        if (!f) futures.set(uid, (f = []));
        f.push({ rid, ridWall: e.recurrenceId.kind === "utc" ? undefined : e.recurrenceId.wall, ev: e });
      }
    } else if (!masters.has(uid)) masters.set(uid, e);
    else orphans.push(e);
  }

  const out: Occurrence[] = [];
  const work = { left: MAX_TOTAL_WORK };
  const make = (e: RawEvent, uid: string, start: number, end: number, absOk: boolean): Occurrence => {
    e.physical ??= isPhysicalLocation(e.location);
    const ps = cal.self ? e.partstat?.get(cal.self) : undefined;
    const response = ps ? RESPONSE_OF[ps] : undefined;
    return {
      uid, start, end, allDay: e.dtstart?.kind === "date", title: e.summary.trim(), location: e.location.trim(), url: e.url,
      conference: e.conference, description: e.description, busy: !e.transparent && !e.free,
      alarms: alarmMinutes(e, start, end, absOk, toUtc), attendees: e.attendees.size, tentative: e.status === "TENTATIVE",
      starred: e.priority >= 1 && e.priority <= 4, physicalLocation: e.physical,
      ...(response ? { response } : {}),
    };
  };
  const inWindow = (s: number, e: number) => s < to && (e > from || (e === s && s >= from));
  const endOfSingle = (e: RawEvent, s: number) => {
    const wd = wallDurOf(e);
    if (wd !== undefined && e.dtstart?.kind === "date") return Math.max(s, wallToUtc(e.dtstart.wall + wd, zoneOf(undefined)));
    return s + durationOf(e, toUtc);
  };
  const single = (e: RawEvent, uid: string) => {
    if (!e.dtstart || e.status === "CANCELLED") return;
    const s = toUtc(e.dtstart);
    const end = endOfSingle(e, s);
    if (inWindow(s, end)) out.push(make(e, uid, s, end, true));
  };

  const expandMaster = (uid: string, m: RawEvent) => {
    const ovs = overrides.get(uid) ?? new Map<number, RawEvent>();
    const fut = (futures.get(uid) ?? []).sort((a, b) => a.rid - b.rid);
    const used = new Set<number>();
    if (m.status !== "CANCELLED" && m.dtstart) {
      const ds = m.dtstart;
      const zone: Zone = ds.kind === "utc" ? UTC_ZONE : zoneOf(ds.kind === "local" ? ds.tzid : undefined);
      const startWall = ds.kind === "utc" ? ds.ms : ds.wall;
      const dur = durationOf(m, toUtc);
      const wd = wallDurOf(m);
      const masterStart = toUtc(ds);
      const rule = m.rrule ? parseRule(m.rrule) : undefined;
      // Đệm cửa sổ theo độ dời lớn nhất của các bản sửa "từ đây về sau".
      let pad = 2 * DAY;
      for (const f of fut) if (f.ev.dtstart) pad = Math.max(pad, 2 * DAY + Math.min(366 * DAY, Math.abs(toUtc(f.ev.dtstart) - f.rid) + durationOf(f.ev, toUtc)));
      const fromWall = from - dur - pad, toWall = to + pad;
      let inst: Array<{ utc: number; wall: number }>;
      if (rule) {
        const until = rule.until;
        const untilOk = (w: number) => !until ? true
          : until.kind === "utc" ? wallToUtc(w, zone) <= until.ms
          : until.kind === "date" ? w - mod(w, DAY) <= until.wall
          : w <= until.wall;
        inst = expandRule(rule, startWall, fromWall, toWall, untilOk, undefined, work).map((w) => ({ wall: w, utc: wallToUtc(w, zone) }));
      } else inst = startWall >= fromWall && startWall <= toWall ? [{ wall: startWall, utc: wallToUtc(startWall, zone) }] : [];
      for (const r of m.rdates) {
        const u = toUtc(r);
        inst.push({ utc: u, wall: r.kind === "date" ? r.wall : u + zone.offset(u) });
      }
      // EXDATE kiểu DATE loại cả ngày (theo giờ tường của sự kiện); kiểu DATE-TIME loại đúng thời điểm.
      const exUtc = new Set<number>(), exDays = new Set<number>();
      for (const x of m.exdates) { if (x.kind === "date") exDays.add(x.wall); else exUtc.add(toUtc(x)); }
      const repeats = !!rule || m.rdates.length > 0;
      inst.sort((a, b) => a.utc - b.utc);
      let prev = NaN;
      for (const it of inst) {
        if (out.length >= cap) break;
        const s = it.utc;
        if (s === prev) continue;
        prev = s;
        if (exUtc.has(s) || (exDays.size && exDays.has(it.wall - mod(it.wall, DAY)))) continue;
        const ov = ovs.get(s);
        if (ov) { used.add(s); single(ov, uid); continue; }
        let f: Future | undefined;
        for (const x of fut) if (x.rid <= s) f = x; else break;
        if (f) {
          const o = f.ev, od = o.dtstart;
          if (!od || o.status === "CANCELLED") continue;
          const odur = durationOf(o, toUtc), owd = wallDurOf(o);
          const sameWall = f.ridWall !== undefined && ((od.kind === "date" && ds.kind === "date") || (od.kind === "local" && ds.kind === "local" && (od.tzid ?? "") === (ds.tzid ?? "")));
          let ns: number, ne: number;
          if (sameWall && (od.kind === "date" || od.kind === "local")) {
            const nw = it.wall + (od.wall - f.ridWall!);
            ns = wallToUtc(nw, zone);
            ne = owd !== undefined && od.kind === "date" ? Math.max(ns, wallToUtc(nw + owd, zone)) : ns + odur;
          } else { ns = s + (toUtc(od) - f.rid); ne = ns + odur; }
          if (inWindow(ns, ne)) out.push(make(o, uid, ns, ne, false));
          continue;
        }
        const end = wd !== undefined ? Math.max(s, wallToUtc(it.wall + wd, zone)) : s + dur;
        if (inWindow(s, end)) out.push(make(m, uid, s, end, !repeats || s === masterStart));
      }
    }
    // Buổi bị dời từ ngoài cửa sổ vào trong.
    for (const [rid, ov] of ovs) if (!used.has(rid)) single(ov, uid);
  };

  for (const [uid, m] of masters) {
    if (out.length >= cap) break;
    try { expandMaster(uid, m); } catch { /* sự kiện hỏng: bỏ riêng nó */ }
  }
  for (const [uid, ovs] of overrides) {
    if (masters.has(uid)) continue;
    for (const ov of ovs.values()) try { single(ov, uid); } catch { /* bỏ */ }
  }
  for (const e of orphans) try { single(e, uidOf(e)); } catch { /* bỏ */ }

  // Bỏ trùng (cùng uid + giờ bắt đầu), sắp theo giờ.
  const seen = new Set<string>();
  return out.filter((o) => { const k = `${o.uid}|${o.start}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.start - b.start || a.end - b.end || a.title.localeCompare(b.title))
    .slice(0, cap);
}

function durationOf(e: RawEvent, toUtc: (d: DateVal) => number): number {
  if (!e.dtstart) return 0;
  if (e.dtend) return Math.max(0, toUtc(e.dtend) - toUtc(e.dtstart));
  if (e.durationMs !== undefined) return Math.max(0, e.durationMs);
  return e.dtstart.kind === "date" ? DAY : 0;
}

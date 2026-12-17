/**
 * Xung đột lịch, giờ làm việc, đổi múi giờ (Prompt mục 7.5). Thuần: không Electron, không đọc đồng hồ.
 * Múi giờ xử lý bằng Intl (có sẵn trong Node/Electron), không thêm gói.
 */
import type { CalItem } from "./calendar-model";
import type { Conflict, TimezoneChange, WorkHours } from "./calendar-types";

const MIN = 60_000;

// ---------------------------------------------------------------- Xung đột

type Timed = Pick<CalItem, "key" | "start" | "end" | "allDay" | "busy" | "response">;
const counts = (x: Timed): boolean => !x.allDay && x.busy && x.response !== "declined" && x.end > x.start;

/** Đống nhỏ nhất theo `end` (để rút nhanh các sự kiện đã kết thúc khỏi tập đang diễn ra). */
class EndHeap {
  private a: Timed[] = [];
  get top(): Timed | undefined { return this.a[0]; }
  private endAt(i: number): number { return this.a[i]?.end ?? Infinity; }
  private swap(i: number, j: number): void { const x = this.a[i]!, y = this.a[j]!; this.a[i] = y; this.a[j] = x; }
  push(x: Timed): void {
    this.a.push(x);
    let i = this.a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (this.endAt(p) <= this.endAt(i)) break; this.swap(p, i); i = p; }
  }
  pop(): Timed | undefined {
    const top = this.a[0], last = this.a.pop();
    if (this.a.length && last) {
      this.a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (this.endAt(l) < this.endAt(m)) m = l;
        if (this.endAt(r) < this.endAt(m)) m = r;
        if (m === i) break;
        this.swap(m, i); i = m;
      }
    }
    return top;
  }
}

/**
 * Mọi cặp sự kiện có giờ, bận, không từ chối, GIAO NHAU thật sự (chạm đầu mút không tính; cả ngày không tính).
 * Quét theo giờ bắt đầu với đống theo giờ kết thúc: O(n log n + số cặp). Kết quả sắp theo overlapStart, a, b; `a` là
 * sự kiện bắt đầu trước (hòa thì theo khóa).
 */
export function findConflicts(items: readonly CalItem[]): Conflict[] {
  const xs = items.filter(counts).sort((p, q) => p.start - q.start || (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
  const heap = new EndHeap();
  const live = new Set<Timed>();
  const out: Conflict[] = [];
  for (const e of xs) {
    while (heap.top && heap.top.end <= e.start) live.delete(heap.pop()!);
    for (const x of live) out.push({ a: x.key, b: e.key, overlapStart: e.start, overlapEnd: Math.min(e.end, x.end) });
    heap.push(e); live.add(e);
  }
  return out.sort((p, q) => p.overlapStart - q.overlapStart || (p.a < q.a ? -1 : p.a > q.a ? 1 : 0) || (p.b < q.b ? -1 : p.b > q.b ? 1 : 0));
}

/** Xung đột đang diễn ra hoặc sẽ bắt đầu trong `withinMin` phút tới (cảnh báo trước họp 10 phút). */
export function conflictsWithin(items: readonly CalItem[], now: number, withinMin: number): Conflict[] {
  const horizon = now + Math.max(0, withinMin) * MIN;
  return findConflicts(items.filter((x) => x.end > now)).filter((c) => c.overlapEnd > now && c.overlapStart <= horizon);
}

// ---------------------------------------------------------------- Múi giờ

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string | undefined): Intl.DateTimeFormat {
  const k = zone ?? "";
  let f = fmtCache.get(k);
  if (!f) {
    const o: Intl.DateTimeFormatOptions = { hourCycle: "h23", weekday: "short", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" };
    try { f = new Intl.DateTimeFormat("en-US", zone ? { ...o, timeZone: zone } : o); }
    catch { f = new Intl.DateTimeFormat("en-US", o); } // múi giờ lạ: dùng múi giờ máy
    fmtCache.set(k, f);
  }
  return f;
}
const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
interface Local { y: number; m: number; d: number; dow: number; minOfDay: number; utcLike: number }
function localParts(t: number, zone?: string): Local {
  const p: Record<string, string> = {};
  for (const x of formatter(zone).formatToParts(t)) p[x.type] = x.value;
  const y = Number(p.year), m = Number(p.month), d = Number(p.day), h = Number(p.hour) % 24, mi = Number(p.minute), s = Number(p.second);
  return { y, m, d, dow: DOW[p.weekday ?? ""] ?? 0, minOfDay: h * 60 + mi, utcLike: Date.UTC(y, m - 1, d, h, mi, s) };
}
const zoneOffset = (t: number, zone?: string): number => localParts(t, zone).utcLike - Math.floor(t / 1000) * 1000;
/** Giờ tường (y-m-d + phút trong ngày) ở `zone` → epoch ms. Giờ rơi vào khoảng nhảy DST được dời theo chuẩn (tiến). */
function localToEpoch(y: number, m: number, d: number, minOfDay: number, zone?: string): number {
  const guess = Date.UTC(y, m - 1, d, 0, minOfDay);
  let t = guess - zoneOffset(guess, zone);
  t = guess - zoneOffset(t, zone);
  return t;
}

/** Trong giờ làm việc theo múi giờ `zone` (mặc định: múi giờ máy)? Bắt đầu bao gồm, kết thúc loại trừ. Hỗ trợ ca đêm (end <= start). */
export function isWorkingTime(t: number, wh: WorkHours, zone?: string): boolean {
  const l = localParts(t, zone);
  const on = (dow: number) => wh.days.includes(dow);
  if (wh.endMin === wh.startMin) return on(l.dow);
  if (wh.startMin < wh.endMin) return on(l.dow) && l.minOfDay >= wh.startMin && l.minOfDay < wh.endMin;
  return (on(l.dow) && l.minOfDay >= wh.startMin) || (on((l.dow + 6) % 7) && l.minOfDay < wh.endMin);
}

/** Lần bắt đầu ca làm việc kế tiếp, SAU `t` hẳn (đúng 09:00 coi là đã bắt đầu). undefined nếu không có ngày làm việc nào trong 14 ngày. */
export function nextWorkStart(t: number, wh: WorkHours, zone?: string): number | undefined {
  const l = localParts(t, zone);
  for (let k = 0; k <= 14; k++) {
    const day = new Date(Date.UTC(l.y, l.m - 1, l.d + k));
    if (!wh.days.includes(day.getUTCDay())) continue;
    const cand = localToEpoch(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), wh.startMin, zone);
    if (cand > t) return cand;
  }
  return undefined;
}

/** Bí danh IANA cũ → tên chuẩn (Windows/Chromium/ICU có thể trả tên cũ, nên so sánh theo tên chuẩn). Khóa chữ thường. */
const ALIASES: Record<string, string> = {
  "asia/saigon": "Asia/Ho_Chi_Minh", "asia/calcutta": "Asia/Kolkata", "asia/katmandu": "Asia/Kathmandu", "asia/rangoon": "Asia/Yangon",
  "asia/dacca": "Asia/Dhaka", "asia/thimbu": "Asia/Thimphu", "asia/ujung_pandang": "Asia/Makassar", "asia/macao": "Asia/Macau",
  "asia/ulan_bator": "Asia/Ulaanbaatar", "asia/kashgar": "Asia/Urumqi", "asia/chongqing": "Asia/Shanghai", "asia/chungking": "Asia/Shanghai",
  "asia/harbin": "Asia/Shanghai", "prc": "Asia/Shanghai", "asia/istanbul": "Europe/Istanbul", "turkey": "Europe/Istanbul",
  "europe/kiev": "Europe/Kyiv", "pacific/truk": "Pacific/Chuuk", "pacific/yap": "Pacific/Chuuk", "pacific/ponape": "Pacific/Pohnpei",
  "atlantic/faeroe": "Atlantic/Faroe", "america/buenos_aires": "America/Argentina/Buenos_Aires", "america/indianapolis": "America/Indiana/Indianapolis",
  "america/godthab": "America/Nuuk", "america/louisville": "America/Kentucky/Louisville", "america/fort_wayne": "America/Indiana/Indianapolis",
  "us/pacific": "America/Los_Angeles", "us/mountain": "America/Denver", "us/central": "America/Chicago", "us/eastern": "America/New_York",
  "us/alaska": "America/Anchorage", "us/hawaii": "Pacific/Honolulu", "us/arizona": "America/Phoenix",
  "canada/eastern": "America/Toronto", "canada/pacific": "America/Vancouver", "japan": "Asia/Tokyo", "singapore": "Asia/Singapore",
  "hongkong": "Asia/Hong_Kong", "israel": "Asia/Jerusalem", "iran": "Asia/Tehran", "egypt": "Africa/Cairo", "eire": "Europe/Dublin",
  "gb": "Europe/London", "poland": "Europe/Warsaw", "portugal": "Europe/Lisbon", "nz": "Pacific/Auckland", "roc": "Asia/Taipei", "rok": "Asia/Seoul",
  "australia/act": "Australia/Sydney", "australia/nsw": "Australia/Sydney", "australia/victoria": "Australia/Melbourne", "australia/queensland": "Australia/Brisbane",
  "australia/west": "Australia/Perth", "australia/south": "Australia/Adelaide", "australia/north": "Australia/Darwin", "australia/tasmania": "Australia/Hobart",
  "etc/utc": "UTC", "utc": "UTC", "etc/uct": "UTC", "uct": "UTC", "zulu": "UTC", "etc/zulu": "UTC", "etc/gmt": "UTC", "gmt": "UTC",
  "etc/greenwich": "UTC", "greenwich": "UTC", "etc/universal": "UTC", "universal": "UTC", "gmt0": "UTC", "etc/gmt0": "UTC",
};

/** Tên múi giờ chuẩn hóa (undefined nếu rỗng hoặc Intl không biết). Bí danh tương đương cho cùng kết quả ("Asia/Saigon" = "Asia/Ho_Chi_Minh"). */
export function normalizeZone(zone: string | undefined | null): string | undefined {
  if (typeof zone !== "string") return undefined;
  const z = zone.trim();
  if (!z || z.length > 100) return undefined;
  let resolved: string;
  try { resolved = new Intl.DateTimeFormat("en-US", { timeZone: z }).resolvedOptions().timeZone; } catch { return undefined; }
  return ALIASES[z.toLowerCase()] ?? ALIASES[resolved.toLowerCase()] ?? resolved;
}

/** Múi giờ máy đổi? null nếu cùng múi giờ (kể cả tên tương đương) hoặc thiếu/không hợp lệ (không báo bừa). Tên trả về đã chuẩn hóa. */
export function detectTzChange(prevZone: string, nowZone: string, at: number): TimezoneChange | null {
  const a = normalizeZone(prevZone), b = normalizeZone(nowZone);
  if (!a || !b || a === b) return null;
  return { from: a, to: b, at };
}

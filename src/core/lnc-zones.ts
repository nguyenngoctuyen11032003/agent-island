/**
 * Launcher (M8, 12.1): giờ các múi giờ. Thuần: dùng Intl.DateTimeFormat (có sẵn trong Node/Chromium), đồng hồ truyền vào.
 *   "time tokyo", "giờ london", "mấy giờ ở new york"      → giờ hiện tại ở thành phố đó
 *   "9am hanoi in tokyo", "15h hà nội sang london"        → đổi một giờ cụ thể giữa hai thành phố
 *   "time"                                                  → bộ múi giờ mặc định (hoặc theo cài đặt zones)
 */
import { fold } from "./launcher";

export interface ZoneInfo { key: string; iana: string; label: string }

/** [tên không dấu (nhiều cách gọi), IANA, nhãn hiển thị]. */
const CITY_DATA: Array<[string[], string, string]> = [
  [["hanoi", "ha noi", "vietnam", "viet nam", "hcm", "hcmc", "saigon", "sai gon", "ho chi minh", "da nang", "hue"], "Asia/Ho_Chi_Minh", "Việt Nam"],
  [["tokyo", "to ky o", "osaka", "japan", "nhat ban", "kyoto"], "Asia/Tokyo", "Tokyo"],
  [["seoul", "korea", "han quoc"], "Asia/Seoul", "Seoul"],
  [["beijing", "bac kinh", "shanghai", "thuong hai", "china", "trung quoc", "shenzhen", "guangzhou"], "Asia/Shanghai", "Bắc Kinh / Thượng Hải"],
  [["hong kong", "hongkong", "hk"], "Asia/Hong_Kong", "Hong Kong"],
  [["taipei", "dai bac", "taiwan"], "Asia/Taipei", "Taipei"],
  [["singapore", "sing", "xin ga po"], "Asia/Singapore", "Singapore"],
  [["kuala lumpur", "malaysia"], "Asia/Kuala_Lumpur", "Kuala Lumpur"],
  [["bangkok", "bang kok", "thailand", "thai lan"], "Asia/Bangkok", "Bangkok"],
  [["jakarta", "indonesia"], "Asia/Jakarta", "Jakarta"],
  [["manila", "philippines"], "Asia/Manila", "Manila"],
  [["delhi", "new delhi", "mumbai", "india", "an do", "kolkata"], "Asia/Kolkata", "Ấn Độ"],
  [["dubai", "abu dhabi", "uae"], "Asia/Dubai", "Dubai"],
  [["moscow", "mat xcova", "russia", "nga"], "Europe/Moscow", "Moscow"],
  [["istanbul", "turkey", "tho nhi ky"], "Europe/Istanbul", "Istanbul"],
  [["cairo"], "Africa/Cairo", "Cairo"],
  [["johannesburg", "south africa"], "Africa/Johannesburg", "Johannesburg"],
  [["lagos", "nigeria"], "Africa/Lagos", "Lagos"],
  [["london", "luan don", "uk", "anh"], "Europe/London", "London"],
  [["paris", "phap"], "Europe/Paris", "Paris"],
  [["berlin", "duc", "germany", "frankfurt", "munich"], "Europe/Berlin", "Berlin"],
  [["madrid", "tay ban nha", "spain"], "Europe/Madrid", "Madrid"],
  [["rome", "roma", "italy"], "Europe/Rome", "Rome"],
  [["amsterdam", "netherlands", "ha lan"], "Europe/Amsterdam", "Amsterdam"],
  [["zurich", "thuy si", "switzerland"], "Europe/Zurich", "Zurich"],
  [["stockholm", "sweden", "thuy dien"], "Europe/Stockholm", "Stockholm"],
  [["warsaw", "poland", "ba lan"], "Europe/Warsaw", "Warsaw"],
  [["kyiv", "kiev", "ukraine"], "Europe/Kyiv", "Kyiv"],
  [["lisbon", "portugal"], "Europe/Lisbon", "Lisbon"],
  [["dublin", "ireland"], "Europe/Dublin", "Dublin"],
  [["new york", "newyork", "ny", "nyc", "new york city", "boston", "miami", "washington", "est", "eastern"], "America/New_York", "New York"],
  [["chicago", "cst", "central"], "America/Chicago", "Chicago"],
  [["denver", "mst", "mountain"], "America/Denver", "Denver"],
  [["phoenix"], "America/Phoenix", "Phoenix"],
  [["los angeles", "la", "san francisco", "sf", "seattle", "san jose", "silicon valley", "pst", "pacific", "california"], "America/Los_Angeles", "Los Angeles"],
  [["toronto", "canada"], "America/Toronto", "Toronto"],
  [["vancouver"], "America/Vancouver", "Vancouver"],
  [["mexico city", "mexico"], "America/Mexico_City", "Mexico City"],
  [["sao paulo", "brazil", "brasil"], "America/Sao_Paulo", "São Paulo"],
  [["buenos aires", "argentina"], "America/Argentina/Buenos_Aires", "Buenos Aires"],
  [["bogota", "colombia"], "America/Bogota", "Bogotá"],
  [["sydney", "melbourne", "canberra", "australia", "uc"], "Australia/Sydney", "Sydney"],
  [["brisbane"], "Australia/Brisbane", "Brisbane"],
  [["perth"], "Australia/Perth", "Perth"],
  [["auckland", "new zealand", "wellington", "tan tay lan"], "Pacific/Auckland", "Auckland"],
  [["honolulu", "hawaii"], "Pacific/Honolulu", "Honolulu"],
  [["utc", "gmt", "zulu"], "UTC", "UTC"],
];

const BY_KEY = new Map<string, ZoneInfo>();
for (const [names, iana, label] of CITY_DATA) for (const n of names) BY_KEY.set(n, { key: names[0]!, iana, label });

/** Bộ mặc định khi gõ "time" mà cài đặt `zones` rỗng. */
export const DEFAULT_ZONE_KEYS = ["london", "new york", "tokyo", "sydney"];

const IANA_RE = /^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2}$/;

export function isValidZone(iana: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: iana }); return true; } catch { return false; }
}

/** Tên thành phố, từ khóa ("ny") hoặc tên IANA ("Asia/Tokyo") → thông tin múi giờ; null nếu không biết. */
export function findZone(name: string): ZoneInfo | null {
  const k = fold(name).replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
  if (!k) return null;
  const hit = BY_KEY.get(k);
  if (hit) return hit;
  const raw = name.trim();
  if (IANA_RE.test(raw) && isValidZone(raw)) return { key: raw.toLowerCase(), iana: raw, label: raw.split("/").pop()!.replace(/_/g, " ") };
  return null;
}

/** Khóa người dùng gõ vào cài đặt (zones) → danh sách múi giờ hợp lệ, bỏ trùng IANA. */
export function resolveZones(keys: readonly string[]): ZoneInfo[] {
  const seen = new Set<string>();
  const out: ZoneInfo[] = [];
  for (const k of keys) {
    const z = findZone(k);
    if (z && !seen.has(z.iana)) { seen.add(z.iana); out.push(z); }
  }
  return out;
}

/* ───────────────────────────── Tính giờ ───────────────────────────── */

interface Parts { y: number; mo: number; d: number; h: number; mi: number; wd: string }

function partsIn(utcMs: number, zone: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short" });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(utcMs))) o[p.type] = p.value;
  return { y: +o.year!, mo: +o.month!, d: +o.day!, h: +o.hour! % 24, mi: +o.minute!, wd: o.weekday ?? "" };
}

/** Độ lệch UTC (phút) của múi giờ tại thời điểm utcMs. */
export function offsetMinutes(utcMs: number, zone: string): number {
  const p = partsIn(utcMs, zone);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  return Math.round((asUtc - Math.floor(utcMs / 60000) * 60000) / 60000);
}

/** Giờ treo tường (y-m-d h:mi) ở múi giờ `zone` → mốc UTC ms (xử lý ranh giới giờ mùa hè bằng lặp 2 lần). */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, zone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offsetMinutes(guess, zone) * 60000;
  t = guess - offsetMinutes(t, zone) * 60000;
  return t;
}

export function formatOffset(min: number): string {
  const sign = min < 0 ? "-" : "+";
  const a = Math.abs(min);
  const h = Math.floor(a / 60), m = a % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

export interface ZoneLine {
  zone: ZoneInfo;
  /** "14:05". */
  time: string;
  /** "Thứ Ba 12/05" hoặc "Tue 12/05". */
  date: string;
  /** Lệch ngày so với múi giờ gốc (-1, 0, +1) khi đổi giờ; 0 với giờ hiện tại. */
  dayDiff: number;
  offset: string;
}

const WD_VI: Record<string, string> = { Mon: "Thứ Hai", Tue: "Thứ Ba", Wed: "Thứ Tư", Thu: "Thứ Năm", Fri: "Thứ Sáu", Sat: "Thứ Bảy", Sun: "Chủ nhật" };
const p2 = (n: number) => String(n).padStart(2, "0");

export function lineAt(utcMs: number, zone: ZoneInfo, vi: boolean, baseDay?: { y: number; mo: number; d: number }): ZoneLine {
  const p = partsIn(utcMs, zone.iana);
  const dayDiff = baseDay ? Math.round((Date.UTC(p.y, p.mo - 1, p.d) - Date.UTC(baseDay.y, baseDay.mo - 1, baseDay.d)) / 86400000) : 0;
  return { zone, time: `${p2(p.h)}:${p2(p.mi)}`, date: `${vi ? (WD_VI[p.wd] ?? p.wd) : p.wd} ${p2(p.d)}/${p2(p.mo)}`, dayDiff, offset: formatOffset(offsetMinutes(utcMs, zone.iana)) };
}

/* ───────────────────────────── Phân tích câu gõ ───────────────────────────── */

export interface ZoneQueryResult {
  kind: "now" | "convert";
  lines: ZoneLine[];
  /** Với "convert": giờ gốc, vd "09:00 Việt Nam". */
  source?: string;
}

const TIME_WORDS = /^(?:time|giờ|gio|clock|đồng hồ|dong ho|what time(?: is it)?(?: in)?|mấy giờ|may gio|bây giờ|bay gio)(?:\s+|$)(?:(?:ở|o|in|at|tại|tai)\s+)?(.*)$/i;
const CLOCK_RE = "(\\d{1,2}):(\\d{2})\\s*(am|pm)?|(\\d{1,2})\\s*(am|pm)|(\\d{1,2})\\s*(?:h|giờ|gio)(?:\\s*(\\d{2}))?";
const CONVERT_RE = new RegExp(`^(?:${CLOCK_RE})\\s+(.+?)\\s+(?:in|to|into|sang|ra|->|→)\\s+(.+)$`, "iu");

function clockOf(m: RegExpExecArray): { h: number; mi: number } | null {
  let h: number, mi: number;
  if (m[1] !== undefined) { h = +m[1]; mi = +m[2]!; if (m[3]) h = ampm(h, m[3]); }
  else if (m[4] !== undefined) { h = ampm(+m[4], m[5]!); mi = 0; }
  else { h = +m[6]!; mi = m[7] ? +m[7] : 0; }
  return h >= 0 && h <= 23 && mi >= 0 && mi <= 59 ? { h, mi } : null;
}
function ampm(h: number, ap: string): number { const pm = ap.toLowerCase() === "pm"; return h === 12 ? (pm ? 12 : 0) : pm ? h + 12 : h; }

export interface ZoneOptions {
  now: number;
  vi: boolean;
  /** Múi giờ địa phương (IANA), dùng làm "gốc" khi không nêu. */
  localZone: string;
  /** Khóa trong cài đặt `zones`; rỗng = DEFAULT_ZONE_KEYS. */
  zones?: readonly string[];
  /** Cho phép tên thành phố trần ("tokyo") khớp nếu có trong cài đặt zones. */
  allowBareCity?: boolean;
}

/**
 * Trả null nếu không phải câu hỏi giờ. Không bao giờ ném lỗi (IANA lạ → bỏ qua).
 * Chú ý: "time" trần chỉ trả bộ mặc định; tên thành phố trần ("tokyo") chỉ khớp khi có trong cài đặt `zones`.
 */
export function parseZoneQuery(q: string, o: ZoneOptions): ZoneQueryResult | null {
  const s = q.trim();
  if (!s) return null;
  try {
    const cv = CONVERT_RE.exec(s);
    if (cv) {
      // Các nhóm: 1-7 là đồng hồ, 8 = thành phố gốc, 9 = thành phố đích.
      const clock = clockOf(cv);
      const from = findZone(cv[8]!.trim()), to = findZone(cv[9]!.trim());
      if (!clock || !from || !to) return null;
      const base = partsIn(o.now, from.iana);
      const utc = zonedToUtc(base.y, base.mo, base.d, clock.h, clock.mi, from.iana);
      const day = { y: base.y, mo: base.mo, d: base.d };
      return { kind: "convert", source: `${p2(clock.h)}:${p2(clock.mi)} ${from.label}`, lines: [lineAt(utc, to, o.vi, day)] };
    }
    const tw = TIME_WORDS.exec(s);
    if (tw) {
      const rest = tw[1]!.trim();
      if (!rest) {
        const zs = resolveZones(o.zones && o.zones.length ? o.zones : DEFAULT_ZONE_KEYS).slice(0, 4);
        return zs.length ? { kind: "now", lines: zs.map((z) => lineAt(o.now, z, o.vi)) } : null;
      }
      const names = rest.split(/\s*(?:,|&|\bvà\b|\band\b)\s*/i).filter(Boolean).slice(0, 4);
      const zs = names.map((n) => findZone(n));
      if (zs.some((z) => !z)) return null;
      return { kind: "now", lines: (zs as ZoneInfo[]).map((z) => lineAt(o.now, z, o.vi)) };
    }
    if (o.allowBareCity) {
      const z = resolveZones(o.zones ?? []).find((x) => findZone(s)?.iana === x.iana);
      if (z) return { kind: "now", lines: [lineAt(o.now, z, o.vi)] };
    }
  } catch { return null; }
  return null;
}

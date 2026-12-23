/** Đồng hồ nhiều múi giờ (M8, công cụ "clocks"). Hàm thuần dùng Intl; giờ hiện tại và múi giờ máy do người gọi truyền vào. */

export const CLOCKS_MAX = 12;
const ZONE_RE = /^[A-Za-z][A-Za-z0-9_+\-/]{0,59}$/;

let known: Map<string, string> | null = null;
const knownZones = (): Map<string, string> => {
  if (!known) {
    known = new Map();
    try { for (const z of (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone")) known.set(z.toLowerCase(), z); if (known.has("asia/saigon")) known.set("asia/ho_chi_minh", "Asia/Ho_Chi_Minh"); known.set("utc", "UTC"); } catch { /* môi trường cũ: bỏ qua, dùng suy đoán chữ hoa */ }
  }
  return known;
};
const valid = (s: string): boolean => { try { new Intl.DateTimeFormat("en-US", { timeZone: s }); return true; } catch { return false; } };

/**
 * Tên IANA hợp lệ (Intl chấp nhận) → tên với chữ hoa/thường đúng ("asia/tokyo" → "Asia/Tokyo"); sai → null.
 * KHÔNG dùng resolvedOptions().timeZone vì nó đổi tên về bí danh cũ (Asia/Ho_Chi_Minh → Asia/Saigon) và người dùng sẽ thấy tên lạ.
 */
export function canonicalZone(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!ZONE_RE.test(s)) return null;
  const lower = s.toLowerCase();
  // Tra danh sách trước (~4 ms): dựng Intl.DateTimeFormat đầu tiên phải nạp dữ liệu ICU (~25–30 ms) và hàm này chạy lúc nạp cài đặt, trước khi island hiện.
  const hit = knownZones().get(lower);
  if (hit) return hit;
  if (!valid(s)) return null;
  if (lower === "utc") return "UTC";
  if (s === lower) { const t = s.replace(/(^|[/_])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase()); if (valid(t)) return t; }
  return s;
}
export const isValidZone = (v: unknown): boolean => canonicalZone(v) !== null;

/** Độ lệch UTC (phút) của múi giờ tại thời điểm `ms`. */
export function offsetMinutes(zone: string, ms: number): number {
  const p = parts(zone, ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

interface Parts { year: number; month: number; day: number; hour: number; minute: number; second: number }
function parts(zone: string, ms: number): Parts {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { year: o.year!, month: o.month!, day: o.day!, hour: o.hour! % 24, minute: o.minute!, second: o.second! };
}

export interface ClockInfo {
  zone: string;
  /** Tên thành phố (phần cuối của tên IANA, dấu "_" thành khoảng trắng). */
  city: string;
  /** "HH:mm" 24 giờ. */
  time: string;
  /** Ngày tại múi giờ đó "YYYY-MM-DD". */
  date: string;
  /** Độ lệch so với UTC (phút). */
  offsetMin: number;
  /** Chênh so với giờ máy (phút, dương = đi trước). */
  diffMin: number;
  /** Lệch ngày so với giờ máy: -1, 0, +1. */
  dayDelta: -1 | 0 | 1;
  /** Ban ngày 06:00-17:59 theo giờ tại đó; còn lại là ban đêm. */
  isDay: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const cityOf = (zone: string): string => (zone.split("/").pop() ?? zone).replace(/_/g, " ");

export function clockInfo(zone: string, nowMs: number, localZone: string): ClockInfo {
  const p = parts(zone, nowMs);
  const l = parts(localZone, nowMs);
  const off = offsetMinutes(zone, nowMs);
  const diffMin = off - offsetMinutes(localZone, nowMs);
  const dz = Date.UTC(p.year, p.month - 1, p.day), dl = Date.UTC(l.year, l.month - 1, l.day);
  const delta = Math.round((dz - dl) / 86_400_000);
  return {
    zone,
    city: cityOf(zone),
    time: `${pad(p.hour)}:${pad(p.minute)}`,
    date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    offsetMin: off,
    diffMin,
    dayDelta: delta < 0 ? -1 : delta > 0 ? 1 : 0,
    isDay: p.hour >= 6 && p.hour < 18,
  };
}

/** Danh sách đồng hồ: tên sai bị bỏ (trả trong `invalid`), trùng bị gộp, tối đa CLOCKS_MAX. */
export function clocksFor(zones: readonly unknown[], nowMs: number, localZone: string): { clocks: ClockInfo[]; invalid: string[] } {
  const clocks: ClockInfo[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  const lz = canonicalZone(localZone) ?? "UTC";
  for (const z of zones) {
    const c = canonicalZone(z);
    if (!c) { if (typeof z === "string") invalid.push(z); continue; }
    if (seen.has(c) || clocks.length >= CLOCKS_MAX) continue;
    seen.add(c);
    clocks.push(clockInfo(c, nowMs, lz));
  }
  return { clocks, invalid };
}

export type ZoneEdit = { ok: true; zones: string[] } | { ok: false; error: "invalid" | "duplicate" | "full" };

export function addZone(zones: readonly string[], name: unknown): ZoneEdit {
  const c = canonicalZone(name);
  if (!c) return { ok: false, error: "invalid" };
  if (zones.some((z) => canonicalZone(z) === c)) return { ok: false, error: "duplicate" };
  if (zones.length >= CLOCKS_MAX) return { ok: false, error: "full" };
  return { ok: true, zones: [...zones, c] };
}

export function removeZone(zones: readonly string[], name: string): string[] {
  const c = canonicalZone(name) ?? name;
  return zones.filter((z) => (canonicalZone(z) ?? z) !== c);
}

/** "+7 giờ", "-5 giờ 30 phút" ở dạng số: trả { sign, h, m } để giao diện tự ghép chữ theo ngôn ngữ. */
export function splitDiff(diffMin: number): { sign: 1 | 0 | -1; h: number; m: number } {
  const a = Math.abs(diffMin);
  return { sign: diffMin > 0 ? 1 : diffMin < 0 ? -1 : 0, h: Math.floor(a / 60), m: a % 60 };
}

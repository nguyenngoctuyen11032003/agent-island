/** Hàm dùng chung cho các test ical-m3-*: dựng văn bản iCal từ dòng, mở rộng và đổi giờ ra ISO. Chỉ dữ liệu giả. */
import { expand, parseIcs, type Occurrence } from "../../../../src/core/ical";

export const Z = (s: string) => Date.parse(s);
export const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
export const DAY = 86_400_000;
export const MIN = 60_000;

/** Bọc các dòng VEVENT (mỗi phần tử là một mảng dòng) vào VCALENDAR, nối bằng CRLF. */
export function ics(events: string[][], pre: string[] = []): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", ...pre];
  for (const e of events) lines.push("BEGIN:VEVENT", ...e, "END:VEVENT");
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

/** Mở rộng văn bản iCal trong [from, to). */
export function occ(text: string, from: string, to: string, localZone = "UTC"): Occurrence[] {
  return expand(parseIcs(text), Z(from), Z(to), { localZone });
}

/** Một sự kiện có DTSTART/RRULE… cho trước, trả danh sách giờ bắt đầu dạng ISO. */
export function starts(lines: string[], from: string, to: string, localZone = "UTC"): string[] {
  return occ(ics([lines]), from, to, localZone).map((o) => iso(o.start));
}

/** Tham chiếu ngây thơ cho DAILY/WEEKLY: duyệt từng ngày kể từ DTSTART (UTC, WKST=MO). */
export function naiveDailyWeekly(start: string, intervalDays: number, weekly: { interval: number; days: number[] } | undefined, from: string, to: string): string[] {
  const s = Z(start);
  const day0 = s - (s % DAY);
  const out: string[] = [];
  for (let t = day0; t < Z(to); t += DAY) {
    const idx = Math.round((t - day0) / DAY);
    let ok: boolean;
    if (weekly) {
      const wd = new Date(t).getUTCDay();
      const monOf = (x: number) => x - ((new Date(x).getUTCDay() + 6) % 7) * DAY;
      const weeks = Math.round((monOf(t) - monOf(day0)) / (7 * DAY));
      ok = weeks % weekly.interval === 0 && weekly.days.includes(wd);
    } else ok = idx % intervalDays === 0;
    const at = t + (s - day0);
    if (ok && at >= s && at >= Z(from) && at < Z(to)) out.push(iso(at));
  }
  return out;
}

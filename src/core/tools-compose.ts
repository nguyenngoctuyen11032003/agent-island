/**
 * Soạn sẵn thư/sự kiện từ Launcher (m ..., c ...) mà KHÔNG gửi/tạo gì ngầm:
 *  - thư: liên kết `mailto:` mở cửa sổ soạn thư của ứng dụng mail mặc định; người dùng tự bấm Gửi.
 *  - sự kiện: tệp `.ics` mở bằng ứng dụng Lịch mặc định; người dùng tự bấm Lưu.
 * Thuần (không import electron/node). Mọi trường là chuỗi do người dùng gõ nên được làm sạch ở đây.
 */
const CTRL = /[\u0000-\u001f\u007f]/g;
const clean = (s: unknown, max: number): string => (typeof s === "string" ? s.replace(CTRL, " ").trim().slice(0, max) : "");

export function buildMailto(f: Record<string, string>): string | null {
  const to = clean(f.to, 254);
  // Địa chỉ rất đơn giản (không nhận danh sách, dấu phẩy, dấu ngoặc): người dùng sửa được trong ứng dụng mail.
  if (to && !/^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+$/.test(to)) return null;
  const q: string[] = [];
  const subject = clean(f.subject, 200);
  const body = typeof f.body === "string" ? f.body.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").slice(0, 4000) : "";
  if (subject) q.push(`subject=${encodeURIComponent(subject)}`);
  if (body) q.push(`body=${encodeURIComponent(body)}`);
  return `mailto:${encodeURIComponent(to).replace(/%40/g, "@")}${q.length ? `?${q.join("&")}` : ""}`;
}

const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");

/** Giờ địa phương "thả nổi" (không TZID): ứng dụng lịch hiểu theo múi giờ máy, đúng ý người gõ "c họp 15:00". */
export function buildIcs(f: Record<string, string>, nowMs = Date.now()): string | null {
  const title = clean(f.title, 200);
  if (!title) return null;
  if (!f.start && !f.time && f.date) return allDayIcs(title, f.date, nowMs);
  let start: Date | null = null;
  if (f.start && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(f.start)) start = new Date(f.start);
  else if (f.date && /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.time && /^\d{2}:\d{2}$/.test(f.time)) start = new Date(`${f.date}T${f.time}`);
  if (!start || Number.isNaN(start.getTime())) return null;
  // Ngày/giờ phải đọc lại đúng như đã nhập: "2027-02-31" không được lặng lẽ thành 3/3 (V8 tràn ngày).
  const given = f.start && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(f.start) ? f.start : `${f.date}T${f.time}`;
  if (`${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}T${pad(start.getHours())}:${pad(start.getMinutes())}` !== given) return null;
  const mins = Math.min(24 * 60, Math.max(5, Math.round(Number(f.durationMin) || 60)));
  const end = new Date(start.getTime() + mins * 60_000);
  return ics(title, start, nowMs, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`);
}
/** Có ngày mà không có giờ ("sinh nhật mẹ 1/1"): sự kiện cả ngày (DTEND là ngày kế tiếp, theo RFC 5545). */
function allDayIcs(title: string, date: string, nowMs: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const d = m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!) : null;
  const day = (x: Date) => stamp(x).slice(0, 8);
  if (!d || day(d) !== date.replace(/-/g, "")) return null;
  return ics(title, d, nowMs, `DTSTART;VALUE=DATE:${day(d)}`, `DTEND;VALUE=DATE:${day(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))}`);
}
function ics(title: string, start: Date, nowMs: number, ...when: string[]): string {
  const uid = `${nowMs.toString(36)}-${Math.abs(hash(title + start.getTime())).toString(36)}@agent-island`;
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Agent Island//Launcher//VI", "BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${stampUtc(new Date(nowMs))}`, ...when, `SUMMARY:${esc(title)}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}
const stampUtc = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
function hash(s: string): number { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

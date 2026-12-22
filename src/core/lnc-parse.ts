/**
 * Launcher (M8, 12.1): phân tích tiền tố của câu gõ. Thuần: không import electron/node.
 *
 *   `>` lệnh island · `=` tính toán · `t ` thêm việc · `n ` ghi chú · `m ` soạn thư nháp · `c ` tạo sự kiện lịch.
 *
 * Tiền tố chữ cái chỉ có hiệu lực khi là MỘT chữ thường đứng đầu và theo sau ngay là khoảng trắng ("t mua sữa").
 * "tm", "note", "calc", "c" (một mình) hay "T" viết hoa vẫn là tìm kiếm thông thường.
 */
import type { LauncherMode } from "./m8-types";

export interface ParsedQuery {
  mode: LauncherMode;
  /** Câu gõ nguyên bản đã bỏ khoảng trắng đầu. */
  raw: string;
  /** Phần thân sau tiền tố (đã cắt khoảng trắng hai đầu); với mode "search" là cả câu. */
  text: string;
  /** Tiền tố đã nhận ra, rỗng với tìm kiếm thông thường. */
  prefix: "" | ">" | "=" | "t" | "n" | "m" | "c";
}

const LETTER_MODE = { t: "task", n: "note", m: "mail", c: "event" } as const;

export function parseQuery(input: string): ParsedQuery {
  const raw = input.replace(/^\s+/, "");
  if (raw.startsWith(">")) return { mode: "command", raw, text: raw.slice(1).trim(), prefix: ">" };
  if (raw.startsWith("=")) return { mode: "calc", raw, text: raw.slice(1).trim(), prefix: "=" };
  const m = /^([tnmc])\s+([\s\S]*)$/.exec(raw);
  if (m) {
    const p = m[1] as keyof typeof LETTER_MODE;
    return { mode: LETTER_MODE[p], raw, text: m[2]!.trim(), prefix: p };
  }
  return { mode: "search", raw, text: raw.trim(), prefix: "" };
}

/* ───────────────────────────── Thư nháp (m) ───────────────────────────── */

export interface MailDraftFields { to: string; subject: string; body: string }

const EMAIL = /^[^\s@,;|]+@[^\s@,;|]+\.[^\s@,;|]+$/;

/**
 * "m an@x.com | Họp thứ hai | Mai 9h nhé" → to | subject | body (ngăn bằng `|`).
 * "m an@x.com mai 9h họp nhé" → to + body (không tiêu đề). "m họp nhóm" → chỉ nội dung (người nhận để trống: chọn sau).
 * Không bao giờ gửi: chỉ đọc trường.
 */
export function parseMailDraft(text: string): MailDraftFields {
  const t = text.trim();
  if (t.includes("|")) {
    const [a = "", b = "", ...rest] = t.split("|").map((x) => x.trim());
    return { to: a, subject: b, body: rest.join(" | ").trim() };
  }
  const first = /^(\S+)\s*([\s\S]*)$/.exec(t);
  if (first && EMAIL.test(first[1]!)) return { to: first[1]!, subject: "", body: first[2]!.trim() };
  return { to: "", subject: "", body: t };
}

/* ───────────────────────────── Sự kiện (c) ───────────────────────────── */

export interface EventDraftFields {
  title: string;
  /** YYYY-MM-DD giờ địa phương, rỗng nếu không rõ ngày. */
  date: string;
  /** HH:mm, rỗng nếu không rõ giờ. */
  time: string;
  /** Phút; mặc định 30 khi có giờ. */
  durationMin: number;
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "thu" trần là tiếng Việt ("thu tiền"): chỉ coi là thứ Năm khi đi sau "on" hoặc sát một số ("thu 3pm"; giờ đã bị cắt được thay bằng dấu \u0001 để còn thấy "có số đứng sau"). */
const WEEKDAYS: Array<[RegExp, number]> = [
  [/\b(?:chủ nhật|chu nhat|cn|sunday|sun)\b/i, 0], [/\b(?:thứ hai|thu hai|thứ 2|thu 2|monday|mon)\b/i, 1], [/\b(?:thứ ba|thu ba|thứ 3|thu 3|tuesday|tue)\b/i, 2],
  [/\b(?:thứ tư|thu tu|thứ 4|thu 4|wednesday|wed)\b/i, 3], [/\b(?:thứ năm|thu nam|thứ 5|thu 5|thursday|on thu|thu(?=\s+[\d\u0001]))\b/i, 4], [/\b(?:thứ sáu|thu sau|thứ 6|thu 6|friday|fri)\b/i, 5],
  [/\b(?:thứ bảy|thu bay|thứ 7|thu 7|saturday|sat)\b/i, 6],
];

/** Giờ: 3pm, 3:30pm, 15:00, 15h, 9h30. Trả về giờ HH:mm và đoạn đã dùng để cắt khỏi tiêu đề. */
function findTime(s: string): { time: string; span: [number, number] } | null {
  const re = /(?<![\d:/.-])(?:(\d{1,2}):(\d{2})\s*(am|pm)?|(\d{1,2})\s*(am|pm)|(\d{1,2})\s*(?:h|giờ|gio)(?:\s*(\d{2}))?(?:\s+(sáng|sang|trưa|trua|chiều|chieu|tối|toi|đêm|dem))?)(?![\p{L}\d])/iu;
  const m = re.exec(s);
  if (!m) return null;
  let h: number, mi: number;
  if (m[1] !== undefined) { h = +m[1]; mi = +m[2]!; if (m[3]) h = to24(h, m[3]); }
  else if (m[4] !== undefined) { h = to24(+m[4], m[5]!); mi = 0; }
  else { h = +m[6]!; mi = m[7] ? +m[7] : 0; if (m[8]) h = dayPart(h, m[8]); }
  if (h > 23 || mi > 59 || h < 0) return null;
  return { time: `${pad(h)}:${pad(mi)}`, span: [m.index, m.index + m[0].length] };
}
/** "3 giờ chiều" → 15; "8 giờ tối" → 20; "1 giờ trưa" → 13; "12 giờ trưa" → 12; "11 giờ đêm" → 23, "2 giờ đêm" → 2; "9 giờ sáng" → 9. */
function dayPart(h: number, part: string): number {
  const p = part.toLowerCase();
  if (p === "chiều" || p === "chieu" || p === "tối" || p === "toi") return h >= 1 && h < 12 ? h + 12 : h;
  if (p === "trưa" || p === "trua") return h >= 1 && h <= 4 ? h + 12 : h;
  if (p === "đêm" || p === "dem") return h >= 6 && h < 12 ? h + 12 : h === 12 ? 0 : h;
  return h === 12 ? 0 : h; // sáng
}
function to24(h: number, ap: string): number {
  const pm = ap.toLowerCase() === "pm";
  if (h === 12) return pm ? 12 : 0;
  return pm ? h + 12 : h;
}

function findDate(s: string, now: Date): { date: string; span: [number, number] } | null {
  const day = (offset: number) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset); return ymd(d); };
  let m = /\b(?:ngày mai|ngay mai|tomorrow|mai)\b/i.exec(s);
  if (m) return { date: day(1), span: [m.index, m.index + m[0].length] };
  m = /\b(?:hôm nay|hom nay|today|tonight|nay)\b/i.exec(s);
  if (m) return { date: day(0), span: [m.index, m.index + m[0].length] };
  m = /\b(?:ngày kia|ngay kia)\b/i.exec(s);
  if (m) return { date: day(2), span: [m.index, m.index + m[0].length] };
  m = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![\d/])/.exec(s);
  if (m) {
    const dd = +m[1]!, mm = +m[2]!;
    if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
      const span: [number, number] = [m.index, m.index + m[0].length];
      // Ngày phải CÓ THẬT trong lịch ("31/2", "31/4" không tràn sang tháng sau). Không nêu năm: lấy lần xuất hiện kế tiếp (29/2 → năm nhuận gần nhất).
      const daysIn = (y: number) => new Date(y, mm, 0).getDate();
      if (m[3]) { if (dd <= daysIn(+m[3])) return { date: `${m[3]}-${pad(mm)}-${pad(dd)}`, span }; }
      else {
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        for (let y = now.getFullYear(); y <= now.getFullYear() + 8; y++) {
          if (dd <= daysIn(y) && new Date(y, mm - 1, dd).getTime() >= today) return { date: `${y}-${pad(mm)}-${pad(dd)}`, span };
        }
      }
    }
  }
  for (const [re, wd] of WEEKDAYS) {
    m = re.exec(s);
    if (m) {
      let diff = (wd - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      return { date: day(diff), span: [m.index, m.index + m[0].length] };
    }
  }
  return null;
}

function findDuration(s: string): { min: number; span: [number, number] } | null {
  // Phút luôn nhận ("30 phút", "45 min"); đơn vị GIỜ chỉ nhận khi có từ khóa đứng trước ("for 2 hours", "trong 1 giờ"),
  // vì "15h" / "9h30" là GIỜ BẮT ĐẦU chứ không phải thời lượng.
  const m = /(?:(\bfor\s+|\btrong\s+|\bkéo dài\s+)(\d+(?:[.,]\d+)?)\s*(giờ|gio|hours?|hrs?|h)\b|(\d+(?:[.,]\d+)?)\s*(phút|phut|mins?|minutes?)(?![\p{L}]))/iu.exec(s);
  if (!m) return null;
  const min = Math.round(m[2] !== undefined ? Number(m[2].replace(",", ".")) * 60 : Number(m[4]!.replace(",", ".")));
  if (!(min >= 5 && min <= 24 * 60)) return null;
  return { min, span: [m.index, m.index + m[0].length] };
}

/**
 * "họp nhóm 3pm ngày mai 45 phút" → { title: "họp nhóm", date, time: "15:00", durationMin: 45 }.
 * Thời lượng chỉ nhận khi có đơn vị rõ và nằm ngoài giờ ("30 phút", "1h", "for 2 hours"). `now` truyền vào (test được).
 */
export function parseEventDraft(text: string, now: Date): EventDraftFields {
  let s = ` ${text.trim()} `;
  const cut = (span: [number, number], mark = " ") => { s = s.slice(0, span[0]) + mark + s.slice(span[1]); };
  // Thời lượng trước (để "1h" không bị nhận nhầm là 1 giờ sáng); giờ sau.
  const dur = findDuration(s);
  if (dur) cut(dur.span);
  const time = findTime(s);
  if (time) cut(time.span, " \u0001 "); // dấu \u0001 giữ lại "ở đây từng có giờ" cho findDate (xem WEEKDAYS)
  const date = findDate(s, now);
  if (date) cut(date.span);
  const title = s.replace(/\u0001/g, " ").replace(/\b(?:lúc|vào|ngày|at|on|from|từ)\b/gi, " ").replace(/\s+/g, " ").trim();
  return { title, date: date?.date ?? (time ? ymd(now) : ""), time: time?.time ?? "", durationMin: dur?.min ?? 30 };
}

export const eventFieldsToRecord = (f: EventDraftFields): Record<string, string> => ({ title: f.title, date: f.date, time: f.time, durationMin: String(f.durationMin) });
export const mailFieldsToRecord = (f: MailDraftFields): Record<string, string> => ({ to: f.to, subject: f.subject, body: f.body });

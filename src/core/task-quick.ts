/**
 * Cú pháp thêm nhanh việc từ Launcher: `t mua sữa ngày mai`, `t gửi báo cáo 17h`, `t call mom tomorrow 5pm` (vi + en, có hoặc không dấu).
 * Tách TIÊU ĐỀ và HẠN. Lõi thuần (đồng hồ truyền vào). Repo chưa có bộ phân tích ngày giờ dùng chung nên tự có bản gọn riêng.
 *
 * Hiểu được:
 *  - Giờ: `17h`, `17h30`, `5 giờ chiều`, `5 giờ rưỡi`, `17:30`, `5pm`, `5:30 pm`, `5g30` (`5g` đơn lẻ KHÔNG tính: dễ nhầm với 5 gam).
 *  - Ngày: hôm nay, ngày mai, ngày kia/mốt, thứ hai..chủ nhật (kèm "tuần sau"), tuần sau, cuối tuần, `ngày 15`, `15 tháng 12`, `15/12`, `15/12/2026`,
 *    `2026-12-15`, today, tomorrow, monday..sunday, next week, `dec 15`, `15 dec`.
 *  - Buổi: sáng/trưa/chiều/tối/đêm nay|mai, tonight, tomorrow morning… (không có giờ cụ thể thì lấy 9h/12h/15h/20h/22h).
 *  - Tương đối: `sau 3 ngày`, `2 ngày nữa`, `sau 2 giờ`, `in 3 days`, `in 30 minutes`.
 *  - Chỉ có giờ: hôm nay nếu giờ còn ở tương lai, ngược lại ngày mai. Chỉ có ngày: hạn là nửa đêm địa phương (việc "cả ngày").
 * Cố ý KHÔNG nhận "mai" đứng một mình (trùng tên người): phải là "ngày mai", "sáng/chiều/tối mai" hoặc đứng sát giờ ("17h mai").
 * Không tìm được hạn → cả câu là tiêu đề. Chỉ có hạn mà không có tiêu đề → cả câu là tiêu đề, không hạn.
 */
import { addDays, localDayStart } from "./task-sort";
import { TASK_TITLE_MAX, cleanTitle } from "./task-model";

export interface QuickTask { title: string; due?: number; /** true nếu hạn có giờ cụ thể. */ hasTime?: boolean }

/** `t <nội dung>` (t + khoảng trắng, không phân biệt hoa thường). Trả phần sau tiền tố, hoặc null nếu không phải lệnh thêm việc. */
export function stripTaskPrefix(input: string): string | null {
  const m = /^\s*t\s+(\S[\s\S]*)$/i.exec(input);
  return m ? m[1]! : null;
}
export function parseLauncherTask(input: string, now: number): QuickTask | null {
  const rest = stripTaskPrefix(input);
  return rest === null ? null : parseQuickTask(rest, now);
}

// ───────────────────────── bỏ dấu giữ nguyên độ dài ─────────────────────────
function foldChar(ch: string): string {
  if (ch === "đ" || ch === "Đ") return "d";
  let out = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (out.length !== ch.length) return ch;
  out = out.toLowerCase();
  return out.length === ch.length ? out : ch;
}
export function fold(s: string): string {
  let r = "";
  for (const ch of s) r += foldChar(ch);
  return r;
}

const B = "(?<![a-z0-9])";
const E = "(?![a-z0-9])";
const PERIOD = "sang|trua|chieu|toi|dem";
/** Không nuốt từ chỉ buổi nếu ngay sau là nay/mai ("5 giờ chiều mai": buổi thuộc về ngày). */
const NOT_DAY = "(?!\\s+(?:nay|mai)(?![a-z0-9]))";
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DEFAULT_HOUR: Record<string, number> = { sang: 9, trua: 12, chieu: 15, toi: 20, dem: 22 };
const EN_PERIOD: Record<string, string> = { morning: "sang", afternoon: "chieu", evening: "toi", night: "dem", tonight: "toi" };
const WD_VI: Record<string, number> = { "2": 1, hai: 1, "3": 2, ba: 2, "4": 3, tu: 3, "5": 4, nam: 4, "6": 5, sau: 5, "7": 6, bay: 6 };
const WD_EN: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const WD_EN_RE = "sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?";

interface Span { s: number; e: number }
interface TimeHit extends Span { h: number; m: number; period?: string }
interface DateHit extends Span { day: number; /** thứ trong tuần chưa có cụm "tuần này/sau" đi kèm sát (wd: 0 = chủ nhật). */ wd?: number; /** mốc đầy đủ (tương đối giờ/phút) */ abs?: number; period?: string; defaultHour?: number }

const dayOf = (y: number, mo: number, d: number): number | null => {
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? dt.getTime() : null;
};

function applyPeriod(h: number, period?: string): number {
  if (!period) return h;
  if (period === "trua") return h < 11 ? h + 12 : h;
  if (period === "chieu" || period === "toi") return h < 12 ? h + 12 : h;
  if (period === "dem") return h >= 6 && h < 12 ? h + 12 : h;
  return h; // sang
}

function findTime(f: string): TimeHit | null {
  let m: RegExpExecArray | null;
  // 17h, 17h30, 5 gio chieu, 5 gio ruoi, 5 gio 30 phut
  m = new RegExp(`${B}(\\d{1,2})\\s*(?:gio|h)(?:\\s*(\\d{2})(?!\\d)(?:\\s*phut)?|\\s+(ruoi))?(?:\\s*(${PERIOD})${NOT_DAY})?${E}`).exec(f);
  if (m) { const h = +m[1]!, mi = m[3] ? 30 : m[2] ? +m[2] : 0; if (h <= 24 && mi <= 59) return { s: m.index, e: m.index + m[0].length, h: h === 24 ? 0 : h, m: mi, period: m[4] }; }
  // 5g30
  m = new RegExp(`${B}(\\d{1,2})g(\\d{2})(?!\\d)(?:\\s*(${PERIOD})${NOT_DAY})?${E}`).exec(f);
  if (m) { const h = +m[1]!, mi = +m[2]!; if (h <= 23 && mi <= 59) return { s: m.index, e: m.index + m[0].length, h, m: mi, period: m[3] }; }
  // 17:30, 5:30pm
  m = new RegExp(`${B}(\\d{1,2}):(\\d{2})(?!\\d)(?:\\s*([ap])\\.?m\\.?)?(?:\\s*(${PERIOD})${NOT_DAY})?${E}`).exec(f);
  if (m) {
    let h = +m[1]!; const mi = +m[2]!;
    if (m[3]) { if (h < 1 || h > 12) return null; h = h % 12 + (m[3] === "p" ? 12 : 0); }
    if (h <= 23 && mi <= 59) return { s: m.index, e: m.index + m[0].length, h, m: mi, period: m[3] ? undefined : m[4] };
  }
  // 5pm, 5 am
  m = new RegExp(`${B}(\\d{1,2})\\s*([ap])\\.?m\\.?${E}`).exec(f);
  if (m) { const h = +m[1]!; if (h >= 1 && h <= 12) return { s: m.index, e: m.index + m[0].length, h: h % 12 + (m[2] === "p" ? 12 : 0), m: 0 }; }
  return null;
}

function findDate(f: string, now: number): DateHit | null {
  const today = localDayStart(now);
  const nowD = new Date(now);
  const Y = nowD.getFullYear();
  let m: RegExpExecArray | null;
  const hit = (mm: RegExpExecArray, day: number | null, extra: Partial<DateHit> = {}): DateHit | null => (day === null ? null : { s: mm.index, e: mm.index + mm[0].length, day, ...extra });
  const tomorrow = addDays(today, 1);

  // ISO
  m = new RegExp(`${B}(\\d{4})-(\\d{2})-(\\d{2})${E}`).exec(f);
  if (m) { const r = hit(m, dayOf(+m[1]!, +m[2]!, +m[3]!)); if (r) return r; }
  // 15/12, 15/12/2026
  m = new RegExp(`${B}(?:ngay\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?(?![a-z0-9/])`).exec(f);
  if (m) {
    let d = +m[1]!, mo = +m[2]!;
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    if (m[3] !== undefined) { let y = +m[3]; if (y < 100) y += 2000; const r = hit(m, dayOf(y, mo, d)); if (r) return r; }
    else { let day = dayOf(Y, mo, d); if (day !== null && day < today) day = dayOf(Y + 1, mo, d); const r = hit(m, day); if (r) return r; }
  }
  // dec 15 / december 15th, 15 dec
  m = new RegExp(`${B}(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?${E}`).exec(f);
  if (m) { const mo = MONTHS[m[1]!.slice(0, m[1]!.startsWith("sept") ? 4 : 3)]!, d = +m[2]!; let day = dayOf(Y, mo, d); if (day !== null && day < today) day = dayOf(Y + 1, mo, d); const r = hit(m, day); if (r) return r; }
  m = new RegExp(`${B}(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_RE})${E}`).exec(f);
  if (m) { const mo = MONTHS[m[2]!.slice(0, m[2]!.startsWith("sept") ? 4 : 3)]!, d = +m[1]!; let day = dayOf(Y, mo, d); if (day !== null && day < today) day = dayOf(Y + 1, mo, d); const r = hit(m, day); if (r) return r; }
  // 15 thang 12 / ngay 15 thang 12
  m = new RegExp(`${B}(?:ngay\\s+)?(\\d{1,2})\\s*thang\\s*(\\d{1,2})${E}`).exec(f);
  if (m) { const mo = +m[2]!, d = +m[1]!; let day = dayOf(Y, mo, d); if (day !== null && day < today) day = dayOf(Y + 1, mo, d); return hit(m, day); } // ngày/tháng đã gõ mà không tồn tại (29 tháng 2…): không hạ xuống "ngày 29" làm sót "tháng 2" trong tiêu đề
  // ngay 15
  m = new RegExp(`${B}ngay\\s+(\\d{1,2})(?![a-z0-9/])`).exec(f);
  if (m) {
    const d = +m[1]!;
    let day = dayOf(Y, nowD.getMonth() + 1, d);
    if (day === null || day < today) { const nm = new Date(Y, nowD.getMonth() + 1, 1); day = dayOf(nm.getFullYear(), nm.getMonth() + 1, d); }
    const r = hit(m, day); if (r) return r;
  }
  // buổi + nay/mai ; this morning / tonight / tomorrow morning
  m = new RegExp(`${B}(${PERIOD})\\s+(nay|mai)${E}`).exec(f);
  if (m) return hit(m, m[2] === "mai" ? tomorrow : today, { period: m[1], defaultHour: DEFAULT_HOUR[m[1]!] })!;
  m = new RegExp(`${B}tomorrow(?:\\s+(morning|afternoon|evening|night))?${E}`).exec(f);
  if (m) return hit(m, tomorrow, m[1] ? { period: EN_PERIOD[m[1]], defaultHour: DEFAULT_HOUR[EN_PERIOD[m[1]]!] } : {})!;
  m = new RegExp(`${B}(?:this\\s+(morning|afternoon|evening)|(tonight)|today)${E}`).exec(f);
  if (m) { const p = m[2] ? "toi" : m[1] ? EN_PERIOD[m[1]] : undefined; return hit(m, today, p ? { period: p, defaultHour: DEFAULT_HOUR[p] } : {})!; }
  m = new RegExp(`${B}ngay\\s+mai${E}`).exec(f);
  if (m) return hit(m, tomorrow)!;
  m = new RegExp(`${B}ngay\\s+(?:kia|mot)${E}`).exec(f);
  if (m) return hit(m, addDays(today, 2))!;
  m = new RegExp(`${B}hom\\s+nay${E}`).exec(f);
  if (m) return hit(m, today)!;
  // thứ N (tuần sau), chủ nhật; weekday en
  m = new RegExp(`${B}(?:(tuan\\s+(?:sau|toi|nay)|next\\s+week|this\\s+week)\\s+)?(?:thu\\s+(hai|ba|tu|nam|sau|bay|[2-7])|(chu\\s+nhat)|(${WD_EN_RE}))(?:\\s+(tuan\\s+(?:sau|toi|nay)|next\\s+week|this\\s+week))?${E}`).exec(f);
  if (m) {
    const wd = m[3] ? 0 : m[2] ? WD_VI[m[2]]! : WD_EN[m[4]!.slice(0, 3)]!;
    const wk = m[5] ?? m[1]; // "thứ sáu tuần sau" hoặc "tuần sau thứ sáu"
    const mod = wk ? (/sau|toi|next/.test(wk) ? "next" : "this") : "";
    return hit(m, weekdayDate(today, wd, mod), wk ? {} : { wd })!;
  }
  // tuần sau / next week → thứ hai tuần sau ; cuối tuần → thứ bảy
  m = new RegExp(`${B}(?:tuan\\s+(?:sau|toi)|next\\s+week)${E}`).exec(f);
  if (m) return hit(m, weekdayDate(today, 1, "next"))!;
  m = new RegExp(`${B}(?:cuoi\\s+tuan|(?:this\\s+)?weekend)${E}`).exec(f);
  if (m) return hit(m, weekdayDate(today, 6, "this"))!;
  // tương đối
  m = new RegExp(`${B}(?:sau\\s+(\\d{1,3})\\s*(ngay|tuan|gio|phut)|(\\d{1,3})\\s*(ngay|tuan)\\s+nua|in\\s+(\\d{1,3})\\s*(day|week|hour|hr|minute|min)s?)${E}`).exec(f);
  if (m) {
    const n = +(m[1] ?? m[3] ?? m[5]!), u = (m[2] ?? m[4] ?? m[6])!;
    if (n < 1) return null;
    if (/^(gio|hour|hr)$/.test(u)) return hit(m, localDayStart(now), { abs: Math.floor(now / 60000) * 60000 + n * 3_600_000 })!;
    if (/^(phut|minute|min)$/.test(u)) return hit(m, localDayStart(now), { abs: Math.floor(now / 60000) * 60000 + n * 60_000 })!;
    return hit(m, addDays(today, /^(tuan|week)$/.test(u) ? 7 * n : n))!;
  }
  return null;
}

/** wd: 0 = chủ nhật … 6 = thứ bảy. mod "next" = tuần (thứ hai→chủ nhật) kế tiếp; "this" = hôm nay hoặc sau đó; "" = lần kế tiếp (không tính hôm nay). */
function weekdayDate(today: number, wd: number, mod: "next" | "this" | ""): number {
  const dow = new Date(today).getDay();
  if (mod === "next") {
    const toMonday = ((8 - dow) % 7) || 7;
    return addDays(today, toMonday + ((wd + 6) % 7));
  }
  let delta = (wd - dow + 7) % 7;
  if (delta === 0 && mod === "") delta = 7;
  return addDays(today, delta);
}

const FILLER = /(?:^|\s)((?:vao\s+luc|luc|vao|truoc\s+khi|truoc|han\s+chot|deadline|by|at|on|before|until|due))\s*$/;
/** Lùi điểm bắt đầu cắt về đầu từ nối đứng ngay trước (nếu có). */
function stripFiller(f: string, s: number): number {
  const m = FILLER.exec(f.slice(0, s));
  return m ? m.index + m[0].indexOf(m[1]!) : s;
}

export function parseQuickTask(text: string, now: number): QuickTask | null {
  const raw = text.normalize("NFC");
  const whole = cleanTitle(raw);
  if (!whole) return null;
  const f = fold(raw);
  const spans: Span[] = [];
  let time = findTime(f);
  const date = findDate(f, now);
  if (date && time && !(time.e <= date.s || time.s >= date.e)) time = null; // chồng lấn: ưu tiên ngày
  // "thứ ba 9h30 tuần này/tuần sau": cụm tuần đứng sau giờ (không sát thứ) vẫn thuộc về thứ; tính lại ngày và cắt khỏi tiêu đề.
  let weekSpan: Span | undefined;
  if (date && date.wd !== undefined && time && time.s >= date.e && /^\s*(?:luc\s+|vao\s+luc\s+|at\s+)?$/.test(f.slice(date.e, time.s))) {
    const w = /^\s*(tuan\s+(?:sau|toi|nay)|next\s+week|this\s+week)(?![a-z0-9])/.exec(f.slice(time.e));
    if (w) {
      date.day = weekdayDate(localDayStart(now), date.wd, /sau|toi|next/.test(w[1]!) ? "next" : "this");
      weekSpan = { s: time.e + w[0].indexOf(w[1]!), e: time.e + w[0].length };
    }
  }
  if (!date && !time) return { title: whole };

  // "mai" sát giờ: "17h mai", "mai 17h", "3 giờ chiều mai"
  let day = date?.day;
  let dateSpan: Span | undefined = date ? { s: date.s, e: date.e } : undefined;
  if (!date && time) {
    const after = /^\s*mai(?![a-z0-9])/.exec(f.slice(time.e));
    const before = /(?<![a-z0-9])mai\s*$/.exec(f.slice(0, time.s));
    if (after) { day = addDays(localDayStart(now), 1); dateSpan = { s: time.e + after[0].indexOf("mai"), e: time.e + after[0].length }; }
    else if (before) { day = addDays(localDayStart(now), 1); dateSpan = { s: before.index, e: time.s }; }
  }
  if (dateSpan) spans.push(dateSpan);
  if (time) spans.push({ s: time.s, e: time.e });
  if (weekSpan) spans.push(weekSpan);

  let due: number;
  let hasTime = false;
  if (date?.abs !== undefined) { due = date.abs; hasTime = true; }
  else {
    const period = time?.period ?? date?.period;
    if (time) {
      const h = applyPeriod(time.h, period);
      if (h > 23) return { title: whole };
      if (day === undefined) { const t0 = localDayStart(now); const cand = new Date(new Date(t0).getFullYear(), new Date(t0).getMonth(), new Date(t0).getDate(), h, time.m).getTime(); day = cand > now ? t0 : addDays(t0, 1); }
      const d = new Date(day!);
      due = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, time.m).getTime();
      hasTime = true;
    } else if (date?.defaultHour !== undefined) {
      const d = new Date(day!);
      due = new Date(d.getFullYear(), d.getMonth(), d.getDate(), date.defaultHour).getTime();
      hasTime = true;
    } else due = day!;
  }

  // Bỏ các span (kèm một từ nối đứng ngay trước: lúc/vào/trước/by/at/on…) khỏi câu gốc.
  const cuts = spans.map((sp) => ({ s: stripFiller(f, sp.s), e: sp.e })).sort((a, b) => a.s - b.s);
  let title = "", pos = 0;
  for (const c of cuts) { if (c.s >= pos) { title += raw.slice(pos, c.s) + " "; pos = c.e; } else if (c.e > pos) pos = c.e; }
  title += raw.slice(pos);
  title = cleanTitle(title.replace(/^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, ""), TASK_TITLE_MAX);
  if (!title) return { title: whole };
  return { title, due, hasTime };
}

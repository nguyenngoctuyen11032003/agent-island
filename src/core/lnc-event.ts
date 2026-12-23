/**
 * Launcher (M8, 12.1): đọc câu sự kiện "c họp nhóm 3 giờ chiều mai" thành các trường của bản nháp. Thuần: đồng hồ truyền vào.
 *
 * Cách làm: cắt dần từng đoạn đã hiểu (mốc tương đối, thời lượng, giờ, ngày, buổi) khỏi câu và để lại DẤU ở chỗ vừa cắt; phần còn lại là tiêu đề.
 * Dấu cho biết "ở đây từng có giờ/ngày", nhờ đó chỉ bỏ giới từ, dấu phẩy, chữ chỉ buổi khi chúng đứng SÁT giờ/ngày ("lúc 9h", "chiều mai 3h"),
 * còn "tập từ vựng", "kỷ niệm ngày cưới", "ăn tối" giữ nguyên trong tiêu đề.
 * Ranh giới từ dùng lớp Unicode (\p{L}\p{N}), KHÔNG dùng \b: \b coi "ư", "ờ" là không phải chữ nên "thứ tư", "trong 2 giờ" từng không bao giờ khớp.
 */

export interface EventDraftFields {
  title: string;
  /** YYYY-MM-DD giờ địa phương, rỗng nếu không rõ ngày. */
  date: string;
  /** HH:mm, rỗng nếu không rõ giờ. */
  time: string;
  /** Phút; mặc định 30 khi có giờ. */
  durationMin: number;
  /** Thứ tự đã dùng để đọc ngày dạng a/b: "dm" (ngày/tháng) hay "md" (tháng/ngày). Chỉ có khi câu gõ có ngày dạng a/b. */
  dateOrder?: "dm" | "md";
  /** a/b hợp lệ cả hai thứ tự và khác nhau (3/4): giao diện nên nói rõ đã hiểu theo thứ tự nào để người dùng sửa. */
  dateAmbiguous?: boolean;
}

export interface EventParseOptions {
  /** Ngôn ngữ giao diện: "en" đọc a/b là tháng/ngày, "vi" (mặc định) là ngày/tháng. Chỉ một thứ tự hợp lệ thì dùng thứ tự đó. */
  lang?: "vi" | "en";
}

type Span = [number, number];
const T = "\u0001", D = "\u0002", X = "\u0003"; // dấu: giờ, ngày, thời lượng
const MARK = `[${T}${D}${X}]`;
const B = "(?<![\\p{L}\\p{N}])", E = "(?![\\p{L}\\p{N}])";
const rx = (src: string, flags = "iu") => new RegExp(src, flags);

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const spanOf = (m: RegExpExecArray | RegExpMatchArray): Span => [m.index!, m.index! + m[0].length];

/* ───────────────────────────── Buổi ───────────────────────────── */

type Part = "sang" | "trua" | "chieu" | "toi" | "dem";
const PART_OF: Record<string, Part> = {
  sáng: "sang", sang: "sang", morning: "sang", trưa: "trua", trua: "trua", chiều: "chieu", chieu: "chieu", afternoon: "chieu",
  tối: "toi", toi: "toi", evening: "toi", night: "toi", đêm: "dem", dem: "dem",
};
const partOf = (w: string | undefined): Part | undefined => (w ? PART_OF[w.toLowerCase()] : undefined);
/** "3 giờ chiều" → 15; "8 giờ tối" → 20; "1 giờ trưa" → 13; "11 giờ đêm" → 23, "2 giờ đêm" → 2. 12 giờ tối/đêm là 0 giờ của ngày hôm sau. */
function applyPart(h: number, p: Part): { h: number; nextDay: boolean } {
  if (h === 12 && (p === "toi" || p === "dem")) return { h: 0, nextDay: true };
  if (p === "chieu" || p === "toi") return { h: h >= 1 && h < 12 ? h + 12 : h, nextDay: false };
  if (p === "trua") return { h: h >= 1 && h <= 4 ? h + 12 : h, nextDay: false };
  if (p === "dem") return { h: h >= 6 && h < 12 ? h + 12 : h, nextDay: false };
  return { h: h === 12 ? 0 : h, nextDay: false };
}

/* ───────────────────────────── Giờ ───────────────────────────── */

interface Clock {
  h: number;
  mi: number;
  /** "5 giờ kém 15": số phút phải trừ. */
  minus: number;
  nextDay: boolean;
  /** Đã rõ sáng/chiều (am/pm, có chữ chỉ buổi, hoặc từ 13 giờ): chữ chỉ buổi ở chỗ khác không được đổi nữa. */
  fixed: boolean;
  part?: Part;
  ap?: "am" | "pm";
  span: Span;
}
const MINUTE = "(?:phút|phut|p)";
/** `sang` không dấu chỉ là buổi sáng khi cả câu gõ không dấu ("8h sang nhà Lan" là động từ). */
const clockRe = (accented: boolean) => rx(
  "(?<![\\d:/.,-])(?:(\\d{1,2}):(\\d{2})\\s*(am|pm)?"
  + "|(\\d{1,2})\\s*(am|pm)"
  + `|(\\d{1,2})\\s*(?:h|giờ|gio)(?:\\s*(?:(\\d{1,2})\\s*${MINUTE}|(?<!\\s)(\\d{2})(?!\\d|[:/.]\\d)|(?<=\\s)(\\d{2})(?!\\d|[:/.,-]\\d|\\s*(?:tháng|thang)${E})|(rưỡi|ruoi)|(?:kém|kem)\\s*(\\d{1,2})(?:\\s*${MINUTE})?))?`
  + "|(\\d{1,2})\\s+(rưỡi|ruoi)|(noon|midday|midnight))"
  + `(?:\\s*(?:(?:buổi|buoi)\\s+)?(sáng|${accented ? "" : "sang|"}trưa|trua|chiều|chieu|tối|toi|đêm|dem)|\\s+(?:in\\s+the|at)\\s+(morning|afternoon|evening|night))?${E}`, "giu");
const CLOCK_ACC = clockRe(true), CLOCK_PLAIN = clockRe(false);

/** Giờ đầu tiên hợp lệ kể từ `from`; `anchored` = phải bắt đầu đúng tại `from`. */
function findClock(s: string, accented: boolean, from = 0, anchored = false): Clock | null {
  const re = accented ? CLOCK_ACC : CLOCK_PLAIN;
  // Khoảng giờ "9h-10h30": giờ kết thúc đứng sát dấu gạch nên phải cắt chuỗi, không thì lookbehind chặn.
  const src = anchored ? s.slice(from) : s;
  re.lastIndex = anchored ? 0 : from;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (anchored && m.index !== 0) return null;
    let h: number, mi = 0, minus = 0, nextDay = false, fixed = false;
    let ap: "am" | "pm" | undefined;
    if (m[1] !== undefined) { h = +m[1]; mi = +m[2]!; ap = m[3]?.toLowerCase() as "am" | "pm" | undefined; }
    else if (m[4] !== undefined) { h = +m[4]; ap = m[5]!.toLowerCase() as "am" | "pm"; }
    else if (m[6] !== undefined) { h = +m[6]; mi = m[10] ? 30 : +(m[7] ?? m[8] ?? m[9] ?? 0); minus = +(m[11] ?? 0); }
    else if (m[12] !== undefined) { h = +m[12]; mi = 30; }
    else { h = /midnight/i.test(m[14]!) ? 0 : 12; nextDay = h === 0; fixed = true; }
    if (h > 23 || mi > 59 || minus > 59 || (ap && (h < 1 || h > 12))) continue;
    if (ap) { h = ap === "pm" ? (h === 12 ? 12 : h + 12) : h === 12 ? 0 : h; fixed = true; }
    const part = partOf(m[15] ?? m[16]);
    if (part && !fixed) { const r = applyPart(h, part); h = r.h; nextDay = r.nextDay; fixed = true; }
    if (h > 12 || h === 0) fixed = true;
    const at = (anchored ? from : 0) + m.index;
    return { h, mi, minus, nextDay, fixed, part, ap, span: [at, at + m[0].length] };
  }
  return null;
}
const minutesOf = (c: { h: number; mi: number; minus: number }) => (c.h * 60 + c.mi - c.minus + 1440) % 1440;

/** Đọc MỘT giờ ở đầu câu ("3 giờ chiều hà nội…"); `end` là vị trí ngay sau giờ. Dùng chung cho đổi giờ các nơi. */
export function readClock(text: string): { h: number; mi: number; nextDay: boolean; end: number } | null {
  const c = findClock(text, /[^\u0000-\u007f]/.test(text), 0, true);
  if (!c) return null;
  const at = minutesOf(c);
  return { h: Math.floor(at / 60), mi: at % 60, nextDay: c.nextDay, end: c.span[1] };
}

interface TimeFound { start: Clock; end: Clock | null; span: Span }
const JOIN = /^\s*(?:-|–|—|đến|den|tới|to|until|till)\s*/iu;
const BARE_END = "(?=\\d{1,2}\\s*(?::\\d{2}|(?:h|giờ|gio|am|pm)(?![\\p{L}])))";
const BARE_START = rx(`(?<![\\d:/.,\\p{L}-])(\\d{1,2})\\s*[-–—]\\s*${BARE_END}`);
/** "từ 2 đến 4 giờ": nối bằng chữ thì phải có "từ"/"from" đứng trước, không thì số trần dễ là thứ khác. */
const BARE_START_WORD = rx(`(?<=${B}(?:từ|tu|from)\\s+)(\\d{1,2})\\s+(?:đến|den|tới|to|until|till)\\s+${BARE_END}`);

/** Giờ bắt đầu, kèm giờ kết thúc nếu là khoảng: "9h-10h30", "3pm đến 4pm", "9-10h", "2h-4h chiều". */
function findTime(s: string, accented: boolean): TimeFound | null {
  const bare = BARE_START.exec(s) ?? BARE_START_WORD.exec(s);
  if (bare && +bare[1]! <= 23) {
    const end = findClock(s, accented, bare.index + bare[0].length, true);
    if (end) return { start: { h: +bare[1]!, mi: 0, minus: 0, nextDay: false, fixed: +bare[1]! > 12, span: spanOf(bare) }, end, span: [bare.index, end.span[1]] };
  }
  const start = findClock(s, accented);
  if (!start) return null;
  const join = JOIN.exec(s.slice(start.span[1]));
  const end = join ? findClock(s, accented, start.span[1] + join[0].length, true) : null;
  return { start, end, span: [start.span[0], end ? end.span[1] : start.span[1]] };
}
/** Phút của khoảng giờ. Kết thúc nhỏ hơn bắt đầu thì là thiếu buổi ("2h chiều - 4h") hoặc qua nửa đêm (22h-1h). */
function rangeMinutes(start: Clock, end: Clock): number | null {
  let d = minutesOf(end) - minutesOf(start);
  if (d <= 0 && d + 720 > 0 && minutesOf(end) < 720) d += 720;
  if (d <= 0) d += 1440;
  return d >= 5 && d <= 1440 ? d : null;
}

/* ───────────────────────────── Thời lượng, mốc tương đối ───────────────────────────── */

const NUM = "\\d{1,3}(?:[.,]\\d+)?";
const HOURS = "(?:tiếng|tieng|hours?|hrs?)", MINS = "(?:phút|phut|mins?|minutes?)";
/** Phần lẻ sau số giờ: "rưỡi", "30 phút", hoặc "30" trần ("1h30") miễn không phải đầu của một giờ/ngày khác ("trong 2 giờ 9h sáng"). */
const TAIL = `(?:\\s*(?:(rưỡi|ruoi)|(\\d{1,2})\\s*${MINS}|(\\d{1,2})(?!\\d|[:/.,-]\\d|\\s*(?:h|giờ|gio|am|pm)${E})))?`;
const KEY = "(?:for|trong(?:\\s+vòng)?|kéo\\s+dài|keo\\s+dai)";
const DUR_HALF = rx(`${B}(?:${KEY}\\s+)?(?:(?:nửa|nua)\\s+(?:tiếng|tieng|giờ|gio)|half\\s+(?:an\\s+)?hour)${E}`);
const DUR_KEYED = rx(`${B}${KEY}\\s+(${NUM})\\s*(?:${HOURS}|giờ|gio|h)${TAIL}${E}`);
const DUR_HOURS = rx(`${B}(${NUM})\\s*${HOURS}${TAIL}${E}`);
/** Phút trần. "nhắc trước 10 phút" không phải thời lượng của sự kiện. */
const DUR_MINS = rx(`(?<!(?:trước|truoc|sau|before|after)\\s+)${B}(?:${KEY}\\s+)?(${NUM})\\s*${MINS}${E}`);
const num = (x: string) => Number(x.replace(",", "."));
const okDur = (min: number) => min >= 5 && min <= 24 * 60;

/** Thời lượng nói bằng giờ: "1 tiếng", "2 hours", "nửa tiếng"; "giờ"/"h" chỉ khi có từ khóa đứng trước vì "15h" là GIỜ BẮT ĐẦU. */
function findHourDuration(s: string): { min: number; span: Span } | null {
  const half = DUR_HALF.exec(s);
  if (half) return { min: 30, span: spanOf(half) };
  const m = DUR_KEYED.exec(s) ?? DUR_HOURS.exec(s);
  if (!m) return null;
  const min = Math.round(num(m[1]!) * 60 + (m[2] ? 30 : +(m[3] ?? m[4] ?? 0)));
  return okDur(min) ? { min, span: spanOf(m) } : null;
}
function findMinuteDuration(s: string): { min: number; span: Span } | null {
  const m = DUR_MINS.exec(s);
  const min = m ? Math.round(num(m[1]!)) : 0;
  return m && okDur(min) ? { min, span: spanOf(m) } : null;
}

const REL_UNIT = `(?:(${HOURS}|giờ|gio)|${MINS}|p)`;
const HALF_HOUR = "(?:nửa|nua)\\s+(?:tiếng|tieng|giờ|gio)";
const REL_HALF = rx(`${B}(?:(?:sau|in)\\s+(?:${HALF_HOUR}|half\\s+an\\s+hour)(?:\\s+(?:nữa|nua))?|${HALF_HOUR}\\s+(?:nữa|nua))${E}`);
const REL = rx(`${B}(?:(?:sau|in)\\s+(${NUM})\\s*${REL_UNIT}(\\s*(?:rưỡi|ruoi))?(?:\\s+(?:nữa|nua))?|(?:trong\\s+(?:vòng\\s+|vong\\s+)?)?(${NUM})\\s*${REL_UNIT}(\\s*(?:rưỡi|ruoi))?\\s+(?:nữa|nua))${E}`);
/** "sau 30 phút", "2 tiếng nữa", "in 45 minutes": tính từ bây giờ. */
function findRelative(s: string): { min: number; span: Span } | null {
  const m = REL.exec(s);
  if (!m) { const h = REL_HALF.exec(s); return h ? { min: 30, span: spanOf(h) } : null; }
  const n = num(m[1] ?? m[4]!), hours = !!(m[2] ?? m[5]), half = !!(m[3] ?? m[6]);
  const min = Math.round(hours ? (n + (half ? 0.5 : 0)) * 60 : n);
  return min >= 1 && min <= 7 * 1440 ? { min, span: spanOf(m) } : null;
}

/* ───────────────────────────── Ngày ───────────────────────────── */

/** Từ đứng ngay trước "mai" cho thấy đó là TÊN người ("chị mai", "với mai"), không phải "ngày mai". */
const NAME_BEFORE_MAI = new Set(["chị", "chi", "anh", "em", "cô", "co", "bác", "bac", "bạn", "ban", "ông", "ong", "bà", "ba", "thầy", "thay", "với", "voi", "cho", "của", "cua", "gọi", "goi", "nhắn", "nhan", "tặng", "tang", "hỏi", "hoi", "gặp", "gap", "tên", "ten"]);
const WITH_PERSON = /(?:^|[^\p{L}])(?:với|voi)(?:\s+\p{L}+)?$/iu;
const MAI_THEN_TIME = /^\s*,?\s*(?:(?:lúc|luc|vào|vao|sáng|trưa|trua|chiều|chieu|tối|đêm|dem)\s+)*\u0001/iu;
/**
 * "mai" viết thường = ngày mai, trừ khi đứng sau từ chỉ người ("chị mai", "với mai"). "Mai" viết hoa là TÊN người, trừ khi đứng ĐẦU câu và
 * sau nó không phải một chữ viết hoa khác (bàn phím tự viết hoa chữ đầu: "Mai họp 9h"; còn "Mai Linh họp" là tên). Khớp với rmd-parse (chỉ "mai" thường, sát giờ/ngày).
 */
function findMai(s: string): Span | null {
  for (const m of s.matchAll(/(?<![\p{L}\p{N}])([Mm]ai)(?![\p{L}\p{N}])/gu)) {
    const i = m.index, end = i + m[0].length;
    const raw = s.slice(0, i).trimEnd(), before = raw.replace(/[\u0001-\u0003]/g, " ").trimEnd();
    if (m[1] === "mai") {
      if (raw !== before) return [i, end]; // ngay sau giờ vừa cắt ("gọi bạn 9h mai"): chắc chắn là ngày mai
      const prev = (/([\p{L}]+)$/u.exec(before)?.[1] ?? "").toLowerCase();
      // Sát ngay trước giờ ("đón bà mai 15h") thì là ngày mai dù đứng sau từ chỉ người, giống bộ đọc nhắc việc; "với (chị) mai" vẫn là tên.
      if (!NAME_BEFORE_MAI.has(prev) || (MAI_THEN_TIME.test(s.slice(end)) && !WITH_PERSON.test(before))) return [i, end];
    } else if (before === "" && !/^\s+\p{Lu}/u.test(s.slice(end))) return [i, end];
  }
  return null;
}

const WD_FULL: Record<string, number> = {
  "chủ nhật": 0, "chu nhat": 0, cn: 0, sunday: 0, "thứ hai": 1, "thu hai": 1, "thứ 2": 1, "thu 2": 1, monday: 1, "thứ ba": 2, "thu ba": 2, "thứ 3": 2, "thu 3": 2, tuesday: 2,
  "thứ tư": 3, "thu tu": 3, "thứ 4": 3, "thu 4": 3, wednesday: 3, "thứ năm": 4, "thu nam": 4, "thứ 5": 4, "thu 5": 4, thursday: 4,
  "thứ sáu": 5, "thu sau": 5, "thứ 6": 5, "thu 6": 5, friday: 5, "thứ bảy": 6, "thu bay": 6, "thứ 7": 6, "thu 7": 6, saturday: 6,
  t2: 1, t3: 2, t4: 3, t5: 4, t6: 5, t7: 6,
};
/** Viết tắt tiếng Anh trùng chữ Việt không dấu ("dat mon an", "sat"): chỉ nhận khi giao diện tiếng Anh hoặc đứng sau on/next/this. */
const WD_ABBR: Record<string, number> = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const WEEK_NEXT = "(?:tuần\\s+(?:sau|tới)|tuan\\s+(?:sau|toi)|next\\s+week)", WEEK_THIS = "(?:tuần\\s+này|tuan\\s+nay|this\\s+week)";
const alt = (o: Record<string, number>) => Object.keys(o).sort((a, b) => b.length - a.length).map((k) => k.replace(" ", "\\s+")).join("|");
const WEEKDAY = rx(`${B}(?:(?:(${WEEK_NEXT})|(${WEEK_THIS}))\\s+)?(?:(next|this|coming|on)\\s+)?(?:(${alt(WD_FULL)})|(${alt(WD_ABBR)}))${E}(?:\\s+(?:(${WEEK_NEXT})|(${WEEK_THIS}))${E})?`, "giu");
/** Thứ đứng sát một ngày đã rõ ("thứ 6 25/12", "mai thứ 5"): chỉ là lời nhắc lại, bỏ khỏi tiêu đề. */
const WD_ECHO = [rx(`${B}(?:${alt(WD_FULL)})${E}\\s*[,(]?\\s*(?=${D})`), rx(`(?<=${D}\\s*[,(]?\\s*)${B}(?:${alt(WD_FULL)})${E}\\)?`)];

const MONTHS_EN = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)";
const EN_MD = rx(`${B}${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?${E}(?!:|\\s*(?:am|pm|h)${E})`);
const EN_DM = rx(`${B}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?(?:,?\\s*(\\d{4}))?${E}`);
const DMY_TEXT = rx(`${B}(?:(?:ngày|ngay|mùng|mung|mồng|mong)\\s+)?(\\d{1,2})\\s+(?:tháng|thang)\\s+(\\d{1,2})(?:\\s+(?:năm|nam)\\s+(\\d{4}))?${E}(?![/:])`);
const DOM = rx(`${B}(?:ngày|ngay|mùng|mung|mồng|mong)\\s+(\\d{1,2})${E}(?![:/]|\\s*(?:giờ|gio|h|phút|phut)${E})(?:\\s+(?:tháng|thang)\\s+(?:(sau|tới|toi)|(?:này|nay))${E}|(?!\\s*(?:tháng|thang)${E}))`);
/** "ngày 25-2", "28.12", "28-12-2026". Không có chữ "ngày" thì phải đứng sát giờ (xem findDate). */
const DM_SEP = /(?<![\p{L}\p{N}/.:-])((?:ngày|ngay|mùng|mung|mồng|mong)\s+)?(\d{1,2})([-.])(\d{1,2})(?:\3(\d{4}))?(?![\p{L}\p{N}/:]|[.-]\d)/iu;
const ISO = /(?<![\p{L}\p{N}/.:-])(\d{4})-(\d{1,2})-(\d{1,2})(?![\p{N}/:]|[.-]\d)/u;
/** "bản 2.1", "chương 1-2": số đánh mục, không phải ngày. */
const NUMBERING = /(?:^|[^\p{L}])(?:bản|ban|version|ver|chương|chuong|phần|phan|mục|muc|phòng|phong|điều|dieu|bài|bai|tầng|tang|tổ|to|nhóm|nhom|lớp|lop|số|so)\s*$/iu;
/** "3 ngày nữa", "sau 2 tuần", "in 3 days". */
const REL_DAYS = rx(`${B}(?:(?:sau|in)\\s+(\\d{1,3})\\s*(ngày|ngay|hôm|days?|tuần|tuan|weeks?)(?:\\s+(?:nữa|nua))?|(\\d{1,3})\\s*(ngày|ngay|hôm|days?|tuần|tuan|weeks?)\\s+(?:nữa|nua))${E}`);
const PARTS_VI = "sáng|sang|trưa|trua|chiều|chieu|tối|toi|đêm|dem";

interface DateFound { date: Date; span: Span; order?: "dm" | "md"; ambiguous?: boolean; part?: Part; today?: boolean }

function findDate(s: string, now: Date, lang: "vi" | "en", hasTime: boolean): DateFound | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const daysIn = (y: number, mm: number) => new Date(y, mm, 0).getDate();
  /** Ngày phải CÓ THẬT trong lịch ("31/2" không tràn sang tháng sau). Không nêu năm: lần xuất hiện kế tiếp (29/2 → năm nhuận gần nhất). */
  const real = (dd: number, mm: number, y?: number): Date | null => {
    if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return null;
    if (y !== undefined) return dd <= daysIn(y, mm) ? new Date(y, mm - 1, dd) : null;
    for (let k = now.getFullYear(); k <= now.getFullYear() + 8; k++) { const d = new Date(k, mm - 1, dd); if (dd <= daysIn(k, mm) && d >= today) return d; }
    return null;
  };

  let m = rx(`${B}(?:(?:ngày|ngay)\\s+(?:mốt|mot|kia)|day\\s+after\\s+tomorrow)${E}`).exec(s)
    // "mốt" đứng riêng cũng có nghĩa thời trang: chỉ là ngày kia khi sát giờ hoặc sau chữ chỉ buổi.
    ?? rx(`(?<=(?:${PARTS_VI}|${T})\\s+)mốt${E}|${B}mốt(?=\\s+${T})`).exec(s);
  if (m) return { date: day(2), span: spanOf(m) };
  m = rx(`${B}(?:ngày\\s+mai|ngay\\s+mai|tomorrow|tmr)${E}`).exec(s);
  if (m) return { date: day(1), span: spanOf(m) };
  const mai = findMai(s);
  if (mai) return { date: day(1), span: mai };
  // "nay" đứng riêng ("hiện nay", tên "Nay") không phải ngày: chỉ "hôm nay"/"today", hoặc ngay sau giờ/buổi ("tối nay", "8 giờ tối nay").
  m = rx(`${B}(?:hôm\\s+nay|hom\\s+nay|today|(tonight))${E}`).exec(s) ?? rx(`(?<=(?:${B}(?:${PARTS_VI})|${T})\\s+)nay${E}`, "u").exec(s);
  if (m) return { date: day(0), span: spanOf(m), today: true, ...(m[1] ? { part: "toi" as const } : {}) };

  m = REL_DAYS.exec(s);
  if (m) return { date: day(+(m[1] ?? m[3])! * (/^(tuần|tuan|week)/i.test((m[2] ?? m[4])!) ? 7 : 1)), span: spanOf(m) };
  /** Hai số a, b viết liền: thứ tự ưa thích theo ngôn ngữ giao diện; chỉ một thứ tự hợp lệ (13/4, 4/13) thì dùng thứ tự đó. */
  const pair = (a: number, b: number, y: number | undefined, span: Span): DateFound | null => {
    const dm = real(a, b, y), md = real(b, a, y);
    const order: "dm" | "md" | null = lang === "en" ? (md ? "md" : dm ? "dm" : null) : dm ? "dm" : md ? "md" : null;
    return order ? { date: (order === "dm" ? dm : md)!, span, order, ambiguous: a !== b && !!dm && !!md } : null;
  };

  m = ISO.exec(s);
  if (m) { const d = real(+m[3]!, +m[2]!, +m[1]!); if (d) return { date: d, span: spanOf(m) }; }
  m = DMY_TEXT.exec(s);
  if (m) { const d = real(+m[1]!, +m[2]!, m[3] ? +m[3] : undefined); return d ? { date: d, span: spanOf(m) } : null; }
  m = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/.exec(s);
  if (m) {
    const found = pair(+m[1]!, +m[2]!, m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : undefined, spanOf(m));
    if (found) return found;
  }
  m = DM_SEP.exec(s);
  if (m) {
    const [from, to] = spanOf(m), before = s.slice(0, from), a = +m[2]!, b = +m[4]!;
    const nearTime = rx(`${T}\\s*,?\\s*$`).test(before) || rx(`^\\s*,?\\s*(?:(?:lúc|luc|vào|vao)\\s+)?${T}`).test(s.slice(to));
    // Dấu chấm với hai số nhỏ ("2.1") thường là số phiên bản.
    if (m[1] || (nearTime && !NUMBERING.test(before) && (m[3] === "-" || a > 12 || m[4]!.length === 2))) {
      const found = pair(a, b, m[5] ? +m[5] : undefined, [from, to]);
      if (found) return found;
    }
  }
  m = DOM.exec(s);
  if (m) {
    const dd = +m[1]!;
    // Chưa nói tháng: lần tới có ngày đó (hôm nay tính là chưa qua). "tháng sau": đúng tháng kế tiếp.
    for (let k = m[2] ? 1 : 0; k <= (m[2] ? 1 : 12); k++) {
      const first = new Date(now.getFullYear(), now.getMonth() + k, 1), d = new Date(first.getFullYear(), first.getMonth(), dd);
      if (dd >= 1 && dd <= daysIn(first.getFullYear(), first.getMonth() + 1) && d >= today) return { date: d, span: spanOf(m) };
    }
  }
  if (lang === "en") {
    const md = EN_MD.exec(s), dmEn = md ? null : EN_DM.exec(s), hit = md ?? dmEn;
    if (hit) {
      const mm = MONTHS_EN.indexOf((md ? hit[1]! : hit[2]!).slice(0, 3).toLowerCase()) + 1;
      const d = real(+(md ? hit[2]! : hit[1]!), mm, hit[3] ? +hit[3] : undefined);
      if (d) return { date: d, span: spanOf(hit) };
    }
  }
  for (const w of s.matchAll(WEEKDAY)) {
    const key = (w[4] ?? w[5])!.toLowerCase().replace(/\s+/g, " ");
    if (w[5]) {
      // "thu" trần là tiếng Việt ("thu tiền"): chỉ là thứ Năm khi đi sau "on"… hoặc sát một số ("thu 3pm"; giờ đã cắt thì còn dấu).
      const beforeTime = rx(`^\\s+[\\d${T}]`).test(s.slice(w.index + w[0].length));
      if (!w[3] && !(key === "thu" ? beforeTime : lang === "en")) continue;
    }
    if (/^t[2-7]$/.test(key) && /(?:sân bay|san bay|nhà ga|nha ga|ga|terminal)\s*$/iu.test(s.slice(0, w.index))) continue;
    const wd = w[4] ? WD_FULL[key]! : WD_ABBR[key]!;
    const inWeek = ((wd + 6) % 7) - ((now.getDay() + 6) % 7); // tuần bắt đầu từ thứ Hai
    const offset = w[1] || w[6] ? inWeek + 7 : w[2] || w[7] ? (inWeek < 0 ? inWeek + 7 : inWeek) : (wd - now.getDay() + 7) % 7 || 7;
    return { date: day(offset), span: [w.index, w.index + w[0].length] };
  }
  // "9h tuần sau" (không nêu thứ): cùng thứ của tuần sau. Không có giờ thì để nguyên trong tiêu đề vì chưa rõ ngày nào.
  m = hasTime ? rx(`${B}${WEEK_NEXT}${E}`).exec(s) : null;
  return m ? { date: day(7), span: spanOf(m) } : null;
}

/* ───────────────────────────── Ghép lại ───────────────────────────── */

const PREP = "(?:vào\\s+lúc|vao\\s+luc|lúc|luc|vào|vao|hôm|hom|ngày|ngay|từ|tu|khoảng|khoang|tầm|tam|at|on|from|by)";
/** Buổi đứng ngay trước giờ. "toi"/"sang" không dấu trước giờ quá dễ là "tôi"/"sang" nên không nhận. */
const PART_BEFORE_TIME = rx(`${B}(?:(?:buổi|buoi)\\s+)?(sáng|trưa|trua|chiều|chieu|tối|đêm|dem)\\s*,?\\s*(?:${PREP}\\s+)?(?=${T})`);
const PART_BEFORE_DATE = rx(`${B}(?:(?:buổi|buoi)\\s+)?(${PARTS_VI})\\s*,?\\s*(?:${PREP}\\s+)?(?=${D})`);
const PART_AFTER_DATE = rx(`(?<=${D}\\s*,?\\s*)(?:(?:buổi|buoi)\\s+)?(${PARTS_VI}|morning|afternoon|evening|night)${E}`);
/** "ăn tối", "cơm trưa", "ca đêm": chữ chỉ buổi là một phần của tên việc, vẫn dùng để hiểu giờ nhưng giữ trong tiêu đề. */
const KEEPS_PART = /(?:^|[^\p{L}\p{N}])(?:ăn|an|cơm|com|bữa|bua|tiệc|tiec|chợ|cho|lớp|lop|ca|nghỉ|ngủ|trà|phim|trực)\s*$/iu;

/**
 * "họp nhóm 3pm ngày mai 45 phút" → { title: "họp nhóm", date, time: "15:00", durationMin: 45 }.
 * Không nêu ngày: hôm nay, hoặc ngày mai nếu giờ đó đã qua. `now` truyền vào (test được).
 */
export function parseEventDraft(text: string, now: Date, opts: EventParseOptions = {}): EventDraftFields {
  const lang = opts.lang === "en" ? "en" : "vi";
  let s = ` ${text.normalize("NFC").replace(/[\u0001-\u0004]/g, " ").trim()} `;
  const accented = /[^\u0000-\u007f]/.test(s);
  const cut = (span: Span, mark: string) => { s = `${s.slice(0, span[0])} ${mark} ${s.slice(span[1])}`; };

  let date: DateFound | null = null, time = "", durationMin = 0;
  const rel = findRelative(s);
  if (rel && !findTime(s.slice(0, rel.span[0]) + s.slice(rel.span[1]), accented)) {
    const at = new Date(now.getTime() + rel.min * 60_000);
    date = { date: at, span: rel.span };
    time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
    cut(rel.span, T);
  }

  const hourDur = findHourDuration(s);
  if (hourDur) { durationMin = hourDur.min; cut(hourDur.span, X); }

  if (!date) {
    const found = findTime(s, accented);
    if (found) cut(found.span, T);
    date = findDate(s, now, lang, !!found);
    if (date) { cut(date.span, D); for (const re of WD_ECHO) s = s.replace(re, " "); }
    if (found) {
      const { start, end } = found;
      let m = PART_BEFORE_TIME.exec(s) ?? PART_BEFORE_DATE.exec(s) ?? PART_AFTER_DATE.exec(s);
      // "9h, 3h chiều mai": "chiều" đã thuộc về giờ sát nó, không áp sang giờ đang đọc.
      const other = findClock(s, accented);
      if (m && other?.part && m.index >= other.span[0] && m.index < other.span[1]) m = null;
      const part = date?.part ?? partOf(m?.[1]);
      if (part && !start.fixed) { const r = applyPart(start.h, part); start.h = r.h; start.nextDay = r.nextDay; start.part = part; }
      // "2h-4h chiều", "3-4pm": buổi nói ở giờ kết thúc dùng cho cả giờ bắt đầu, miễn bắt đầu vẫn trước kết thúc ("10h-2h chiều" giữ 10h).
      else if (!start.fixed && end?.fixed && (end.part || end.ap === "pm")) {
        const h = end.part ? applyPart(start.h, end.part).h : start.h < 12 ? start.h + 12 : start.h;
        if (h * 60 + start.mi < minutesOf(end)) start.h = h;
      }
      if (m && !KEEPS_PART.test(s.slice(0, m.index))) s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length);
      const at = minutesOf(start);
      time = `${pad(Math.floor(at / 60))}:${pad(at % 60)}`;
      if (end && !durationMin) durationMin = rangeMinutes(start, end) ?? 0;
      const base = date?.date ?? new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const past = at < now.getHours() * 60 + now.getMinutes();
      // Nửa đêm thuộc ngày hôm sau; "2h đêm nay" lúc tối là rạng sáng mai; không nêu ngày mà giờ đã qua thì là ngày mai.
      const shift = start.nextDay || (past && (!date || (date.today && start.part === "dem" && start.h < 6))) ? 1 : 0;
      date = { ...(date ?? { span: found.span }), date: new Date(base.getFullYear(), base.getMonth(), base.getDate() + shift) };
    }
  }
  if (!durationMin) { const d = findMinuteDuration(s); if (d) { durationMin = d.min; cut(d.span, X); } }

  const prep = rx(`${B}${PREP}\\s*[,:]?\\s*(?=${MARK})`, "giu"), punct = rx(`\\s*[,;:–—-]+\\s*(?=${MARK})|(?<=${MARK}\\s*)(?:[,;:–—-]+|\\.(?=\\s))`, "gu");
  // "họp 9h - phòng 2": gạch nối hai phần của tiêu đề thì giữ; chỉ bỏ gạch thừa ở đầu, cuối hoặc cạnh ngày giờ khác.
  s = s.replace(rx(`(?<=[\\p{L}\\p{N}])\\s*${MARK}[\\s${T}${D}${X}]*[–—-]\\s+(?=[\\p{L}\\p{N}])`, "gu"), " \u0004 ");
  for (let prev = ""; prev !== s;) { prev = s; s = s.replace(punct, " ").replace(prep, " "); }
  const title = s.replace(rx(`\\([\\s${T}${D}${X}]*\\)`, "gu"), " ").replace(/[\u0001-\u0003]/g, " ").replace(/\u0004/g, "-").replace(/\s+/g, " ").trim();
  return {
    title, date: date ? ymd(date.date) : "", time, durationMin: durationMin || 30,
    ...(date?.order ? { dateOrder: date.order, dateAmbiguous: date.ambiguous === true } : {}),
  };
}

export const eventFieldsToRecord = (f: EventDraftFields): Record<string, string> => ({ title: f.title, date: f.date, time: f.time, durationMin: String(f.durationMin) });

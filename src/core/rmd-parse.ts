/**
 * Lời nhắc M8 (Prompt 12.2): phân tích câu tự nhiên TIẾNG VIỆT + ANH thành Reminder (văn bản + điều kiện kích hoạt). THUẦN:
 * không đọc đồng hồ (nhận `now`), không đọc múi giờ máy (nhận `zone`), không bao giờ ném lỗi, không dùng vị trí.
 *
 * Bảo đảm (có test thuộc tính):
 *  - trigger `time` luôn có `at` hữu hạn và > now (giờ đã qua trong ngày → ngày hôm sau, kèm ghi chú nói rõ);
 *  - mơ hồ sáng/chiều (không nói rõ) → chọn giờ sắp tới gần nhất, `confidence` hạ xuống "medium" kèm ghi chú để giao diện xác nhận lại;
 *  - điều kiện duy nhất theo ngữ cảnh là MỞ ỨNG DỤNG (tên tiến trình). Câu nói về nơi chốn ("khi tôi đến công ty", "when I get home")
 *    bị TỪ CHỐI bằng thông báo rõ ràng, không có chế độ vị trí.
 * Thiết kế: chuẩn hóa chuỗi bỏ dấu nhưng GIỮ NGUYÊN ĐỘ DÀI để cắt từng đoạn (giờ, ngày, lặp, ứng dụng) ra khỏi câu gốc; phần còn lại là nội dung nhắc.
 */
import type { ReminderTrigger } from "./m8-types";
import { resolveApp } from "./rmd-apps";
import { daysInMonth, fixedZone, localZone, type Zone } from "./rmd-time";

export type { Zone } from "./rmd-time";
export { fixedZone, localZone };

export interface Bilingual { vi: string; en: string }
export type ParseConfidence = "high" | "medium" | "low";
export type ParseNoteCode =
  | "ampm-guess" | "past-rolled" | "default-time" | "date-rolled" | "weekly-once" | "interval-once" | "app-guess" | "time-ignored" | "year-guess";
export interface ParseNote extends Bilingual { code: ParseNoteCode; level: "medium" | "low" }
export type ParseFailCode = "empty" | "too-long" | "location" | "no-trigger" | "invalid-time" | "unknown-app" | "internal";

export interface ParseOk {
  ok: true;
  text: string;
  trigger: ReminderTrigger;
  repeat: "once" | "daily" | "weekdays";
  confidence: ParseConfidence;
  /** Mọi điều cần người dùng xem lại (rỗng khi chắc chắn). */
  notes: ParseNote[];
  /** Ghi chú quan trọng nhất (notes[0]) để hiện nhanh. */
  note?: ParseNote;
  /** true khi confidence ≠ "high": giao diện phải xác nhận lại trước khi lưu. */
  needsConfirm: boolean;
  /** Ngôn ngữ câu gõ (để chọn câu mặc định). */
  lang: "vi" | "en";
}
export interface ParseFail { ok: false; code: ParseFailCode; message: Bilingual }
export type ParseResult = ParseOk | ParseFail;
export interface ParseOptions { now: number; zone?: Zone }

export const MAX_PARSE_CHARS = 500;
export const MAX_REMINDER_TEXT = 200;
/** Xa nhất cho phép đặt trước. */
export const MAX_AHEAD_MS = 5 * 365 * 86_400_000;

const FAIL: Record<ParseFailCode, Bilingual> = {
  empty: { vi: "Hãy gõ nội dung nhắc, ví dụ “nhắc tôi 3 giờ chiều gọi khách”.", en: "Type a reminder, for example “remind me at 3pm to call the client”." },
  "too-long": { vi: `Câu quá dài (tối đa ${MAX_PARSE_CHARS} ký tự).`, en: `That is too long (at most ${MAX_PARSE_CHARS} characters).` },
  location: {
    vi: "Agent Island không nhắc theo vị trí. Bạn có thể đặt nhắc theo giờ (“nhắc tôi 5 giờ chiều …”) hoặc khi mở một ứng dụng (“nhắc khi tôi mở VS Code …”).",
    en: "Agent Island does not use location for reminders. You can set a time (“remind me at 5pm …”) or an app trigger (“remind me when I open VS Code …”).",
  },
  "no-trigger": {
    vi: "Chưa thấy giờ hoặc ứng dụng nào. Ví dụ: “nhắc tôi 3 giờ chiều họp”, “sau 20 phút”, “mỗi ngày 7h”, “nhắc khi tôi mở Excel”.",
    en: "No time or app found. Examples: “remind me at 3pm”, “in 20 minutes”, “every day 7am”, “remind me when I open Excel”.",
  },
  "invalid-time": { vi: "Không hiểu mốc thời gian này (giờ, ngày hoặc khoảng cách không hợp lệ hay quá xa).", en: "That time is not valid (bad hour, date or too far ahead)." },
  "unknown-app": { vi: "Chưa nhận ra ứng dụng này. Hãy gõ tên tiến trình, ví dụ notepad.exe.", en: "App not recognised. Type the process name, for example notepad.exe." },
  internal: { vi: "Không phân tích được câu này.", en: "Could not parse that sentence." },
};
const fail = (code: ParseFailCode, extra?: Bilingual): ParseFail => ({ ok: false, code, message: extra ?? FAIL[code] });

// ───────────────────────── Chuẩn hóa giữ độ dài ─────────────────────────

/** Bỏ dấu + chữ thường, mỗi điểm mã giữ nguyên số đơn vị UTF-16 (để chỉ số khớp với chuỗi gốc). */
function foldKeep(s: string): string {
  let out = "";
  for (const ch of s) {
    let r = ch === "đ" || ch === "Đ" ? "d" : ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    r = r.toLowerCase();
    if (r.length !== ch.length) { const l = ch.toLowerCase(); r = l.length === ch.length ? l : ch; }
    out += r;
  }
  return out;
}

const B = String.raw`(?<![a-z0-9])`;
const E = String.raw`(?![a-z0-9])`;
const PRE = String.raw`(?:(?:vao luc|truoc luc|truoc|vao|luc|at|around|khoang|tam|by|before|until)\s+)?`;

// ───────────────────────── Biểu thức chính quy ─────────────────────────
const LEAD_RE = new RegExp(String.raw`^\s*(?:(?:lam on|vui long|xin|hay|please|pls|can you|could you)\s+)?(?:nhac(?:\s+nho)?|dat\s+(?:loi\s+)?nhac|hen\s+gio|nho|remind|set\s+(?:a\s+|an\s+)?(?:reminder|alarm)|reminder|remember|add\s+(?:a\s+)?reminder)(?:\s+(?:toi|minh|em|anh|chi|giup|ho|dum|cho|me|us|vao))*${E}`);

const APP_VI = String.raw`(?:khi|luc|moi khi|moi lan|bat cu khi nao|bat ky khi nao|ngay khi|sau khi|he|lan toi|lan sau)\s+(?:(?:toi|minh|em|anh|chi|ban)\s+)?(?:(?:vua|lai|sap|dang|se)\s+)?(?:mo|bat|chay|khoi dong|khoi chay|vao|dung|su dung|bat dau dung|bat dau)\s+`;
const APP_EN = String.raw`(?:when|whenever|once|next time|every time|as soon as|after)\s+(?:i|we)\s+(?:(?:next|just|first|will|'ll)\s+)?(?:open|opens|launch|launches|start|starts|run|runs|use|uses|fire up|switch to|go to|log into|log in to|login to|get into|am using|'m using)\s+`;
const APP_INTRO_RE = new RegExp(`${B}(?:${APP_VI}|${APP_EN})((?:[a-z0-9][a-z0-9._+'\\-]*)(?:\\s+[a-z0-9][a-z0-9._+'\\-]*){0,4})`);
const APP_OPENS_RE = new RegExp(`${B}(?:khi|when|whenever|once)\\s+((?:[a-z0-9][a-z0-9._+\\-]*)(?:\\s+[a-z0-9][a-z0-9._+\\-]*){0,3}?)\\s+(?:duoc\\s+)?(?:mo|chay|khoi dong|opens|launches|starts|runs|is opened|is launched)${E}`);

const PLACES = String.raw`(?:cong ty|nha|van phong|truong|co quan|lop hoc|lop|sieu thi|san bay|ga|benh vien|cho|cua hang|quan|tiem|trung tam|noi lam viec|phong gym|phong tap|home|house|work|office|school|campus|airport|station|gym|store|shop|mall|hospital|apartment|hotel|restaurant|cafe|city|town|building|class|university|the office|the gym|supermarket|market|grocery|bank|pharmacy|park|library|cinema|museum|clinic|parking|ngan hang|cong vien|thu vien|hieu thuoc|nha ga|ben xe)`;
const LOC_KEYWORD_RE = new RegExp(`${B}(?:vi tri|dinh vi|gps|geofence|geo-fence|geolocation|location|nearby|gan day|gan nha|gan cong ty|near\\s+(?:the\\s+)?${PLACES})${E}`);
const LOC_INTRO = String.raw`(?:khi|luc|neu|ngay khi|moi khi|bat cu khi nao|when|whenever|once|if|as soon as|after i|before i|until i)`;
const LOC_ARRIVE_RE = new RegExp(`${B}${LOC_INTRO}\\s+(?:(?:i|we|toi|minh|em|anh|chi|ban)\\s*)?(?:(?:am|are|'m|just|vua|sap|dang|get|got|gets|arrive|arrives|reach|reaches|leave|leaves|left|enter|enters|come|comes|go|going|walk|walking|di|den|toi|ve|roi|ra khoi|ra|ghe|o|tai|co mat|vao|tan|at|in|to|into|from|the|home)\\s+){1,4}(?:${PLACES}|home)${E}`);
const LOC_BARE_RE = new RegExp(`${B}${LOC_INTRO}\\s+(?:(?:toi|minh|em|anh|chi|ban|i|we)\\s+)?(?:vua\\s+|sap\\s+)?(?:ve|den|toi|roi|arrive|leave|get home|am home|home)\\s*(?:[,.;!?]|$)`);

const DAYPART_WORDS = "sang|trua|chieu|toi|dem|morning|afternoon|evening|night";
const NUM = String.raw`\d+(?:[.,]\d+)?|nua|mot|hai|ba|bon|nam|sau|bay|tam|chin|muoi|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|half`;
const UNIT = String.raw`giay|sec|secs|second|seconds|s|phut|min|mins|minute|minutes|p|tieng|gio|hours?|hrs?|h|ngay|days?|d|tuan|weeks?`;
const PIECE = new RegExp(String.raw`(${NUM})\s*(${UNIT})(?![a-z0-9])(?:\s*(ruoi)(?![a-z]))?(?:\s+(?:and\s+)?(?:a\s+)?(half)(?![a-z]))?`, "y");
const INTRO_REL = new RegExp(`${B}(?<!tuan\\s)(?<!thu\\s)(?:sau|trong|in|after|within)\\s+`, "g");
const HALF_HOUR = /(?<![a-z0-9])(?:half\s+(?:an?\s+)?(?:hour|hr)|nua\s+(?:tieng|gio))(?![a-z])/;

const T_AMPM = new RegExp(`(?<![a-z0-9:.])${PRE}(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?)(?![a-z0-9])`);
const T_CLOCK = new RegExp(`(?<![a-z0-9:.])${PRE}(\\d{1,2}):(\\d{2})(?::\\d{2})?(?![0-9:])`);
const T_VI_H = new RegExp(`(?<![a-z0-9:.])${PRE}(\\d{1,2})\\s*(?:h|gio)(?![a-z])(?:\\s*(?:(\\d{1,2})(?![0-9:])(?:\\s*(?:phut|p)(?![a-z]))?|(ruoi)(?![a-z])|kem\\s*(\\d{1,2})(?![0-9:])(?:\\s*(?:phut|p)(?![a-z]))?))?`);
/** "half past 3 pm" = 15:30 (chữ "half past" thuộc về giờ, không để sót vào nội dung). */
const T_HALF_PAST = new RegExp(`(?<![a-z0-9:.])${PRE}half\\s+past\\s+(\\d{1,2})(?:\\s*(a\\.?m\\.?|p\\.?m\\.?))?(?![a-z0-9:])`);
const T_OCLOCK = /(?<![a-z0-9:.])(\d{1,2})\s*o'?clock(?![a-z])/;
const T_AT_NUM = /(?<![a-z0-9])(?:at|@)\s*(\d{1,2})(?::(\d{2}))?(?![0-9:])(?!\s*(?:h|gio|min|hours?|hrs?|minutes?|days?|%))/;
const T_WORD = /(?<![a-z0-9])(noon|midday|midnight|nua dem)(?![a-z])/;

const D_DMY_TEXT = /(?<![a-z0-9/])ngay\s*(\d{1,2})\s*thang\s*(\d{1,2})(?:\s*nam\s*(\d{2,4}))?(?![0-9:])/;
const D_SLASH = /(?<![a-z0-9/.:-])(?:ngay\s*)?(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?(?![0-9:/])/;
const D_DOM = /(?<![a-z0-9/])ngay\s*(\d{1,2})(?![0-9:/]|\s*thang|\s*(?:h|gio|phut|p)(?![a-z]))/;
const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec";
const D_EN_MD = new RegExp(`${B}(?:on\\s+)?(?:the\\s+)?(${MONTHS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?(?![0-9:]|\\s*(?:am|pm|a\\.m|p\\.m|h|gio)(?![a-z]))`);
const D_EN_DM = new RegExp(`${B}(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS})\\.?(?:,?\\s*(\\d{4}))?${E}`);

const WD_VI = new RegExp(`${B}(?:(tuan sau|tuan toi|tuan nay)\\s+)?(?:(?:vao|ngay|vao ngay)\\s+)?(?:thu\\s*(hai|ba|tu|nam|sau|bay|[2-7])|chu\\s*nhat)${E}(?:\\s+(tuan sau|tuan toi|tuan nay))?`);
const WEEK_THIS = new RegExp(`${B}(?:tuan nay|this week)${E}`);
const WD_EN = new RegExp(`${B}(?:(next|this|coming|on)\\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?![a-z])`);
const WD_EN_ABBR = new RegExp(`${B}(next|this|coming|on)\\s+(mon|tues?|wed|thur?s?|fri|sat|sun)(?![a-z])`);
const NEXT_WEEK = new RegExp(`${B}(?:(?:next|following)\\s+week|tuan sau|tuan toi)${E}`);

const DW_FULL = new RegExp(`${B}(hom nay|ngay mai|ngay mot|ngay kia|day after tomorrow|tomorrow|tmrw|tmr|today|tonight|tonite)${E}`);
const DW_COMP = new RegExp(`${B}(?:(sang|trua|chieu|toi|dem)\\s+(nay|mai|mot|kia)|(nay|mai)\\s+(?:vao\\s+)?(?:buoi\\s+)?(sang|trua|chieu|toi|dem))${E}`);
/** "this morning/afternoon/evening": buổi của HÔM NAY (đứng một mình vẫn là điều kiện thời gian hợp lệ). */
const DW_THIS = new RegExp(`${B}this\\s+(morning|afternoon|evening)${E}`);
const DW_MAI = new RegExp(`${B}mai${E}`);
const DAYPART_RE = new RegExp(`${B}(?:vao\\s+)?(?:buoi\\s+)?(?:(?:in the|at|this)\\s+)?(${DAYPART_WORDS})${E}`, "g");

const REC_DAILY = new RegExp(`${B}(?:moi ngay|hang ngay|ngay nao cung|moi buoi|every\\s?day|everyday|daily|each day)${E}`);
const REC_WEEKDAYS = new RegExp(`${B}(?:cac ngay trong tuan|nhung ngay trong tuan|ngay thuong|cac ngay lam viec|moi ngay lam viec|ngay lam viec|tu thu\\s*(?:hai|2)\\s*(?:den|toi|-)\\s*thu\\s*(?:sau|6)|thu\\s*2\\s*-\\s*thu\\s*6|(?:on\\s+|every\\s+)?week\\s?days?|every\\s+work\\s?day|work\\s?days|monday to friday|mon-fri)${E}`);
const REC_DAYPART = new RegExp(`${B}(?:moi|hang|every)\\s+(sang|trua|chieu|toi|dem|morning|afternoon|evening|night)${E}`);
const REC_WEEKLY = new RegExp(`${B}(?:moi|hang|vao moi|every)\\s+(?=thu\\s*(?:hai|ba|tu|nam|sau|bay|[2-7])|chu\\s*nhat|monday|tuesday|wednesday|thursday|friday|saturday|sunday)`);
const REC_INTERVAL = new RegExp(`${B}(?:moi|every)\\s+(?=(?:${NUM})\\s*(?:${UNIT})${E})`);

const STOP_EDGE = new Set(["la", "rang", "de", "to", "that", "about", "for", "thi", "hay", "va", "and", "then", "vao", "luc", "at", "on", "by", "nhe", "nha", "ha", "please", "giup", "ho", "dum", "ve", "nua", "tu", "from", "the", "a", "an", "of", "in", "sau", "trong"]);

/**
 * Chữ CÓ DẤU trùng từ đệm sau khi bỏ dấu ("nhà" ~ "nha", "răng" ~ "rằng", "ăn" ~ "an", "Hà" ~ "hả") là nội dung thật, không được cắt.
 * Mỗi từ đệm tiếng Việt chỉ bị cắt khi gõ đúng dấu này, hoặc gõ không dấu.
 */
const STOP_ACCENTED = new Set(["là", "rằng", "để", "thì", "hãy", "và", "vào", "lúc", "nhé", "hả", "giúp", "hộ", "dùm", "về", "nữa", "từ"]);
/** Câu tiếng Việt gõ không dấu: các chữ này thường là danh từ/động từ (nhà, Hà, ăn, hồ), giữ lại cho chắc. */
const STOP_VI_PLAIN_KEEP = new Set(["ha", "an", "ho"]);
/** "về nhà", "về quê": động từ, khác "nhắc về cuộc họp". */
const VE_PLACE = new Set(["nha", "que", "nuoc", "som", "truong", "phong", "cong", "ky", "ktx"]);

const DEFAULT_HOUR: Record<string, number> = { sang: 8, morning: 8, trua: 12, chieu: 15, afternoon: 15, toi: 20, evening: 20, night: 21, dem: 22 };
const UNIT_MS = (u: string): number => {
  if (/^(giay|sec|secs|second|seconds|s)$/.test(u)) return 1000;
  if (/^(phut|min|mins|minute|minutes|p)$/.test(u)) return 60_000;
  if (/^(tieng|gio|hour|hours|hr|hrs|h)$/.test(u)) return 3_600_000;
  if (/^(ngay|day|days|d)$/.test(u)) return 86_400_000;
  return 604_800_000;
};
const WORD_NUM: Record<string, number> = { nua: 0.5, half: 0.5, mot: 1, a: 1, an: 1, one: 1, hai: 2, two: 2, ba: 3, three: 3, bon: 4, four: 4, nam: 5, five: 5, sau: 6, six: 6, bay: 7, seven: 7, tam: 8, eight: 8, chin: 9, nine: 9, muoi: 10, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };
const MONTH_NUM = (m: string): number => ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m.slice(0, 3)) + 1;
const DOW_VI: Record<string, number> = { hai: 1, ba: 2, tu: 3, nam: 4, sau: 5, bay: 6, "2": 1, "3": 2, "4": 3, "5": 4, "6": 5, "7": 6 };
const DOW_EN = (w: string): number => ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(w.slice(0, 3));

type DateSpec =
  | { kind: "offset"; n: number }
  | { kind: "weekday"; dow: number; q: "plain" | "this" | "next" | "nextweek" }
  | { kind: "dom"; d: number; mo?: number; y?: number }
  | { kind: "nextweek" };
interface TimeTok { h: number; mi: number; mer?: "am" | "pm"; lz: boolean; word?: "noon" | "midnight" }
type Dp = "sang" | "trua" | "chieu" | "toi" | "dem";

const DP_NORM = (w: string): Dp => (({ morning: "sang", afternoon: "chieu", evening: "toi", night: "dem", sang: "sang", trua: "trua", chieu: "chieu", toi: "toi", dem: "dem" }) as Record<string, Dp>)[w] ?? "sang";

const note = (code: ParseNoteCode, level: "medium" | "low", vi: string, en: string): ParseNote => ({ code, level, vi, en });

// ───────────────────────── Phân tích ─────────────────────────

export function parseReminder(input: unknown, opts: ParseOptions): ParseResult {
  try {
    return parseInner(input, opts);
  } catch {
    return fail("internal");
  }
}

function parseInner(input: unknown, opts: ParseOptions): ParseResult {
  if (typeof input !== "string") return fail("empty");
  const now = opts.now;
  if (!Number.isFinite(now)) return fail("internal");
  const z = opts.zone ?? localZone;
  const orig = input.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!orig) return fail("empty");
  if (orig.length > MAX_PARSE_CHARS) return fail("too-long");

  const F = foldKeep(orig);
  let W = F;
  const used: boolean[] = new Array(F.length).fill(false);
  const core: boolean[] = new Array(F.length).fill(false);
  const notes: ParseNote[] = [];

  const blank = (a: number, b: number, isCore: boolean) => {
    W = W.slice(0, a) + " ".repeat(b - a) + W.slice(b);
    for (let i = a; i < b; i++) { used[i] = true; if (isCore) core[i] = true; }
  };
  const take = (re: RegExp, isCore = true): RegExpExecArray | null => {
    const m = re.exec(W);
    if (!m) return null;
    blank(m.index, m.index + m[0].length, isCore);
    return m;
  };
  const origAt = (a: number, b: number) => orig.slice(a, b).toLowerCase();
  const adjacentCore = (a: number, b: number): boolean => {
    let i = a - 1; while (i >= 0 && W[i] === " " && !core[i]) i--;
    if (i >= 0 && core[i]) return true;
    let j = b; while (j < W.length && W[j] === " " && !core[j]) j++;
    return j < W.length && !!core[j];
  };

  const viMarks = /[ăâêôơưđ]|[áàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i.test(orig) || /(?<![a-z])(nhac|gio|phut|tieng|mai|ngay|moi|khi|tuan|sang|chieu|trua|hom|cac|mo|nua)(?![a-z])/.test(F);
  const lang: "vi" | "en" = viMarks ? "vi" : "en";

  // 1) Lời dẫn "nhắc tôi", "remind me to"
  {
    const lead = LEAD_RE.exec(W);
    if (lead) {
      // "tôi" (đại từ) và "tối" (buổi) cùng thành "toi" khi bỏ dấu: không để lời dẫn nuốt chữ "tối" đứng sau ("nhắc tôi tối mai 8h").
      let end = lead.index + lead[0].length;
      while (/\stoi$/.test(W.slice(0, end)) && origAt(end - 3, end) === "tối") end -= 3;
      blank(lead.index, end, false);
    }
  }

  // 2) Điều kiện theo ứng dụng (động từ mở/chạy ở giữa nên không thể là vị trí)
  let appTrigger: { exe: string; guess: boolean } | undefined;
  const appFail = detectApp();
  if (appFail) return appFail;

  function detectApp(): ParseFail | undefined {
    const m = APP_INTRO_RE.exec(W);
    if (m) {
      const phrase = m[1] ?? "";
      const words = phrase.split(" ");
      const start = m.index + m[0].length - phrase.length;
      let picked = 0; let res = resolveApp("");
      for (let k = Math.min(5, words.length); k >= 1; k--) {
        const r = resolveApp(words.slice(0, k).join(" "));
        if (r.kind === "alias" || r.kind === "exe") { picked = k; res = r; break; }
      }
      if (!picked) {
        const w0 = words[0] ?? "";
        const stop = ["thi", "de", "va", "roi", "nhe", "nha", "to", "then", "and", "that", "so", "please", "the", "my", "a", "an", "ung", "app"];
        const r = stop.includes(w0) ? resolveApp("") : resolveApp(w0);
        if (r.kind === "guess") { picked = 1; res = r; }
        else {
          const shown = orig.slice(start, start + Math.min(40, phrase.length)).trim();
          return fail("unknown-app", { vi: `Chưa nhận ra ứng dụng “${shown}”. Hãy gõ tên tiến trình, ví dụ notepad.exe.`, en: `App “${shown}” not recognised. Type the process name, for example notepad.exe.` });
        }
      }
      const end = start + words.slice(0, picked).join(" ").length;
      blank(m.index, end, true);
      appTrigger = res.kind === "alias" ? { exe: res.app.exe, guess: false } : { exe: (res as { exe: string }).exe, guess: res.kind === "guess" };
      return undefined;
    }
    const o = APP_OPENS_RE.exec(W);
    if (o) {
      const r = resolveApp(o[1] ?? "");
      if (r.kind === "alias" || r.kind === "exe") {
        blank(o.index, o.index + o[0].length, true);
        appTrigger = { exe: r.kind === "alias" ? r.app.exe : r.exe, guess: false };
        return undefined;
      }
    }
    // Không có động từ mở ứng dụng: kiểm tra nơi chốn → từ chối.
    if (LOC_KEYWORD_RE.test(W) || LOC_ARRIVE_RE.test(W) || LOC_BARE_RE.test(W)) return fail("location");
    return undefined;
  }

  // 3) Thành phần thời gian
  let repeat: "once" | "daily" | "weekdays" = "once";
  let weekly = false;
  let intervalMs: number | undefined;
  let relMs: number | undefined;
  let dateSpec: DateSpec | undefined;
  let time: TimeTok | undefined;
  let dp: Dp | undefined;
  let dpWord: string | undefined;

  if (take(REC_WEEKDAYS)) repeat = "weekdays";
  else if (take(REC_DAILY)) repeat = "daily";
  else {
    const rd = take(REC_DAYPART);
    if (rd) { repeat = "daily"; dp = DP_NORM(rd[1] ?? "sang"); dpWord = rd[1]; }
  }
  if (repeat === "once") {
    if (take(REC_WEEKLY)) weekly = true;
    else {
      const ri = REC_INTERVAL.exec(W);
      if (ri) {
        const parsed = parseChain(W, ri.index + ri[0].length);
        if (parsed) { blank(ri.index, parsed.end, true); intervalMs = parsed.ms; }
      }
    }
  }

  // Khoảng thời gian tương đối
  if (intervalMs !== undefined) relMs = intervalMs;
  else if (!weekly) relMs = findRelative();
  function findRelative(): number | undefined {
    INTRO_REL.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INTRO_REL.exec(W))) {
      const p = parseChain(W, m.index + m[0].length);
      if (p && !/^\s*(?:sang|trua|chieu|toi|dem|am|pm|a\.m|p\.m)(?![a-z])/.test(W.slice(p.end))) {
        blank(m.index, p.end, true);
        const tail = /^\s*(?:nua|from now|later)(?![a-z])/.exec(W.slice(p.end));
        if (tail) blank(p.end, p.end + tail[0].length, true);
        return p.ms;
      }
    }
    // dạng "20 phút nữa", "2 hours from now"
    const re = new RegExp(`${B}(?:${NUM})\\s*(?:${UNIT})${E}|${HALF_HOUR.source}`, "g");
    while ((m = re.exec(W))) {
      const p = parseChain(W, m.index);
      if (!p) continue;
      const tail = /^\s*(?:nua|from now|later|tu bay gio)(?![a-z])/.exec(W.slice(p.end));
      if (tail) { blank(m.index, p.end + tail[0].length, true); return p.ms; }
    }
    return undefined;
  }

  // Ngày cụ thể
  {
    let m: RegExpExecArray | null;
    if ((m = take(D_DMY_TEXT))) dateSpec = { kind: "dom", d: +(m[1] ?? 0), mo: +(m[2] ?? 0), y: year(m[3]) };
    else if ((m = take(D_SLASH))) dateSpec = { kind: "dom", d: +(m[1] ?? 0), mo: +(m[2] ?? 0), y: year(m[3]) };
    else if ((m = take(D_EN_DM))) dateSpec = { kind: "dom", d: +(m[1] ?? 0), mo: MONTH_NUM(m[2] ?? ""), y: year(m[3]) };
    else if ((m = take(D_EN_MD))) dateSpec = { kind: "dom", d: +(m[2] ?? 0), mo: MONTH_NUM(m[1] ?? ""), y: year(m[3]) };
    else if ((m = take(D_DOM))) dateSpec = { kind: "dom", d: +(m[1] ?? 0) };
  }
  // Thứ trong tuần
  if (!dateSpec) {
    let m: RegExpExecArray | null;
    if ((m = take(WD_VI))) {
      const wk = (m[1] ?? m[3] ?? "");
      const dow = m[2] ? (DOW_VI[m[2]] ?? 1) : 0;
      dateSpec = { kind: "weekday", dow, q: wk === "tuan sau" || wk === "tuan toi" ? "nextweek" : wk === "tuan nay" ? "this" : "plain" };
    } else if ((m = take(WD_EN))) {
      const q = m[1] ?? "";
      dateSpec = { kind: "weekday", dow: DOW_EN(m[2] ?? ""), q: q === "next" || q === "coming" ? "next" : q === "this" ? "this" : "plain" };
    } else if ((m = take(WD_EN_ABBR))) {
      const q = m[1] ?? "";
      dateSpec = { kind: "weekday", dow: DOW_EN(m[2] ?? ""), q: q === "next" || q === "coming" ? "next" : q === "this" ? "this" : "plain" };
    }
  }
  // "thứ ba 9h30 tuần sau/tuần này", "tuesday 9am next week": cụm tuần đứng cách thứ bởi giờ vẫn thuộc về thứ (không bị bỏ rơi hay nuốt mất nghĩa).
  if (take(NEXT_WEEK)) {
    if (!dateSpec) dateSpec = { kind: "nextweek" };
    else if (dateSpec.kind === "weekday" && dateSpec.q === "plain") dateSpec = { ...dateSpec, q: "nextweek" };
  } else if (dateSpec?.kind === "weekday" && dateSpec.q === "plain" && take(WEEK_THIS)) dateSpec = { ...dateSpec, q: "this" };

  // Giờ trong ngày
  if (relMs === undefined) time = findTime();
  else if (intervalMs === undefined && !dateSpec && relMs > 0 && relMs % 86_400_000 === 0) {
    // "sau 3 ngày lúc 9h", "in 2 days at 9am": khoảng chẵn ngày kèm giờ trong ngày → ngày đó, đúng giờ ấy (không bỏ mất giờ).
    const t = findTime();
    if (t) { time = t; dateSpec = { kind: "offset", n: relMs / 86_400_000 }; relMs = undefined; }
  }
  function findTime(): TimeTok | undefined {
    let m: RegExpExecArray | null;
    if ((m = take(T_HALF_PAST))) return { h: +(m[1] ?? 0), mi: 30, mer: m[2] ? (/^a/.test(m[2]) ? "am" : "pm") : undefined, lz: false };
    if ((m = take(T_AMPM))) return { h: +(m[1] ?? 0), mi: +(m[2] ?? 0), mer: /^a/.test(m[3] ?? "") ? "am" : "pm", lz: false };
    if ((m = take(T_CLOCK))) return { h: +(m[1] ?? 0), mi: +(m[2] ?? 0), lz: /^0\d/.test(m[1] ?? "") };
    if ((m = take(T_VI_H))) {
      let h = +(m[1] ?? 0); let mi = 0;
      if (m[2] !== undefined) mi = +m[2];
      else if (m[3]) mi = 30;
      else if (m[4] !== undefined) { mi = 60 - +m[4]; h -= 1; if (mi === 60) { mi = 0; h += 1; } }
      return { h, mi, lz: /^0\d/.test(m[1] ?? "") };
    }
    if ((m = take(T_OCLOCK))) return { h: +(m[1] ?? 0), mi: 0, lz: false };
    if ((m = take(T_AT_NUM))) return { h: +(m[1] ?? 0), mi: +(m[2] ?? 0), lz: /^0\d/.test(m[1] ?? "") };
    if ((m = take(T_WORD))) return /midnight|nua dem/.test(m[1] ?? "") ? { h: 0, mi: 0, lz: false, word: "midnight" } : { h: 12, mi: 0, lz: false, word: "noon" };
    return undefined;
  }

  // Từ chỉ ngày
  let m2: RegExpExecArray | null;
  if ((m2 = take(DW_COMP))) {
    const part = m2[1] ?? m2[4]; const dayw = m2[2] ?? m2[3];
    if (part) { dp = DP_NORM(part); dpWord = part; }
    dateSpec = dateSpec ?? { kind: "offset", n: dayw === "mai" ? 1 : dayw === "mot" || dayw === "kia" ? 2 : 0 };
  } else if ((m2 = take(DW_FULL))) {
    const w = m2[1] ?? "";
    if (!dateSpec) dateSpec = { kind: "offset", n: /^(ngay mai|tomorrow|tmrw|tmr)$/.test(w) ? 1 : /^(ngay mot|ngay kia|day after tomorrow)$/.test(w) ? 2 : 0 };
    if (/^(tonight|tonite)$/.test(w) && !dp) { dp = "toi"; dpWord = "tonight"; }
  } else if ((m2 = take(DW_THIS))) {
    if (!dp) { dp = DP_NORM(m2[1] ?? "morning"); dpWord = m2[1]; }
    dateSpec = dateSpec ?? { kind: "offset", n: 0 };
  }
  if (!dateSpec || dateSpec.kind !== "offset") {
    const mm = DW_MAI.exec(W);
    if (mm && orig[mm.index] === "m" && adjacentCore(mm.index, mm.index + 3) && !dateSpec) {
      blank(mm.index, mm.index + 3, true);
      dateSpec = { kind: "offset", n: 1 };
    }
  }

  // Buổi trong ngày (chỉ khi dính liền giờ / ngày, tránh nhầm "tôi", "đem")
  if (!dp) {
    DAYPART_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = DAYPART_RE.exec(W))) {
      const word = m[1] ?? "";
      const wStart = m.index + m[0].length - word.length;
      const o = origAt(wStart, wStart + word.length);
      if (o === "tôi" || o === "đem") continue;
      if (!adjacentCore(m.index, m.index + m[0].length)) continue;
      blank(m.index, m.index + m[0].length, true);
      dp = DP_NORM(word); dpWord = word;
      break;
    }
  }

  // 4) Kết quả theo ứng dụng
  if (appTrigger) {
    const hadTime = relMs !== undefined || time !== undefined || dateSpec !== undefined || repeat !== "once";
    if (hadTime) notes.push(note("time-ignored", "low", "Câu có cả giờ lẫn ứng dụng; chỉ giữ điều kiện mở ứng dụng, đã bỏ phần giờ.", "The sentence has both a time and an app; only the app trigger is kept."));
    if (appTrigger.guess) notes.push(note("app-guess", "low", `Không có trong danh sách ứng dụng quen thuộc; sẽ chờ tiến trình “${appTrigger.exe}”. Kiểm tra tên rồi xác nhận.`, `Not a known app; will wait for process “${appTrigger.exe}”. Check the name and confirm.`));
    return finish({ kind: "app", app: appTrigger.exe }, "once");
  }

  // 5) Kết quả theo giờ
  if (relMs !== undefined) {
    if (relMs <= 0 || relMs > MAX_AHEAD_MS) return fail("invalid-time");
    if (intervalMs !== undefined) notes.push(note("interval-once", "medium", "Chưa hỗ trợ lặp theo khoảng giờ/phút; chỉ nhắc MỘT lần sau khoảng này.", "Interval repeats are not supported; this reminds ONCE after that delay."));
    return finish({ kind: "time", at: now + relMs }, "once");
  }

  const hasAnyDate = dateSpec !== undefined;
  if (!time && !hasAnyDate && !dp && repeat === "once") return fail("no-trigger");
  if (!time && !hasAnyDate && !dp && repeat !== "once") { /* "mỗi ngày uống thuốc": giờ mặc định */ }

  // Giờ
  let h: number, mi: number, ambiguous = false;
  if (time) {
    if (time.mi < 0 || time.mi > 59 || time.h < 0 || time.h > 24 || (time.h === 24 && time.mi !== 0)) return fail("invalid-time");
    mi = time.mi;
    if (time.mer) {
      if (time.h < 1 || time.h > 12) return fail("invalid-time");
      h = time.mer === "am" ? time.h % 12 : (time.h % 12) + 12;
    } else if (time.word === "midnight") { h = 0; }
    else if (time.word === "noon") { h = 12; }
    else if (dp && time.h >= 1 && time.h <= 12) h = applyDp(time.h, dp);
    else if (time.h === 24) h = 0;
    else { h = time.h; ambiguous = !time.lz && h >= 1 && h <= 12; }
  } else {
    h = DEFAULT_HOUR[dp ?? ""] ?? 9; mi = 0;
    notes.push(note("default-time", "medium",
      `Bạn chưa nói giờ cụ thể; dùng ${String(h).padStart(2, "0")}:00${dpWord ? ` (${dpWord})` : ""} mặc định.`,
      `No exact time given; using the default ${String(h).padStart(2, "0")}:00.`));
  }

  const np = z.parts(now);
  const dayAt = (n: number, hh: number, mm: number) => z.make(np.y, np.mo, np.d + n, hh, mm);
  const pm = (hh: number) => (hh >= 1 && hh <= 6 ? hh + 12 : hh); // 1–6 → chiều, 7–11 → sáng, 12 → trưa
  const fmtHM = (hh: number, mm: number) => `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  const ampmNote = (hh: number, mm: number) => note("ampm-guess", "medium",
    `Bạn chưa nói sáng hay chiều; chọn ${fmtHM(hh, mm)}. Nếu muốn giờ khác hãy ghi rõ “sáng/chiều” hoặc dùng 24 giờ (ví dụ 15:30).`,
    `AM/PM not specified; picked ${fmtHM(hh, mm)}. Say “am/pm” or use 24-hour time (for example 15:30) to change it.`);
  const rolled = () => note("past-rolled", "medium", "Giờ này hôm nay đã qua nên nhắc vào hôm sau.", "That time has already passed today, so it is set for the next day.");

  let at: number;
  const hours = ambiguous ? [h % 12, (h % 12) + 12] : [h];

  if (repeat !== "once") {
    // Lặp mỗi ngày / ngày trong tuần: giờ mơ hồ chọn theo thói quen (7–11 sáng, 1–6 chiều) vì "gần nhất" sẽ lệch hẳn ý định lặp.
    let hh = h;
    if (ambiguous) { hh = pm(h); notes.push(ampmNote(hh, mi)); }
    let n = 0;
    at = dayAt(0, hh, mi);
    while ((at <= now || (repeat === "weekdays" && isWeekend(z, at))) && n < 14) { n++; at = dayAt(n, hh, mi); }
    return finishTime(at, repeat);
  }

  if (!dateSpec || (dateSpec.kind === "offset" && dateSpec.n === 0)) {
    const cands: number[] = [];
    for (const hh of hours) for (const n of [0, 1]) { const c = dayAt(n, hh, mi); if (c > now) cands.push(c); }
    if (!cands.length) return fail("invalid-time");
    at = Math.min(...cands);
    const p = z.parts(at);
    if (ambiguous) notes.push(ampmNote(p.h, p.mi));
    if (p.d !== np.d || p.mo !== np.mo) notes.push(rolled());
    return finishTime(at, "once");
  }

  const hh = ambiguous ? pm(h) : h;
  if (ambiguous) notes.push(ampmNote(hh, mi));
  const s = dateSpec;
  if (s.kind === "offset") at = dayAt(s.n, hh, mi);
  else if (s.kind === "nextweek") at = dayAt(7, hh, mi);
  else if (s.kind === "weekday") {
    const cur = np.dow; const sinceMon = (cur + 6) % 7; const target = (s.dow + 6) % 7;
    let n: number;
    if (s.q === "nextweek") n = 7 - sinceMon + target;
    else if (s.q === "this") n = target - sinceMon;
    else if (s.q === "next") n = ((s.dow - cur + 7) % 7) || 7;
    else n = (s.dow - cur + 7) % 7;
    at = dayAt(n, hh, mi);
    if (at <= now) { at = dayAt(n + 7, hh, mi); notes.push(weekly ? rolled() : note("past-rolled", "medium", "Mốc này đã qua nên chuyển sang tuần sau.", "That moment has passed, so it moves to next week.")); }
  } else {
    const d = s.d; const mo = s.mo;
    if (d < 1 || d > 31 || (mo !== undefined && (mo < 1 || mo > 12))) return fail("invalid-time");
    if (mo === undefined) {
      let y = np.y, mn = np.mo, found = 0;
      for (let i = 0; i < 14 && !found; i++) {
        if (d <= daysInMonth(y, mn)) { const c = z.make(y, mn, d, hh, mi); if (c > now) found = c; }
        mn++; if (mn > 12) { mn = 1; y++; }
      }
      if (!found) return fail("invalid-time");
      at = found;
    } else {
      let y = s.y ?? np.y;
      if (d > daysInMonth(y, mo)) return fail("invalid-time");
      at = z.make(y, mo, d, hh, mi);
      if (at <= now) {
        if (s.y !== undefined) return fail("invalid-time");
        y += 1;
        if (d > daysInMonth(y, mo)) return fail("invalid-time");
        at = z.make(y, mo, d, hh, mi);
        notes.push(note("date-rolled", "low", "Ngày này năm nay đã qua nên đặt sang năm sau.", "That date has already passed this year, so it is set for next year."));
      } else if (s.y === undefined && at > now + 330 * 86_400_000) {
        notes.push(note("year-guess", "medium", "Kiểm tra lại ngày: còn rất lâu mới tới.", "Double-check the date: it is far away."));
      }
    }
  }
  if (weekly) notes.push(note("weekly-once", "medium", "Chưa hỗ trợ lặp hàng tuần; chỉ nhắc MỘT lần vào lần tới.", "Weekly repeats are not supported; this reminds ONCE, on the next such day."));
  return finishTime(at, "once");

  // ───── hàm phụ ─────
  function finishTime(atMs: number, rep: "once" | "daily" | "weekdays"): ParseResult {
    if (!Number.isFinite(atMs) || atMs <= now || atMs > now + MAX_AHEAD_MS) return fail("invalid-time");
    return finish({ kind: "time", at: atMs }, rep);
  }
  function finish(trigger: ReminderTrigger, rep: "once" | "daily" | "weekdays"): ParseResult {
    const text = leftoverText() || (lang === "vi" ? "Lời nhắc" : "Reminder");
    const confidence: ParseConfidence = notes.some((n) => n.level === "low") ? "low" : notes.length ? "medium" : "high";
    const ok: ParseOk = { ok: true, text, trigger, repeat: rep, confidence, notes, needsConfirm: confidence !== "high", lang };
    if (notes[0]) ok.note = notes[0];
    return ok;
  }

  function leftoverText(): string {
    let s = "";
    for (let i = 0; i < orig.length; i++) s += used[i] ? " " : orig[i];
    const words = s.split(/\s+/).filter(Boolean);
    const key = (w: string) => foldKeep(w).replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
    const accented = foldKeep(orig) !== orig.toLowerCase();
    const filler = (w: string, next?: string): boolean => {
      const k = key(w);
      if (k === "") return true;
      if (!STOP_EDGE.has(k)) return false;
      const bare = w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (k === "ve") return next !== undefined && !VE_PLACE.has(key(next)) && (bare === "ve" || bare === "về");
      if (bare !== k) return STOP_ACCENTED.has(bare);
      if (lang === "vi" && STOP_VI_PLAIN_KEEP.has(k)) return false;
      return k !== "nha" || accented; // "dong tien nha" gõ không dấu: "nhà"
    };
    while (words.length && filler(words[0]!, words[1] ?? "")) words.shift();
    while (words.length && filler(words[words.length - 1]!)) words.pop();
    let out = words.join(" ").replace(/^[\s,.:;\-–—]+|[\s,.:;\-–—]+$/g, "");
    if (out.length > MAX_REMINDER_TEXT) out = out.slice(0, MAX_REMINDER_TEXT).trimEnd();
    return out;
  }
}

function applyDp(h: number, dp: Dp): number {
  switch (dp) {
    case "sang": return h === 12 ? 0 : h;
    case "trua": return h >= 1 && h <= 4 ? h + 12 : h;
    case "chieu": return h === 12 ? 12 : h < 12 ? h + 12 : h;
    case "toi": return h === 12 ? 0 : h < 12 ? h + 12 : h;
    case "dem": return h === 12 ? 0 : h >= 7 && h <= 11 ? h + 12 : h;
  }
}

function isWeekend(z: Zone, at: number): boolean { const w = z.parts(at).dow; return w === 0 || w === 6; }

function year(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const n = +s;
  return s.length <= 2 ? 2000 + n : n;
}

/** Đọc chuỗi "(số đơn vị)+" từ vị trí `from` của `s`. */
function parseChain(s: string, from: number): { ms: number; end: number } | undefined {
  let pos = from; let end = from; let total = 0; let count = 0;
  const hh = HALF_HOUR.exec(s.slice(pos));
  if (hh && hh.index === 0) return { ms: 1_800_000, end: pos + hh[0].length };
  for (let i = 0; i < 6; i++) {
    PIECE.lastIndex = pos;
    const m = PIECE.exec(s);
    if (!m) break;
    const numStr = m[1] ?? ""; const unit = m[2] ?? "";
    if (unit.length === 1 && !/^\d/.test(numStr)) break;
    let n = /^\d/.test(numStr) ? parseFloat(numStr.replace(",", ".")) : WORD_NUM[numStr];
    if (n === undefined || !Number.isFinite(n)) break;
    if (m[3] || m[4]) n += 0.5;
    total += n * UNIT_MS(unit); count++;
    pos = end = m.index + m[0].length;
    const sep = /^\s*(?:va|and|,)?\s*(?=(?:\d|nua|an?\s|one|two|three|half))/.exec(s.slice(pos));
    if (!sep) break;
    pos += sep[0].length;
  }
  if (!count || !(total > 0)) return undefined;
  return { ms: Math.round(total), end };
}

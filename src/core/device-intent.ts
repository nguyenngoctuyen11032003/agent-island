/**
 * Lệnh nhạc / âm lượng / độ sáng / micro bằng lời — THUẦN. `parseDeviceIntent` chỉ nhận khi TOÀN BỘ câu là một lệnh rõ ("dừng nhạc lại", "tăng âm lượng
 * lên 60 phần trăm") → làm ngay, không gọi mô hình. Câu nhiều vế hay mơ hồ ("to lên chút") → null, mô hình hiểu theo ngữ cảnh.
 * Gõ không dấu ("tat nhac") và số viết bằng chữ ("sáu mươi phần trăm") cũng nhận; chỗ bỏ dấu rồi thành hai nghĩa ("dung nhac" = dừng nhạc / đừng nhắc) thì không.
 * Không có Wi-Fi/Bluetooth/máy bay ở đây: ngắt mạng là trợ lý mất luôn đường trả lời.
 */
import { isToned, patternFor, plainVi } from "./vi-plain";

export type DeviceWhat = "media" | "volume" | "brightness" | "sound" | "mic";
export type DeviceDo = "play" | "pause" | "next" | "prev" | "up" | "down" | "set" | "mute" | "unmute";
export interface DeviceAction { type: "device"; what: DeviceWhat; do: DeviceDo; /** 0–100, chỉ với `set`; với up/down là bước đổi (mặc định 10). */ value?: number }

const ALLOWED: Record<DeviceWhat, readonly DeviceDo[]> = {
  media: ["play", "pause", "next", "prev"], volume: ["up", "down", "set"], brightness: ["up", "down", "set"], sound: ["mute", "unmute"], mic: ["mute", "unmute"],
};
export const DEVICE_STEP = 10;

/** Kiểm đề xuất thô. null = không hợp lệ. */
export function checkDevice(r: Record<string, unknown>): DeviceAction | null {
  const what = r.what as DeviceWhat, act = r.do as DeviceDo;
  if (typeof what !== "string" || !Object.hasOwn(ALLOWED, what) || !ALLOWED[what].includes(act)) return null;
  if (what !== "volume" && what !== "brightness") return { type: "device", what, do: act };
  if (r.value === undefined || r.value === null) return act === "set" ? null : { type: "device", what, do: act };
  const v = Number(r.value);
  return Number.isFinite(v) && v >= 0 && v <= 100 ? { type: "device", what, do: act, value: Math.round(v) } : null;
}

export function describeDevice(a: DeviceAction, vi: boolean): string {
  const v = a.value !== undefined ? ` ${a.value}%` : "";
  if (a.what === "media") return { play: vi ? "Phát tiếp nhạc" : "Resume playback", pause: vi ? "Tạm dừng nhạc" : "Pause playback", next: vi ? "Chuyển bài tiếp theo" : "Next track", prev: vi ? "Về bài trước" : "Previous track" }[a.do as "play"];
  if (a.what === "sound") return a.do === "mute" ? (vi ? "Tắt tiếng máy" : "Mute sound") : vi ? "Bật tiếng máy" : "Unmute sound";
  if (a.what === "mic") return a.do === "mute" ? (vi ? "Tắt micro" : "Mute microphone") : vi ? "Bật micro" : "Unmute microphone";
  const n = a.what === "volume" ? (vi ? "âm lượng" : "volume") : vi ? "độ sáng" : "brightness";
  return a.do === "set" ? (vi ? `Đặt ${n}${v}` : `Set ${n} to${v}`) : a.do === "up" ? (vi ? `Tăng ${n}${v}` : `Turn ${n} up${v}`) : vi ? `Giảm ${n}${v}` : `Turn ${n} down${v}`;
}

const word = (alts: string): RegExp => new RegExp(`(?:^|[^\\p{L}])(?:${alts})(?:[^\\p{L}]|$)`, "iu");
/** Thứ được nói tới, và HƯỚNG muốn đổi: "tắt mic" không cho phép bật mic, "nhạc to quá" là muốn nhỏ đi. */
const NOUN: Record<DeviceWhat, RegExp> = {
  media: word("nhạc|bài|bài hát|bản nhạc|video|phim|clip|podcast|music|song|track|playback"),
  volume: word("âm lượng|âm thanh|loa|nhạc|volume|sound|music|louder|quieter|tiếng(?= (?:to|nhỏ|lớn|bé|lên|xuống|máy|quá))"),
  brightness: word("độ sáng|ánh sáng|màn hình|sáng|chói|brightness|screen|brighter|dimmer|dim"),
  sound: word("tiếng|âm thanh|loa|im|im lặng|mute|unmute|sound|silence|audio"),
  mic: word("mic|micro|míc|mi cro|microphone"),
};
const LOUD = word("(?:to|lớn|ồn|inh) (?:quá|thế|vậy)|ồn|too loud");
const QUIET = word("(?:nhỏ|bé) (?:quá|thế|vậy)|không nghe (?:thấy|rõ)|too quiet");
const GLARE = word("chói|sáng (?:quá|thế|vậy)|too bright");
const DARK = word("tối (?:quá|thế|vậy)|too dark");
const UP = word("tăng|lên|to|lớn|sáng hơn|sáng lên|hết cỡ|tối đa|up|louder|higher|brighter|max|maximum|raise|increase");
const DOWN = word("giảm|hạ|xuống|bớt|nhỏ|bé|tối bớt|tối đi|tối lại|dịu|down|quieter|lower|dimmer|dim|decrease|reduce");
const MOST = word("hết cỡ|tối đa|hết mức|max|maximum|full");
const PUT = word("đặt|để|chỉnh|cho|còn|mức|set|âm lượng|độ sáng|volume|brightness");
const LEAST = word("nhỏ nhất|thấp nhất|tối thiểu|min|minimum");
const DOES: Partial<Record<DeviceDo, RegExp>> = {
  play: word("phát|tiếp|tiếp tục|bật|mở|play|resume|continue|unpause"), pause: word("dừng|ngừng|ngưng|tắt|im|pause|stop"),
  next: word("tiếp|sau|khác|đổi|chuyển|qua|bỏ qua|next|skip|change"), prev: word("trước|quay lại|previous|back|last"),
  mute: word("tắt|im|im lặng|ngắt|mute|silence|off"), unmute: word("bật|mở|unmute|on"),
};
/** Người dùng có thật sự nhờ đúng việc này (đúng thứ, đúng hướng, đúng con số) không. */
export const deviceGrounded = (a: DeviceAction, said: readonly string[]): boolean => said.some((raw) => {
  const s = raw.normalize("NFC"), re$ = patternFor(s), has = (re: RegExp): boolean => re$(re).test(s);
  if (!has(NOUN[a.what])) return false;
  const does = DOES[a.do];
  if (does) return has(does);
  const vol = a.what === "volume";
  const down = has(vol ? LOUD : GLARE), up = has(vol ? QUIET : DARK);
  const number = a.value !== undefined && (new RegExp(`(?:^|\\D)${a.value}(?:\\D|$)`).test(s) || spokenNumbers(s).includes(a.value));
  if (a.do === "set") return (number && (has(UP) || has(DOWN) || has(PUT))) || (a.value === 100 && has(MOST)) || ((a.value ?? 100) <= 10 && has(LEAST));
  if (a.value !== undefined && a.value > 30 && !number) return false;
  return a.do === "down" ? down || (!up && has(DOWN)) : up || (!down && has(UP));
});

const LEAD = /^(?:à|ờ|ừ|ok|oke|okay|này|ê|hey|thôi|bạn ơi|bạn|em ơi|em|trợ lý|hãy|làm ơn|please|giúp mình|giúp tôi|cho mình|cho tôi|can you|could you)[ ,]+/;
const TAIL = /[ ,]+(?:đi|nhé|nha|nhá|ạ|nào|luôn|ngay|giúp mình|giúp tôi|cho mình|cho tôi|giùm|dùm|với|hộ mình|một chút|một tí|một xíu|chút|tí|xíu|please|now|a bit|a little|for me)$/;
const SONG = "(?:cái )?(?:nhạc|bài hát|bài nhạc|bản nhạc|bài này|bài|video|phim)";
const MEDIA: Array<[RegExp, DeviceDo, "vi" | "en"]> = [
  [new RegExp(`^(?:tạm )?(?:dừng|ngừng|ngưng|tắt)(?: phát)? ${SONG}(?: này)?(?: lại)?$`), "pause", "vi"],
  [new RegExp(`^(?:phát|chạy|bật|mở|nghe) (?:tiếp|lại) ${SONG}?$|^(?:phát|bật|nghe) ${SONG} (?:tiếp|lại)$|^phát tiếp$|^tiếp tục (?:phát|nghe)(?: ${SONG})?$`), "play", "vi"],
  [/^(?:chuyển|qua|sang|bỏ qua|phát|mở|bật|nghe|next)(?: sang| qua)? (?:bài|bài hát|video) (?:tiếp theo|tiếp|kế tiếp|kế|sau|khác)$|^(?:chuyển|qua|next|đổi) bài(?: hát)?$|^đổi (?:sang )?bài(?: hát)? khác$|^bỏ qua bài(?: hát)?(?: này)?$/, "next", "vi"],
  [/^(?:quay lại|quay về|về|trở lại|phát|mở|nghe)(?: lại)? (?:bài|bài hát) trước(?: đó)?$/, "prev", "vi"],
  [/^(?:pause|stop)(?: the)? (?:music|song|video|playback)$/, "pause", "en"],
  [/^(?:resume|continue|unpause)(?: the)? (?:music|song|video|playback)$/, "play", "en"],
  [/^(?:next|skip)(?: the| this)? (?:song|track|video)$/, "next", "en"],
  [/^previous (?:song|track|video)$/, "prev", "en"],
];
const VOL = "(?:âm lượng|âm thanh|tiếng|loa|volume)(?: (?:máy|máy tính|loa))?";
const LIGHT = "(?:độ sáng|ánh sáng)(?: màn hình)?|màn hình";
const SOUND_OFF = /^(?:tắt|ngắt) (?:tiếng|âm thanh|loa)(?: máy| máy tính)?$/;
const SOUND_ON = /^(?:bật|mở)(?: lại)? (?:tiếng|âm thanh|loa)(?: máy| máy tính)?(?: lại| lên)?$/;
const MIC = /^(tắt|bật|mở|mute|unmute)(?: lại)?(?: the| my)? (?:mic|micro|míc|microphone)(?: lại| lên)?$/;
const up = (name: string): RegExp => new RegExp(`^(?:tăng|vặn to|vặn lớn)(?: thêm)? (?:${name})(?: (?:lên|thêm|to lên))?$|^(?:cho |vặn |chỉnh )?(?:${name}) (?:to|lớn|cao|sáng)(?: (?:lên|hơn|thêm))+$`);
const down = (name: string): RegExp => new RegExp(`^(?:giảm|hạ|vặn nhỏ)(?: bớt)? (?:${name})(?: (?:xuống|bớt|đi|lại))?$|^(?:cho |vặn |chỉnh )?(?:${name}) (?:nhỏ|bé|thấp|tối|dịu)(?: (?:lại|xuống|hơn|bớt|đi))+$`);
const TURN_UP = { volume: up(VOL), brightness: up(LIGHT) }, TURN_DOWN = { volume: down(VOL), brightness: down(LIGHT) };
/** Tên gọi đủ rõ để đi với một con số ("màn hình 2", "loa 2" là thiết bị thứ hai, không phải mức). */
const LEVEL: Record<"volume" | "brightness", string> = { volume: "âm lượng|volume", brightness: "độ sáng|brightness" };
const NUM = "(\\d{1,3}) ?(?:%|phần trăm|percent)?";

/** "giảm âm lượng xuống 40", "tăng độ sáng thêm 20", "volume down by 10", "âm lượng 45". Số lớn không rõ là bước hay mức ("giảm âm lượng 50") → null. */
function levelCommand(s: string, what: "volume" | "brightness", f: Fold): { act: DeviceDo; value: number; lang: "vi" | "en" } | null {
  const name = f(`(?:${LEVEL[what]})(?: (?:màn hình|máy|loa))?`);
  const en = new RegExp(`^(?:set|turn|put|make)?(?: the)? ?(?:volume|brightness)(?: (up|down))?(?: (to|at|by))? ${NUM}$|^turn (up|down) the (?:volume|brightness)(?: (to|by))? ${NUM}$`).exec(s);
  if (en && s.includes(what)) {
    const dir = en[1] ?? en[4], how = en[2] ?? en[5], v = Number(en[3] ?? en[6]);
    if (how === "to" || how === "at" || (!dir && !how)) return { act: "set", value: v, lang: "en" };
    return dir ? { act: dir as DeviceDo, value: v, lang: "en" } : null;
  }
  const vi = new RegExp(`^${f("(tăng|giảm|hạ|vặn|chỉnh|đặt|để|cho)?(?: (thêm|bớt))?")} ?${name}${f("((?: (?:lên|xuống|còn|thành|ở mức|mức|tới|đến|là))*)(?: (thêm|bớt))?")} ${f(NUM)}$`).exec(s);
  if (!vi) return null;
  const [, verb, more1, to, more2, n] = vi;
  const value = Number(n), up = verb === f("tăng"), down = verb === f("giảm") || verb === f("hạ");
  if (more1 || more2) return up || down ? { act: down ? "down" : "up", value, lang: "vi" } : null;
  if (to || (!up && !down)) return { act: "set", value, lang: "vi" };
  return value <= 30 ? { act: down ? "down" : "up", value, lang: "vi" } : null;
}

/* ---- gõ không dấu ---- */
type Fold = (pattern: string) => string;
const same: Fold = (p) => p;
/** Bỏ dấu là mất nghĩa: "dung nhac" (dừng nhạc / đừng nhắc), "tang loa" (tăng / tặng), "ve bai truoc" (về / vẽ). */
const TWO_WAY = /^(?:dung|ve) |^tang loa|^(?:cho )?anh sang /;

/* ---- số viết bằng chữ ---- */
const VI_DIGIT: Record<string, number> = { "một": 1, "mốt": 1, "hai": 2, "ba": 3, "bốn": 4, "tư": 4, "năm": 5, "lăm": 5, "nhăm": 5, "sáu": 6, "bảy": 7, "bẩy": 7, "tám": 8, "chín": 9 };
const EN_ONES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const EN_TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** "sáu mươi" → 60, "hai lăm" → 25, "twenty five" → 25. Không phải một số trọn vẹn trong 0–100 → null. */
function wordNumber(ws: readonly string[], f: Fold): number | null {
  const digit = (w: string | undefined): number | undefined => (w === undefined ? undefined : Object.entries(VI_DIGIT).find(([k]) => f(k) === w)?.[1]);
  const [a, b, c] = ws, n = ws.length, d = digit(a), unit = digit(n === 3 ? c : b);
  if (n === 1) return a === f("mười") ? 10 : a === f("trăm") ? 100 : d ?? EN_ONES[a!] ?? EN_TENS[a!] ?? null;
  if (n === 2 && (b === f("trăm") || b === "hundred")) return d === 1 || a === "one" || a === "a" ? 100 : null;
  if (n === 2 && a === f("mười")) return unit ? 10 + unit : null;
  if (n === 2 && EN_TENS[a!] !== undefined && (EN_ONES[b!] ?? 10) < 10) return EN_TENS[a!]! + EN_ONES[b!]!;
  if (d === undefined || d < 1) return null;
  if (n === 2 && (b === f("mươi") || b === f("chục"))) return d >= 2 ? d * 10 : null;
  // "hai lăm", "bảy lăm", "ba tư": nói tắt của hai mươi lăm… Chỉ nhận các tiếng chỉ đứng ở hàng đơn vị.
  if (n === 2 && [f("lăm"), f("nhăm"), f("mốt"), f("tư")].includes(b!)) return d >= 2 ? d * 10 + unit! : null;
  if (n === 3 && b === f("mươi") && unit) return d >= 2 ? d * 10 + unit : null;
  return null;
}
/** Mọi con số viết bằng chữ có trong câu ("để loa tầm ba mươi thôi" → 30). */
function spokenNumbers(s: string): number[] {
  const f: Fold = isToned(s) ? same : plainVi, ws = s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean), out: number[] = [];
  for (let i = 0; i < ws.length; i++) for (const k of [3, 2, 1]) { const v = i + k <= ws.length ? wordNumber(ws.slice(i, i + k), f) : null; if (v !== null) { out.push(v); i += k - 1; break; } }
  return out;
}
/** Đổi số bằng chữ ở CUỐI câu thành chữ số. Một chữ số lẻ không kèm "phần trăm/thêm/còn…" ("âm lượng năm") thường là câu nghe cụt → giữ nguyên, để mô hình hỏi. */
function digits(s: string, f: Fold): string {
  const m = new RegExp(`^(.*?)(?: (${f("phần trăm")}|percent|%))?$`).exec(s)!;
  const ws = m[1]!.split(" ");
  for (const k of [3, 2, 1]) {
    if (ws.length <= k) continue;
    const v = wordNumber(ws.slice(-k), f);
    if (v === null) continue;
    const before = ws.slice(0, -k).join(" ");
    if (v < 10 && !m[2] && !new RegExp(` (?:${f("thêm|bớt|còn|xuống|mức|tới|đến")}|by|to)$`).test(before)) return s;
    return `${before} ${v}${m[2] ? "%" : ""}`;
  }
  return s;
}

export function parseDeviceIntent(text: string, busyWith?: string): { action: DeviceAction; lang: "vi" | "en" } | null {
  let s = String(text ?? "").toLowerCase().normalize("NFC").replace(/["'“”‘’]/g, "").replace(/[.!…]+$/, "").replace(/\s+/g, " ").trim();
  if (!s || s.length > 80 || /[,;:?\n]/.test(s.replace(LEAD, ""))) return null;
  const bare = !isToned(s), f: Fold = bare ? plainVi : same, re$ = patternFor(s);
  if (bare && TWO_WAY.test(s)) return null;
  const lead = re$(LEAD), tail = re$(TAIL);
  for (let i = 0; i < 4 && lead.test(s); i++) s = s.replace(lead, "").trim();
  for (let i = 0; i < 4 && tail.test(s); i++) s = s.replace(tail, "").trim();
  if (bare && TWO_WAY.test(s)) return null;
  const out = (what: DeviceWhat, act: DeviceDo, lang: "vi" | "en", value?: number) => {
    const action = checkDevice({ what, do: act, ...(value !== undefined ? { value } : {}) });
    return action ? { action, lang } : null;
  };
  for (const [re, act, lang] of MEDIA) {
    if (!re$(re).test(s)) continue;
    // Đang làm một việc về chính "bài"/"video"/"phim" đó (viết bài, dựng video): "dừng bài này" có thể là nói về việc → để mô hình hiểu.
    const thing = re$(/bài|video|phim/).exec(s)?.[0];
    return thing && busyWith && !s.includes(f("nhạc")) && f(busyWith.toLowerCase().normalize("NFC")).includes(thing) ? null : out("media", act, lang);
  }
  if (re$(SOUND_OFF).test(s)) return out("sound", "mute", "vi");
  if (re$(SOUND_ON).test(s)) return out("sound", "unmute", "vi");
  if (/^(mute|unmute)(?: the)? (?:sound|audio|computer|speakers?)$/.test(s)) return out("sound", s.startsWith("un") ? "unmute" : "mute", "en");
  const mic = re$(MIC).exec(s);
  if (mic) return out("mic", mic[1] === f("tắt") || mic[1] === "mute" ? "mute" : "unmute", /mute/.test(mic[1]!) ? "en" : "vi");
  const said = digits(s, f);
  for (const what of ["volume", "brightness"] as const) {
    const m = levelCommand(said, what, f);
    if (m) return out(what, m.act, m.lang, m.value);
    if (re$(TURN_UP[what]).test(s)) return out(what, "up", "vi");
    if (re$(TURN_DOWN[what]).test(s)) return out(what, "down", "vi");
  }
  const en = /^(?:turn (?:the )?(volume|brightness) (up|down)|turn (up|down) (?:the )?(volume|brightness)|volume (up|down))$/.exec(s);
  if (en) return out((en[1] ?? en[4] ?? "volume") as DeviceWhat, (en[2] ?? en[3] ?? en[5]) as DeviceDo, "en");
  return null;
}

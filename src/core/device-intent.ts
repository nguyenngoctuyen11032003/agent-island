/**
 * Lệnh nhạc / âm lượng / độ sáng / micro bằng lời — THUẦN. `parseDeviceIntent` chỉ nhận khi TOÀN BỘ câu là một lệnh rõ ("dừng nhạc lại", "tăng âm lượng
 * lên 60 phần trăm") → làm ngay, không gọi mô hình. Câu nhiều vế hay mơ hồ ("to lên chút") → null, mô hình hiểu theo ngữ cảnh.
 * Không có Wi-Fi/Bluetooth/máy bay ở đây: ngắt mạng là trợ lý mất luôn đường trả lời.
 */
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
const TOPIC: Record<DeviceWhat, RegExp> = {
  media: word("nhạc|bài|bài hát|bản nhạc|video|phim|clip|phát|podcast|music|song|track|playback|pause|play|resume|next|previous"),
  volume: word("âm lượng|âm thanh|tiếng|loa|to|nhỏ|volume|sound|louder|quieter"),
  brightness: word("sáng|tối|độ sáng|màn hình|chói|bright|brighter|brightness|dim|darker|screen"),
  sound: word("tiếng|âm thanh|âm|loa|im|im lặng|mute|unmute|sound|silence"),
  mic: word("mic|micro|míc|mi cro|microphone|unmute|mute"),
};
/** Người dùng có nhắc đến đúng thứ này không. */
export const deviceGrounded = (a: DeviceAction, said: readonly string[]): boolean => said.some((s) => TOPIC[a.what].test(s.normalize("NFC")));

const LEAD = /^(?:à|ờ|ừ|ok|oke|okay|này|ê|hey|thôi|bạn ơi|bạn|em ơi|em|trợ lý|hãy|làm ơn|please|giúp mình|giúp tôi|cho mình|cho tôi|can you|could you)[ ,]+/;
const TAIL = /[ ,]+(?:đi|nhé|nha|nhá|ạ|nào|luôn|ngay|giúp mình|giúp tôi|cho mình|cho tôi|giùm|dùm|với|hộ mình|một chút|một tí|một xíu|chút|tí|xíu|please|now|a bit|a little|for me)$/;
const SONG = "(?:nhạc|bài hát|bài nhạc|bản nhạc|bài này|bài|video|phim)";
const MEDIA: Array<[RegExp, DeviceDo, "vi" | "en"]> = [
  [new RegExp(`^(?:tạm )?(?:dừng|ngừng|ngưng|tắt)(?: phát)? ${SONG}(?: này)?(?: lại)?$`), "pause", "vi"],
  [new RegExp(`^(?:phát|chạy|bật|mở|nghe) (?:tiếp|lại) ${SONG}?$|^(?:phát|bật|nghe) ${SONG} (?:tiếp|lại)$|^phát tiếp$|^tiếp tục (?:phát|nghe)(?: ${SONG})?$`), "play", "vi"],
  [/^(?:chuyển|qua|sang|bỏ qua|phát|mở|bật|nghe|next)(?: sang| qua)? (?:bài|bài hát|video) (?:tiếp theo|tiếp|kế tiếp|kế|sau|khác|này)$|^bài (?:tiếp theo|tiếp|kế tiếp|sau)$|^(?:chuyển|qua|next) bài$/, "next", "vi"],
  [/^(?:quay lại|quay về|về|trở lại|phát|mở|nghe)(?: lại)? (?:bài|bài hát) trước(?: đó)?$|^bài trước(?: đó)?$/, "prev", "vi"],
  [/^(?:pause|stop)(?: the)? (?:music|song|video|playback)$|^pause$/, "pause", "en"],
  [/^(?:resume|continue|unpause)(?: the)?(?: (?:music|song|video|playback))?$/, "play", "en"],
  [/^(?:next|skip)(?: the| this)?(?: (?:song|track|video))?$/, "next", "en"],
  [/^previous(?: (?:song|track|video))?$/, "prev", "en"],
];
const VOL = "(?:âm lượng|âm thanh|tiếng|loa|volume)(?: (?:máy|máy tính|loa))?";
const LIGHT = "(?:độ sáng|ánh sáng)(?: màn hình)?|màn hình";
const PCT = "(?: (?:lên|xuống|còn|thành|ở mức|mức|tới|đến|là))*(?: (thêm|bớt|by))? (\\d{1,3}) ?(?:%|phần trăm|percent)?";

export function parseDeviceIntent(text: string, busyWith?: string): { action: DeviceAction; lang: "vi" | "en" } | null {
  let s = String(text ?? "").toLowerCase().normalize("NFC").replace(/["'“”‘’]/g, "").replace(/[.!…]+$/, "").replace(/\s+/g, " ").trim();
  if (!s || s.length > 80 || /[,;:?\n]/.test(s.replace(LEAD, ""))) return null;
  for (let i = 0; i < 4 && LEAD.test(s); i++) s = s.replace(LEAD, "").trim();
  for (let i = 0; i < 4 && TAIL.test(s); i++) s = s.replace(TAIL, "").trim();
  const out = (what: DeviceWhat, act: DeviceDo, lang: "vi" | "en", value?: number) => {
    const action = checkDevice({ what, do: act, ...(value !== undefined ? { value } : {}) });
    return action ? { action, lang } : null;
  };
  for (const [re, act, lang] of MEDIA) {
    if (!re.test(s)) continue;
    // Đang làm một việc về chính "bài"/"video"/"phim" đó (viết bài, dựng video): "dừng bài này" có thể là nói về việc → để mô hình hiểu.
    const thing = /bài|video|phim/.exec(s)?.[0];
    return thing && busyWith && !s.includes("nhạc") && busyWith.toLowerCase().normalize("NFC").includes(thing) ? null : out("media", act, lang);
  }
  if (/^(?:tắt|ngắt) (?:tiếng|âm thanh|loa)(?: máy| máy tính)?$/.test(s)) return out("sound", "mute", "vi");
  if (/^(?:bật|mở)(?: lại)? (?:tiếng|âm thanh|loa)(?: máy| máy tính)?(?: lại| lên)?$/.test(s)) return out("sound", "unmute", "vi");
  if (/^(mute|unmute)(?: the)?(?: (?:sound|audio|computer|speakers?))?$/.test(s)) return out("sound", s.startsWith("un") ? "unmute" : "mute", "en");
  const mic = /^(tắt|bật|mở|mute|unmute)(?: lại)?(?: the| my)? (?:mic|micro|míc|microphone)(?: lại| lên)?$/.exec(s);
  if (mic) return out("mic", mic[1] === "tắt" || mic[1] === "mute" ? "mute" : "unmute", /mute/.test(mic[1]!) ? "en" : "vi");
  for (const [what, name] of [["volume", VOL], ["brightness", LIGHT]] as const) {
    const m = new RegExp(`^(tăng|giảm|hạ|vặn|chỉnh|đặt|để|cho|set|turn)?(?: the)? ?(?:${name})(?: (to|nhỏ|sáng|tối|up|down))?${PCT}$`).exec(s) ?? new RegExp(`^(tăng|giảm|hạ)(?: (to|nhỏ))? (?:thêm|bớt) (?:${name})()? (\\d{1,3}) ?(?:%|phần trăm)?$`).exec(s);
    if (m) {
      // "tăng âm lượng 20": số nhỏ là bước đổi, số lớn ("tăng âm lượng 60") là mức muốn tới.
      const step = !!m[3] || /^(?:tăng|giảm|hạ) (?:thêm|bớt)/.test(s) || (/^(?:tăng|giảm|hạ)/.test(s) && !/ (?:lên|xuống|còn|thành|mức|tới|đến|là) /.test(s) && Number(m[4]) <= 30);
      const down = /^(?:giảm|hạ)|(?: bớt | xuống )/.test(s);
      return out(what, step ? (down ? "down" : "up") : "set", /volume|set|turn/.test(s) && !/[^\x00-\x7f]/.test(s) ? "en" : "vi", Number(m[4]));
    }
    if (new RegExp(`^(?:tăng|vặn to|vặn lớn)(?: thêm)? (?:${name})(?: (?:lên|thêm|to lên))?$|^(?:cho |vặn |chỉnh )?(?:${name}) (?:to|lớn|cao|sáng)(?: (?:lên|hơn|thêm))+$`).test(s)) return out(what, "up", "vi");
    if (new RegExp(`^(?:giảm|hạ|vặn nhỏ)(?: bớt)? (?:${name})(?: (?:xuống|bớt|đi|lại))?$|^(?:cho |vặn |chỉnh )?(?:${name}) (?:nhỏ|bé|thấp|tối|dịu)(?: (?:lại|xuống|hơn|bớt|đi))+$`).test(s)) return out(what, "down", "vi");
  }
  const en = /^(?:turn (?:the )?(volume|brightness) (up|down)|turn (up|down) (?:the )?(volume|brightness)|volume (up|down))$/.exec(s);
  if (en) return out((en[1] ?? en[4] ?? "volume") as DeviceWhat, (en[2] ?? en[3] ?? en[5]) as DeviceDo, "en");
  return null;
}

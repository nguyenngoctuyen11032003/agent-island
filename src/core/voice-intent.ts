/**
 * Câu trả lời ngắn bằng giọng nói cho một thẻ đang chờ: "xác nhận" / "ừ bạn làm đi" / "đồng ý" / "thôi". Chỉ nhận câu rất ngắn (≤ 5 từ sau khi
 * bỏ tiểu từ và lời đệm) và khớp TRỌN CÂU, để "không, ý tôi là..." hay một lệnh mới không bị hiểu nhầm thành xác nhận/bỏ qua.
 *
 * Ba mức chắc chắn của lời đồng ý:
 *  - strict: đúng chữ "đồng ý" / "xác nhận" / "cho phép" (confirm, approve, allow): duyệt được cả thẻ nguy hiểm của điều khiển máy;
 *  - explicit: có động từ duyệt ("làm đi", "tiếp tục", "thực hiện"…);
 *  - weak: chỉ "ok", "ừ", "được", "có"… (dễ nghe nhầm/nói lửng) ⇒ chỉ đủ cho thẻ an toàn (nhắc việc, hẹn giờ, ghi chú, thao tác máy thường).
 * Câu phủ định hay câu hỏi lại không bao giờ là đồng ý.
 */
const STRICT = /^(?:(?:tôi|mình|em|anh|chị|i) )?(?:đồng ý|xác nhận|xác nhấn|cho phép|confirm|confirmed|approve|approved|allow|allow it|agree|i agree)(?: (gửi|xóa|xoá|gỡ|trả|mua|thanh toán|send|delete|purchase))?(?: (?:đi|luôn|ngay|ngay đi|luôn đi))?(?: (?:giúp tôi|giúp mình))?$/;
const EXPLICIT = /^(?:duyệt|chấp nhận|chấp thuận|thực hiện|tiến hành|làm đi|làm luôn|triển|triển luôn|chơi luôn|chạy đi|chạy luôn|cứ làm|cứ làm đi|cứ chạy|cứ thực hiện|cứ tiến hành|đúng rồi làm đi|do it|go ahead|run it|proceed)(?: (?:đi|luôn|ngay|ngay đi|luôn đi))?$/;
/** "tiếp tục": trả lời được thẻ, nhưng ngoài thẻ là LỆNH làm tiếp việc (không phải tiếng "ừ" cho lời đề nghị trước) nên voiceVerdict bỏ qua. */
const RESUME = /^(?:làm tiếp|tiếp tục|tiếp đi|continue|resume)(?: (?:đi|luôn|ngay))?$/;
const WEAK = /^(?:ok|oke|okay|được|được rồi|ừ|ừm|vâng|dạ|có|có làm đi|chắc chắn|đúng rồi|yes|yeah|yep|sure)$/;
/** "ừ được", "ok được rồi": ghép toàn tiếng ưng thuận vẫn chỉ là mức yếu (riêng "rồi" không phải lời đồng ý). */
const WEAK_WORDS = new Set(["ok", "oke", "okay", "được", "rồi", "ừ", "ừm", "vâng", "dạ", "có", "đúng", "yes", "yeah", "yep", "sure"]);
const DISMISS = /^(?:không|không cần|không làm|không làm nữa|không đồng ý|không cho phép|từ chối|đừng|đừng làm|đừng làm nữa|đừng (?:gửi|xóa|xoá|gỡ|mua|chạy)(?: nữa)?|thôi|thôi đi|thôi khỏi|thôi không|thôi đừng|thôi đừng làm|thôi bỏ đi|khỏi|khỏi cần|bỏ qua|bỏ đi|hủy|huỷ|hủy đi|huỷ đi|hủy bỏ|huỷ bỏ|dừng|dừng đi|dừng lại|dừng lại đi|thôi dừng|thôi dừng lại|ngừng|ngừng lại|ngưng|no|nope|no thanks|cancel|skip|stop|never mind|dont|dont do it|do not|deny|reject)$/;
/** Từ chối bằng chữ "dừng/huỷ/stop": ngoài bỏ thẻ còn là muốn dừng việc đang chạy. */
const STOPS = /^(?:thôi )?(?:dừng|ngừng|ngưng|hủy|huỷ|stop)(?: lại)?(?: đi)?$/;
/** Lời đệm đầu câu ("ok xác nhận", "ừ làm đi", "được đấy làm đi"): bỏ khi còn từ khác theo sau. */
const LEAD_ACK = new Set(["ok", "oke", "okay", "ừ", "ừm", "vâng", "dạ", "yes", "yeah", "yep", "sure", "rồi", "thì", "vậy"]);
/** Thêm cho lời đồng ý thôi ("được đấy làm đi"); không dùng cho từ chối, kẻo "được không" thành "không". */
const YES_ACK = new Set([...LEAD_ACK, "được", "đúng"]);
/** Tiểu từ / tiếng gọi: bỏ ở bất cứ đâu. */
const FILLER = new Set(["nhé", "nha", "nhá", "ạ", "à", "please", "nhỉ", "đấy", "đó", "bạn", "nè", "chứ", "ơi"]);
/** "làm giúp mình đi" = "làm đi". */
const HELP = /(^| )(?:giúp mình|giúp tôi|giúp em|cho mình|cho tôi|cho em|hộ mình|hộ tôi|giùm|dùm)(?= |$)/g;
/** Câu trả lời cho thẻ là câu ngắn: dài hơn ngần này từ (kể cả lời đệm) thì không xét. */
const MAX_RAW_WORDS = 8;

/** Hỏi lại ("đồng ý à?", "chạy luôn không"): không phải là duyệt. Gõ không dấu thì "a" thường là "ạ" nên chỉ xét "à". */
const ASKS_BACK = /[?？]|(?:^|\s)(?:à|hả|hở|không|chưa)(?:\s+(?:ạ|vậy|thế|bạn|nhỉ))*[\s.!…"”]*$/iu;

/** "Anh đồng ý chứ", "bạn đồng ý nhé" (tivi, người bên cạnh): đang hỏi người khác. "em đồng ý" hay "đồng ý nhé" là tự mình trả lời. */
const ASKS_OTHER = /^\s*(?:(?:anh|chị|em|bạn|cậu|các bạn|mọi người)\s+(?:có\s+)?(?:đồng ý|xác nhận|cho phép)(?:\s+\S+){0,3}?\s+chứ|(?:anh|chị|bạn|cậu|các bạn|mọi người)\s+(?:có\s+)?(?:đồng ý|xác nhận|cho phép)(?:\s+\S+){0,3}?\s+(?:nhé|nha|nhá|nhỉ))[\s.!…"”]*$/iu;

export type CardReply =
  | { type: "yes"; level: "weak" | "explicit" | "strict"; /** "đồng ý xóa": chỉ khớp thẻ đúng loại việc đó. */ category?: "send" | "delete" | "purchase"; resume?: boolean }
  | { type: "no"; stop: boolean };

const CATEGORY: Record<string, "send" | "delete" | "purchase"> = { gửi: "send", send: "send", xóa: "delete", xoá: "delete", gỡ: "delete", delete: "delete", trả: "purchase", mua: "purchase", "thanh toán": "purchase", purchase: "purchase" };

export function cardReply(text: string): CardReply | null {
  // \b của JS không hiểu chữ có dấu: tách từ rồi bỏ các tiểu từ lịch sự.
  const norm = text.toLowerCase().normalize("NFC").replace(/['’]/g, "").replace(/[.,!?…;:"“”]/g, " ").replace(/\s+/g, " ").trim().replace(/(^| )ô kê(?= |$)/g, "$1oke");
  if (!norm || norm.split(" ").length > MAX_RAW_WORDS) return null;
  const words = norm.replace(/đi mà/g, "đi").replace(HELP, "$1").split(" ").filter((w) => w && !FILLER.has(w));
  if (!words.length || words.length > 5) return null;
  const whole = words.join(" ");
  const after = (acks: ReadonlySet<string>): string => {
    let i = 0;
    while (i < words.length - 1 && acks.has(words[i]!)) i++;
    return words.slice(i).join(" ");
  };
  const refusal = after(LEAD_ACK), core = after(YES_ACK);
  if (DISMISS.test(refusal)) return { type: "no", stop: STOPS.test(refusal) };
  if (ASKS_BACK.test(text.normalize("NFC")) || ASKS_OTHER.test(text.normalize("NFC"))) return null;
  const strict = STRICT.exec(core);
  if (strict) return { type: "yes", level: "strict", ...(strict[1] ? { category: CATEGORY[strict[1]]! } : {}) };
  if (EXPLICIT.test(core)) return { type: "yes", level: "explicit" };
  if (RESUME.test(core)) return { type: "yes", level: "explicit", resume: true };
  if (WEAK.test(whole) || (words.every((w) => WEAK_WORDS.has(w)) && words.some((w) => w !== "rồi"))) return { type: "yes", level: "weak" };
  return null;
}

export interface VoiceVerdict { decision: "confirm" | "dismiss"; explicit: boolean }

export function voiceVerdict(text: string): VoiceVerdict | null {
  const r = cardReply(text);
  if (!r) return null;
  if (r.type === "no") return { decision: "dismiss", explicit: true };
  // "đồng ý xóa" chỉ dành cho thẻ biết rõ loại việc (core/voice-approval.ts).
  return r.category || r.resume ? null : { decision: "confirm", explicit: r.level !== "weak" };
}

export function voiceDecision(text: string): "confirm" | "dismiss" | null {
  return voiceVerdict(text)?.decision ?? null;
}

/**
 * Giọng nói duyệt được thẻ nào? Thẻ an toàn (nhắc việc, hẹn giờ, ghi chú…) thì "ok" cũng đủ. Mở file/tìm web/giao việc cho agent: phải nói RÕ
 * ("xác nhận", "đồng ý", "làm đi"…, `explicit`) — một tiếng "ok" nghe nhầm không được kích hoạt. Bỏ qua thì luôn được.
 * `work` (giao việc làm thật: ghi tệp, chạy lệnh) cũng KHÔNG nằm trong nhóm "ok yếu": thẻ work chỉ chờ xác nhận khi tự làm tắt — một tiếng "ok" nghe nhầm không được kích hoạt việc ghi tệp (G3 C-E6).
 */
export const voiceConfirmable = (type: string, explicit = false): boolean => explicit || !SENSITIVE.has(type);
const SENSITIVE = new Set(["open", "search", "agent", "computer", "work", "web", "steer"]);

/**
 * Một câu nói xử lý được những thẻ nào trong các thẻ đang chờ (trả vị trí). Từ chối thì bỏ hết. Duyệt: từ hai thẻ nhạy cảm trở lên thì không biết họ đồng ý
 * thẻ nào nên để nguyên các thẻ đó (`tapEach`: báo họ bấm từng thẻ).
 */
export function voiceTargets(types: readonly string[], v: VoiceVerdict): { targets: number[]; tapEach: boolean } {
  const tapEach = v.decision === "confirm" && types.filter((x) => SENSITIVE.has(x)).length > 1;
  return { targets: types.flatMap((x, i) => (v.decision === "dismiss" || (voiceConfirmable(x, v.explicit) && !(tapEach && SENSITIVE.has(x))) ? [i] : [])), tapEach };
}

/* ======================================================================================================================
 * Lệnh MỞ ỨNG DỤNG bằng giọng nói: "mở notepad", "open Notepad", "launch chrome", "chạy Zalo giúp tôi"…
 *
 * Nhận dạng giọng hay nghe sai tên ứng dụng ("nốt pát", "not bad", "Notebook"). Ở đây câu được tách thành động từ + tên đã nói +
 * đuôi lịch sự, rồi tên đã nói được khớp MỜ (theo âm) với danh sách ứng dụng THẬT (bảng dựng sẵn của Windows + chỉ mục launcher).
 * Chỉ có kết quả khi khớp đủ chắc VÀ hơn hẳn ứng dụng thứ hai; không khớp thì trả null và câu đi tiếp như văn bản bình thường.
 * Hàm này KHÔNG mở gì cả — chỉ nói "người dùng muốn mở ứng dụng X" (thi hành + xác nhận do nơi gọi, xem main/app/ipc-assistant.ts).
 * ==================================================================================================================== */
import { fold, isRespelling, matchApp, phoneKey, phoneSim, type AppCandidate, type AppMatch } from "./app-match";

export interface OpenIntent {
  /** Động từ chuẩn: "open" | "launch" | "start" | "run" | "switch" (Anh) hoặc "mở" | "chạy" | "khởi động" | "bật" (Việt). */
  verb: string;
  lang: "vi" | "en";
  /** Phần đứng trước động từ ("hãy", "can you"), giữ nguyên khi viết lại câu. */
  prefix: string;
  /** Tên ứng dụng như nghe được (chưa sửa). */
  spoken: string;
  /** Đuôi lịch sự ("giúp tôi", "please"), giữ nguyên khi viết lại câu. */
  suffix: string;
}

/** Động từ (đã bỏ dấu) → động từ chuẩn. Gồm cả cách whisper hay nghe sai ("long"=launch, "opened"=open). */
const VERBS: Array<[RegExp, string, "vi" | "en"]> = [
  [/^(open|opened|opening|oben|o pen|ope|oppen)$/, "open", "en"],
  [/^(launch|launched|launching|lunch|lawnch|lanch|lorn|long)$/, "launch", "en"],
  [/^(start|started|starting|stat)$/, "start", "en"],
  [/^(run|running|ran)$/, "run", "en"],
  [/^(switch to|swich to|switch two|switch|go to|goto)$/, "switch", "en"],
  [/^(fire up|bring up|pull up)$/, "open", "en"],
  [/^(mo)$/, "mở", "vi"],
  [/^(chay)$/, "chạy", "vi"],
  [/^(khoi dong)$/, "khởi động", "vi"],
  [/^(bat)$/, "bật", "vi"],
  [/^(vao)$/, "mở", "vi"],
];
/** Mở đầu nhã nhặn/đệm: bỏ qua trước động từ. */
const LEAD = new Set(["hay", "lam on", "vui long", "xin", "ban oi", "oi", "tro ly", "nho", "giup", "giup toi", "cho toi", "toi muon", "minh muon", "toi can", "please", "hey", "ok", "okay", "can you", "could you", "would you", "can you please", "could you please", "i want to", "i want you to", "i need to", "lets", "let's"]);
/** Đuôi lịch sự/đệm: bỏ trước khi lấy tên ứng dụng. */
const TAIL = /\s+(?:(?:giup|cho|gium|dum|giup toi|cho toi|giup minh|cho minh|giup em|nhe|nha|di|ngay|ngay bay gio|bay gio|lien|ra|len|duoc khong|a|nao|please|for me|now|right now|up|thanks|thank you|app|application|ung dung|phan mem)(?=\s|$))+$/;

/** Hỏi cách làm, hỏi đã làm chưa, than hỏng ("mở chrome thế nào", "mở chrome chưa", "mở zalo bị lỗi"): không phải nhờ mở. "Mở … được không" là nhờ lịch sự (đuôi đã bỏ). */
const NOT_ORDER = /(?:^|\s)(?:thế nào|như thế|thế|kiểu gì|kiểu|cách nào|cách|sao|chưa|không|bị|lỗi|the nao|nhu the|the|kieu gi|kieu|cach nao|chua|khong|bi loi)$|(?:^|\s)(?:thế nào|kiểu gì|cách nào|không được|bị|the nao|kieu gi|cach nao|khong duoc|bi loi)(?:\s|$)/i;

/** Tách câu thành (động từ, tên đã nói). Không biết gì về danh sách ứng dụng. */
export function parseOpenIntent(text: string): OpenIntent | null {
  const words = String(text ?? "").normalize("NFC").replace(/[.,!?…"“”;:]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 12) return null;
  const f = words.map((w) => fold(w));
  let i = 0;
  // Bỏ đệm đầu (tối đa 3 cụm).
  for (let n = 0; n < 3 && i < words.length - 1; n++) {
    const two = `${f[i]} ${f[i + 1] ?? ""}`.trim(), three = `${two} ${f[i + 2] ?? ""}`.trim();
    if (LEAD.has(three) && i + 3 < words.length) i += 3;
    else if (LEAD.has(two) && i + 2 < words.length) i += 2;
    else if (LEAD.has(f[i]!) && i + 1 < words.length) i += 1;
    else break;
  }
  let verb: string | null = null, lang: "vi" | "en" = "vi", used = 0;
  for (const span of [2, 1]) {
    if (i + span >= words.length) continue; // phải còn chỗ cho tên ứng dụng
    const cand = f.slice(i, i + span).join(" ");
    const hit = VERBS.find(([re]) => re.test(cand));
    if (hit) { verb = hit[1]; lang = hit[2]; used = span; break; }
  }
  if (!verb || i + used >= words.length) return null;
  const prefix = words.slice(0, i).join(" ");
  const rest = words.slice(i + used).join(" ");
  const tail = TAIL.exec(fold(rest));
  let spoken = rest, suffix = "";
  if (tail) {
    const kept = fold(rest).slice(0, tail.index).trim().split(" ").filter(Boolean).length;
    const rw = rest.split(/\s+/).filter(Boolean);
    spoken = rw.slice(0, kept).join(" ");
    suffix = rw.slice(kept).join(" ");
  }
  spoken = spoken.replace(/^(?:ứng dụng|ung dung|app|application|chương trình|phần mềm|the|my)\s+/i, "").trim();
  if (!spoken || fold(spoken).length < 2 || (lang === "vi" && NOT_ORDER.test(spoken))) return null;
  return { verb, lang, prefix, spoken, suffix };
}

/**
 * Động từ bị nghe sai nặng ("Cô cần Zalo" = "Open Zalo" giọng Việt, "Mọc Notepad" = "Mở Notepad"): so theo ÂM với các cách đọc quen thuộc của động từ.
 * Chỉ dùng ở chế độ `loose` (hỏi lại người dùng trước khi mở), KHÔNG dùng để tự sửa chữ — và chỉ khi tên ứng dụng sau nó khớp rất chắc.
 */
const VERB_FORMS: Array<[string, "vi" | "en", string[]]> = [
  ["open", "en", ["open", "ô pần", "ô pen", "o pần", "cô cần", "ô cần"]], ["launch", "en", ["launch", "lân chờ", "lân trờ", "lơn chờ"]], ["start", "en", ["start", "xờ tát", "sờ tát"]],
  ["mở", "vi", ["mở", "mọc", "mơ", "mợ"]], ["chạy", "vi", ["chạy", "trại", "chày"]], ["khởi động", "vi", ["khởi động", "khởi đông", "thở động"]], ["bật", "vi", ["bật", "bạt"]],
];
const LOOSE_VERB_SIM = 0.7;
/**
 * Tiếng có nghĩa riêng mà nghe gần "chạy/bật/mở/open": "tắt Zalo", "cài Zalo", "kill Chrome" là việc KHÁC, hỏi lại "Mở Zalo nhé?" là hiểu ngược ý.
 * Không chặn tiếng dễ là "mở"/"chạy" nghe lệch ("mới", "mỗi", "cháy"…): những câu đó vẫn chỉ được hỏi lại chứ không tự mở.
 */
const OTHER_WORDS = new Set(("tắt đóng thoát cài gỡ xóa xoá tải tìm dùng dừng đừng gọi gửi nhắn chat có của qua khi vì về bài tạo sửa thôi chọn kéo thay cắt đặt cho cái con cô chú bác cậu tôi bạn anh em bán cần còn cũng đang đến tại tên trên thêm tay "
  + "thấy thì trả trong từ và với là một nếu tối sáng quá quên chưa không nói hỏi kể giao giặt khóa khoá chặn chờ đợi tốt cả các call kill close quit put make chat tat dong thoat cai go xoa tai tim dung goi gui nhan").split(" "));

function parseLooseIntent(text: string, apps: readonly AppCandidate[]): { intent: OpenIntent; match: AppMatch } | null {
  const words = String(text ?? "").normalize("NFC").replace(/[.,!?…"“”;:]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 7) return null;
  for (const k of [1, 2]) {
    if (words.length <= k) continue;
    const head = words.slice(0, k).join(" ");
    if (k === 1 && OTHER_WORDS.has(head.toLowerCase())) continue;
    let best: { verb: string; lang: "vi" | "en"; sim: number } | null = null;
    for (const [verb, lang, forms] of VERB_FORMS) for (const form of forms) {
      // Cụm 2 từ chỉ nhận khi ĐÚNG một cách đọc đã biết (so theo âm quá dễ nhầm: "tôi dùng" ≈ "khởi động"); 1 từ thì so theo âm.
      const sim = fold(head) === fold(form) ? 1 : k === 1 && !form.includes(" ") ? phoneSim(head, form) : 0;
      if (sim >= LOOSE_VERB_SIM && (!best || sim > best.sim)) best = { verb, lang, sim };
    }
    if (!best) continue;
    const rest = words.slice(k).join(" ");
    const tail = TAIL.exec(fold(rest));
    let spoken = rest, suffix = "";
    if (tail) { const kept = fold(rest).slice(0, tail.index).trim().split(" ").filter(Boolean).length; const rw = rest.split(/\s+/).filter(Boolean); spoken = rw.slice(0, kept).join(" "); suffix = rw.slice(kept).join(" "); }
    spoken = spoken.replace(/^(?:ứng dụng|ung dung|app|application|chương trình|phần mềm|the|my)\s+/i, "").trim();
    if (!spoken || NOT_ORDER.test(spoken)) continue;
    const match = matchApp(spoken, apps, { lang: best.lang });
    // Hai bằng chứng: động từ gần âm VÀ tên ứng dụng khớp rất chắc (đúng tên hoặc ≥ HIGH).
    if (match && match.confidence === "high") return { intent: { verb: best.verb, lang: best.lang, prefix: "", spoken, suffix }, match };
  }
  return null;
}

const GENERAL_VERB = /(?:^| )(?:go to|goto|vao) /;

export interface OpenResolveOptions {
  /** Cho phép động từ bị nghe sai nặng (chỉ để HỎI LẠI người dùng, không để tự sửa chữ). */
  loose?: boolean;
}

export interface OpenResolution {
  intent: OpenIntent;
  match: AppMatch;
  /** Câu đã sửa tên ứng dụng cho đúng ("Mở nốt pát giúp tôi" → "Mở Notepad giúp tôi"). */
  text: string;
  /**
   * Có nên THAY chữ nhận dạng bằng `text` không. Khớp đúng tên quen thuộc ("Launch Chrome", "Switch to VS Code") thì giữ nguyên lời người nói
   * (không đổi thành "Google Chrome"/"Visual Studio Code"); chỉ sửa khi nghe sai, cách đọc lại/viết lại ("note pad", "crôm", "máy tính"),
   * hoặc đúng tên nhưng sai hoa thường ("open notepad").
   */
  rewrite: boolean;
}

const VERB_OUT: Record<string, string> = { open: "Open", launch: "Launch", start: "Start", run: "Run", switch: "Switch to" };

/**
 * "mở nốt pát" + danh sách ứng dụng thật → { ứng dụng, độ chắc, câu đã sửa }. null nếu không phải lệnh mở ứng dụng hoặc không khớp
 * đủ chắc với ứng dụng nào (tập đóng: không bao giờ trả tên ngoài danh sách).
 */
export function resolveOpenCommand(text: string, apps: readonly AppCandidate[], o: OpenResolveOptions = {}): OpenResolution | null {
  if (!apps.length) return null;
  let intent = parseOpenIntent(text);
  let match = intent ? matchApp(intent.spoken, apps, { lang: intent.lang }) : null;
  // "go to work", "vào việc thôi", "start work" là lời nói thường: sau động từ chung chung chỉ nhận đúng tên ứng dụng, không đoán theo âm.
  if (match && !match.exact && intent && (GENERAL_VERB.test(fold(text)) || (intent.verb !== "open" && intent.lang === "en" && /^(?:the )?work$/.test(fold(intent.spoken))))) return null;
  let loose = false;
  if (!match && o.loose) {
    const l = parseLooseIntent(text, apps);
    if (l) { intent = l.intent; match = l.match; loose = true; }
  }
  if (!intent || !match) return null;
  const verb = intent.lang === "en" ? VERB_OUT[intent.verb] ?? "Open" : intent.verb.charAt(0).toUpperCase() + intent.verb.slice(1);
  const lead = intent.prefix ? `${intent.prefix} ${verb.charAt(0).toLowerCase()}${verb.slice(1)}` : verb;
  const end = /[.!?…]+$/.exec(text.trim())?.[0] ?? "";
  const t = [lead, match.app.label, intent.suffix].filter(Boolean).join(" ") + end;
  const fs$ = fold(intent.spoken);
  const rewrite = !loose && (!match.exact || isRespelling(match.app.label, fs$) || (phoneKey(fs$) === phoneKey(match.app.label) && intent.spoken !== match.app.label));
  return { intent, match, text: t, rewrite };
}


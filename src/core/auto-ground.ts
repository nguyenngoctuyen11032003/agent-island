/**
 * Hành động do mô hình đề xuất có GỐC trong lời của chính người dùng không (thuần). Có gốc thì "Tự làm khi được giao" chạy ngay, không thì thẻ chờ bấm.
 * Nội dung không tin cậy (thư, lịch, trang web, lời của agent) có dụ được mô hình thêm khối thì cũng không có gốc này. Hai điều kiện:
 *  1. người dùng thật sự RA LỆNH loại việc đó (có động từ lệnh, không phải chỉ nhắc tới danh từ);
 *  2. chữ sẽ được dùng (nội dung ghi chú, câu tìm kiếm…) phần lớn là chữ của họ, nên dữ liệu không mượn được một từ chung để đi nhờ.
 */
import type { IslandAction } from "./actions";
import { deviceGrounded } from "./device-intent";
import { covers, isJob, jobWish, type Job, type JobWish } from "./job-wish";
import { faithful, groundedRatio, mayStop, ownWords, sharesWords } from "./task-talk";
import { patternFor } from "./vi-plain";
import { voiceVerdict } from "./voice-intent";
import { webGrounded } from "./web-intent";

const word = (alts: string): RegExp => new RegExp(`(?:^|[^\\p{L}])(?:${alts})(?:[^\\p{L}]|$)`, "iu");
const OPEN = word("mở|bật|vào|chạy|khởi động|xem|open|launch|start|run|show");
/** Muốn tới một trang web. Phải có, để thư/trang web xúi mô hình thêm thẻ mở trang thì không tự mở. */
const GO = word("mở|bật|vào|vô|chạy|xem|đọc|nghe|coi|lên|tới|đến|sang|qua|truy cập|ghé|tìm|tra|trang|web|website|link|open|visit|launch|go|show|watch|play|browse|search|find|look up");
const FIND = word("tìm|tìm kiếm|tra|tra cứu|search|google|find|look up");
const TIMER = word("hẹn giờ|hẹn|đếm ngược|bấm giờ|báo thức|canh|canh giờ|đặt giờ|timer|countdown|pomodoro");
const DURATION = /(?:^|[^\p{L}\p{N}])(?:\d+|nửa|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|half|an?|one|two|three|five|ten) ?(?:phút|tiếng|giờ|p|h|min(?:ute)?s?|hours?)(?:[^\p{L}]|$)/iu;
const REMIND = word("nhắc|nhắc nhở|hẹn|báo thức|báo mình|báo tôi|báo em|đặt lịch|remind|reminder|alert me");
const NOTE = word("ghi chú|ghi lại|ghi giúp|ghi hộ|ghi cho|ghi vào|ghi là|ghi rằng|note|lưu lại|lưu ghi chú|chép lại|write down|jot|take a note|save a note");
/** Giao cho agent: động từ giao ngay trước tên agent/terminal; nói về "phiên" đang có thì không phải là giao việc mới. */
const HAND = /(?:^|[^\p{L}])(?:nhờ|giao|bảo|kêu|gọi|mở|khởi động|cho|ask|tell|have|let|launch|open|start|get)(?:\s+[\p{L}\p{N}]+){0,3}?\s+(?:claude|codex|agent|terminal)(?:[^\p{L}]|$)/iu;
const SESSION = word("phiên|session|cửa sổ|window|chỗ|agent|claude|codex|terminal");
const FOCUS = word("mở|đưa|chuyển|tới|đến|qua|sang|nhảy|hiện|focus|open|go|switch|show|jump|bring");
/** Câu hỏi thuần ("… đang chờ gì?", "họp lúc mấy giờ?"): hỏi để biết, không phải ra lệnh. */
const ASKING = /\?\s*$|(?:^|\s)(?:gì|nào|mấy|sao|chưa|hả|không|what|when|why|which|who|how)\s*[?.!]*\s*$/iu;
export const isQuestion = (s: string): boolean => ASKING.test(s.normalize("NFC"));

/**
 * Phần người dùng KHÔNG nhờ: từ chỗ phủ định trở đi trong vế đó ("giảm loa nhưng đừng tắt nhạc" → chỉ còn "giảm loa"). Có nó thì "đừng tắt nhạc" không thành gốc
 * cho việc tắt nhạc. "nhắc tôi đừng mở Facebook" vẫn là nhờ nhắc vì phần trước chữ "đừng" được giữ. "không vào được Zalo" là than hỏng, không phải cấm.
 */
const VERB = "tắt|dừng|ngừng|ngưng|tăng|giảm|hạ|bật|mở|phát|chuyển|qua|đổi|vặn|chỉnh|đặt|nhắc|hẹn|ghi|lưu|giao|nhờ|bảo|kêu|gọi|tìm|tra|nghe|xem|vào|chạy|khởi động|pause|stop|mute|unmute|play|resume|skip|turn|set|raise|lower|open|launch|start|run|remind|note|save|ask|tell|search";
const NEGATED = new RegExp(`(?:^|\\s)(?:đừng|không|chưa|khỏi|khoan|don'?t|do not|never|not)(?:\\s+(?:có|cần|phải|nên|muốn|vội|hãy|được|bao giờ|need|to|want|you))*\\s+(?:${VERB})(?=\\s|$)(?!\\s+được).*$`, "iu");
const CLAUSE = /[,.;!?\n]+|\s(?:nhưng|mà|chỉ|rồi|but|just|then)\s/iu;
const wished = (line: string): string[] => { const negated = patternFor(line)(NEGATED); return line.split(CLAUSE).map((c) => c.replace(negated, "").trim()).filter(Boolean); };
const PLAY = word("mở|bật|phát|nghe|xem|coi|chạy|open|play|watch|put on");
/** Vế nhờ mở bài/phim, nguyên cả vế: chữ "đừng" đứng sau "mở bài …" là tên bài ("mở bài Đừng Gọi Anh Là Idol"). */
const titled = (line: string): string[] => { const re = patternFor(line), play = re(PLAY), negated = re(NEGATED); return line.split(CLAUSE).filter((c) => play.test(c.replace(negated, ""))); };
/** Hỏi cách làm / hỏi đã làm chưa: muốn biết chứ không nhờ làm ("tắt nhạc thế nào", "mở Chrome chưa"). "Tắt nhạc được không" là nhờ lịch sự. */
const HOW = /(?:^|\s)(?:thế nào|kiểu gì|cách nào|làm sao|tại sao|vì sao|sao lại|how (?:do|to|can|does)|why)(?=\s|$)|(?:^|\s)(?:chưa|hả|à)$/iu;

/** Phần chữ tối thiểu phải là của người dùng thì mới tự chạy. */
const MOSTLY = 0.6;
/** Ngày giờ mô hình tính ra từ "thứ sáu", "chiều mai" là diễn đạt lại, không phải nội dung lạ. Số dài (tài khoản, điện thoại) không khớp. */
const undated = (s: string): string => s.normalize("NFC").replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?\b|\b\d{1,2}(?::\d{2}| ?(?:h|giờ|am|pm))(?: ?\d{2})?(?![\p{L}\p{N}])|(?:ngày|tháng|năm|lúc) \d{1,4}(?!\d)/giu, " ");
/** Câu tìm kiếm bay ra ngoài: gần như mọi chữ phải là của người dùng, để dữ liệu riêng không bị kèm vào. */
const NEARLY_ALL = 0.85;

/** Nguyên văn việc người dùng giao; vừa gật với câu đề nghị của trợ lý thì kèm đúng câu đó ("Mình xóa 5 tệp trùng nhé? → ừ"). */
const jobText = (said: readonly string[], agreed: string): string => (agreed ? `${said.length > 1 ? `${ownWords(said.slice(1))}. ` : ""}${agreed} → ${said[0]!.trim()}` : ownWords(said));
/** Vừa sức chứa của một việc (core/actions.ts `validateAction`); dài hơn thì chờ bấm, không cắt cụt lời người dùng. */
const fits = (a: Job, text: string): boolean => text.length <= (a.type === "work" ? 4000 : 2000) && text.split("\n").length <= 40;

/**
 * Người dùng có nhờ việc này không: ra lệnh rõ, hoặc việc mô hình viết ra nhắc lại phần lớn câu họ nói. Câu TRƯỚC chỉ tính theo cách thứ hai để việc đã xong
 * không tự làm lại, trừ khi trợ lý vừa hỏi "làm nhé?" và họ gật.
 */
function asked(a: Job, said: readonly string[], agreed: string): boolean {
  const near = (w: JobWish) => covers(w.text, a.task) || (a.type === "work" && covers(w.fresh, a.task));
  const before = said.slice(1).map(jobWish);
  if (voiceVerdict(said[0] ?? "")?.decision === "confirm") return before.some((w) => near(w) || (!!agreed && w.act)) || covers(agreed, a.task);
  const now = jobWish(said[0] ?? "");
  if (!now.text && !now.fresh && mayStop(said[0] ?? "")) return false;
  return now.act || near(now) || before.some(near);
}

/** `agreed`: câu đề nghị của trợ lý mà người dùng vừa gật (chỉ dùng cho `work`/`computer`). */
export function groundedAction(a: IslandAction, said: readonly string[], agreed = ""): boolean {
  const lines = said.map((s) => s.normalize("NFC").trim()).filter(Boolean);
  const wants = lines.map((s) => wished(s).join(" , ")).filter(Boolean);
  const told = lines.flatMap((s) => { const how = patternFor(s)(HOW); return wished(s).filter((c) => !how.test(c)).join(" , ") || []; });
  const says = (re: RegExp) => wants.some((s) => patternFor(s)(re).test(s));
  const orders = (re: RegExp) => lines.some((s) => !ASKING.test(s) && wished(s).some((c) => patternFor(s)(re).test(c)));
  switch (a.type) {
    case "stop_task": return said.some(mayStop);
    // Bộ duyệt từng thao tác không thay được lời nhờ: thư cài lời dụ vẫn mượn được máy. Phải là việc họ nhờ, bằng chữ của họ.
    case "work": case "computer": return asked(a, said, agreed) && (a.task === jobText(said, agreed) || faithful(a.task, agreed ? [...said, agreed] : said));
    // Chữ của `steer` đã được settleSteer buộc bám lời người dùng.
    case "steer": return true;
    case "web": return says(GO) && webGrounded(a.url, wants);
    case "play": return sharesWords(a.query, [...wants, ...lines.flatMap(titled)]);
    case "open": return told.some((s) => patternFor(s)(OPEN).test(s)) && groundedRatio(a.query, told) >= MOSTLY;
    case "search": return says(FIND) && groundedRatio(a.query, said) >= NEARLY_ALL;
    // Số phút và nhãn đã qua settleAction (nhãn không phải chữ của người dùng thì bị bỏ).
    case "timer": return orders(TIMER) || orders(DURATION);
    case "remind": return says(REMIND) && groundedRatio(undated(a.text), said) >= MOSTLY;
    case "note": return says(NOTE) && groundedRatio(undated(a.text), said) >= MOSTLY;
    case "agent": return lines.some((s) => wished(s).some((c) => patternFor(s)(HAND).test(c)) && !ASKING.test(s) && !word("phiên|session").test(s)) && groundedRatio(a.task, said) >= MOSTLY;
    case "session": return says(FOCUS) && says(SESSION);
    case "device": return deviceGrounded(a, told);
    // `ask` hẹn gọi mô hình lặp lại (tốn hạn mức), `remember` lưu lâu dài: luôn chờ người dùng bấm.
    case "ask": case "remember": return false;
  }
}

/**
 * Bám đề xuất vào lời người dùng trước khi tạo thẻ: việc giao cho agent mà mô hình diễn dài ra bằng chữ lạ thì giao NGUYÊN VĂN câu người dùng (agent tự hiểu
 * và tự hỏi thêm được); nhãn hẹn giờ lạ thì bỏ. Nhờ vậy vẫn chạy ngay được mà chữ của dữ liệu không thành lệnh. `work`/`computer` cũng vậy khi người dùng
 * thật sự nhờ; không nhờ thì giữ chữ của mô hình cho họ đọc trên thẻ chờ.
 */
export function settleAction<T extends IslandAction>(a: T, said: readonly string[], agreed = ""): T {
  if (isJob(a)) {
    const own = jobText(said, agreed);
    return asked(a, said, agreed) && !faithful(a.task, agreed ? [...said, agreed] : said) && fits(a, own) ? { ...a, task: own } : a;
  }
  if (a.type === "agent" && groundedRatio(a.task, said) < MOSTLY) {
    const own = said.map((s) => s.normalize("NFC").replace(/\s+/g, " ").trim()).find((s) => patternFor(s)(HAND).test(s) && !ASKING.test(s) && !s.startsWith("-"));
    if (own) return { ...a, task: own.slice(0, 2000) };
  }
  if (a.type === "timer" && groundedRatio(a.label, said) < MOSTLY) return { ...a, label: `${a.minutes}′` };
  return a;
}

/** Cả lượt: nguyên văn câu người dùng chỉ giao MỘT lần. Khối lạ đi kèm việc thật thì giữ nguyên để thành thẻ chờ, không làm một việc hai lần. */
export function settleTurn(actions: readonly IslandAction[], said: readonly string[], agreed = ""): IslandAction[] {
  const rest = actions.map((a) => (isJob(a) ? a : settleAction(a, said)));
  let given = rest.some((a) => (isJob(a) || a.type === "agent" || a.type === "steer") && groundedAction(a, said, agreed));
  return rest.map((a) => {
    if (!isJob(a) || given) return a;
    const own = settleAction(a, said, agreed);
    given = own !== a;
    return own;
  });
}

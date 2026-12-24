/**
 * Nói chuyện TRONG LÚC một việc đang chạy (vẽ trong Paint, làm việc thật…) — THUẦN, không import electron/renderer.
 *
 *  - `parseTaskCommand`: câu ngắn, rõ, TOÀN BỘ câu là lệnh cho việc đang chạy ("dừng vẽ", "vẽ thêm con gà") → làm ngay, khỏi chờ mô hình.
 *    Chỉ cần hơi mơ hồ (nhiều vế, câu hỏi, đối tượng khác) thì trả null và mô hình quyết định.
 *  - `settleSteer` / `mayStop`: lệnh thêm/dừng do mô hình đề xuất chỉ tự chạy khi có gốc trong LỜI CỦA CHÍNH NGƯỜI DÙNG. Nội dung dữ liệu
 *    (màn hình, thư, lời của agent) dụ mô hình thêm khối thì không có gốc đó, nên không chen được chữ của nó vào việc đang chạy.
 *  - `taskContext`: tình trạng việc đang chạy kèm theo TỪNG lượt (không nằm trong lời nhắc hệ thống: đổi lời nhắc là phải dựng lại tiến trình Live).
 */
import { fold } from "./app-match";
import { sanitizeForModel, wrapUntrusted } from "./prompt-guard";
import { patternFor } from "./vi-plain";

export interface TaskState {
  kind: "work" | "computer"; state: "running" | "waiting" | "followup"; task: string; startedAt: number; steps: number;
  lastText?: string; lastStep?: string; steers: readonly string[]; queued: number;
}
export type TaskCommand = { type: "stop_task"; lang: "vi" | "en" } | { type: "steer"; text: string; lang: "vi" | "en" };

const norm = (s: string): string => String(s ?? "").toLowerCase().normalize("NFC").replace(/["'“”‘’]/g, "").replace(/\s+/g, " ").trim();
const TONED = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/;
/** Lời đệm đầu câu: bỏ dần khi còn từ khác theo sau. */
const LEAD = /^(?:à|ờ|ừ|ừm|ok|oke|okay|này|nè|ê|hey|khoan|khoan đã|thôi|rồi|bạn ơi|bạn|em ơi|em|trợ lý|hãy|làm ơn|please|now|hãy giúp|giúp mình|giúp tôi|cho mình|cho tôi)[ ,]+/;
const TAIL = /[ ,]+(?:đi|nhé|nha|nhá|ạ|nào|luôn|ngay|ngay đi|giúp mình|giúp tôi|cho mình|cho tôi|dùm|giùm|với|please|now|right now|for me)$/;
/** Động từ của việc đang làm. Phải có trong mô tả việc thì mới coi là nói về việc đó. */
const VERBS = "vẽ|tô|viết|gõ|soạn|điền|tìm|tải|chép|sửa|dựng|thiết kế|tạo|ghi|nhập|tóm tắt|dịch|sắp xếp|dọn|draw|write|type|paint|search|download|fill|create";
const ING: Record<string, string> = { drawing: "draw", writing: "write", typing: "type", painting: "paint", searching: "search", downloading: "download", filling: "fill", creating: "create" };
const GENERIC = "làm|làm việc|việc|việc đó|việc này|việc đang làm|việc đang chạy|tác vụ|tác vụ này|thao tác|chạy|it|that|this|working|the task|this task|the job|what youre doing";
const STOP_VI = new RegExp(`^(?:dừng|ngừng|ngưng|hủy|huỷ)(?: lại)?(?: (${VERBS}|${GENERIC}))?(?: lại)?(?: nữa)?$`);
const STOP_NOT = new RegExp(`^(?:đừng|không cần|khỏi|khỏi cần|thôi không) (${VERBS}|${GENERIC})(?: nữa)?$`);
const STOP_EN = new RegExp(`^(?:stop|cancel|abort)(?: (${Object.keys(ING).join("|")}|${GENERIC}))?$`);
/** Câu hỏi / câu phủ định: không bao giờ là lệnh thêm nhanh. */
const ASKING = /\?|(?:^| )(?:không|chưa|hả|gì|nào|mấy|bao nhiêu|bao lâu|bao giờ|khi nào|sao|đâu|ai|đừng|khỏi|what|when|how|why|who|where|dont|not)(?: |$)/;

const hasWord = (hay: string, w: string): boolean => ` ${norm(hay).replace(/[^\p{L}\p{N}]+/gu, " ")} `.includes(` ${w} `);

/** Câu ngắn và rõ dành cho việc ĐANG chạy; null = để mô hình hiểu. */
export function parseTaskCommand(text: string, task: Pick<TaskState, "task" | "state" | "steers"> | null): TaskCommand | null {
  if (!task) return null;
  const said = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!said || said.length > 160) return null;
  let core = norm(said).replace(/[.!…]+$/, "").trim();
  if (/[,;:.!…\n]/.test(core.replace(LEAD, ""))) return null; // nhiều vế
  for (let i = 0; i < 4 && LEAD.test(core); i++) core = core.replace(LEAD, "").trim();
  for (let i = 0; i < 3 && TAIL.test(core); i++) core = core.replace(TAIL, "").trim();
  if (!core) return null;
  const about = [task.task, ...task.steers].join(" \n ");
  const knows = (v: string | undefined): boolean => !v || new RegExp(`^(?:${GENERIC})$`).test(v) || hasWord(about, ING[v] ?? v) || (v === "drawing" && hasWord(about, "vẽ")) || (v === "draw" && hasWord(about, "vẽ")) || (v === "vẽ" && hasWord(about, "draw"));
  if (task.state !== "followup") {
    const vi = STOP_VI.exec(core) ?? STOP_NOT.exec(core);
    if (vi && knows(vi[1])) return { type: "stop_task", lang: "vi" };
    const en = STOP_EN.exec(core);
    if (en && knows(en[1])) return { type: "stop_task", lang: "en" };
  }
  if (ASKING.test(core) || said.includes("?") || core.split(" ").length > 18) return null;
  const vi = new RegExp(`^(${VERBS}) (?:thêm .+|.+ nữa)$`).exec(core);
  if (vi && knows(vi[1])) return { type: "steer", text: said, lang: "vi" };
  if (/^thêm .+ (?:vào|trong|lên|ở) (?:đó|đấy|đây|tranh|bức tranh|hình|bức hình|bức vẽ|bài|trang|file|tệp)(?: này| đó| vẽ)?$/.test(core)) return { type: "steer", text: said, lang: "vi" };
  const en = /^(?:also )?(draw|write|type|paint|add) .+$/.exec(core);
  if (en && /^also | (?:too|as well|to (?:it|the (?:drawing|picture|page|file)))$/.test(core) && (en[1] === "add" || knows(en[1]))) return { type: "steer", text: said, lang: "en" };
  return null;
}

/** Tiếng đệm / tiếng ồn: khi trợ lý đang trả lời thì không coi là lượt nói (không ngắt câu trả lời). */
export function isFiller(text: string): boolean {
  const w = norm(text).replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter(Boolean);
  return !w.length || (w.length <= 3 && w.every((x) => /^(?:à|á|ạ|ờ|ơ|ừ|ừm|ừa|ừ hử|ùm|um|umm|uh|huh|hm+|hmm+|mhm|ơi|ô|ồ|oh|ah|eh|ê|dạ|vâng|ok|oke|okay)$/.test(x)));
}

const COMMON = new Set("mot con cai chiec cho va la co cua nay do kia di nhe nha duoc them vao trong ngoai len xuong o tai toi den dau roi chua khong voi nua thi ma nhung hay nhu gi nao sao the vay ban minh em anh chi dang lam viec muon can hien tren duoi the a an to of in on it is and or you me my for with this that please add also now what how where are do does".split(" "));
const words = (s: string): string[] => [...new Set(fold(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !COMMON.has(w)))];

/** Tỉ lệ từ có nghĩa của `text` xuất hiện trong lời người dùng (0..1). */
export function groundedRatio(text: string, said: readonly string[]): number {
  const a = words(text);
  if (!a.length) return 0;
  const u = new Set(said.flatMap(words));
  return a.filter((w) => u.has(w)).length / a.length;
}
const FORBIDS = /(?:^|[^\p{L}])(?:đừng|không|khỏi|khoan|chưa|ngoại trừ|trừ|don'?t|not|never|except|without)(?:[^\p{L}]|$)/iu;
/** Có chữ cấm/loại trừ không. Đuôi hỏi ("… được không?") không phải là cấm. */
export const forbids = (s: string): boolean => { const t = s.normalize("NFC").replace(/\s(?:không|khong|ko)[\s?.!]*$/iu, ""); return patternFor(t)(FORBIDS).test(t); };
/**
 * Chữ của mô hình có thay được lời người dùng để giao việc không: MỌI từ có nghĩa và mọi con số đều là của họ, và không làm rơi chữ cấm ("đừng gửi" không
 * thành "gửi"). Chặt như vậy vì chỉ một từ lạ ("… rồi xóa") cũng đổi hẳn việc; không đạt thì giao nguyên văn nên người dùng không mất gì.
 * Câu dài hay nhiều dòng thường là dán cả lá thư: chữ của thư cũng nằm trong đó nên không dùng làm gốc được.
 */
export function faithful(proposed: string, said: readonly string[]): boolean {
  if (said.some((s) => s.length > 600 || s.trim().split("\n").length > 2)) return false;
  if (groundedRatio(proposed, said) < 1 || (said.some(forbids) && !forbids(proposed))) return false;
  const nums = new Set(said.join(" ").match(/\d+/g));
  return (proposed.match(/\d+/g) ?? []).every((n) => nums.has(n));
}
/** Có ít nhất một từ có nghĩa chung với lời người dùng. */
export const sharesWords = (text: string, said: readonly string[]): boolean => groundedRatio(text, said) > 0;

/** Nguyên văn lời người dùng theo thứ tự nói (`said` xếp câu mới nhất trước). */
export const ownWords = (said: readonly string[]): string => [...said].reverse().map((s) => s.trim()).filter(Boolean).join(". ");
/**
 * Chữ sẽ chuyển cho việc đang chạy: lời diễn đạt của mô hình khi nó chỉ gồm chữ của người dùng (`faithful`), ngược lại là NGUYÊN VĂN câu người dùng vừa nói.
 * Nhờ vậy chữ lấy từ dữ liệu không tin cậy không bao giờ thành lệnh cho việc đang chạy, còn ý người dùng thì không mất.
 */
export const settleSteer = (proposed: string, said: readonly string[]): string => (faithful(proposed, said) ? proposed : ownWords(said));

const STOPPY = /(?:^|[^\p{L}])(?:dừng|ngừng|ngưng|hủy|huỷ|thôi|đừng|khỏi|kết thúc|không cần|nghỉ|stop|cancel|abort|quit|enough|halt|dung lai|ngung|huy|thoi)(?:[^\p{L}]|$)/iu;
/** Người dùng có thật sự nói tới việc dừng không (chặn `stop_task` do dữ liệu xúi). */
export const mayStop = (said: string): boolean => STOPPY.test(norm(said));

const cut = (s: string | undefined, n: number): string => { const t = sanitizeForModel(String(s ?? "")).text.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** Khối mô tả việc đang chạy cho lượt này. Chữ của agent/màn hình nằm trong khung dữ liệu; dòng đầu do app tự viết. */
export function taskContext(t: TaskState, now = Date.now()): string {
  const sec = Math.max(0, Math.round((now - t.startedAt) / 1000));
  const age = sec < 90 ? `${sec} giây` : `${Math.round(sec / 60)} phút`;
  const what = t.kind === "computer" ? "thao tác trên máy" : "làm việc với tệp/lệnh";
  const head = t.state === "followup"
    ? `[VIỆC VỪA XONG LƯỢT, CÒN NHẬN YÊU CẦU TIẾP: ${what}, ${t.steps} bước. Muốn làm thêm trên đó thì dùng steer.]`
    : `[VIỆC ĐANG CHẠY: ${what}, đã ${age}, ${t.steps} bước${t.state === "waiting" ? ", ĐANG CHỜ người dùng duyệt một thao tác" : ""}${t.queued ? `, còn ${t.queued} việc xếp hàng` : ""}. Việc vẫn tự chạy trong lúc trò chuyện.]`;
  const rows = [`Việc được giao: ${cut(t.task, 500)}`,
    ...(t.steers.length ? [`Đã thêm: ${t.steers.slice(-5).map((s) => cut(s, 160)).join(" | ")}`] : []),
    ...(t.lastStep ? [`Bước gần nhất: ${cut(t.lastStep, 160)}`] : []),
    ...(t.lastText ? [`Lời gần nhất của người làm: ${cut(t.lastText, 400)}`] : [])];
  return `${head}\n${wrapUntrusted("running_task", rows.join("\n"))}`;
}

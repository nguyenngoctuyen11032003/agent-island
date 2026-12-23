/**
 * Người dùng có đang NHỜ LÀM một việc trên máy không (cho `work` / `computer`) — THUẦN.
 * Chỉ dùng để quyết định "làm ngay" hay "hiện thẻ chờ bấm", nên không cần danh sách động từ đủ mọi thứ: câu không bắt đầu bằng động từ quen
 * vẫn chạy ngay khi việc mô hình viết ra nhắc lại phần lớn câu đó (`covers`). Chữ được giao luôn là chữ của người dùng (task-talk.ts `faithful`).
 */
import type { IslandAction } from "./actions";
import { groundedRatio } from "./task-talk";
import { patternFor } from "./vi-plain";

export type Job = Extract<IslandAction, { type: "work" | "computer" }>;
export const isJob = (a: IslandAction): a is Job => a.type === "work" || a.type === "computer";

const word = (alts: string): RegExp => new RegExp(`(?:^|[^\\p{L}])(?:${alts})(?:[^\\p{L}]|$)`, "iu");
/** Động từ của việc trên máy. Không có tóm tắt/đọc/dịch/soạn: trò chuyện cũng làm được, nên các câu đó phải khớp với việc mô hình đề xuất. */
const DO = "mở|bật|(?<!tóm )tắt|đóng|chạy|khởi động|truy cập|đăng|gửi|nhắn|trả lời (?:thư|mail|email|tin|khách|bình luận)|chuyển|gọi|vẽ|tô|gõ|nhập|điền|tạo|lập|dựng|thiết kế|sửa|chỉnh|đổi|thay|tăng|giảm|cập nhật|nâng cấp|cài|gỡ|xóa|xoá|dọn|sắp xếp|phân loại|gom|gộp|tách|cắt|ghép|nối|nén|giải nén|sao chép|chép|copy|dán|di chuyển|đưa|lưu|sao lưu|xuất|in (?:ra|file|tệp|tài liệu|giúp|hộ|tờ|bản)|tải|tìm|tra|kiểm tra|quét|đếm|bấm|nhấn|nhấp|chọn|kéo|cuộn|chụp|quay|đặt|thêm|bỏ|xoay|phóng to|thu nhỏ|tổng hợp|khôi phục|hoàn thành|tiếp tục|thử lại|cho (?:nó|thêm)|làm (?:giúp|hộ|cho|tiếp|lại|nốt|luôn|ngay|cái|bản|một|file|slide|theo)"
  + "|open|close|launch|start|run|send|reply|forward|draw|paint|type|fill|create|make|build|fix|change|update|install|uninstall|remove|delete|clean|organi[sz]e|sort|move|rename|merge|split|zip|unzip|extract|save|export|print|download|upload|find|search|check|scan|count|click|press|select|scroll|add|convert|back ?up|restore|test|deploy|commit|push|refactor|debug|resize|crop|set ?up|continue|resume|retry|redo";
/** Tìm/xem/kiểm tra: phần sau được phép là câu hỏi ("tìm xem có file nào trùng không"). */
const LOOK = /^(?:tìm|tra|kiểm tra|quét|đếm|xem|liệt kê|so sánh|tính|đọc|find|look up|search|check|scan|count|list|compare|calculate)(?=\s+\S)/iu;
const DO_FIRST = new RegExp(`^(?:${DO}|vào|take a (?:screenshot|photo|picture))(?=\\s|$)`, "iu"), DO_ANY = word(DO);
/** Lời đệm đầu vế, bỏ từng cái một. Có "mình muốn", không có "mình" trơn: "mình gửi báo cáo rồi" là kể, không phải nhờ. */
const LEAD = /^(?:ok|oke|okay|à|ừ|ừm|này|nè|ê|hey|thôi|giờ|bây giờ|hãy|làm ơn|vui lòng|please|bạn ơi|bạn|em ơi|em|trợ lý|claude|codex|(?:mình|tôi|em|anh|chị) (?:muốn|cần|nhờ)|i want|i need|you|can|could|would|will|to|giúp|giùm|hộ|nhờ|cho (?:mình|tôi)|có thể|thử|cứ|nhớ|sau đó|và|now|then|also|let'?s|help me)(?:[ ,]+|$)/iu;
const FAVOR = word("giúp|giùm|dùm|hộ (?:mình|tôi|em|anh|chị|cái|với)|nhờ bạn|làm ơn|vui lòng|please|(?:can|could|would|will) you|help me");
/** Lời nhờ lịch sự viết thành câu hỏi. */
const POLITE = /(?:^|\s)(?:được|đc) (?:không|ko|hông|chứ)$|(?:^|\s)có thể .*\s(?:không|ko)$|\s(?:nhé|nha|nhá|chứ|đi|luôn|với)$|^(?:can|could|would|will) you\s/iu;
const ABLE = /\s*(?:được|đc) (?:không|ko|hông|chứ)$/iu;
/** Hỏi để biết: từ để hỏi ở cuối câu, hoặc cụm hỏi ở giữa. "ngôi sao", "gì đó", "thế nào cũng được" không phải là hỏi. */
const ASK_END = /(?:^|\s)(?:gì|nào|chưa|hả|hở|không|ko|hông|đâu rồi|(?:cho|của|với|là) ai|(?:thì|làm|tại|ra|bị|là|có|không) sao)$/iu;
const ASK_MID = /(?:^|\s)(?:là gì|gì (?:vậy|thế|nhỉ|nhau|đây|không|cho|với|ở|trong)|làm gì (?:đấy|đó)|khác gì|nói gì|(?:thế|như) nào(?! cũng)|kiểu gì|cách nào|làm sao|tại sao|vì sao|sao lại|bao nhiêu(?! cũng)|bao giờ|bao lâu|khi nào|ở đâu(?! cũng)|mấy giờ|phải không|đúng không|có nên|có phải)(?=\s|$)|^(?:sao|what|why|which|who|how|when|where|is|are|does|did|do you)\s/iu;
/** Hỏi cách làm, hỏi đã làm chưa, hỏi có sao không: không phải nhờ dù có động từ. */
const HOW = /(?:^|\s)(?:thế nào|như nào|kiểu gì|cách nào|làm sao|tại sao|vì sao|sao lại|how|why)(?=\s|$)|(?:^|\s)(?:chưa|hả|hở|gì|nào|(?:cho|của|với|là) ai|sao)$|(?:^|\s)có (?:sao|nên|phải|an toàn|ảnh hưởng|mất|hại|vấn đề)(?:\s.*)?\s(?:không|ko)$/iu;
/** Đuôi câu hỏi bỏ đi trước khi nhìn từ để hỏi ("gửi cho ai bây giờ"). */
const ASK_TAIL = /(?:\s(?:bây giờ|thế|vậy|nhỉ|ạ|bạn))+$/iu;
/** Kể việc mình đã/đang làm, hay câu mở đầu lá thư dán vào: không phải nhờ. */
const TELLS = /^(?:kính|thân|dear)\s|^(?:mình|tôi|em|anh|chị|nó|họ|i) (?:vừa|đã|mới|đang|sẽ|just|have|already)\s/iu;
/** Điều chỉ `work` tra được: tin mới trên mạng, hay thứ nằm trong máy họ. Hỏi là đủ để đi tra, đúng như lời nhắc hệ thống dặn mô hình. */
const FRESH = word("giá|tỷ giá|tỉ giá|lãi suất|thời tiết|nhiệt độ|dự báo|tin tức|tin mới|thời sự|tỷ số|tỉ số|chứng khoán|weather|forecast|prices?|exchange rate|news|score|desktop|downloads?|documents|ổ [a-z]|ổ cứng|ổ đĩa|dung lượng|thư mục|(?:trong|trên) máy|máy (?:mình|tôi|này|tính)|my (?:computer|pc|laptop)|disk|folder");
const HANDS_OFF = /(?:^|\s)(?:đừng|khoan|khỏi|không|chưa)(?:\s+(?:có|cần|phải|được|vội))*\s+(?:làm|đụng|động|chạm|thao tác)(?:\s+(?:vào|tới|đến))?\s+(?:gì|cái gì|việc gì)|don'?t (?:do|touch|change) anything/iu;
/** Phần bị cấm trong một vế, từ chữ cấm trở đi. "không gửi được mail" là than hỏng, không phải cấm. */
const BARRED = new RegExp(`(?:^|\\s)(?:đừng|không|chưa|khỏi(?! dong)|khoan|don'?t|do not|never)(?:\\s+(?:có|cần|phải|nên|muốn|vội|được|bao giờ|need to|want to))*\\s+(?:${DO}|làm|đọc|xem|viết|soạn)(?=\\s|$)(?!\\s+được).*$`, "iu");
const CLAUSE = /[,;:\n]+|[.?!](?=\s|$)|\s(?:nhưng|mà|chỉ|rồi|but|just|then)\s/iu;
const SMALL_TALK = /^(?:xin chào|chào|hello|hi|hey|alo|cảm ơn|cám ơn|thank you|thanks|tạm biệt|bye|ok|oke|okay|ừ|ừm|vâng|dạ|được|thôi|khỏi|khoan|từ từ|tốt|tuyệt)(?:\s+(?:đã|khỏi|bạn|em|anh|chị|nhé|nha|nhiều|ạ|lắm|rồi|trợ lý|claude|codex|you|so|much|a|lot))*$/iu;
const FILL = /(?:^|\s)(?:giúp|giùm|dùm|hộ|nhờ|làm ơn|vui lòng|please|bao nhiêu|những|thế nào)(?=\s|$)/giu;
const EDGE = /^[\s"'“”‘’(]+|[\s"'“”‘’)?!.…]+$/g;

export interface JobWish {
  /** Có câu sai khiến rõ ràng: chạy ngay dù mô hình viết lại bằng chữ khác. */
  act: boolean;
  /** Phần người dùng nói mà không hỏi, không cấm, không chào ("" = không có gì để làm). */
  text: string;
  /** Câu hỏi phải đi tra mới biết. */
  fresh: string;
}

/** Bóc lời đệm đầu vế, mỗi lần một cụm (không lặp trong biểu thức để câu dài lặp chữ không làm treo). */
function core(c: string, re$: (re: RegExp) => RegExp): string {
  let t = c;
  for (let i = 0; i < 8; i++) { const n = t.replace(re$(LEAD), ""); if (n === t) break; t = n; }
  return t;
}

export function jobWish(line: string): JobWish {
  // Nhiều dòng thường là lời nhờ kèm nội dung dán vào: lời của họ ở dòng đầu, hoặc dòng cuối khi dòng đầu không mở ra danh sách (":").
  const rows = line.normalize("NFC").split("\n").map((x) => x.trim()).filter(Boolean);
  const s = (rows.length < 3 ? rows.join("\n") : /:$/.test(rows[0]!) ? rows[0]! : `${rows[0]!}\n${rows.at(-1)!}`).slice(0, 4000), re$ = patternFor(s), kept: string[] = [], fresh: string[] = [];
  let act = false;
  if (re$(HANDS_OFF).test(s)) return { act, text: "", fresh: "" };
  for (const part of s.split(/(?<=[?!\n])|(?<=\.)\s+/)) {
    const bare = part.replace(EDGE, "").replace(/\s+/g, " ").replace(/(\s(?:đi|lên|thôi)) nào$/iu, "$1");
    if (!bare) continue;
    // "à" cuối câu là hỏi lại; gõ không dấu thì "a" thường là "ạ" nên chỉ xét chữ có dấu.
    const again = /\sà$/iu.test(bare), asks = /\?\s*$/.test(part) || again || re$(ASK_END).test(bare.replace(re$(ASK_TAIL), "")) || re$(ASK_MID).test(bare);
    if (asks && re$(FRESH).test(bare)) fresh.push(bare);
    const polite = !again && !re$(HOW).test(bare.replace(re$(ASK_TAIL), "")) && (re$(POLITE).test(bare) || re$(FAVOR).test(bare));
    for (const raw of part.split(CLAUSE)) {
      const c = raw.replace(EDGE, "").replace(/\s+/g, " ").replace(re$(BARRED), "").trim();
      if (!c || re$(SMALL_TALK).test(c)) continue;
      const own = core(c, re$), favor = re$(FAVOR).test(c), look = re$(LOOK).test(own);
      let does = re$(DO_FIRST).test(own) || (favor && re$(DO_ANY).test(c));
      if (asks && !look) {
        if (!polite) continue;
        // "dọn được không?" hỏi có được phép không; phải có thứ để làm mới là nhờ.
        if (does && !favor && !/\s/.test(own.replace(re$(ABLE), ""))) does = false;
        if (!does) continue;
      }
      if (!favor && (/\s(?:rồi|roi)$/iu.test(c) || (!does && re$(TELLS).test(c)))) continue;
      act ||= does;
      kept.push(c);
    }
  }
  return { act, text: kept.join(" , "), fresh: fresh.join(" , ") };
}

/** Việc `task` có nhắc lại ít nhất một nửa số từ có nghĩa của câu `say` không. */
export const covers = (say: string, task: string): boolean => !!say && groundedRatio(say.replace(patternFor(say)(FILL), " "), [task]) >= 0.5;

/** Câu đề nghị ở cuối lời trợ lý ("Mình xóa 5 tệp trùng nhé?"): người dùng gật thì đó là việc họ đồng ý. Không phải đề nghị → "". */
export function offerOf(reply: string): string {
  const last = reply.trim().split(/(?<=[.?!…])\s+|\n+/).filter(Boolean).at(-1)?.trim() ?? "";
  return last.length <= 300 && /\?$|\s(?:nhé|nha|chứ)[.!]*$/iu.test(last) ? last : "";
}

/** Câu ngắn nối vào lời nhờ trước ("Downloads", "to hơn chút nữa"): tự nó chưa thành lệnh, và việc mô hình đề xuất có nhắc tới nó. */
export function leansBack(say: string, actions: readonly IslandAction[]): boolean {
  if (say.trim().split(/\s+/).length > 8) return false;
  const w = jobWish(say);
  return !w.act && !!w.text && actions.some((a) => isJob(a) && covers(w.text, a.task));
}

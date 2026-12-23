/**
 * Mở trang web và mở video YouTube theo lời nói — THUẦN (không mạng, không electron).
 *  - `safeWebUrl`: chỉ http/https, không kèm tài khoản, không ký tự lạ.
 *  - `parseWebIntent`: "mở youtube phim Mắt Biếc" → làm ngay, khỏi chờ mô hình. Câu mơ hồ ("phim gì đó") → null.
 *  - `pickVideo`: chọn video khớp nhất trong trang kết quả; không đủ chắc → null (nơi gọi mở trang kết quả và nói rõ).
 */
import { fold } from "./app-match";
import { groundedRatio } from "./task-talk";
import { patternFor } from "./vi-plain";

const YOUTUBE = "https://www.youtube.com/";
export const ytResultsUrl = (q: string): string => `${YOUTUBE}results?search_query=${encodeURIComponent(q)}`;
export const ytWatchUrl = (id: string): string => `${YOUTUBE}watch?v=${id}`;

/** Địa chỉ mở được: chuỗi đã chuẩn hóa, hoặc null. "vnexpress.net" (thiếu giao thức) → https. */
export function safeWebUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > 1000 || /[\u0000-\u0020\u007f\\"'<>`]/.test(s)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z0-9.-]+:\d{1,5}(?:[/?#]|$)/i.test(s);
  let u: URL;
  try { u = new URL(hasScheme ? s : `https://${s}`); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || !u.hostname) return null;
  if (u.hostname !== "localhost" && !u.hostname.includes(".") && !u.hostname.startsWith("[")) return null;
  return u.toString();
}

/** Trang phổ biến: tên người ta hay nói → địa chỉ. */
const SITES: Record<string, string> = {
  youtube: YOUTUBE, "you tube": YOUTUBE, "du tup": YOUTUBE, google: "https://www.google.com/", gmail: "https://mail.google.com/",
  facebook: "https://www.facebook.com/", "phay buc": "https://www.facebook.com/", github: "https://github.com/", wikipedia: "https://vi.wikipedia.org/",
  "google maps": "https://www.google.com/maps", "ban do": "https://www.google.com/maps", "google drive": "https://drive.google.com/", "google docs": "https://docs.google.com/",
  chatgpt: "https://chatgpt.com/", claude: "https://claude.ai/", tiktok: "https://www.tiktok.com/", shopee: "https://shopee.vn/", vnexpress: "https://vnexpress.net/", "tuoi tre": "https://tuoitre.vn/",
};
const SITE_HOSTS = new Set(Object.values(SITES).map((u) => new URL(u).hostname));

const SUFFIX = new Set("com net org edu gov co info io dev ai app tv me vn uk us jp kr".split(" "));
/** Từ của chính địa chỉ (đường tìm kiếm quen thuộc), không phải nội dung. */
const ROUTE = /^(?:results|search|watch|maps|dir|place|u|0|1|com|tag|topics?|vi|en|www)$/i;
/** Phần sau tên miền có chở chữ nào KHÔNG phải của người dùng không. Trang phổ biến cũng nhận dữ liệu qua địa chỉ (Google Forms ghi luôn `entry.1=…`). */
function carriesStranger(u: URL, said: readonly string[]): boolean {
  const text = (s: string): string => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };
  const bits = [...u.pathname.split("/").map(text), ...[...u.searchParams.values()], text(u.hash.slice(1))].map((s) => s.trim()).filter((s) => s && !ROUTE.test(s));
  return bits.length > 0 && groundedRatio(bits.join(" ").replace(/[-_.]/g, " "), said) < 0.85;
}
/**
 * Mở được ngay không: người dùng có nhắc tới trang này (tên miền chính nằm trong lời nói) hoặc là trang phổ biến, VÀ địa chỉ không kèm chữ lạ.
 * Không có gốc → chờ người dùng bấm thẻ: thư hay trang web có thể xúi mô hình mở một địa chỉ mang theo dữ liệu riêng.
 */
export function webGrounded(url: string, said: readonly string[]): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  const hay = said.map((s) => fold(s).replace(/[^a-z0-9]+/g, "")).join(" ");
  if (u.hostname === "localhost") return hay.includes("localhost");
  if (carriesStranger(u, said)) return false;
  if (SITE_HOSTS.has(u.hostname) && u.protocol === "https:") return true;
  // Chỉ nhãn đăng ký ("dantri" trong dantri.com.vn): "mail.evil.com" không được mượn chữ "mail" trong câu của người dùng.
  const labels = u.hostname.split(".");
  while (labels.length > 1 && SUFFIX.has(labels.at(-1)!)) labels.pop();
  const name = labels.at(-1)!.replace(/-/g, "");
  return name.length >= 4 && hay.includes(name);
}

export type WebIntent = { type: "play"; query: string; lang: "vi" | "en" } | { type: "web"; url: string; label: string; lang: "vi" | "en" };

const clean = (s: string): string => s.normalize("NFC").replace(/["“”‘’]/g, " ").replace(/[.!…]+$/g, "").replace(/\s+/g, " ").trim();
const HEAD = /^(?:(?:ok|oke|okay|à|ừ|này|ê|hey|hãy|làm ơn|please|bạn ơi|bạn|trợ lý|giúp mình|giúp tôi|cho mình|cho tôi|can you|could you|mình muốn|tôi muốn|i want to)[ ,]+)+/i;
const END = /(?:[ ,]+(?:đi|nhé|nha|nhá|ạ|nào|luôn|ngay|giúp mình|giúp tôi|giúp em|cho mình|cho tôi|cho em|cho mình xem|cho tôi xem|cho mình nghe|cho tôi nghe|với|please|for me|now))+$/i;
/** Đuôi chỉ là lời đệm khi câu mở TRANG ("mở youtube lên"); với bài hát thì có thể là tên bài ("Vùng Lên") nên không bỏ. */
const END_SITE = /(?:[ ,]+(?:lên|ra|giùm|dùm|hộ|giúp|cái|bạn|em|mình|xem|coi|đi|nhé|nha|với|up))+$/i;
const OPEN = "(?:mở|bật|vào|xem|nghe|phát|chạy|open|play|watch|put on)";
const YT = "(?:youtube|you tube|diu túp|du túp|iu túp)";
/** Nội dung chưa rõ hoặc còn kèm việc khác: để mô hình hỏi lại / chia việc. */
const VAGUE = /(?:^| )(?:gì|nào|đó|kia|này|nãy|ấy|bất kỳ|bất kì|something|anything|some|that|this|it)(?: |$)/i;
const MORE = /(?:^| )(?:rồi|xong|sau đó|đồng thời|và (?:tìm|gửi|viết|bấm|ghi|đăng|bình luận|tải)|then|and then)(?: |$)|[,;?\n]/i;

/** Mở đầu bằng loại nội dung thì phần sau là TÊN, dù tên có chữ như câu hỏi ("bài Sao Anh Chưa Về Nhà"). */
const TITLED = /^(?:phim|bài hát|bài nhạc|bản nhạc|ca khúc|bài|nhạc|video|clip|mv|podcast|karaoke|trailer|anime|hoạt hình|movie|song|music video) \S/i;
/** Chữ của một câu NÓI VỀ YouTube hoặc cách mở ("bị lỗi", "trên Chrome", "kids"), không phải tên bài: để mô hình hiểu. */
const ABOUT = /(?:^| )(?:không|chưa|hả|à|sao|thế|vậy|mấy|bao|đâu|ai|là|bị|được|có|hay|với|trên|bằng|ở|để|cho|của|tab|lỗi|lag|chậm|quá|rồi|đang|vừa|cứ|nó|tính|giá|tiền|xem|coi|nghe|nhiều|xóa|tắt|đóng|lên|xuống|ra|lại|toàn màn hình|kênh|kids|studio|shorts|premium|music|tv|app|is|isn't|isnt|are|was|has|not|down|slow|working|broken|how|why|on|in|with|using|new)(?: |$)/i;
const ELSE = /^(?:kênh|trang|playlist|danh sách phát|lịch sử|đăng ký|channel|history)(?: |$)|(?:^| )của (?:mình|tôi|em|tớ)$/i;
const YT_FIRST = new RegExp(`^(${OPEN} )?(?:trên )?${YT}(?: ${OPEN}| tìm| và (?:mở|xem|nghe|tìm))?(?: cho (?:mình|tôi))? (.+)$`, "i");
const YT_LAST = new RegExp(`^(?:${OPEN}|tìm) (.+?) (?:trên|ở|trong|on|from) ${YT}$`, "i");
const SITE = new RegExp(`^${OPEN} (?:trang web |trang |web |website )?(.+)$`, "i");
const Q_HEAD = new RegExp(`^(?:${OPEN}|tìm|for|and play|and search) `, "i");
const KIND_ONLY = /^(?:phim|nhạc|video|clip|bài hát|bài|mv|movie|music|song|a movie|a song)$/i;

/** Câu đủ rõ để mở ngay. Chỉ nhận khi TOÀN BỘ câu là yêu cầu mở. */
export function parseWebIntent(text: string): WebIntent | null {
  let s = clean(String(text ?? ""));
  if (!s || s.length > 200) return null;
  const re$ = patternFor(s);
  s = s.replace(re$(HEAD), "").replace(re$(END), "").trim();
  if (re$(MORE).test(s)) return null;
  const lang: "vi" | "en" = /^(?:open|play|watch|put on)\b/i.test(s) ? "en" : "vi";
  const site = re$(SITE).exec(s);
  if (site) {
    const label = SITES[fold(site[1]!)] ? site[1]!.trim() : site[1]!.replace(re$(END_SITE), "").trim();
    const url = SITES[fold(label)];
    if (url) return { type: "web", url, label, lang };
    if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|vn|net|org|io|dev|ai|edu|gov|info|app|tv|me)(?:\/\S*)?$/i.test(site[1]!)) { const u = safeWebUrl(site[1]!); if (u) return { type: "web", url: u, label: site[1]!, lang }; }
  }
  const first = re$(YT_FIRST).exec(s), last = first ? null : re$(YT_LAST).exec(s);
  const q = (first?.[2] ?? last?.[1])?.replace(re$(Q_HEAD), "").trim();
  if (!q || q.length < 2 || re$(VAGUE).test(q) || !/\p{L}{2}|\p{N}/u.test(q)) return null;
  // Chỉ có tên loại ("phim", "nhạc") thì chưa đủ rõ; kênh, lịch sử… không phải một video.
  if (re$(KIND_ONLY).test(q) || re$(ELSE).test(q)) return null;
  // "youtube …" không kèm động từ hay loại nội dung thường là nói VỀ YouTube ("youtube dạo này chán"), trừ khi gọi đúng số tập.
  if (first && !re$(TITLED).test(q) && (re$(ABOUT).test(q) || (!first[1] && !re$(/ tập \d+$/i).test(q)))) return null;
  return { type: "play", query: q, lang };
}

export interface Video { id: string; title: string; channel: string; /** Giây; 0 = phát trực tiếp / không rõ. */ seconds: number }

const secs = (s: string): number => (/^\d+(?::\d{2}){1,2}$/.test(s) ? s.split(":").reduce((a, x) => a * 60 + Number(x), 0) : 0);

/** Đọc danh sách video từ trang kết quả (khối ytInitialData). Trang đổi dạng / trang xin đồng ý → []. */
export function parseYouTubeResults(html: string, limit = 15): Video[] {
  const m = /ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s.exec(html);
  if (!m) return [];
  let data: unknown;
  try { data = JSON.parse(m[1]!); } catch { return []; }
  const out: Video[] = [];
  const stack: unknown[] = [data];
  type R = { videoId?: unknown; title?: { runs?: Array<{ text?: unknown }> }; ownerText?: { runs?: Array<{ text?: unknown }> }; lengthText?: { simpleText?: unknown } };
  let guard = 0;
  while (stack.length && out.length < limit && guard++ < 200_000) {
    const x = stack.pop();
    if (!x || typeof x !== "object") continue;
    if (!Array.isArray(x)) {
      const v = (x as { videoRenderer?: R }).videoRenderer;
      if (v && typeof v.videoId === "string" && /^[\w-]{11}$/.test(v.videoId)) {
        const text = (r?: { runs?: Array<{ text?: unknown }> }) => (Array.isArray(r?.runs) ? r.runs.map((y) => String(y?.text ?? "")).join("") : "").slice(0, 200);
        if (!out.some((y) => y.id === v.videoId)) out.push({ id: v.videoId, title: text(v.title), channel: text(v.ownerText), seconds: secs(String(v.lengthText?.simpleText ?? "")) });
        continue;
      }
    }
    const kids = Array.isArray(x) ? x : Object.values(x);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]); // giữ thứ tự của trang
  }
  return out;
}

const NOISE = new Set("mo bat xem nghe phat phim bai hat nhac video clip mv youtube tren cho minh toi cua the a an of movie film song music full hd vietsub thuyet minh ban day du play watch official".split(" "));
const toks = (s: string): string[] => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Dạng "ăn theo": chỉ chọn khi người dùng gọi đúng tên dạng đó. */
const SPIN = ["review", "trailer", "teaser", "ost", "reaction", "tom tat", "karaoke", "cover", "remix", "parody", "beat", "hau truong", "behind the scenes", "speed up", "sped up", "slowed", "nightcore", "phan tich"];

/** Khác nhau đúng một chữ cái (thay, thêm hoặc bớt). */
function offByOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return d + (a.length - i) + (b.length - j) <= 1;
}

export interface VideoPick { video: Video; /** Tỉ lệ từ khóa của người dùng có trong tên/kênh. */ coverage: number }

/** Video khớp nhất với lời người dùng, hoặc null khi không đủ chắc. */
export function pickVideo(query: string, videos: readonly Video[]): VideoPick | null {
  const q = fold(query);
  const spin = SPIN.some((s) => ` ${q} `.includes(` ${s} `));
  const film = !spin && /(?:^| )(?:phim|movie|film)(?: |$)/.test(q);
  const want = toks(query).filter((w) => !NOISE.has(w));
  const has = (hay: string, w: string) => ` ${hay} `.includes(` ${w} `);
  let best: { p: VideoPick; score: number } | null = null;
  videos.forEach((v, i) => {
    const title = toks(v.title).join(" "), all = `${title} ${toks(v.channel).join(" ")}`;
    // Tên viết liền trong kênh ("SonTungMTP") cũng tính là khớp.
    const tight = all.replace(/ /g, "");
    // Nghe nhầm một chữ ("mắt biết" → "Mắt Biếc") vẫn tính, nhưng nhẹ hơn khớp đúng.
    const near = all.split(" ").filter((x) => x.length >= 3);
    const hit = want.reduce((n, w) => n + (has(all, w) || (w.length >= 4 && tight.includes(w)) ? 1 : /^[a-z]{3,}$/.test(w) && near.some((x) => offByOne(w, x)) ? 0.75 : 0), 0);
    const coverage = want.length ? hit / want.length : 1;
    // Số tập phải đúng số: "tập 5" không được mở tập 6.
    if (want.some((w) => /^\d+$/.test(w) && !has(all, w))) return;
    let score = coverage * 100 - i * 4;
    for (const s of SPIN) if (has(title, s) && !has(q, s)) score -= 45;
    if (film) score += v.seconds >= 3600 ? 40 : v.seconds >= 1200 ? 15 : v.seconds ? -30 : 0;
    if (!best || score > best.score) best = { p: { video: v, coverage }, score };
  });
  const b = best as { p: VideoPick; score: number } | null;
  if (!b || b.p.coverage < 0.6 || b.score < 30) return null;
  // Hỏi PHIM mà chỉ có đoạn ngắn: đó không phải bộ phim.
  if (film && b.p.video.seconds > 0 && b.p.video.seconds < 1200) return null;
  return b.p;
}

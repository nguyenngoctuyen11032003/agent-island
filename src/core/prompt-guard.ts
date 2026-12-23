/**
 * Lọc dữ liệu nhạy cảm TRƯỚC KHI vào ngữ cảnh gửi cho CLI/mô hình (M6-assistant, mục 10.6) và nguồn sự thật cho
 * dòng "Sẽ gửi: …" trên giao diện Trợ lý. File thuần (không Electron/Node): dùng được ở main lẫn renderer.
 *
 * Hai phần:
 *  1. sanitizeForModel(): che OTP, mật khẩu, mã khôi phục, số thẻ (Luhn), CCCD/CMND/hộ chiếu, IBAN, token/khóa (bọc redact.ts).
 *  2. composeOutgoing() / buildOutgoingPreview(): MỘT hàm ghép lời nhắc dùng cho cả lúc gửi thật lẫn lúc xem trước,
 *     nên "Sẽ gửi" không bao giờ lệch với nội dung thật.
 *
 * Hiệu năng: mọi lượng từ lặp đều bị chặn trên, mọi mẫu neo bằng lookbehind → thời gian tuyến tính (có test 1 MB).
 */
import { REDACT_MASK } from "./m10-types";
import { redact, type RedactOptions } from "./redact";

export type RedactionKind = "otp" | "password" | "recovery-code" | "card" | "token" | "secret-key" | "id-number" | "iban";
export interface Redaction { kind: RedactionKind; count: number }
export interface SanitizeResult { text: string; redactions: Redaction[] }
export interface SanitizeOptions {
  /** Tắt một số loại (ví dụ cho văn bản mô tả mà người dùng chủ động muốn gửi nguyên văn). Mặc định: bật hết. */
  disable?: readonly RedactionKind[];
}

const MARK: Record<Exclude<RedactionKind, "token" | "secret-key">, string> = {
  otp: "[đã che: OTP]",
  password: "[đã che: mật khẩu]",
  "recovery-code": "[đã che: mã khôi phục]",
  card: "[đã che: số thẻ]",
  "id-number": "[đã che: số định danh]",
  iban: "[đã che: IBAN]",
};

// Ranh giới "từ" theo Unicode (\b của JS chỉ hiểu ASCII nên tiếng Việt có dấu bị sai).
const LB = "(?<![\\p{L}\\p{N}_])";
const LA = "(?![\\p{L}\\p{N}_])";

/* ---------- OTP / mã xác thực ---------- */
const OTP_STRONG = "otp|one[- ]?time[- ]?(?:pass(?:word|code)?|code|pin)|2fa|mfa|mã dùng một lần|mã một lần|mã sử dụng một lần|ma dung mot lan|ma mot lan";
const OTP_WEAK = "(?:verification|verify|security|login|log-in|sign-?in|authentication|auth|confirmation|access|activation|reset)[ -]code|passcode|your (?:verification |login |security |one-time |sign-in )?code|mã xác (?:minh|thực|nhận)|mã đăng nhập|mã bảo mật|mã kích hoạt|mã truy cập|mã của bạn|ma xac (?:minh|thuc|nhan)|ma dang nhap|ma bao mat";
const GAP = "[^\\d\\n]{0,30}?";
const CODE_STRONG = "\\d{4,8}|\\d{3}[ -]\\d{3}";
const CODE_WEAK = "\\d{6,8}|\\d{3}[ -]\\d{3}";
// Từ khóa → mã (OTP: 482913), mã → từ khóa (482913 is your verification code).
const OTP_FWD_STRONG = new RegExp(`(${LB}(?:${OTP_STRONG})${LA}${GAP})(?<![\\d])(?:${CODE_STRONG})(?![\\d])`, "giu");
const OTP_FWD_WEAK = new RegExp(`(${LB}(?:${OTP_WEAK})${LA}${GAP})(?<![\\d])(?:${CODE_WEAK})(?![\\d])`, "giu");
const OTP_BACK = new RegExp(`(?<![\\d])(?:${CODE_WEAK})(?![\\d])(${GAP}${LB}(?:${OTP_STRONG}|${OTP_WEAK})${LA})`, "giu");

/* ---------- mật khẩu ---------- */
const PW_KW = "mật khẩu|mat khau|mật mã|mat ma|password|passwd|passcode|passphrase|pwd|pw|mã pin|ma pin|pin code";
const PW_FILL = "(?:\\s+(?:mới|cũ|wifi|wi-fi|của tôi|của mình|của bạn|my|new|old|admin|root|email|mail|tài khoản|account)){0,2}";
const PW_VALUE = `"[^"\\n]{1,100}"|'[^'\\n]{1,100}'|[^\\s"'\`;,]{1,100}`;
const PW_SEP = new RegExp(`(${LB}(?:${PW_KW})${PW_FILL}\\s*[:=＝：]\\s*)(${PW_VALUE})`, "giu");
// Dạng "… là/is …": cho phép vài từ đệm bất kỳ ("mật khẩu wifi nhà là …") vì giá trị còn phải trông như mật khẩu (looksSecret).
const PW_IS = new RegExp(`(${LB}(?:${PW_KW})(?:\\s+\\p{L}{1,12}){0,3}?\\s+(?:là|la|is|was)\\s+)(${PW_VALUE})`, "giu");
const ALREADY = /^(?:\*{3}|\[đã|\uE000|[\uE001-\uE007])/;
/** "mật khẩu là gì" / "password is required": chỉ che khi giá trị trông như mật khẩu (có số, ký hiệu hoặc chữ hoa lẫn thường). */
const looksSecret = (v: string) => { const s = v.replace(/^["']|["']$/g, "").replace(/[?!.,;:)\]]+$/u, ""); return /\d/.test(s) || /[^\p{L}\p{N}\s]/u.test(s) || (/\p{Ll}/u.test(s) && /\p{Lu}/u.test(s)); };

/* ---------- mã khôi phục ---------- */
const RC_KW = new RegExp(`${LB}(?:(?:recovery|backup|reset)[ -](?:codes?|keys?)|2fa (?:backup )?codes?|mã (?:khôi phục|dự phòng|sao lưu|hồi phục)|ma (?:khoi phuc|du phong|sao luu))${LA}`, "giu");
const RC_REGION = 400;
const RC_CODE = /(?<![A-Za-z0-9-])(?=[A-Za-z0-9-]{0,24}\d)[A-Za-z0-9]{4,10}(?:-[A-Za-z0-9]{4,10}){0,3}(?![A-Za-z0-9-])/g;
// Không cần từ khóa: XXXX-XXXX-XXXX (chữ hoa/số, ≥ 3 nhóm, có ít nhất một chữ số) — kiểu mã khôi phục / khóa bản quyền.
const RC_DASHED = /(?<![A-Za-z0-9-])[A-Z0-9]{4,6}(?:-[A-Z0-9]{4,6}){2,4}(?![A-Za-z0-9-])/g;
const alnum = (s: string) => s.replace(/[^A-Za-z0-9]/g, "");

/* ---------- định danh ---------- */
const ID_KW = "cccd|cmnd|cmt|căn cước(?: công dân)?|can cuoc(?: cong dan)?|chứng minh(?: nhân dân| thư)?|chung minh(?: nhan dan| thu)?|số định danh(?: cá nhân)?|so dinh danh|national id|id number|identity (?:card|number)|ssn|social security(?: number)?";
const ID_NUM = "\\d{12}|\\d{9}|\\d{3}-\\d{2}-\\d{4}";
const ID_FWD = new RegExp(`(${LB}(?:${ID_KW})${LA}[^\\d\\n]{0,25}?)(?<!\\d)(?:${ID_NUM})(?!\\d)`, "giu");
const ID_BACK = new RegExp(`(?<!\\d)(?:\\d{12}|\\d{9})(?!\\d)([^\\d\\n]{0,25}?${LB}(?:${ID_KW})${LA})`, "giu");
const PASSPORT = new RegExp(`(${LB}(?:passport|hộ chiếu|ho chieu)${LA}[^\\p{L}\\p{N}\\n]{0,15}(?:(?:số|so|no\\.?|number)[^\\p{L}\\p{N}\\n]{0,15})?)[A-Za-z]\\d{7,8}(?!\\d)`, "giu");

/* ---------- thẻ ngân hàng ---------- */
const CARD = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;
const CARD_KW = new RegExp(`${LB}(?:thẻ|the tin dung|thẻ tín dụng|card|visa|mastercard|master card|amex|cvv|cvc|credit|debit|tín dụng|ghi nợ)${LA}`, "iu");

export function luhn(digits: string): boolean {
  let sum = 0, dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d; dbl = !dbl;
  }
  return sum % 10 === 0;
}
/** Đầu số + độ dài khớp một mạng thẻ phổ biến (Visa, Mastercard, Amex, Discover, JCB, Diners, UnionPay, NAPAS). */
export function plausibleIssuer(d: string): boolean {
  const n = d.length, p2 = +d.slice(0, 2), p3 = +d.slice(0, 3), p4 = +d.slice(0, 4), p6 = +d.slice(0, 6);
  if (d[0] === "4") return n === 13 || n === 16 || n === 19;
  if ((p2 >= 51 && p2 <= 55) || (p4 >= 2221 && p4 <= 2720)) return n === 16;
  if (p2 === 34 || p2 === 37) return n === 15;
  if (p4 === 6011 || p2 === 65 || (p3 >= 644 && p3 <= 649) || (p6 >= 622126 && p6 <= 622925)) return n >= 16 && n <= 19;
  if (p4 >= 3528 && p4 <= 3589) return n >= 16 && n <= 19;
  if ((p3 >= 300 && p3 <= 305) || p2 === 36 || p2 === 38 || p2 === 39) return n >= 14 && n <= 19;
  if (p2 === 62) return n >= 16 && n <= 19;
  if (p4 === 9704) return n >= 16 && n <= 19;
  return false;
}

/* ---------- IBAN ---------- */
const IBAN = /(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?(?![A-Za-z0-9])/g;
export function ibanValid(raw: string): boolean {
  const s = raw.replace(/ /g, "").toUpperCase();
  if (s.length < 15 || s.length > 34) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = ch >= "A" ? ch.charCodeAt(0) - 55 : ch.charCodeAt(0) - 48;
    if (v < 0 || v > 35) return false;
    rem = v > 9 ? (rem * 100 + v) % 97 : (rem * 10 + v) % 97;
  }
  return rem === 1;
}

/* ---------- token / khóa (redact.ts) ---------- */
const KEY_MARKERS = /PRIVATE KEY\*\*\*|\bsk-\*\*\*|\bsk_\*\*\*|AKIA\*\*\*|AIza\*\*\*|GOCSPX-\*\*\*|\bSK\*\*\*|\bkey-\*\*\*|b64\*\*\*|pypi-\*\*\*|npm_\*\*\*|hf_\*\*\*|dckr_pat_\*\*\*|SG\.\*\*\*|(?:api[_-]?key|secret|private[_-]?key|access[_-]?key|signing[_-]?key)[\w.-]*["']?=\*\*\*/gi;
// Dấu che cũ (***) và dấu che M10 (REDACT_MASK) đều được đếm là một lần che.
const STARS = new RegExp(`\\*\\*\\*|${REDACT_MASK}`, "g");
const count = (s: string, re: RegExp) => { let n = 0; for (const _ of s.matchAll(re)) n++; return n; };

/**
 * Chỗ đã che được đánh dấu bằng ký tự vùng riêng (U+E000…) trong lúc xử lý để redact.ts (chạy sau cùng) không "ăn" luôn dấu che
 * — ví dụ "mật khẩu: [đã che…]" sẽ bị mẫu tiếng Việt của redact đổi thành "***" — rồi mới đổi lại thành chữ dễ đọc.
 */
const SENT: Record<keyof typeof MARK, string> = { otp: "\uE001", password: "\uE002", "recovery-code": "\uE003", card: "\uE004", "id-number": "\uE005", iban: "\uE006" };
const SENT_RE = /[\uE000-\uE007]/;
const SENT_SPLIT = /([\uE000-\uE007])/;
const MARK_BY_SENT = new Map(Object.entries(SENT).map(([k, v]) => [v, MARK[k as keyof typeof MARK]]));

/** redact() từng đoạn nằm giữa các dấu che (không để mẫu của redact nuốt dấu che). */
function redactAround(text: string, o: RedactOptions = {}): string {
  if (!SENT_RE.test(text)) return redact(text, o);
  return text.split(SENT_SPLIT).map((part, i) => (i % 2 ? part : redact(part, o))).join("");
}

export function sanitizeForModel(input: string, opts: SanitizeOptions = {}): SanitizeResult {
  const off = new Set<RedactionKind>(opts.disable ?? []);
  const found = new Map<RedactionKind, number>();
  const bump = (k: RedactionKind, n: number) => { if (n > 0) found.set(k, (found.get(k) ?? 0) + n); };
  let text = typeof input === "string" ? input : String(input ?? "");
  if (/[̀-ͯ]/.test(text)) text = text.normalize("NFC");
  // Ký tự vùng riêng trong đầu vào có thể giả dấu che: bỏ đi. Dấu che chữ đã có sẵn (lần lọc trước) đổi lại thành dấu hiệu để chạy lại không làm hỏng.
  text = text.replace(/[-]/g, "");
  for (const [k, m] of Object.entries(MARK)) text = text.split(m).join(SENT[k as keyof typeof MARK]);

  const run = (kind: Exclude<RedactionKind, "token" | "secret-key">, f: (t: string, mark: string) => { text: string; n: number }) => {
    if (off.has(kind)) return;
    const r = f(text, SENT[kind]);
    text = r.text; bump(kind, r.n);
  };
  /** Thay mọi khớp của `re`; `fn` trả chuỗi thay thế hoặc null (bỏ qua khớp này). */
  const replace = (t: string, re: RegExp, fn: (m: RegExpExecArray) => string | null) => {
    re.lastIndex = 0;
    let out = "", last = 0, n = 0;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      if (m[0] === "") { re.lastIndex++; continue; }
      const rep = fn(m);
      if (rep === null) { re.lastIndex = m.index + 1; continue; }
      out += t.slice(last, m.index) + rep;
      last = m.index + m[0].length;
      n++;
    }
    return { text: out + t.slice(last), n };
  };

  run("otp", (t, mark) => {
    let n = 0;
    for (const re of [OTP_FWD_STRONG, OTP_FWD_WEAK]) { const r = replace(t, re, (m) => `${m[1]}${mark}`); t = r.text; n += r.n; }
    const r = replace(t, OTP_BACK, (m) => `${mark}${m[1]}`);
    return { text: r.text, n: n + r.n };
  });

  run("password", (t, mark) => {
    let n = 0;
    const r1 = replace(t, PW_SEP, (m) => (ALREADY.test(m[2]!) ? null : `${m[1]}${mark}`));
    t = r1.text; n += r1.n;
    const r2 = replace(t, PW_IS, (m) => (ALREADY.test(m[2]!) || !looksSecret(m[2]!) ? null : `${m[1]}${mark}`));
    return { text: r2.text, n: n + r2.n };
  });

  run("card", (t, mark) => replace(t, CARD, (m) => {
    const digits = m[0].replace(/[ -]/g, "");
    if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits) || !luhn(digits)) return null;
    // Luhn một mình khớp nhầm ~10% số bất kỳ (mã đơn hàng, dấu thời gian): cần đầu số của một mạng thẻ, hoặc từ khóa "thẻ/card/cvv" ngay cạnh.
    if (plausibleIssuer(digits)) return mark;
    const ctx = t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40);
    return CARD_KW.test(ctx) ? mark : null;
  }));

  run("recovery-code", (t, mark) => {
    // 1) vùng ngay sau từ khóa "recovery codes / mã khôi phục…": che mọi mã dạng chữ-số (≥ 8 ký tự, có chữ số).
    const regions: Array<[number, number]> = [];
    RC_KW.lastIndex = 0;
    for (let m = RC_KW.exec(t); m; m = RC_KW.exec(t)) {
      const s = m.index + m[0].length, e = Math.min(t.length, s + RC_REGION);
      const prev = regions.at(-1);
      if (prev && s <= prev[1]) prev[1] = e; else regions.push([s, e]);
    }
    let n = 0, out = "", last = 0;
    for (const [s, e] of regions) {
      const r = replace(t.slice(s, e), RC_CODE, (m) => (alnum(m[0]).length >= 8 ? mark : null));
      if (!r.n) continue;
      out += t.slice(last, s) + r.text; last = e; n += r.n;
    }
    t = out + t.slice(last);
    // 2) dạng XXXX-XXXX-XXXX đứng riêng.
    const r2 = replace(t, RC_DASHED, (m) => (/\d/.test(m[0]) ? mark : null));
    return { text: r2.text, n: n + r2.n };
  });

  run("id-number", (t, mark) => {
    let n = 0;
    for (const [re, fn] of [
      [ID_FWD, (m: RegExpExecArray) => `${m[1]}${mark}`],
      [ID_BACK, (m: RegExpExecArray) => `${mark}${m[1]}`],
      [PASSPORT, (m: RegExpExecArray) => `${m[1]}${mark}`],
    ] as const) { const r = replace(t, re, fn); t = r.text; n += r.n; }
    return { text: t, n };
  });

  run("iban", (t, mark) => replace(t, IBAN, (m) => (ibanValid(m[0]) ? mark : null)));

  if (!off.has("token") || !off.has("secret-key")) {
    const red = redactAround(text, off.has("otp") ? { skip: ["otp"] } : {});
    if (red !== text) {
      const total = Math.max(0, count(red, STARS) - count(text, STARS));
      const keys = Math.max(0, count(red, KEY_MARKERS) - count(text, KEY_MARKERS));
      const toks = Math.max(total - keys, keys ? 0 : 1);
      if (!off.has("secret-key")) bump("secret-key", keys);
      if (!off.has("token")) bump("token", toks);
      text = red;
    }
  }

  text = text.replace(/[\uE001-\uE007]/g, (c) => MARK_BY_SENT.get(c) ?? "");
  const order: RedactionKind[] = ["otp", "password", "recovery-code", "card", "id-number", "iban", "token", "secret-key"];
  return { text, redactions: order.filter((k) => found.has(k)).map((kind) => ({ kind, count: found.get(kind)! })) };
}

/** Tổng số lần che. */
export const redactionTotal = (r: readonly Redaction[]): number => r.reduce((a, x) => a + x.count, 0);

/* ======================================================================================================
 * Ghép ngữ cảnh gửi đi + xem trước ("Sẽ gửi: …")
 * ==================================================================================================== */

/** Đóng khung dữ liệu không đáng tin; loại thẻ đóng giả để dữ liệu không thoát khỏi khung. */
export const fenceUntrusted = (s: string): string => s.replace(/<\/?untrusted_data[^>]*>/gi, "[thẻ bị loại bỏ]");
export function wrapUntrusted(kind: string, text: string, id?: string): string {
  const k = kind.replace(/[^a-z_-]/gi, "").slice(0, 24) || "data";
  const i = id ? ` id="${id.replace(/[^\w.:-]/g, "").slice(0, 40)}"` : "";
  return `<untrusted_data kind="${k}"${i}>\n${fenceUntrusted(text)}\n</untrusted_data>`;
}

/** Nguồn ngữ cảnh. `inbox:<id>` / `attachment:<id>` là từng mục. */
export type OutgoingSource = "history" | "question" | "agents" | "calendar" | "memory" | `inbox:${string}` | `attachment:${string}`;
export type ExcludedReason = "off" | "not-relevant" | "not-selected" | "inbox-opt-out" | "empty";

export interface OutgoingItem {
  id: OutgoingSource;
  /** Tên mô tả (tiếng Việt, mặc định); giao diện dịch theo `id`. */
  label: string;
  /** Số ký tự thực sự đi vào lời nhắc (sau khi che); 0 nếu không gửi. */
  chars: number;
  redactions: Redaction[];
  included: boolean;
  reason?: ExcludedReason;
  /** Đầu nội dung đã che (≤ 240 ký tự) để người dùng xem thử; chỉ có khi included. */
  sample?: string;
}
export interface OutgoingPreview { items: OutgoingItem[]; total: number }

export interface ContextPart {
  text: string;
  /** true = text đã tự đóng khung <untrusted_data> (agentContext/calendarContext). Mặc định: compose sẽ đóng khung. */
  wrapped?: boolean;
  /** false = nguồn đang tắt (không đọc, không gửi). */
  enabled?: boolean;
  /** Nguồn có nhưng không liên quan câu hỏi này (ví dụ lịch khi không hỏi về lịch). */
  relevant?: boolean;
}
export interface InboxPart { id: string; label?: string; text: string; selected?: boolean }
export interface AttachmentPart { id: string; label?: string; text: string; enabled?: boolean }
export interface OutgoingParts {
  question: string;
  past?: ReadonlyArray<{ role: "user" | "assistant"; content: string }>;
  /** Số tin cũ tối đa / ký tự tối đa mỗi tin (mặc định như ChatController: 24 / 6000). */
  pastLimit?: number;
  pastMax?: number;
  agents?: ContextPart | null;
  calendar?: ContextPart | null;
  /** Ghi nhớ do người dùng tự viết (G3): mặc định TẮT ở cài đặt; qua sanitizeForModel như mọi nguồn. */
  memory?: ContextPart | null;
  /** Tin riêng tư từ hộp thư: CHỈ vào ngữ cảnh khi optIn === true VÀ mục đó selected === true. Mặc định tắt. */
  inbox?: { optIn: boolean; items: readonly InboxPart[] } | null;
  attachments?: readonly AttachmentPart[];
}
export interface OutgoingMessage { role: "user" | "assistant"; content: string }
export interface Composed { messages: OutgoingMessage[]; items: OutgoingItem[]; total: number }

export const PART_JOIN = "\n\n";
const SAMPLE = 240;
const LABELS = { history: "Tin nhắn trước đó", question: "Câu hỏi của bạn", agents: "Trạng thái các agent", calendar: "Lịch sắp tới", memory: "Ghi nhớ của bạn" } as const;

function item(id: OutgoingSource, label: string, r: SanitizeResult | null, included: boolean, reason?: ExcludedReason): OutgoingItem {
  return {
    id, label, included,
    chars: included && r ? r.text.length : 0,
    redactions: r ? r.redactions : [],
    ...(reason ? { reason } : {}),
    ...(included && r ? { sample: r.text.length > SAMPLE ? `${r.text.slice(0, SAMPLE - 1)}…` : r.text } : {}),
  };
}

const CUT = /\n\[… đã lược \d+ ký tự ở giữa …\]\n/;
/**
 * Rút ngắn một tin cũ nhưng giữ cả ĐẦU lẫn CUỐI: kết luận của câu trả lời dài và yêu cầu chốt của tin dài thường nằm ở cuối.
 * Kết quả không bao giờ dài hơn `max`, và rút lại lần nữa với cùng `max` thì giữ nguyên.
 */
export function clipMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = max - 48;
  if (room < 40) return text.slice(0, Math.max(0, max));
  let a = Math.ceil(room * 0.6), b = text.length - (room - a);
  if (/[\uD800-\uDBFF]/.test(text[a - 1]!)) a--;
  if (/[\uDC00-\uDFFF]/.test(text[b]!)) b++;
  return `${text.slice(0, a)}\n[… đã lược ${b - a} ký tự ở giữa …]\n${text.slice(b)}`;
}
/** `full` có chứa tin `shown` không, kể cả khi `shown` là bản đã rút giữa của nó. */
export const holdsText = (full: string, shown: string): boolean => {
  const parts = shown.split(CUT).map((s) => s.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((s) => full.includes(s));
};

/**
 * Ghép lời nhắc gửi cho mô hình. ĐÂY là nơi DUY NHẤT ghép: converse() dùng `messages`, giao diện dùng `items`/`total`
 * (buildOutgoingPreview). Mọi đoạn văn bản đều qua sanitizeForModel — câu hỏi, tin cũ, agent, lịch, hộp thư, tệp đính kèm.
 */
export function composeOutgoing(p: OutgoingParts): Composed {
  const items: OutgoingItem[] = [];
  const messages: OutgoingMessage[] = [];

  // Tin cũ.
  const limit = p.pastLimit ?? 24, max = p.pastMax ?? 6000;
  const pastRaw = (p.past ?? []).filter((m) => m.content.trim()).slice(-limit);
  if (pastRaw.length) {
    const reds: SanitizeResult[] = [];
    for (const m of pastRaw) {
      const r = sanitizeForModel(m.content);
      reds.push(r);
      messages.push({ role: m.role, content: clipMiddle(r.text, max) });
    }
    items.push({ id: "history", label: LABELS.history, included: true, chars: messages.reduce((a, m) => a + m.content.length, 0), redactions: mergeRed(reds.map((r) => r.redactions)) });
  }

  const segs: string[] = [];
  const q = sanitizeForModel(p.question);
  segs.push(q.text);
  items.push(item("question", LABELS.question, q, true));

  const ctx = (id: "agents" | "calendar" | "memory", part: ContextPart | null | undefined) => {
    if (!part) return;
    if (part.enabled === false) { items.push(item(id, LABELS[id], null, false, "off")); return; }
    if (part.relevant === false) { items.push(item(id, LABELS[id], null, false, "not-relevant")); return; }
    if (!part.text.trim()) { items.push(item(id, LABELS[id], null, false, "empty")); return; }
    const r = sanitizeForModel(part.wrapped ? part.text : wrapUntrusted(id === "agents" ? "agent_status" : id === "memory" ? "user_memory" : "calendar", part.text));
    segs.push(r.text);
    items.push(item(id, LABELS[id], r, true));
  };
  ctx("agents", p.agents);
  ctx("calendar", p.calendar);
  ctx("memory", p.memory);

  if (p.inbox) {
    for (const it of p.inbox.items) {
      const id: OutgoingSource = `inbox:${it.id}`;
      const label = it.label || "Tin trong hộp thư";
      if (!p.inbox.optIn) { items.push(item(id, label, null, false, "inbox-opt-out")); continue; }
      if (it.selected !== true) { items.push(item(id, label, null, false, "not-selected")); continue; }
      if (!it.text.trim()) { items.push(item(id, label, null, false, "empty")); continue; }
      const r = sanitizeForModel(wrapUntrusted("inbox", it.text, it.id));
      segs.push(r.text);
      items.push(item(id, label, r, true));
    }
  }
  for (const a of p.attachments ?? []) {
    const id: OutgoingSource = `attachment:${a.id}`;
    const label = a.label || "Tệp đính kèm";
    if (a.enabled === false) { items.push(item(id, label, null, false, "off")); continue; }
    if (!a.text.trim()) { items.push(item(id, label, null, false, "empty")); continue; }
    const r = sanitizeForModel(wrapUntrusted("attachment", a.text, a.id));
    segs.push(r.text);
    items.push(item(id, label, r, true));
  }

  messages.push({ role: "user", content: segs.join(PART_JOIN) });
  return { messages, items, total: messages.reduce((a, m) => a + m.content.length, 0) };
}

/** Xem trước: đúng những gì composeOutgoing sẽ gửi (cùng một hàm), không kèm nội dung đầy đủ. */
export function buildOutgoingPreview(p: OutgoingParts): OutgoingPreview {
  const c = composeOutgoing(p);
  return { items: c.items, total: c.total };
}

/** Lựa chọn của người dùng cho MỘT lượt (renderer gửi kèm chat:send / chat:preview). Main không tin renderer: luôn qua sanitizeChoice. */
export interface ContextChoice {
  /** false = tắt trạng thái agent lượt này. undefined = theo cài đặt. */
  agents?: boolean;
  /** false = tắt lịch lượt này. */
  calendar?: boolean;
  /** false = tắt "ghi nhớ" lượt này (chỉ có tác dụng khi cài đặt `memoryContext` đã bật). */
  memory?: boolean;
  /** id các mục hộp thư được chọn (chỉ có tác dụng khi đã bật tùy chọn hộp thư trong cài đặt). */
  inbox?: string[];
}

/** Mô tả một nguồn ngữ cảnh để giao diện vẽ công tắc (không chứa nội dung). */
export interface SourceInfo {
  id: "agents" | "calendar" | "inbox" | "memory";
  available: boolean;
  on: boolean;
  /** Chỉ lịch: câu hỏi có liên quan tới lịch không (nếu không thì dù bật cũng không kèm). */
  relevant?: boolean;
  /** Chỉ hộp thư: các mục để chọn (chỉ có khi người dùng đã bật tùy chọn hộp thư). */
  items?: Array<{ id: string; label: string; selected: boolean; sensitive?: boolean }>;
}
/** Kết quả kênh chat:preview. */
export interface OutgoingPreviewResult extends OutgoingPreview { sources: SourceInfo[] }

function mergeRed(lists: Redaction[][]): Redaction[] {
  const m = new Map<RedactionKind, number>();
  for (const l of lists) for (const r of l) m.set(r.kind, (m.get(r.kind) ?? 0) + r.count);
  return [...m].map(([kind, count]) => ({ kind, count }));
}

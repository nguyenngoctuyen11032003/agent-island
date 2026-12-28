/**
 * Chuẩn hóa RawInboxItem → các trường để lưu/gộp (NOTES/inbox-design.md mục 4, 6, 9; NOTES/inbox-core.md).
 * Thuần: không import electron/node:* (tsconfig.renderer.json cũng biên dịch src/core nên SHA-256 viết tay ở đây).
 * Chữ thô (raw.title/body) chỉ sống trong hàm normalize: kết quả chỉ chứa chữ đã redact/cắt, hoặc rỗng nếu nhạy cảm.
 */
import { detectOtp, fold } from "./notif-rules";
import { detectOtp as findOtp } from "./otp-detect";
import { redactWithReport, shorten } from "./redact";
import { CHANNEL_RANK } from "./inbox-types";
import type {
  CaptureChannel, ConversationKind, DeepLink, InboxItem, InboxKind, ItemState, RawInboxItem, Sensitivity,
} from "./inbox-types";
import { DEFAULT_INBOX_SETTINGS } from "./inbox-ipc";
import type { Priority } from "./activity";

export const PREVIEW_MAX = 200;
export const TITLE_MAX = 120;
export const FUTURE_SKEW_MS = 60_000;
export const DEDUPE_WINDOW_MS = 90_000;
export const TEXT_PREFIX = 48;
/** Thời gian giữ mã OTP trong RAM (bằng CODE_TTL_MS của notifications.ts). */
export const CODE_TTL_MS = 10 * 60_000;

// ---------------------------------------------------------------- SHA-256 (FIPS 180-4), thuần TS
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const utf8 = new TextEncoder();

/** SHA-256 hex của chuỗi UTF-8. Test so với node:crypto. */
export function sha256Hex(s: string): string {
  const msg = utf8.encode(s);
  const bitLen = msg.length * 8;
  const total = Math.ceil((msg.length + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
  dv.setUint32(total - 4, bitLen >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!, b = w[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3), s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let a = h[0]!, b = h[1]!, c = h[2]!, d = h[3]!, e = h[4]!, f = h[5]!, g = h[6]!, hh = h[7]!;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i]! + w[i]!) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0; h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0; h[5] = (h[5]! + f) >>> 0; h[6] = (h[6]! + g) >>> 0; h[7] = (h[7]! + hh) >>> 0;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, "0")).join("");
}

const id128 = (s: string) => sha256Hex(s).slice(0, 32);

/**
 * Id ổn định (mục 6.2). Có externalId: sha256("v1|"+sourceId+"|"+externalId)[0:32].
 * Không có: sha256("v1|"+sourceId+"|"+senderKey+"|"+textKey+"|"+giây nhận)[0:32], trong đó textKey là BĂM CÓ KHÓA của
 * chữ đầy đủ (không phải text_norm bản rõ như thiết kế ghi), để id lưu bản rõ không cho dò từ điển nội dung ngắn/OTP.
 */
export function stableId(sourceId: string, key: string | { senderKey: string; textKey: string; receivedAt: number }): string {
  if (typeof key === "string") return id128(`v1|${sourceId}|${key}`);
  return id128(`v1|${sourceId}|${key.senderKey}|${key.textKey}|${Math.floor(key.receivedAt / 1000)}`);
}

// ---------------------------------------------------------------- nguồn logic
const AUMID_MAP: Array<[RegExp, string]> = [
  [/zalo/, "zalo"], [/teams/, "teams"], [/telegram/, "telegram"], [/slack/, "slack"], [/discord/, "discord"], [/whatsapp/, "whatsapp"],
  [/yourphone|phoneexperience|phonelink/, "phone-link"], [/outlook|olk\.exe/, "outlook"], [/messenger/, "messenger"], [/signal/, "signal"],
  // "Browser" là Cốc Cốc; "microsoftedge" là Edge dạng gói; hai mã băm là Firefox cài ở chỗ mặc định.
  [/windowscommunicationsapps/, "mail"], [/chrome|msedge|microsoftedge|firefox|brave|opera|vivaldi|^browser($|\.)|^(308046b0af4a39cb|e7cf176e110c211b)$/, "browser"],
];

/**
 * Toast của trang web: routeHint = AUMID trình duyệt + WEB_MARK + host, để đường đã lưu còn biết là trang nào (nhãn, icon).
 * Gộp trùng và mọi luật theo AUMID so phần TRƯỚC dấu này.
 */
export const WEB_MARK = "|web=";
export const bareRoute = (route: string): string => route.split(WEB_MARK)[0]!;
const LABELS: Record<string, string> = {
  zalo: "Zalo", teams: "Teams", telegram: "Telegram", slack: "Slack", discord: "Discord", whatsapp: "WhatsApp", "phone-link": "Phone Link",
  outlook: "Outlook", messenger: "Messenger", signal: "Signal", mail: "Mail", browser: "Trình duyệt", gmail: "Gmail", graph: "Microsoft 365",
  calendar: "Lịch", agent: "Agent", system: "Hệ thống", "windows-toast": "Windows",
};

/** Nguồn logic: raw.logicalSource > AUMID (toast) > tiền tố sourceId ("gmail:acc_1" → "gmail"). AUMID lạ → "app:<aumid thường>". */
export function logicalSourceOf(r: Pick<RawInboxItem, "sourceId" | "channel" | "routeHint" | "logicalSource">): string {
  const explicit = r.logicalSource?.trim();
  if (explicit) return explicit.toLowerCase();
  const aumid = r.routeHint?.trim();
  if (aumid) {
    const low = aumid.toLowerCase();
    for (const [re, name] of AUMID_MAP) if (re.test(low)) return name;
    return `app:${low}`;
  }
  return r.sourceId.split(":")[0]!.toLowerCase();
}

/** Nhãn hiển thị của nguồn logic ("zalo" → "Zalo"). */
export function sourceLabel(logical: string): string {
  return LABELS[logical] ?? (logical.startsWith("app:") ? logical.slice(4) : logical);
}

// ---------------------------------------------------------------- chữ
/** text_norm (mục 6.1): fold(tiêu đề + nội dung), bỏ "…"/"..." cuối, gộp khoảng trắng, 48 ký tự đầu. Bỏ tiêu đề nếu nó chỉ là tên người gửi / tên cuộc trò chuyện (toast đặt tên người ở tiêu đề, API thì không). */
export function textNormOf(p: { title?: string; body?: string; senderName?: string; conversationTitle?: string }): string {
  return fullNorm(p).slice(0, TEXT_PREFIX).trim();
}
function fullNorm(p: { title?: string; body?: string; senderName?: string; conversationTitle?: string }): string {
  const t = fold(p.title ?? "");
  const skip = t === "" || t === fold(p.senderName ?? "") || t === fold(p.conversationTitle ?? "");
  const s = fold(`${skip ? "" : t} ${p.body ?? ""}`);
  return s.replace(/(?:\s*(?:…|\.\.\.+))+$/u, "").trim();
}

// ---------------------------------------------------------------- nhạy cảm
/** Luhn (thẻ thanh toán). */
export function luhnValid(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

const W = (words: string) => new RegExp(`(^|[^a-z0-9])(${words})($|[^a-z0-9])`);
/** Từ khóa OTP mạnh (đã fold) — đủ để coi là OTP dù không thấy số (mã có thể nằm ở ảnh/dòng bị cắt). */
const OTP_WORDS = W("otp|ma xac thuc|ma xac minh|ma xac nhan|ma dang nhap|ma bao mat|mat khau mot lan|verification code|one[- ]time pass(?:code|word)?|passcode|login code|sign-in code|security code|2fa code|authentication code");
// "pin code" trần trụi hay là chuyện lập trình/phần cứng: chỉ tính khi là PIN của người dùng ("your pin", "ma pin"…).
const CRED_WORDS = W("mat khau|mat ma|password|passwd|(?:your|new|reset|temporary|temp|bank|card|atm)\\s+pin(?:\\s+code)?|ma pin|private key|recovery code|ma khoi phuc|seed phrase");
// Bỏ các từ chung ("sd", "balance", "stk", "acct", "statement" trần): chúng bắt nhầm thông báo CI/agent/lập trình (E-I2). Số tài khoản có chữ số
// vẫn do ACCOUNT bắt; "SD: <số tiền>" và "balance: <số tiền>" do BAL_MONEY bắt.
const BANK_WORDS = W("so du|bien dong so du|available balance|current balance|so tai khoan|account number|account no|iban|sao ke tai khoan|sao ke ngan hang|bank statement|credit card statement|ghi no|ghi co|the tin dung|credit card|debit card|card ending|the ket thuc|internet banking");
const BAL_MONEY = /(^|[^a-z0-9])(?:sd|balance|so du)\s*[:=]?\s*(?:is\s+)?(?:[$€£]\s?\d|[+-]?\s?\d[\d.,]*\s?(?:vnd|d|dong|usd|eur)(?![a-z]))/;
/** Tên ngân hàng/ví: một mình không đủ (hay xuất hiện trong chat), phải kèm số tiền hoặc từ giao dịch. */
const BANK_BRANDS = W("vietcombank|techcombank|vietinbank|bidv|agribank|mb bank|mbbank|vpbank|tpbank|acb|sacombank|momo|zalopay|vnpay|paypal");
const BANK_TXN = W("giao dich|chuyen khoan|transaction|transfer|nap tien|rut tien|thanh toan|payment|debited|credited|charged");
const MONEY = /(\d[\d.,]*\s?(?:vnd|d|dong|usd|eur|k)(?![a-z]))|([$€£]\s?\d)|([+-]\s?\d[\d.,]{3,})/;
const ACCOUNT = /(^|[^a-z0-9])(stk|so tk|tk|so tai khoan|tai khoan|account(?: no| number)?|acct|a\/c)\s*[:#.]?\s*\d[\d -]{5,20}\d/;
const CARD = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;
// "diagnosis"/"chẩn đoán"/"test results" trần trụi là chữ của kỹ thuật và CI; chỉ tính khi đi kèm ngữ cảnh y tế.
const HEALTH_WORDS = W("xet nghiem|ket qua kham|benh an|don thuoc|toa thuoc|chan doan benh|ket qua chan doan|ho so suc khoe|lab results?|(?:covid|pcr|lab|blood|medical|patient|hiv)\\s+test\\s+results?|prescription|your diagnosis|medical diagnosis|medical record|patient portal|blood test");

export interface ClassifyOptions {
  /** Từ khóa người dùng (settings.sensitiveKeywords). Khớp từ khóa thuộc nhóm có sẵn → nhóm đó; còn lại → "user-marked". */
  sensitiveKeywords?: readonly string[];
  /**
   * Chỉ dùng dấu hiệu CÓ CẤU TRÚC (khóa/bí mật mà redact thấy, số tài khoản có chữ số, thẻ qua Luhn), không dùng từ khóa chung/từ khóa người dùng.
   * Dành cho nguồn do chính app sinh (agent, lịch) hoặc nguồn kỹ thuật: tiêu đề kiểu "SQL statement…", "test results…" không được bị xóa (E-I2).
   */
  patternsOnly?: boolean;
}

/** Phân loại nhạy cảm TRƯỚC redact (mục 4.4). Thứ tự: otp > credential > bank > health > user-marked. */
export function classifySensitivity(text: string, opts: ClassifyOptions = {}): Sensitivity {
  const s = fold(text).slice(0, 4000);
  if (!s) return "none";
  // Loại bí mật mà redact() tìm thấy (không chứa giá trị). Thẻ/số tài khoản thuộc nhóm "bank", OTP thuộc nhóm "otp"; còn lại là thông tin đăng nhập.
  const kinds = new Set(redactWithReport(text).hits.map((h) => h.kind));
  if (opts.patternsOnly) {
    if (kinds.has("otp")) return "otp";
    if ([...kinds].some((k) => k !== "card" && k !== "bank-account")) return "credential";
    if (kinds.has("card") || kinds.has("bank-account") || ACCOUNT.test(s)) return "bank";
    for (const m of text.matchAll(CARD)) if (luhnValid(m[0].replace(/\D/g, ""))) return "bank";
    return "none";
  }
  if (detectOtp(text) !== undefined || kinds.has("otp") || OTP_WORDS.test(s)) return "otp";
  if (CRED_WORDS.test(s) || [...kinds].some((k) => k !== "card" && k !== "bank-account")) return "credential";
  if (kinds.has("card") || kinds.has("bank-account") || BANK_WORDS.test(s) || BAL_MONEY.test(s) || ACCOUNT.test(s) || ((BANK_TXN.test(s) || BANK_BRANDS.test(s)) && MONEY.test(s))) return "bank";
  for (const m of text.matchAll(CARD)) if (luhnValid(m[0].replace(/\D/g, ""))) return "bank";
  if (HEALTH_WORDS.test(s)) return "health";
  for (const k of opts.sensitiveKeywords ?? []) {
    const f = fold(k);
    if (f.length >= 2 && W(f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(s)) return "user-marked";
  }
  return "none";
}

// ---------------------------------------------------------------- deep link
const URI_OK = /^(https|mailto|tg|ms-teams|msteams|slack|discord|zalo|whatsapp|ms-outlook|ms-settings):/i;
function safeDeepLink(d: DeepLink | undefined, aumid: string | undefined): DeepLink {
  if (d?.kind === "uri" && typeof d.uri === "string" && URI_OK.test(d.uri) && d.uri.length <= 2048) return { kind: "uri", uri: d.uri };
  if (d?.kind === "aumid" && typeof d.aumid === "string" && /^[A-Za-z0-9._!{}\- ]{1,200}$/.test(d.aumid)) return { kind: "aumid", aumid: d.aumid };
  if (aumid && /^[A-Za-z0-9._!{}\- ]{1,200}$/.test(aumid)) return { kind: "aumid", aumid };
  return { kind: "none" };
}

// ---------------------------------------------------------------- normalize
export type KeyedHash = (purpose: "sender" | "dedupe", data: string) => string;
/** CHỈ cho test/chế độ RAM: băm không khóa. Người tích hợp PHẢI tiêm HMAC với khóa con từ DEK (mục 9.2). */
export const UNKEYED_HASH: KeyedHash = (purpose, data) => id128(`${purpose}\0${data}`);

export interface NormalizeOptions {
  now: number;
  keyedHash?: KeyedHash;
  /** settings.sensitiveKeywords; mặc định DEFAULT_INBOX_SETTINGS.sensitiveKeywords. */
  sensitiveKeywords?: readonly string[];
  /** Nguồn logic / AUMID / nhãn người dùng đánh dấu nhạy cảm (vd app ngân hàng) → "user-marked". */
  sensitiveApps?: readonly string[];
  codeTtlMs?: number;
}

export type RejectCode = "bad-source" | "bad-time" | "bad-kind" | "bad-channel" | "empty";

export interface NormalizedItem {
  id: string;
  sourceId: string;
  logicalSource: string;
  route: string;
  channel: CaptureChannel;
  aumid?: string;
  externalId?: string;
  kind: InboxKind;
  receivedAt: number;
  sourceTs?: number;
  capturedAt: number;
  futureClamped: boolean;
  /** Tin nhạy cảm: name = "" và không có handle (payload chỉ giữ tên app + cờ). */
  sender?: { key: string; norm: string; name: string; handle?: string };
  conversation?: { id: string; externalKey: string; keyQuality: "exact" | "derived"; kind: ConversationKind; title?: string };
  /** Tin nhạy cảm: "[sensitive]"+logicalSource (không gộp theo nội dung). */
  textNorm: string;
  dedupeKey: string;
  title: string;
  preview: string;
  sensitivity: Sensitivity;
  aiEligible: boolean;
  sensitiveUntil?: number;
  deepLink: DeepLink;
  mentionsMe: boolean;
  isCall: boolean;
  alreadyReadAtSource: boolean;
  hintPriority?: Priority;
}

export type NormalizeResult =
  | { ok: true; item: NormalizedItem; /** Mã OTP: CHỈ giữ trong RAM, không ghi DB/log. `issuer` = nơi gửi nếu suy ra được (không bịa). */ secret?: { code: string; until: number; issuer?: string } }
  | { ok: false; code: RejectCode };

const KINDS = new Set<InboxKind>(["message", "mention", "email", "invite", "reminder", "agent", "system", "missed-call"]);
const CONV_KINDS = new Set<ConversationKind>(["dm", "group", "channel", "thread", "email-thread", "calendar", "agent-session", "unknown"]);

/** Nguồn logic KHÔNG phải là nơi gửi (kênh chung): không dùng làm tên "Mã xác thực từ …". */
const GENERIC_APPS = new Set(["windows-toast", "browser", "mail", "system", "agent", "calendar", "internal", "phone-link"]);
/** Gợi ý nơi gửi cho OTP: tên người gửi do nguồn khai > tên ứng dụng dễ đọc. Không có thì để otp-detect đọc từ chữ ("từ X"). Không bịa. */
function senderHint(raw: RawInboxItem, logical: string): string | undefined {
  const name = raw.senderName?.trim();
  if (name) return name;
  if (GENERIC_APPS.has(logical)) return undefined;
  const label = sourceLabel(logical);
  return /^[\p{L}\p{N} .&-]{2,30}$/u.test(label) ? label : undefined;
}

export function normalize(raw: RawInboxItem, opts: NormalizeOptions): NormalizeResult {
  if (typeof raw.sourceId !== "string" || !raw.sourceId.trim()) return { ok: false, code: "bad-source" };
  if (!(raw.channel in CHANNEL_RANK)) return { ok: false, code: "bad-channel" };
  if (!KINDS.has(raw.kind)) return { ok: false, code: "bad-kind" };
  if (typeof raw.receivedAt !== "number" || !Number.isFinite(raw.receivedAt) || raw.receivedAt <= 0) return { ok: false, code: "bad-time" };
  const title = raw.title ?? "", body = raw.body ?? "";
  if (!title.trim() && !body.trim() && !raw.senderName?.trim()) return { ok: false, code: "empty" };

  const hash = opts.keyedHash ?? UNKEYED_HASH;
  const hint = raw.routeHint?.trim() || undefined;
  const aumid = hint ? bareRoute(hint) || undefined : undefined;
  const logicalSource = logicalSourceOf(raw);
  const route = hint ? `${raw.sourceId}|${hint}` : raw.sourceId;
  const limit = opts.now + FUTURE_SKEW_MS;
  const receivedAt = Math.min(raw.receivedAt, limit);

  // Phân loại trên chữ THÔ, trước redact.
  const fullText = `${title}\n${body}`;
  const appMarked = (opts.sensitiveApps ?? []).some((a) => {
    const f = fold(a);
    return f !== "" && (f === fold(aumid ?? "") || f === logicalSource || f === fold(sourceLabel(logicalSource)));
  });
  // Nguồn do chính app sinh (agent, lịch): chỉ nhận dấu hiệu có cấu trúc, tiêu đề không bị xóa vì chữ chung như "statement" (E-I2).
  const patternsOnly = logicalSource === "agent" || logicalSource === "calendar";
  let sensitivity = classifySensitivity(fullText, { sensitiveKeywords: opts.sensitiveKeywords ?? DEFAULT_INBOX_SETTINGS.sensitiveKeywords, patternsOnly });
  if (sensitivity === "none" && appMarked) sensitivity = "user-marked";
  const sensitive = sensitivity !== "none";

  const senderNorm = raw.senderName?.trim() || raw.senderHandle?.trim() ? `${fold(raw.senderName ?? "")}|${fold(raw.senderHandle ?? "")}` : undefined;
  const senderKey = senderNorm !== undefined ? hash("sender", senderNorm) : "";
  const realNorm = fullNorm({ title, body, senderName: raw.senderName, conversationTitle: raw.conversationTitle });
  const textNorm = sensitive ? `[sensitive]${logicalSource}` : realNorm.slice(0, TEXT_PREFIX).trim();
  const dedupeKey = hash("dedupe", `${logicalSource}\0${senderNorm ?? ""}\0${textNorm}`);

  const externalId = raw.externalId?.trim() || undefined;
  const id = externalId
    ? stableId(raw.sourceId, externalId)
    : stableId(raw.sourceId, { senderKey, textKey: hash("dedupe", `${title}\0${body}`), receivedAt });

  let conversation: NormalizedItem["conversation"];
  const kind: ConversationKind = raw.conversationKind && CONV_KINDS.has(raw.conversationKind) ? raw.conversationKind : "unknown";
  if (raw.conversationKey?.trim()) {
    const ek = raw.conversationKey.trim();
    conversation = { id: stableId(raw.sourceId, ek), externalKey: ek, keyQuality: "exact", kind };
  } else if (aumid) {
    const ek = id128(`${aumid}|${fold(raw.conversationTitle ?? raw.title ?? raw.senderName ?? "")}`);
    conversation = { id: stableId(raw.sourceId, ek), externalKey: ek, keyQuality: "derived", kind };
  } else if (senderNorm !== undefined) {
    const ek = `sender:${senderKey}`;
    conversation = { id: stableId(raw.sourceId, ek), externalKey: ek, keyQuality: "derived", kind };
  }
  if (conversation && !sensitive && raw.conversationTitle?.trim()) conversation.title = shorten(raw.conversationTitle, TITLE_MAX);

  const ttl = opts.codeTtlMs ?? CODE_TTL_MS;
  // Mã + nơi gửi: chỉ bộ nhận diện chặt (otp-detect.ts) — một bộ dò duy nhất (E-I3).
  const strict = sensitivity === "otp" ? findOtp(fullText, senderHint(raw, logicalSource)) : null;
  const code = strict?.code;
  const item: NormalizedItem = {
    id, sourceId: raw.sourceId, logicalSource, route, channel: raw.channel, kind: raw.kind, receivedAt, capturedAt: opts.now,
    futureClamped: raw.receivedAt > limit, textNorm, dedupeKey,
    title: sensitive ? "" : shorten(title, TITLE_MAX),
    preview: sensitive ? "" : shorten(body, PREVIEW_MAX),
    sensitivity, aiEligible: !sensitive,
    // Mục của agent: routeHint chỉ là nơi chạy ("cli", "vscode"…) để chọn icon, KHÔNG phải AUMID. Mở = đưa phiên lên trước (inbox/service.ts).
    deepLink: raw.kind === "agent" ? { kind: "none" } : safeDeepLink(raw.deepLink, aumid),
    mentionsMe: raw.mentionsMe === true, isCall: raw.isCall === true, alreadyReadAtSource: raw.alreadyReadAtSource === true,
  };
  if (aumid) item.aumid = aumid;
  if (externalId) item.externalId = externalId;
  if (typeof raw.sourceTs === "number" && Number.isFinite(raw.sourceTs)) item.sourceTs = raw.sourceTs;
  if (senderNorm !== undefined) {
    item.sender = sensitive ? { key: senderKey, norm: senderNorm, name: "" } : { key: senderKey, norm: senderNorm, name: shorten(raw.senderName ?? "", TITLE_MAX) };
    if (!sensitive && raw.senderHandle?.trim()) item.sender.handle = shorten(raw.senderHandle, TITLE_MAX);
  }
  if (sensitive) {
    // norm của người gửi là bản rõ (fold tên) → không giữ cho tin nhạy cảm; key (băm có khóa) đủ để đếm/so.
    if (item.sender) item.sender.norm = "";
    item.sensitiveUntil = receivedAt + ttl;
  }
  if (conversation) item.conversation = conversation;
  if (raw.hintPriority !== undefined && [0, 1, 2, 3, 4].includes(raw.hintPriority)) item.hintPriority = raw.hintPriority;
  return code ? { ok: true, item, secret: { code, until: receivedAt + ttl, ...(strict?.issuer ? { issuer: strict.issuer } : {}) } } : { ok: true, item };
}

// ---------------------------------------------------------------- gộp trùng (mục 6.3)
export type DedupeShape = Pick<NormalizedItem, "id" | "route" | "logicalSource" | "textNorm" | "receivedAt" | "sensitivity"> & { sender?: { key: string } };

/** Cùng một tin thấy qua HAI đường khác nhau? Cùng đường không bao giờ (chỉ nhận ra qua id); nhạy cảm không bao giờ. */
export function sameMessage(a: DedupeShape, b: DedupeShape): boolean {
  if (bareRoute(a.route) === bareRoute(b.route)) return false;
  if (a.sensitivity !== "none" || b.sensitivity !== "none") return false;
  if (a.logicalSource !== b.logicalSource) return false;
  if ((a.sender?.key ?? "") !== (b.sender?.key ?? "")) return false;
  if (!a.textNorm || a.textNorm !== b.textNorm) return false;
  return Math.abs(a.receivedAt - b.receivedAt) <= DEDUPE_WINDOW_MS;
}

/** Item có sẵn để gộp vào: item SỚM nhất thỏa sameMessage (hòa: id nhỏ hơn) ⇒ không bắc cầu, không phụ thuộc thứ tự đầu vào. */
export function findMergeTarget<T extends DedupeShape>(existing: readonly T[], d: DedupeShape): T | undefined {
  let best: T | undefined;
  for (const e of existing) {
    if (e.id === d.id || !sameMessage(e, d)) continue;
    if (!best || e.receivedAt < best.receivedAt || (e.receivedAt === best.receivedAt && e.id < best.id)) best = e;
  }
  return best;
}

export interface MergeTarget {
  id: string;
  channels: CaptureChannel[];
  externalId?: string;
  /** Id của bản đã cung cấp nội dung hiện tại (mặc định = id). Cần để hòa hạng giao hoán. */
  contentId?: string;
  title: string;
  preview: string;
  deepLink: DeepLink;
  kind: InboxKind;
  actions: InboxItem["actions"];
  state: ItemState;
  stateChangedAt: number;
  remind: InboxItem["remind"];
}
export interface MergeIncoming {
  id: string; channel: CaptureChannel; externalId?: string; title: string; preview: string; deepLink: DeepLink; kind: InboxKind; actions: InboxItem["actions"];
}

/**
 * Gộp bản đến sau vào item có sẵn. Nội dung: kênh hạng cao hơn thắng; hòa hạng → bản có externalId; hòa tiếp → id nhỏ hơn (giao hoán).
 * Không đổi id, state, stateChangedAt, remind (không hồi sinh handled/dismissed, không nhắc hai lần). channels hợp nhất, sắp xếp.
 */
export function mergeInto<T extends MergeTarget>(t: T, d: MergeIncoming): T {
  const channels = [...new Set([...t.channels, d.channel])].sort();
  const tRank = Math.max(...t.channels.map((c) => CHANNEL_RANK[c]));
  const dRank = CHANNEL_RANK[d.channel];
  const tId = t.contentId ?? t.id;
  const incomingWins = dRank !== tRank ? dRank > tRank
    : (d.externalId !== undefined) !== (t.externalId !== undefined) ? d.externalId !== undefined
    : d.id < tId;
  if (!incomingWins) return { ...t, channels, contentId: tId };
  const out: T = { ...t, channels, contentId: d.id, title: d.title, preview: d.preview, deepLink: d.deepLink, kind: d.kind, actions: [...d.actions] };
  if (d.externalId !== undefined) out.externalId = d.externalId; else delete out.externalId;
  return out;
}

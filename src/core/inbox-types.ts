// Tự sinh từ NOTES/inbox-design.md mục 3; sửa ở đây là nguồn sự thật từ nay.
import type { Priority } from "./activity";

export type InboxKind = "message" | "mention" | "email" | "invite" | "reminder" | "agent" | "system" | "missed-call";
export type CaptureChannel = "windows-toast" | "api" | "imap" | "ical" | "hook" | "browser-ext" | "internal" | "plugin";
export type Reliability = "high" | "medium" | "best-effort";
/** Thứ hạng khi gộp: kênh giàu thông tin hơn thắng. api > imap > hook > plugin > ical > browser-ext > windows-toast > internal. */
export const CHANNEL_RANK: Record<CaptureChannel, number> = { api: 7, imap: 6, hook: 5, plugin: 4, ical: 3, "browser-ext": 2, "windows-toast": 1, internal: 0 };

export type Sensitivity = "none" | "otp" | "bank" | "credential" | "health" | "user-marked";
/** Trạng thái xử lý do NGƯỜI DÙNG điều khiển. "Hoãn" và "im lặng" là hai thuộc tính riêng (snoozedUntil, silenced), không phải giá trị state, để khôi phục được trạng thái trước đó. */
export type ItemState = "new" | "seen" | "read" | "handled" | "dismissed";
export type EffectiveState = ItemState | "snoozed";           // tính bằng effectiveState(item, now), không lưu

export type DeepLink =
  | { kind: "aumid"; aumid: string }                          // mở app qua shell:AppsFolder (validAumid trong notifications.ts)
  | { kind: "uri"; uri: string }                              // chỉ scheme trong danh sách cho phép (https, mailto, tg, ms-teams, slack, discord…); cấm file:, javascript:, data:
  | { kind: "none" };

export interface InboxItem {
  /** Ổn định qua lần chạy: sha256("v1|"+sourceId+"|"+externalId) cắt 128 bit hex; không có externalId → xem 6.2. */
  id: string;
  /** Nguồn thực (một instance, vd "windows-toast", "gmail:acc_k3x9"). */
  sourceId: string;
  /** Nguồn LOGIC dùng để gộp trùng: "gmail" | "zalo" | "telegram" | "teams" | "calendar" | "agent" | … (toast Chrome của trang Gmail → "gmail"). */
  logicalSource: string;
  accountId?: string;
  /** "Đường nhận" = sourceId (+ AUMID với toast). Gộp trùng chỉ xảy ra giữa HAI đường khác nhau (6.3). */
  route: string;
  /** Mọi kênh đã thấy tin này (sau gộp). */
  channels: CaptureChannel[];
  reliability: Reliability;
  externalId?: string;

  kind: InboxKind;
  conversationId?: string;
  sender?: SenderRef;
  /** Đã qua redact + cắt; rỗng ("") khi sensitivity != "none". */
  title: string;
  /** Đã qua redact, ≤ 200 ký tự; rỗng khi nhạy cảm (UI hiện "Tin từ <app>"). */
  preview: string;
  deepLink: DeepLink;
  actions: Array<"open" | "reply" | "mark-read" | "snooze" | "mute-conversation" | "to-task" | "to-event" | "copy-code">;

  priority: Priority;               // 0..4, cùng thang với activity.ts
  score: number;                    // điểm cộng dồn trước khi quy về mức
  state: ItemState;
  stateChangedAt: number;
  snoozedUntil?: number;            // epoch ms
  silenced: boolean;                // im lặng (do mute/luật); vẫn nằm trong hộp thư
  remind: { count: number; nextAt?: number };   // chính sách nhắc lại tin khẩn (6.4: 15', 30', tối đa 3)

  decision: DecisionSummary;        // bản mới nhất; chuỗi đầy đủ ở bảng decisions

  sensitivity: Sensitivity;
  /** false = TUYỆT ĐỐI không đưa vào prompt/tóm tắt AI, không gửi ra ngoài máy. Luôn false khi sensitivity != "none". */
  aiEligible: boolean;
  /** OTP: thời điểm phải xóa nội dung (mặc định receivedAt + CODE_TTL_MS). Mã nằm RAM, KHÔNG nằm DB. */
  sensitiveUntil?: number;

  receivedAt: number;               // epoch ms UTC, đã kẹp ≤ now + 60 s
  sourceTs?: number;                // giờ nguồn tự khai (không tin để sắp xếp)
  capturedAt: number;               // lúc ghi DB
  expiresAt: number;                // hạn lưu (mục 7)
}

export interface SenderRef {
  /** HMAC-SHA256(khóa phụ, fold(tên)+"|"+handle) — để so khớp/đếm mà DB không lộ tên. */
  key: string;
  name: string;                     // hiển thị; nằm trong payload mã hóa
  handle?: string;                  // email/@user/số điện thoại; payload mã hóa
  vip: boolean;
  aliasGroupId?: string;            // cùng một người trên nhiều nền tảng (6.4)
}

export type ConversationKind = "dm" | "group" | "channel" | "thread" | "email-thread" | "calendar" | "agent-session" | "unknown";
export interface Conversation {
  id: string;                       // sha256(sourceId|externalKey) cắt 128 bit
  sourceId: string;
  accountId?: string;
  externalKey: string;
  /** "exact": id cuộc trò chuyện từ API. "derived": suy ra từ (AUMID + tiêu đề toast) — có thể gộp nhầm/tách nhầm. */
  keyQuality: "exact" | "derived";
  kind: ConversationKind;
  title?: string;
  lastItemAt: number;
  mutedUntil?: number;              // null/undefined = không im; Infinity không lưu: dùng mutedForever
  mutedForever: boolean;
  pinned: boolean;
}

/** Lý do hiển thị/ẩn: dùng để trả lời "vì sao tin này bị chặn/được bung". Mã ổn định, câu chữ do i18n. */
export type ReasonCode =
  // Tăng/giảm mức
  | "vip" | "keyword" | "mention" | "repeat-sender" | "missed-call" | "call" | "calendar-soon" | "agent-permission"
  | "noise-aumid" | "promo" | "low-engagement"
  // Ngữ cảnh đang giữ/ẩn
  | "dnd" | "meeting" | "focus" | "fullscreen" | "screen-share" | "locked" | "profile:quiet"
  // Im lặng/hoãn
  | "muted-conversation" | "muted-source" | "muted-account" | "muted-app" | "snoozed" | "user-rule"
  // Chống bão / gộp
  | "storm-throttle" | "conversation-cooldown" | "grouped"
  // Riêng tư / sức khỏe nguồn
  | "sensitive-redacted" | "source-unreliable" | "source-degraded"
  // Mặc định
  | "default-show" | "default-inbox-only";

export interface DecisionReason { code: ReasonCode; ruleId?: string; weight?: number; params?: Record<string, string | number> }

/** Verdict KHÔNG BAO GIỜ xóa item; chỉ quyết định bề mặt hiển thị. */
export type Verdict =
  | "pending"      // đã ghi, chưa quyết (chỉ tồn tại giữa 2 giao dịch hoặc sau crash; bước reconcile xử lý)
  | "show"         // hiện trên island (surface: notice | compact | chip)
  | "hold"         // giữ lại vì ngữ cảnh (DND/họp/phim…); sẽ vào "Bạn đã bỏ lỡ" khi hết
  | "inbox-only"   // chỉ vào hộp thư + huy hiệu, không bung
  | "silent";      // im lặng theo mute/luật; vẫn trong hộp thư (mục "Đã im lặng") và vẫn được đếm

export interface DecisionContext {          // ảnh chụp đầu vào của quyết định (để tái hiện/giải thích, test tính xác định)
  at: number; dnd: boolean; dndOwners: string[]; profileId?: string; locked: boolean; screenShare: boolean; fullscreen: boolean;
  storm?: { conversationCount1m: number; sourceCount1m: number };
  rulesVersion: number; builtinRulesVersion: number;
}
export interface Decision {
  seq: number;                              // 1,2,3… theo item
  at: number;
  verdict: Verdict;
  surface?: "notice" | "compact" | "chip" | "badge";
  priority: Priority;
  score: number;
  reasons: DecisionReason[];                // verdict != show ⇒ ít nhất 1 lý do; verdict == show ⇒ ít nhất 1 lý do (kể cả "default-show")
  ctx: DecisionContext;
}
export type DecisionSummary = Pick<Decision, "seq" | "verdict" | "surface" | "reasons" | "at">;

/** Phần MÃ HÓA trong DB (cột payload_enc), JSON rồi AES-256-GCM. */
export interface InboxPayload {
  v: 1;
  sender?: { name: string; handle?: string; aliasGroupId?: string };
  conversationTitle?: string;
  title: string;
  preview: string;
  deepLink: DeepLink;
  actions: InboxItem["actions"];
  /** Chỉ có ở nguồn đã chuẩn hóa; không bao giờ chứa token/khóa. */
  extra?: Record<string, string>;
}

// ---------------- Sức khỏe nguồn ----------------
export type SourceStatus = "starting" | "ok" | "degraded" | "failing" | "needs-auth" | "disabled";
export type HealthReason =
  | "permission-revoked" | "app-notifications-off" | "source-app-not-running" | "token-expired" | "offline" | "rate-limited"
  | "helper-died" | "unsupported-os" | "sync-stalled" | "no-data-24h" | "bad-config" | "unknown";

export interface SourceHealth {
  sourceId: string;
  status: SourceStatus;
  reason?: HealthReason;
  /** Văn bản ngắn cho người dùng, ĐÃ che bí mật, KHÔNG chứa nội dung tin. */
  detail?: string;
  /** "Cách kết nối đang dùng" + độ trễ ước tính (Prompt 19.4). */
  connectionMode: string;           // vd "Gmail API (OAuth)", "Thông báo Windows", "iCal"
  estLatencyMs?: number;
  reliability: Reliability;
  lastEventAt?: number;             // lần cuối có DỮ LIỆU (tin) từ nguồn
  lastSuccessAt?: number;           // lần cuối kết nối/đồng bộ thành công (kể cả không có tin mới)
  lastErrorAt?: number;
  consecutiveFailures: number;
  nextRetryAt?: number;
  counters: HealthCounters;         // của ngày hôm nay (giờ máy)
}

/** "X tin vào, X tin ra". Mọi số tăng TRONG CÙNG giao dịch với thao tác DB tương ứng. */
export interface HealthCounters {
  day: string;                      // "YYYY-MM-DD" giờ địa phương
  received: number;                 // nguồn đã giao cho Inbox (kể cả trùng/hỏng)
  storedNew: number;                // tạo item mới
  merged: number;                   // gộp vào item có sẵn (đường khác, trong ±90 s)
  replayed: number;                 // cùng id/alias đã có (catch-up, đọc lại Action Center)
  rejected: number;                 // hỏng/không hợp lệ; chi tiết theo lý do ở rejected:<code>
  decidedShow: number; decidedHold: number; decidedInboxOnly: number; decidedSilent: number;   // verdict ĐẦU TIÊN của item mới
  released: number;                 // hold → show/inbox-only khi hết ngữ cảnh
  expired: number; expiredUnseen: number;     // hết hạn lưu (unseen = còn state "new" mức ≥3)
  purgedByUser: number;
}
/** Bất biến (kiểm bằng verifyInvariants, chạy cuối mỗi test và mỗi lần mở app):
 *  I1  received = storedNew + merged + replayed + rejected
 *  I2  storedNew = decidedShow + decidedHold + decidedInboxOnly + decidedSilent + COUNT(items captured trong ngày, verdict='pending')
 *  I3  COUNT(items captured trong ngày) = storedNew − (item của ngày đó đã expired/purged)
 */

// ---------------- Dữ liệu thô từ nguồn ----------------
export interface RawInboxItem {
  sourceId: string;
  channel: CaptureChannel;
  /** AUMID với toast; "" với nguồn khác. Ghép vào route. */
  routeHint?: string;
  externalId?: string;              // id ổn định phía nguồn. Toast: `${aumid}|${winId}|${creationTimeMs}` (winId một mình KHÔNG đủ: Windows tái dùng số)
  kind: InboxKind;
  logicalSource?: string;           // không có → Inbox suy từ sourceId/AUMID bằng bảng ánh xạ
  receivedAt: number;
  sourceTs?: number;
  senderName?: string; senderHandle?: string;
  conversationKey?: string; conversationKind?: ConversationKind; conversationTitle?: string;
  title?: string; body?: string;     // CHỮ THÔ: chỉ tồn tại trong RAM đến hết bước normalize
  mentionsMe?: boolean; isCall?: boolean; alreadyReadAtSource?: boolean;
  hintPriority?: Priority;           // nguồn gợi ý (vd lời mời lịch sắp diễn ra); không ràng buộc
  deepLink?: DeepLink;
}

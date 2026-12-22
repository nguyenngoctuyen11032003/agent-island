/**
 * Logic thuần cho "không bỏ lỡ tin" của module Thông báo (test: tests/peeks-media/notif-rules.test.ts):
 *  - vipMatch: tin từ app / người gửi ưu tiên (được vượt Không làm phiền).
 *  - detectOtp: mã OTP / mã xác thực trong thông báo (để hiện nút "Chép mã"), loại số tiền, số điện thoại, ngày giờ.
 *  - MissedTracker: đếm tin tới trong lúc Không làm phiền / tập trung / họp, tóm tắt một lần khi kết thúc.
 * Không giữ nội dung thông báo: chỉ đếm và giữ tên app.
 */

/** Gợi ý sẵn trong Cài đặt / onboarding (mặc định KHÔNG chọn: người dùng tự chọn). */
export const VIP_SUGGESTIONS = ["Teams", "Outlook", "Zalo", "Slack"] as const;

/** Chữ thường, bỏ dấu tiếng Việt (đ → d), gộp khoảng trắng: "Nguyễn  Văn Ánh" → "nguyen van anh". */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** `needle` xuất hiện như một cụm từ trọn vẹn trong `hay` (không khớp nửa chữ: "Teams" không khớp "Steamship"). */
function hasPhrase(hay: string, needle: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRe(needle)}($|[^a-z0-9])`).test(hay);
}

/**
 * Mục ưu tiên khớp thông báo (trả về mục đó) hay không. Mỗi mục là tên app ("Teams" khớp "Microsoft Teams")
 * hoặc tên người gửi (Teams/Zalo/Slack đặt tên người gửi ở tiêu đề). Không phân biệt hoa thường / dấu.
 * Không dò trong nội dung: tên được nhắc tới trong tin của người khác không làm tin đó thành ưu tiên.
 */
export function vipMatch(list: readonly string[], n: { app: string; title: string }): string | undefined {
  const app = fold(n.app), title = fold(n.title);
  for (const raw of list) {
    const v = fold(raw);
    if (v.length < 2) continue;
    if (hasPhrase(app, v) || hasPhrase(title, v)) return raw;
  }
  return undefined;
}

// ---- OTP ----

/**
 * Từ khóa mạnh (đã bỏ dấu): có ở gần một số 4–8 chữ số thì số đó là mã.
 * "code" / "verify" / "verification" đứng riêng KHÔNG đủ mạnh ("Code review … 2048 lines", "verify your address: 1234 Main Street",
 * "#verification-team … 1530"): chỉ nhận khi đi thành cụm xác thực ("verification code", "verify your account"…) hoặc sát ngay trước số (WEAK_BEFORE).
 */
const STRONG = /(^|[^a-z0-9])(otp|passcode|verif(?:y|ication|ying)[ -](?:code|pin|number)|verify (?:your |the )?(?:account|e-?mail|identity|login|log-in|sign-in|phone|device|number|code|request)|xac thuc|xac minh|2fa|one[- ]time|security code|login code|sign-in code|authentication code|confirmation code|access code|activation code|ma xac nhan|ma dang nhap|ma bao mat|ma kich hoat|mat khau mot lan)($|[^a-z0-9])/g;
/** Từ đứng ngay trước chữ "code" cho thấy đó KHÔNG phải mã xác thực ("zip code", "promo code", "error code"). */
const NOT_CODE_KIND = /(^|[^a-z0-9])(zip|postal|post|area|country|dial|dialing|promo|promotion|promotional|discount|coupon|voucher|gift|referral|invite|error|status|exit|color|colour|product|source|tracking)\s*$/;
/** "mã"/"pin" ngay trước số: "Mã: 4829", "Mã của bạn là 482913". */
const WEAK_BEFORE = /(^|[^a-z0-9])(ma|pin)( so| cua ban| cua quy khach| la)*\s*[:=]?\s*$/;
/** "code" sát ngay trước số: "Your code is 4829", "code: 4829", "Use code 4829" (cụm "zip/promo… code" bị NOT_CODE_KIND loại). */
const CODE_BEFORE = /(^|[^a-z0-9])(?:your (?:[a-z-]+ ){0,2}code(?: is)?|the code is|code(?: is)?|(?:use|enter|type|input|submit)(?: the| your)? code)\s*[:=]?\s*$/;
/** Ngay trước số mà là các từ này: không phải mã (số tài khoản, đơn hàng, điện thoại, phòng, phiên bản…). */
const NOT_BEFORE = /(^|[^a-z0-9])(stk|so tk|tai khoan|account|don hang|ma don|van don|order|tracking|hoa don|invoice|sdt|so dien thoai|dien thoai|phone|hotline|tel|so tien|amount|balance|so du|phong|room|tang|floor|pr|pull request|issue|ticket|line|dong|build|version|phien ban|nam|year)\s*[:#.]?\s*$/;
/** Đơn vị tiền ngay trước / sau số. */
const MONEY_AFTER = /^\s?(d|vnd|dong|usd|eur|k|tr|trieu|nghin|ngan|%)(?![a-z])/;
const MONEY_BEFORE = /(\$|€|£|¥|usd|vnd)\s?$/;
/**
 * Ứng viên: 4–8 chữ số liền, hoặc "123 456" / "123-456". Không dính số khác (không phải một phần số điện thoại
 * "0912 345 678", số tiền "1.250.000", ngày "16/12/2026", giờ "14:30", mã "#1234").
 */
const CANDIDATE = /(?<![\d#/:.,+$€£])(?<!\d[ .-])(\d{3}[ -]\d{3}|\d{4,8})(?!\d|[.,:/]\d|[ .-]\d)/g;
const WINDOW = 80;

/** "482913 is your code" / "482913 is the code": cụm "code" đứng ngay sau số (không còn là từ khóa mạnh tự do). */
const CODE_AFTER = /^\s*(?:is|la)\s+(?:your|the|my)\s+(?:[a-z-]+\s+){0,3}code(?![a-z0-9])/;

/** "code" sát ngay trước số và từ đứng trước nó không phải loại mã khác ("zip code", "promo code", "error code"…). */
function codeJustBefore(s: string, at: number): boolean {
  const before = s.slice(Math.max(0, at - 40), at);
  const m = CODE_BEFORE.exec(before);
  if (!m) return false;
  const ci = before.indexOf("code", m.index + m[1]!.length);
  return ci >= 0 && !NOT_CODE_KIND.test(before.slice(0, ci));
}

/** Mã OTP / mã xác thực trong chữ của thông báo (chỉ chữ số, đã bỏ khoảng trắng / gạch), hoặc undefined. */
export function detectOtp(text: string): string | undefined {
  const s = fold(text).slice(0, 2000);
  if (!s) return undefined;
  const strong: Array<[number, number]> = [];
  for (const m of s.matchAll(STRONG)) {
    const start = m.index + m[1]!.length;
    strong.push([start, start + m[2]!.length]);
  }
  for (const m of s.matchAll(CANDIDATE)) {
    const at = m.index, end = at + m[0].length;
    const before = s.slice(Math.max(0, at - 24), at), after = s.slice(end, end + 10);
    if (MONEY_AFTER.test(after) || MONEY_BEFORE.test(before) || NOT_BEFORE.test(before)) continue;
    const near = strong.some(([a, b]) => (b <= at ? at - b : a - end) <= WINDOW);
    if (near || WEAK_BEFORE.test(before) || codeJustBefore(s, at) || (CODE_AFTER.test(s.slice(end, end + 50)) && !NOT_CODE_KIND.test(before))) return m[0].replace(/\D/g, "");
  }
  return undefined;
}

/** Che mã trong chữ (kể cả dạng "123 456") sau khi hết thời gian cần dùng: "Mã 482913" → "Mã ••••••". */
export function maskOtp(text: string, code: string): string {
  if (!/^\d{4,8}$/.test(code)) return text;
  return text.replace(new RegExp(code.split("").join("[ -]?"), "g"), "•".repeat(code.length));
}

// ---- Tin bị lỡ ----

export type DndReason = "dnd" | "focus" | "meeting";
const RANK: Record<DndReason, number> = { dnd: 0, focus: 1, meeting: 2 };

/** Lý do Không làm phiền theo module đang giữ: lịch/cuộc gọi = họp, pomodoro = tập trung, còn lại = bạn tự bật. */
export function dndReason(owners: readonly string[]): DndReason {
  if (owners.includes("calendar") || owners.includes("calls")) return "meeting";
  if (owners.includes("pomodoro")) return "focus";
  return "dnd";
}

export interface MissedSummary { count: number; reason: DndReason; sources: string[]; more: number }

/**
 * Theo dõi một "đợt" Không làm phiền: observe(true) mở đợt, record() đếm tin, observe(false) đóng đợt và trả
 * tóm tắt đúng MỘT lần (nếu có tin). Lý do của đợt là lý do "nặng" nhất đã thấy (họp > tập trung > tự bật).
 */
export class MissedTracker {
  private on = false;
  private reason: DndReason = "dnd";
  private n = 0;
  private apps = new Map<string, number>();

  observe(on: boolean, reason: DndReason = "dnd"): MissedSummary | undefined {
    if (on) {
      if (!this.on) { this.on = true; this.reset(); this.reason = reason; }
      else if (RANK[reason] > RANK[this.reason]) this.reason = reason;
      return undefined;
    }
    if (!this.on) return undefined;
    this.on = false;
    const s = this.summary();
    this.reset();
    return s.count > 0 ? s : undefined;
  }

  /** Đếm một tin nếu đang trong đợt; trả true nếu đã đếm. */
  record(app: string): boolean {
    if (!this.on) return false;
    this.n++;
    const k = app.trim() || "?";
    this.apps.set(k, (this.apps.get(k) ?? 0) + 1);
    return true;
  }

  /** Số tin chờ của đợt đang mở (0 nếu không trong đợt). */
  pending(): number { return this.on ? this.n : 0; }
  active(): boolean { return this.on; }
  /** Người dùng đã xem / xóa hết: đếm lại từ 0 nhưng vẫn trong đợt. */
  clearCount(): void { this.reset(); }

  private reset() { this.n = 0; this.apps.clear(); }
  private summary(maxSources = 3): MissedSummary {
    // Map giữ thứ tự thêm vào: sort ổn định → cùng số tin thì app tới trước đứng trước.
    const ranked = [...this.apps].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    return { count: this.n, reason: this.reason, sources: ranked.slice(0, maxSources), more: Math.max(0, ranked.length - maxSources) };
  }
}

/** Chữ trên island (main tự dịch vì hoạt động chỉ mang chữ đã dịch). */
export function missedText(s: MissedSummary, lang: "vi" | "en"): { text: string; sub: string } {
  const where = lang === "en"
    ? { dnd: "on Do Not Disturb", focus: "while focusing", meeting: "during your meeting" }[s.reason]
    : { dnd: "lúc Không làm phiền", focus: "trong lúc tập trung", meeting: "trong lúc họp" }[s.reason];
  const text = lang === "en" ? `You got ${s.count} ${s.count === 1 ? "message" : "messages"} ${where}` : `Bạn có ${s.count} tin ${where}`;
  return { text, sub: s.sources.join(", ") + (s.more ? ` +${s.more}` : "") };
}

export function pendingText(n: number, lang: "vi" | "en"): string {
  return lang === "en" ? `${n} waiting` : `${n} tin chờ`;
}

/**
 * Bộ giữ hoạt động ("activity holds") — THUẦN, không import electron / renderer, không đồng hồ ẩn (`now` truyền vào).
 *
 * Nguyên tắc sản phẩm: một hoạt động người dùng ĐANG THAM GIA (hội thoại giọng nói Live, đang đọc/nhận câu trả lời, đang gõ bản nháp,
 * kéo thả, ghi âm/quay, hộp quyền chờ quyết định...) KHÔNG được bị SỰ KIỆN PHỤ (rê chuột ra, mất focus, bấm ra ngoài, thông báo tới,
 * thu gọn theo hẹn giờ, chuyển Orb, toàn màn hình...) tự kết thúc / thu gọn / ẩn. Chỉ kết thúc khi: người dùng chủ động, lỗi thật
 * (kèm thông báo), im lặng quá hạn dài (có báo trước), hoặc hệ thống buộc.
 *
 * Mỗi hoạt động đăng ký một "hold" theo lý do. `decideCollapse(holds, trigger)` là CỔNG DUY NHẤT trả lời "sự kiện này có được thu gọn island
 * không?": sự kiện tự động (auto) khi còn hold ⇒ bỏ qua; thu gọn do người dùng chủ ý hoặc do hệ thống buộc ẩn ⇒ nếu hoạt động còn cần
 * giữ trạng thái (Live) thì chuyển sang Orb/nền chứ KHÔNG ngắt. Hold không bao giờ kẹt vĩnh viễn: mỗi lý do có hạn "không còn dấu hiệu sống"
 * (`HOLD_MAX_IDLE_MS`), quá hạn thì `expire` thả và báo để nơi gọi hiện thông báo.
 */

export type HoldReason =
  /** Hội thoại giọng nói hai chiều đang mở (mic/loa/orb). */
  | "live"
  /** Trợ lý đang nghĩ/đang trả lời (stream chữ). Việc chạy ở main nên đóng island không làm mất, chỉ không nên thu giữa lúc đang xem. */
  | "reply"
  /** Giọng đọc đang phát ra loa (TTS) — sống trong cây trợ lý ở renderer: gỡ cây là cắt tiếng. */
  | "speech"
  /** Bản nháp đang gõ hoặc đang đọc chính tả. */
  | "draft"
  /** Đang kéo thả (tệp vào/ra Shelf). */
  | "drag"
  /** Đang ghi âm / quay màn hình. */
  | "capture"
  /** Hộp quyền đang chờ người dùng quyết định. */
  | "permission"
  /** Đang bấm giữ / kéo (nút chuột đang nhấn). */
  | "pointer";

export const HOLD_REASONS: readonly HoldReason[] = ["live", "reply", "speech", "draft", "drag", "capture", "permission", "pointer"];

/** Quá chừng này mà không có dấu hiệu sống (touch) thì hold bị thả có báo: "treo quá hạn an toàn" (số lớn, không phải hạn thao tác). */
export const HOLD_MAX_IDLE_MS: Readonly<Record<HoldReason, number>> = Object.freeze({
  live: 2 * 3_600_000,
  reply: 20 * 60_000,
  speech: 10 * 60_000,
  /** Tính từ lần gõ cuối: chữ bỏ dở không giữ island mở mãi (bản nháp vẫn được nhớ). */
  draft: 90_000,
  drag: 60_000,
  capture: 4.5 * 3_600_000,
  permission: 15 * 60_000,
  pointer: 30_000,
});

export interface Hold { readonly reason: HoldReason; readonly since: number; readonly touched: number }
export type Holds = readonly Hold[];
export const NO_HOLDS: Holds = Object.freeze([]) as Holds;

export const isHeld = (h: Holds, reason?: HoldReason): boolean => (reason === undefined ? h.length > 0 : h.some((x) => x.reason === reason));
export const heldReasons = (h: Holds): HoldReason[] => h.map((x) => x.reason);

/** Đăng ký (hoặc làm tươi nếu đã có) hold. Idempotent. Lý do lạ bị bỏ qua. */
export function acquire(h: Holds, reason: HoldReason, now: number): Holds {
  if (!HOLD_REASONS.includes(reason)) return h;
  const i = h.findIndex((x) => x.reason === reason);
  if (i < 0) return [...h, { reason, since: now, touched: now }];
  if (h[i]!.touched === now) return h;
  const next = [...h];
  next[i] = { ...h[i]!, touched: now };
  return next;
}

/** Dấu hiệu sống (đang gõ, đổi pha...) — làm tươi hạn treo. Không tạo hold mới. */
export function touch(h: Holds, reason: HoldReason, now: number): Holds {
  return h.some((x) => x.reason === reason) ? acquire(h, reason, now) : h;
}

export function release(h: Holds, reason: HoldReason): Holds {
  return h.some((x) => x.reason === reason) ? h.filter((x) => x.reason !== reason) : h;
}

/** Đặt hold theo cờ (tiện cho React: `sync(holds, "live", liveOn, now)`). */
export function sync(h: Holds, reason: HoldReason, on: boolean, now: number): Holds {
  return on ? acquire(h, reason, now) : release(h, reason);
}

/** Thả các hold treo quá hạn an toàn; trả danh sách lý do vừa thả để nơi gọi báo người dùng. */
export function expire(h: Holds, now: number, limits: Readonly<Record<HoldReason, number>> = HOLD_MAX_IDLE_MS): { holds: Holds; expired: HoldReason[] } {
  const keep: Hold[] = [], expired: HoldReason[] = [];
  for (const x of h) { if (now - x.touched > limits[x.reason]) expired.push(x.reason); else keep.push(x); }
  return expired.length ? { holds: keep, expired } : { holds: h, expired: [] };
}

/** Thời điểm sớm nhất cần gọi `expire` lại (null = không có hold). */
export function nextExpiryAt(h: Holds, limits: Readonly<Record<HoldReason, number>> = HOLD_MAX_IDLE_MS): number | null {
  let at: number | null = null;
  for (const x of h) { const t = x.touched + limits[x.reason] + 1; if (at === null || t < at) at = t; }
  return at;
}

/* ------------------------------------------------------------------------------------------------------------------ */

/** Sự kiện PHỤ: không phải ý định thu gọn của người dùng. Khi còn hold thì bỏ qua hoàn toàn. */
export type AutoTrigger =
  | "pointer-leave" | "pointer-out" | "outside-click" | "blur" | "hover-timeout" | "notice-end" | "watchdog" | "idle-collapse"
  | "profile-change" | "settings-change" | "notification" | "hook-update" | "display-off" | "display-change" | "pin-toggle-auto";
/** Thu gọn có chủ ý của người dùng (nút, phím tắt, khay, cử chỉ, bắt đầu chụp). */
export type UserTrigger = "hotkey" | "tray" | "gesture" | "gamepad" | "button" | "capture-start" | "background-click" | "unpin";
/** Island BUỘC phải biến mất (toàn màn hình, game, ẩn khi chụp, ghi đè theo ứng dụng): hoạt động phải đi tiếp ở Orb/nền. */
export type ForcedTrigger = "fullscreen" | "game" | "capture-hide" | "app-override";

export type CollapseTrigger = AutoTrigger | UserTrigger | ForcedTrigger | "esc";

export const AUTO_TRIGGERS: readonly AutoTrigger[] = ["pointer-leave", "pointer-out", "outside-click", "blur", "hover-timeout", "notice-end", "watchdog", "idle-collapse", "profile-change", "settings-change", "notification", "hook-update", "display-off", "display-change", "pin-toggle-auto"];
export const USER_TRIGGERS: readonly UserTrigger[] = ["hotkey", "tray", "gesture", "gamepad", "button", "capture-start", "background-click", "unpin"];
export const FORCED_TRIGGERS: readonly ForcedTrigger[] = ["fullscreen", "game", "capture-hide", "app-override"];

/**
 * - ignore:  không làm gì (đang giữ hoạt động; sự kiện phụ).
 * - collapse: thu gọn / ẩn như cũ (không có hoạt động cần giữ).
 * - to-orb:  thu island nhưng hoạt động (Live / đang đọc) VẪN CHẠY ở Orb/nền; không gỡ cây trợ lý.
 * - consume: phím Esc được hoạt động xử lý (Live tự kết thúc theo ý người dùng) — island không thu thêm.
 */
export type CollapseDecision = "ignore" | "collapse" | "to-orb" | "consume";

/**
 * Sự kiện PHỤ "chuột/focus rời island" (không phải thông báo/hook): khi đang Live mà KHÔNG ghim thì island được phép thu về Orb (Live vẫn chạy)
 * thay vì đứng mở đè lên việc người dùng. Đang ghim thì phía gọi không đưa các sự kiện này tới đây (ghim cứng không tự thu; ghim mềm bỏ ghim).
 */
export const LIVE_SOFT_TRIGGERS: readonly AutoTrigger[] = ["pointer-leave", "pointer-out", "outside-click", "blur", "hover-timeout"];
/** Các hold chỉ là "bản thân cuộc trò chuyện" (Live + đang nghĩ + đang đọc): không có gì khác (bản nháp, kéo thả, quyền chờ, ghi hình) cần island đứng yên. */
const VOICE_ONLY: readonly HoldReason[] = ["live", "reply", "speech"];

/** Hoạt động mà cây trợ lý phải còn sống (mic/loa/barge-in nằm trong đó): thu island thì sang Orb, không gỡ cây. */
const needsBackground = (h: Holds) => isHeld(h, "live") || isHeld(h, "speech");

export function decideCollapse(h: Holds, trigger: CollapseTrigger): CollapseDecision {
  if (trigger === "esc") return isHeld(h, "live") ? "consume" : "collapse";
  if ((AUTO_TRIGGERS as readonly string[]).includes(trigger)) {
    if (!isHeld(h)) return "collapse";
    // Chỉ còn cuộc trò chuyện Live (không bản nháp/kéo thả/quyền chờ...): chuột/focus rời ⇒ thu về Orb, Live tiếp tục (người dùng chạm Orb để mở lại).
    if (isHeld(h, "live") && h.every((x) => VOICE_ONLY.includes(x.reason)) && (LIVE_SOFT_TRIGGERS as readonly string[]).includes(trigger)) return "to-orb";
    return "ignore";
  }
  // Chủ ý hoặc hệ thống buộc: không ngắt; cần giữ tiếng nói thì sang Orb.
  return needsBackground(h) ? "to-orb" : "collapse";
}

/* ------------------------------------------------------------------------------------------------------------------ */

/**
 * Im lặng của hội thoại Live: KHÔNG kết thúc đột ngột sau vài chục giây. Mặc định chờ rất lâu, có báo trước và nói là tiếp tục ngay.
 * (Trước đây 3 lượt nghe không thấy tiếng ≈ 25 s là tự tắt kèm một dòng thông báo thoáng qua.)
 */
export const LIVE_IDLE_LIMIT_MS = 5 * 60_000;
export const LIVE_IDLE_WARN_MS = 45_000;

export type LiveIdle = { phase: "active" } | { phase: "warn"; secondsLeft: number } | { phase: "end" };

/** `quietMs`: đã im lặng bao lâu (không nói, không trả lời, không chạm). `limitMs` cấu hình được (đã kẹp hợp lý). */
export function liveIdle(quietMs: number, limitMs: number = LIVE_IDLE_LIMIT_MS, warnMs: number = LIVE_IDLE_WARN_MS): LiveIdle {
  const limit = clampLimit(limitMs);
  const warn = Math.min(warnMs, Math.floor(limit / 2));
  if (!(quietMs >= 0)) return { phase: "active" };
  if (quietMs >= limit) return { phase: "end" };
  if (quietMs >= limit - warn) return { phase: "warn", secondsLeft: Math.max(1, Math.ceil((limit - quietMs) / 1000)) };
  return { phase: "active" };
}
/** Giới hạn im lặng hợp lệ: 1–60 phút (0/NaN/âm → mặc định). */
export function clampLimit(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return LIVE_IDLE_LIMIT_MS;
  return Math.min(60 * 60_000, Math.max(60_000, Math.round(ms)));
}

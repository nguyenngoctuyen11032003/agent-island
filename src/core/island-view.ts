import type { Activity, ArbiterResult } from "./activity";
import type { IslandView } from "./m7-types";

/**
 * Mô hình 5 trạng thái hiển thị của island (Prompt 11.1–11.2): Ẩn · Gọn (pill) · Mở vừa · Mở rộng · Hai bong bóng.
 * Hàm THUẦN (không import electron/renderer, không timer, không đồng hồ): chỉ chọn trạng thái từ kết quả trọng tài và
 * cho biết kích thước đích + kiểu/thời lượng chuyển tiếp. Việc vẽ và chuyển động nằm ở `src/renderer/island/`.
 *
 * Luật (11.1):
 *  - Một thời điểm chỉ MỘT hoạt động chính được mở rộng; hoạt động khác thu về chip/bong bóng phụ (`secondary`, `chips`).
 *  - Hai bong bóng chỉ khi có ĐÚNG hai hoạt động đáng hiển thị, cài đặt `ui.bubbles` bật, đủ chỗ, và không có gì đang bung.
 *  - KHÔNG BAO GIỜ ẩn việc khẩn (mức 4): toàn màn hình/hồ sơ yên lặng chỉ thu việc khẩn về pill, không làm nó biến mất.
 *
 * Thứ tự quyết định (từ trên xuống, cái đầu tiên khớp thắng):
 *   ghim/mở rộng → mở vừa theo yêu cầu → toàn màn hình (khẩn: pill; còn lại: ẩn) → thông báo bung (trọng tài `notice`)
 *   → hai bong bóng → pill (hoặc ẩn khi không có gì và hồ sơ yên lặng).
 * Trạng thái: THUẦN, ĐÃ TEST; CHƯA NỐI VÀO APP (xem NOTES/island-views.md).
 */

// ---------------------------------------------------------------- Hằng số kích thước (px, lưới 8 điểm; 4 cho chi tiết nhỏ)

/**
 * Một nơi duy nhất cho kích thước island. Bề rộng/cao đều chia hết cho 4 (island đứng giữa cửa sổ nên số chẵn tránh lệch nửa điểm
 * ảnh); mở vừa/mở rộng chia hết cho 8. Ngoại lệ có chủ đích: chiều cao pill 36 (giữ diện mạo ổn định hiện có; 36 = 9 × 4).
 */
export const VIEW_SIZE = {
  pillH: 36,
  pillMin: 112,
  pillMinBusy: 152,
  pillMax: 380,
  /** Thông báo gọn (một dòng). */
  noticeW: 384,
  noticeH: 48,
  /** Khung chuẩn; thông báo xin quyền dùng chung nấc này nên bấm mở ra không đổi bề rộng. */
  panelW: 464,
  panelMinH: 152,
  panelMaxH: 464,
  permMinH: 128,
  permMaxH: 336,
  /** Khung lớn (tab cao: Trợ lý…). */
  wideW: 600,
  wideMaxH: 680,
  /** Phần màn hình tối đa khung lớn được chiếm. */
  wideScreenShare: 0.72,
  /** Chừa mép cửa sổ khi khung bị giới hạn bởi chỗ trống. */
  edge: 8,
} as const;

/** Hai bong bóng: bong bóng chính (pill nhỏ), bong bóng phụ (tròn), khe giữa. */
export const BUBBLE = {
  /** Cao bằng viên thuốc (36 ở cỡ chữ 100%); cỡ chữ lớn thì người gọi truyền `bubbleH`. Phụ và "chính chỉ có hình" là hình tròn cùng cỡ. */
  h: 36,
  secondary: 36,
  /** Bong bóng phụ rộng nhất: viên ngắn chứa hai dấu agent, ảnh bìa + ⏯ ⏭, hoặc ảnh bìa + chữ báo âm lượng khi cuộn (139 px). Theo cỡ chữ như chiều cao. */
  secondaryMax: 168,
  /** Bong bóng chính chỉ có hình tròn (vòng đếm agent). */
  round: 36,
  gap: 8,
  primaryMin: 72,
  primaryDefault: 128,
  primaryMax: 224,
  /** Chỗ trống tối thiểu để VÀO chế độ hai bong bóng, và để GIỮ nó (trễ 16 px chống nhấp nháy khi cửa sổ co giãn). */
  enterWidth: 160,
  keepWidth: 144,
} as const;

/** Thời lượng chuyển tiếp (ms): khớp DUR trong src/renderer/design/tokens.ts (có test đồng bộ). */
export const VIEW_DUR = { fast: 120, base: 220, slow: 380 } as const;

// ---------------------------------------------------------------- Kiểu

/** Người dùng đang mở island: "peek" = Mở vừa (bấm nhanh/rê ngắn), "full" = Mở rộng (rê giữ/bấm/ghim). */
export type OpenIntent = "none" | "peek" | "full";

/** Phần của kết quả trọng tài mà lõi cần (ArbiterResult và ArbiterResultM4 đều thỏa). */
export type ArbView = Pick<ArbiterResult, "primary" | "secondary" | "overflow" | "mode"> & {
  queue?: readonly Activity[];
  /** Key các hoạt động chỉ được phép hiện dạng chip (hồ sơ ngữ cảnh). */
  chips?: readonly string[];
  /** Có việc khẩn bị gộp thành cờ không nội dung (hồ sơ flag-only). */
  urgentFlag?: { count: number };
};

export interface ViewInput {
  arb: ArbView;
  /** Chỗ trống ngang (px) cho island: bề rộng cửa sổ trừ lề, hoặc vùng không bị notch che. */
  widthAvailable: number;
  /** Cài đặt `ui.bubbles`. */
  bubbles: boolean;
  /** Hồ sơ ngữ cảnh yên lặng (display hidden/edge-reveal): khi KHÔNG có hoạt động nào thì ẩn hẳn thay vì pill rỗng. */
  profileHidden?: boolean;
  /** Ứng dụng khác đang toàn màn hình. */
  fullscreen?: boolean;
  /** Đang ghim (luôn mở rộng). */
  pinned?: boolean;
  open?: OpenIntent;
  /** Người dùng bấm bong bóng phụ để đổi chính/phụ. */
  swap?: boolean;
  /** Trạng thái trước (để trễ chống nhấp nháy khi vào/ra hai bong bóng). */
  prev?: IslandView;
}

export type ViewReason =
  | "pinned" | "open-full" | "open-peek" | "peek-empty"
  | "notice" | "urgent" | "urgent-fullscreen"
  | "fullscreen" | "profile-hidden"
  | "bubbles" | "bubbles-off" | "bubbles-no-room" | "bubbles-count" | "bubbles-chip-only"
  | "pill" | "idle";

export interface ViewChoice {
  view: IslandView;
  /** Hoạt động chính (duy nhất được mở rộng). */
  primary?: Activity;
  /** Hoạt động phụ: chip ở pill/mở vừa/mở rộng, bong bóng thứ hai ở hai bong bóng. Không có khi Ẩn. */
  secondary?: Activity;
  /** Mọi hoạt động còn lại (sau primary), theo thứ tự ưu tiên, gồm cả `secondary` ở đầu nếu có. Rỗng khi Ẩn. */
  chips: Activity[];
  /** Tổng số hoạt động đáng hiển thị. */
  count: number;
  /** Số hoạt động không có chỗ hiện riêng (chấm "+N"): count − 1 − (secondary ? 1 : 0). */
  overflow: number;
  /** Có việc khẩn (mức 4 hoặc cờ khẩn) trong tập hoạt động không. */
  urgent: boolean;
  reason: ViewReason;
}

export interface ViewSize { w: number; h: number; r: number }

/** Thông tin nội dung để tính kích thước đích. Mọi trường tùy chọn. */
export interface ViewContent {
  /** Chỗ trống ngang (px). Kích thước không bao giờ vượt quá. */
  widthAvailable?: number;
  /** Chiều cao cửa sổ/màn hình còn dùng được (px). */
  heightAvailable?: number;
  /** Chiều cao nội dung đã đo (mở vừa dạng panel, mở rộng). */
  contentH?: number;
  /** Bề rộng tự nhiên đã đo của pill / bong bóng chính. */
  naturalW?: number;
  /** Bề rộng tự nhiên đã đo của bong bóng phụ (mặc định hình tròn). */
  secondaryW?: number;
  /** Phần không co được của bong bóng chính (đồng hồ, dấu agent, thư...): trần bề rộng nới theo nó. */
  fixedW?: number;
  /** Chiều cao bong bóng = chiều cao viên thuốc theo cỡ chữ (mặc định, và tối thiểu, BUBBLE.h). */
  bubbleH?: number;
  /** pill đang có hoạt động (rộng tối thiểu lớn hơn pill rỗng). */
  busy?: boolean;
  /** Bề rộng notch (px): pill không hẹp hơn notch + 120. */
  notchWidth?: number;
  /** Mở vừa dạng panel (yêu cầu quyền, nhiều dòng) thay vì thông báo một dòng. */
  panel?: boolean;
  /** Mở rộng dạng khung lớn (tab cao). */
  wide?: boolean;
}

export type TransitionKind = "near" | "far";

// ---------------------------------------------------------------- Tiện ích

const finite = (n: unknown, d: number) => (typeof n === "number" && Number.isFinite(n) ? n : d);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ceilTo = (v: number, g: number) => Math.ceil(v / g) * g;
const floorTo = (v: number, g: number) => Math.floor(v / g) * g;
const actId = (a: Activity) => `${a.moduleId}\u0000${a.key}`;

/** Việc khẩn (mức 4). */
export const isUrgent = (a: Activity | undefined): boolean => !!a && a.priority >= 4;

/** Đủ chỗ cho hai bong bóng? Có trễ: đang ở bong bóng thì giữ tới `keepWidth`, chưa thì phải đạt `enterWidth`. */
export function bubblesFit(widthAvailable: number, prev?: IslandView): boolean {
  const w = finite(widthAvailable, 0);
  return w >= (prev === "bubbles" ? BUBBLE.keepWidth : BUBBLE.enterWidth);
}

// ---------------------------------------------------------------- Chọn trạng thái

/** Gom các hoạt động của kết quả trọng tài (primary, secondary, queue), bỏ trùng, giữ thứ tự, ổn định theo mức ưu tiên giảm dần. */
function collect(arb: ArbView): Activity[] {
  const seen = new Set<string>();
  const pool: Activity[] = [];
  for (const a of [arb.primary, arb.secondary, ...(arb.queue ?? [])]) {
    if (!a) continue;
    const id = actId(a);
    if (seen.has(id)) continue;
    seen.add(id);
    pool.push(a);
  }
  // Sắp ổn định: việc khẩn nằm trong hàng đợi (kết quả không nhất quán) vẫn được đưa lên làm chính.
  return pool.map((a, i) => ({ a, i })).sort((x, y) => y.a.priority - x.a.priority || x.i - y.i).map((x) => x.a);
}

export function chooseView(input: ViewInput): ViewChoice {
  const { arb } = input;
  const pool = collect(arb);
  let primary = pool[0];
  let secondary: Activity | undefined;
  if (primary) {
    const trusted = arb.primary && actId(arb.primary) === actId(primary) && arb.secondary && actId(arb.secondary) !== actId(primary);
    // Tin phụ của trọng tài khi chính không đổi; nếu không, lấy cái kế tiếp khác module (không lặp một module hai lần).
    secondary = trusted ? arb.secondary : pool.slice(1).find((a) => a.moduleId !== primary!.moduleId);
  }
  // Người dùng đổi chính/phụ, nhưng không bao giờ hạ việc khẩn xuống dưới việc thường.
  if (input.swap && primary && secondary && !(isUrgent(primary) && !isUrgent(secondary))) [primary, secondary] = [secondary, primary];

  const ordered = pool.filter((a) => a !== primary);
  // Phụ luôn đứng đầu danh sách chip.
  const chips = secondary ? [secondary, ...ordered.filter((a) => a !== secondary)] : ordered;
  const count = Math.max(pool.length, (arb.primary ? 1 : 0) + (arb.secondary ? 1 : 0) + Math.max(0, finite(arb.overflow, 0)));
  const urgent = isUrgent(primary) || pool.some(isUrgent) || (arb.urgentFlag?.count ?? 0) > 0;

  const done = (view: IslandView, reason: ViewReason): ViewChoice => {
    if (view === "hidden") return { view, primary, chips: [], count, overflow: 0, urgent, reason };
    return { view, primary, ...(secondary ? { secondary } : {}), chips, count, overflow: Math.max(0, count - (primary ? 1 : 0) - (secondary ? 1 : 0)), urgent, reason };
  };

  const open: OpenIntent = input.pinned ? "full" : input.open ?? "none";
  if (input.pinned) return done("expanded", "pinned");
  if (open === "full") return done("expanded", "open-full");
  if (open === "peek") return primary ? done("medium", "open-peek") : done(!urgent && (input.fullscreen || input.profileHidden) ? "hidden" : "pill", "peek-empty");

  if (!primary) {
    if (urgent) return done("pill", "urgent"); // cờ khẩn không nội dung vẫn có chỗ đứng
    return input.fullscreen ? done("hidden", "fullscreen") : input.profileHidden ? done("hidden", "profile-hidden") : done("pill", "idle");
  }

  if (input.fullscreen) {
    // Toàn màn hình: chỉ việc khẩn có đường lên (thu thành pill, không tự bung che nội dung người dùng đang xem).
    return urgent ? done("pill", "urgent-fullscreen") : done("hidden", "fullscreen");
  }

  if (arb.mode === "notice") return done("medium", isUrgent(primary) ? "urgent" : "notice");

  if (secondary && count === 2) {
    const chipOnly = (a: Activity) => (arb.chips ?? []).includes(a.key);
    if (!input.bubbles) return done("pill", "bubbles-off");
    if (chipOnly(primary) || chipOnly(secondary)) return done("pill", "bubbles-chip-only");
    if (!bubblesFit(input.widthAvailable, input.prev)) return done("pill", "bubbles-no-room");
    return done("bubbles", "bubbles");
  }
  return done("pill", secondary && count > 2 ? "bubbles-count" : "pill");
}

// ---------------------------------------------------------------- Kích thước đích

/** Bề rộng tự nhiên → bề rộng pill (chia hết 4, kẹp theo chỗ trống). */
function pillSize(c: ViewContent, avail: number): ViewSize {
  const min = c.busy ? VIEW_SIZE.pillMinBusy : VIEW_SIZE.pillMin;
  let w = clamp(finite(c.naturalW, min), min, VIEW_SIZE.pillMax);
  if (c.notchWidth && c.notchWidth > 0) w = Math.max(w, c.notchWidth + 120);
  w = Math.min(ceilTo(w, 4), floorTo(avail, 4));
  return { w: Math.max(0, w), h: VIEW_SIZE.pillH, r: VIEW_SIZE.pillH / 2 };
}

/** Kích thước đích (w, h, r) của một trạng thái. Không bao giờ vượt `widthAvailable`; r ≤ min(w, h)/2. */
export function viewSize(view: IslandView, content: ViewContent = {}): ViewSize {
  const avail = Math.max(0, finite(content.widthAvailable, Infinity));
  const availH = Math.max(0, finite(content.heightAvailable, Infinity));
  const contentH = finite(content.contentH, 0);
  let s: ViewSize;
  switch (view) {
    case "hidden":
      return { w: 0, h: 0, r: 0 };
    case "pill":
      s = pillSize(content, avail);
      break;
    case "medium":
      s = content.panel
        ? { w: VIEW_SIZE.panelW, h: ceilTo(clamp(contentH, VIEW_SIZE.permMinH, VIEW_SIZE.permMaxH), 8), r: 28 }
        : { w: VIEW_SIZE.noticeW, h: VIEW_SIZE.noticeH, r: VIEW_SIZE.noticeH / 2 };
      break;
    case "expanded": {
      const wide = content.wide === true;
      const share = wide && Number.isFinite(availH) ? floorTo(Math.round(availH * VIEW_SIZE.wideScreenShare), 8) : Infinity;
      const maxH = wide ? Math.max(VIEW_SIZE.panelMaxH, Math.min(VIEW_SIZE.wideMaxH, share)) : VIEW_SIZE.panelMaxH;
      s = { w: wide ? VIEW_SIZE.wideW : VIEW_SIZE.panelW, h: ceilTo(clamp(contentH, VIEW_SIZE.panelMinH, maxH), 8), r: 32 };
      break;
    }
    case "bubbles": {
      const h = Math.max(BUBBLE.h, finite(content.bubbleH, BUBBLE.h));
      // Chữ lớn (bong bóng cao hơn) thì trần bề rộng cũng lớn theo, không cắt mất phần kèm.
      const max = (v: number) => floorTo((v * h) / BUBBLE.h, 8);
      const sec = clamp(ceilTo(finite(content.secondaryW, h), 4), h, Math.max(h, max(BUBBLE.secondaryMax)));
      const room = Number.isFinite(avail) ? avail - BUBBLE.gap - sec : Infinity;
      // Phần không co được (đồng hồ, dấu agent, thư...) rộng hơn trần thì trần theo nó: chỉ chữ được cắt "...".
      const primMax = Math.max(max(BUBBLE.primaryMax), ceilTo(finite(content.fixedW, 0), 8));
      const prim = finite(content.naturalW, BUBBLE.primaryDefault) <= h ? h : clamp(ceilTo(clamp(finite(content.naturalW, BUBBLE.primaryDefault), BUBBLE.primaryMin, primMax), 8), BUBBLE.primaryMin, Math.max(BUBBLE.primaryMin, floorTo(Math.min(room, primMax), 8)));
      s = { w: prim + BUBBLE.gap + sec, h, r: h / 2 };
      break;
    }
  }
  // Kẹp theo chỗ trống (chừa mép) và chiều cao cửa sổ; giữ lưới 8 (4 với pill).
  if (view !== "pill" && Number.isFinite(avail)) {
    const grid = view === "bubbles" ? 4 : 8;
    s = { ...s, w: Math.max(0, Math.min(s.w, floorTo(Math.max(0, avail - (view === "bubbles" ? 0 : 2 * VIEW_SIZE.edge)), grid))) };
  }
  if (Number.isFinite(availH) && view !== "pill" && view !== "bubbles") s = { ...s, h: Math.min(s.h, floorTo(availH, 8)) };
  return { ...s, r: Math.min(s.r, Math.floor(Math.min(s.w, s.h) / 2)) };
}

// ---------------------------------------------------------------- Chuyển tiếp

const RANK: Record<IslandView, number> = { hidden: 0, pill: 1, bubbles: 1, medium: 2, expanded: 3 };

/** Gần (cách nhau ≤ 1 bậc: pill↔mở vừa, mở vừa↔mở rộng, pill↔bong bóng, ẩn↔pill) hay xa (còn lại). Cùng trạng thái = gần. */
export function transitionKind(from: IslandView, to: IslandView): TransitionKind {
  return Math.abs(RANK[from] - RANK[to]) <= 1 ? "near" : "far";
}

/**
 * Thời lượng chuyển tiếp (ms): 220 (gần) đến 380 (xa); thêm `distancePx` thì nội suy 220–380 theo khoảng cách (tối đa tại 400 px);
 * giảm chuyển động: 120 ms (fade). Luôn nằm trong [120, 380].
 */
export function durationFor(from: IslandView, to: IslandView, opts: { reduced?: boolean; distancePx?: number } = {}): number {
  if (opts.reduced) return VIEW_DUR.fast;
  const kind = transitionKind(from, to);
  const base = kind === "far" ? VIEW_DUR.slow : VIEW_DUR.base;
  if (opts.distancePx === undefined) return base;
  const d = clamp(Math.abs(finite(opts.distancePx, 0)) / 400, 0, 1);
  const byDistance = Math.round(VIEW_DUR.base + (VIEW_DUR.slow - VIEW_DUR.base) * d);
  return kind === "far" ? Math.max(byDistance, VIEW_DUR.slow) : byDistance;
}

/** Khoảng cách (px) lớn nhất giữa hai kích thước (để truyền cho `durationFor`). */
export function sizeDistance(a: ViewSize, b: ViewSize): number {
  return Math.max(Math.abs(a.w - b.w), Math.abs(a.h - b.h));
}

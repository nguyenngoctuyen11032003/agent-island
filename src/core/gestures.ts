/**
 * Nhận dạng cử chỉ (M7, Prompt 11.5). LÕI THUẦN: không DOM, không đồng hồ ngầm — thời gian `t` (ms) đi kèm từng mẫu.
 *
 * Hai bộ nhận dạng:
 *  - `createWheelRecognizer`: chuỗi sự kiện `wheel` → vuốt hai ngón ngang (đổi tab), vuốt xuống (mở rộng), vuốt lên (thu),
 *    và cuộn chuột đổi âm lượng (chỉ khi rê lên khối nhạc).
 *  - `createTouchRecognizer`: pointer events của màn cảm ứng → nhấn giữ (peek), kéo xuống/lên (mở/thu), kéo ngang (đổi tab).
 *
 * Quy tắc an toàn chung:
 *  - Chỉ nhận khi con trỏ đang ở trên island (`overIsland`): cử chỉ ở nơi khác thuộc về Windows/ứng dụng khác.
 *  - Sau khi bắn một cử chỉ thì KHÓA: quán tính của touchpad Windows kéo dài ~0,3–1 giây với delta giảm dần,
 *    không khóa thì một cú vuốt bắn nhiều lần. Mở khóa khi đã im lặng đủ lâu (và qua thời gian chết tối thiểu),
 *    hoặc khi quá giới hạn cứng (không bao giờ khóa vĩnh viễn).
 *  - Mọi ngưỡng/giới hạn hữu hạn; đầu vào bất thường (NaN, vô cực) bị bỏ qua.
 *
 * Hướng cuộn phụ thuộc cài đặt "hướng cuộn" của touchpad Windows mà trình duyệt không cho biết: mặc định coi ngón tay đi
 * XUỐNG thì deltaY < 0 và ngón tay đi TRÁI thì deltaX > 0; người dùng đảo chiều được qua `reverseX`/`reverseY`.
 */

// ---------------------------------------------------------------- Kiểu

export interface WheelSample {
  /** Mili-giây đơn điệu (performance.now() hoặc event.timeStamp). */
  t: number;
  dx: number;
  dy: number;
  /** WheelEvent.deltaMode: 0 điểm ảnh, 1 dòng, 2 trang. Mặc định 0. */
  mode?: number;
  /** ctrl + cuộn = zoom (kể cả cử chỉ chụm hai ngón của touchpad): bỏ qua. */
  ctrl?: boolean;
}

export interface WheelContext {
  /** Con trỏ đang ở trên island. Sai ⇒ bỏ qua mọi thứ và quên trạng thái. */
  overIsland: boolean;
  /** Con trỏ đang ở trên khối nhạc (cho phép cuộn đổi âm lượng). */
  overMusic: boolean;
  /** Island đang mở rộng (vuốt xuống chỉ mở rộng khi đang thu; vuốt lên chỉ thu khi đang mở rộng). */
  expanded: boolean;
  /** Cài đặt gestures.touchpad: vuốt hai ngón. */
  touchpad: boolean;
  /** Cài đặt gestures.wheelVolume: cuộn đổi âm lượng. */
  wheelVolume: boolean;
  /**
   * Vuốt lên ở đây được phép thu island (con trỏ trên đầu trang hoặc dock). `false` = đang ở vùng nội dung: vuốt dọc là để cuộn,
   * không bao giờ thu (kể cả khi danh sách đã tới cuối hoặc quá ngắn để cuộn). Bỏ trống = được.
   */
  collapsible?: boolean;
}

export type GestureAction =
  | { type: "swipe-tab"; dir: 1 | -1 }
  | { type: "expand" }
  | { type: "collapse" }
  /** `delta` là phần trăm âm lượng có dấu (+ tăng). */
  | { type: "volume"; delta: number }
  | { type: "peek" };

export interface WheelConfig {
  /** Cửa sổ trượt cộng dồn delta (ms). */
  windowMs: number;
  /** Tổng |deltaX| trong cửa sổ để tính là vuốt ngang (px). */
  swipeXPx: number;
  /** Tổng |deltaY| trong cửa sổ để tính là vuốt dọc (px). */
  swipeYPx: number;
  /** Trục chính phải lớn hơn trục phụ bấy nhiêu lần. */
  dominance: number;
  /** Im lặng bấy nhiêu ms thì coi là kết thúc một lượt cử chỉ. */
  quietMs: number;
  /** Thời gian chết tối thiểu sau khi bắn. */
  minLockMs: number;
  /** Khóa tối đa (giới hạn cứng, phòng quán tính bất thường). */
  maxLockMs: number;
  reverseX: boolean;
  reverseY: boolean;
  /** Mỗi nấc âm lượng (%). */
  volumeStepPct: number;
  /** Cuộn điểm ảnh (touchpad) bao nhiêu px thì được một nấc. */
  volumePxPerStep: number;
  /** Khoảng cách tối thiểu giữa hai lần phát lệnh âm lượng (ms). */
  volumeMinIntervalMs: number;
  /** Số nấc tối đa trong một lệnh. */
  volumeMaxStepsPerAction: number;
  /** Số nấc tối đa được dồn chờ phát (chặn tích tụ vô hạn khi quay chuột cực nhanh). */
  volumePendingMax: number;
}

export const WHEEL_DEFAULTS: Readonly<WheelConfig> = {
  windowMs: 240,
  swipeXPx: 140,
  swipeYPx: 110,
  dominance: 1.6,
  quietMs: 160,
  minLockMs: 350,
  maxLockMs: 1800,
  reverseX: false,
  reverseY: false,
  volumeStepPct: 5,
  volumePxPerStep: 70,
  volumeMinIntervalMs: 45,
  volumeMaxStepsPerAction: 3,
  volumePendingMax: 6,
};

export interface WheelRecognizer {
  push(s: WheelSample, ctx: WheelContext): GestureAction | null;
  /** Phát phần âm lượng đang dồn (nếu đã qua khoảng cách tối thiểu). Gọi từ bộ hẹn giờ khi `volumePending() !== 0`. */
  flush(now: number): GestureAction | null;
  /** Số nấc âm lượng đang chờ (có dấu). */
  volumePending(): number;
  /** Ms nên đợi trước khi `flush` lần sau (0 nếu không còn gì chờ). */
  flushDelay(now: number): number;
  reset(): void;
  /** Đang trong thời gian chết sau một cử chỉ (cho test/chẩn đoán). */
  locked(): boolean;
}

// ---------------------------------------------------------------- Wheel

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Cuộn chuột có nấc (không phải touchpad)? Chuột: deltaMode dòng/trang, hoặc điểm ảnh theo bội của 100/120 không có deltaX.
 * Touchpad Windows phát deltaMode 0 với giá trị lẻ, liên tục ~60 Hz. Một mẫu "giống nấc" ngay sau mẫu touchpad (<30 ms)
 * vẫn là touchpad (cú vuốt nhanh có thể ngẫu nhiên ra đúng 100/200).
 */
export function isNotchWheel(s: Pick<WheelSample, "dx" | "dy" | "mode">, prevWasPad = false, gapMs = Infinity): boolean {
  const mode = s.mode ?? 0;
  if (mode === 1 || mode === 2) return true;
  if (s.dx !== 0) return false;
  const a = Math.abs(s.dy);
  if (a < 100 || !(a % 100 === 0 || a % 120 === 0)) return false;
  return !(prevWasPad && gapMs < 30);
}

export function createWheelRecognizer(cfgIn: Partial<WheelConfig> = {}): WheelRecognizer {
  const cfg: WheelConfig = { ...WHEEL_DEFAULTS, ...cfgIn };
  let win: Array<{ t: number; dx: number; dy: number }> = [];
  let lastT = -Infinity;
  let lastWasPad = false;
  let lockedAt: number | null = null;
  let volAcc = 0;
  let volPending = 0;
  let lastVolAt = -Infinity;

  const reset = () => { win = []; lastT = -Infinity; lastWasPad = false; lockedAt = null; volAcc = 0; volPending = 0; };

  const unlockIfDue = (t: number) => {
    if (lockedAt === null) return;
    const age = t - lockedAt;
    const quiet = t - lastT >= cfg.quietMs;
    if ((quiet && age >= cfg.minLockMs) || age >= cfg.maxLockMs) { lockedAt = null; win = []; }
  };

  const flush = (now: number): GestureAction | null => {
    if (volPending === 0 || now - lastVolAt < cfg.volumeMinIntervalMs) return null;
    const n = clamp(volPending, -cfg.volumeMaxStepsPerAction, cfg.volumeMaxStepsPerAction);
    volPending -= n;
    lastVolAt = now;
    return { type: "volume", delta: n * cfg.volumeStepPct };
  };

  const queueVolume = (steps: number, t: number): GestureAction | null => {
    volPending = clamp(volPending + steps, -cfg.volumePendingMax, cfg.volumePendingMax);
    return flush(t);
  };

  return {
    push(s, ctx) {
      if (!finite(s.t) || !finite(s.dx) || !finite(s.dy)) return null;
      if (!ctx.overIsland || s.ctrl) { reset(); return null; }
      if (s.dx === 0 && s.dy === 0) return null;
      const t = s.t;
      // Đồng hồ đi lùi (lỗi nguồn): bắt đầu lại từ đầu thay vì tính khoảng cách âm.
      if (t < lastT) reset();
      const gap = t - lastT;
      unlockIfDue(t);
      if (gap >= cfg.quietMs) { win = []; volAcc = 0; }
      const notch = isNotchWheel(s, lastWasPad, gap);
      lastT = t;
      lastWasPad = !notch;

      // --- chuột có nấc: chỉ dùng để đổi âm lượng trên khối nhạc
      if (notch) {
        if (!ctx.wheelVolume || !ctx.overMusic || s.dx !== 0 || s.dy === 0) return null;
        const mode = s.mode ?? 0;
        const per = mode === 0 ? 100 : mode === 1 ? 3 : 1;
        const n = clamp(Math.max(1, Math.round(Math.abs(s.dy) / per)), 1, cfg.volumeMaxStepsPerAction);
        return queueVolume(s.dy < 0 ? n : -n, t); // cuộn lên = tăng
      }

      // --- touchpad: dọc trên khối nhạc = âm lượng
      const volumeZone = ctx.wheelVolume && ctx.overMusic;
      if (volumeZone && Math.abs(s.dy) > Math.abs(s.dx)) {
        volAcc += -s.dy;
        const steps = Math.trunc(volAcc / cfg.volumePxPerStep);
        if (steps === 0) return null;
        volAcc -= steps * cfg.volumePxPerStep;
        return queueVolume(steps, t);
      }

      if (!ctx.touchpad || lockedAt !== null) return null;

      win.push({ t, dx: s.dx, dy: s.dy });
      const from = t - cfg.windowMs;
      while (win.length > 0 && win[0]!.t < from) win.shift();
      let sx = 0, sy = 0;
      for (const w of win) { sx += w.dx; sy += w.dy; }
      const ax = Math.abs(sx), ay = Math.abs(sy);

      let action: GestureAction | null = null;
      if (ax >= cfg.swipeXPx && ax >= cfg.dominance * ay) {
        // Ngón tay đi trái ⇒ deltaX > 0 ⇒ tab kế tiếp.
        const next = cfg.reverseX ? sx < 0 : sx > 0;
        action = { type: "swipe-tab", dir: next ? 1 : -1 };
      } else if (!volumeZone && ay >= cfg.swipeYPx && ay >= cfg.dominance * ax) {
        // Ngón tay đi xuống ⇒ deltaY < 0.
        const down = cfg.reverseY ? sy > 0 : sy < 0;
        if (down && !ctx.expanded) action = { type: "expand" };
        else if (!down && ctx.expanded && ctx.collapsible !== false) action = { type: "collapse" };
      }
      if (action) { lockedAt = t; win = []; }
      return action;
    },
    flush,
    volumePending: () => volPending,
    flushDelay: (now) => (volPending === 0 ? 0 : Math.max(0, lastVolAt + cfg.volumeMinIntervalMs - now)),
    reset,
    locked: () => lockedAt !== null,
  };
}

// ---------------------------------------------------------------- Cảm ứng

export interface PointerSample {
  /** pointerId. */
  id: number;
  /** "touch" | "pen" | "mouse". Chuột bị bỏ qua (đã có rê/nhấp/cuộn). */
  type: string;
  x: number;
  y: number;
  t: number;
}

export interface TouchContext {
  overIsland: boolean;
  expanded: boolean;
  /** Cài đặt gestures.touch. */
  touch: boolean;
  /** Kéo lên được phép thu island (ngón tay đặt xuống ở đầu trang hoặc dock). Bỏ trống = được. Xem WheelContext.collapsible. */
  collapsible?: boolean;
}

export interface TouchConfig {
  /** Giữ yên bấy nhiêu ms thì là nhấn giữ (peek). */
  holdMs: number;
  /** Nhúc nhích tối đa trong lúc giữ (px). */
  slopPx: number;
  /** Kéo dọc bấy nhiêu px thì mở/thu. */
  dragPx: number;
  /** Kéo ngang bấy nhiêu px thì đổi tab. */
  swipePx: number;
  dominance: number;
}
export const TOUCH_DEFAULTS: Readonly<TouchConfig> = { holdMs: 450, slopPx: 10, dragPx: 40, swipePx: 56, dominance: 1.5 };

export interface TouchRecognizer {
  down(p: PointerSample, ctx: TouchContext): GestureAction | null;
  move(p: PointerSample, ctx: TouchContext): GestureAction | null;
  up(p: PointerSample): GestureAction | null;
  cancel(): void;
  /** Gọi theo hẹn giờ (holdMs) để bắn peek khi đang giữ. */
  tick(now: number, ctx: TouchContext): GestureAction | null;
  /** Một ngón đang theo dõi (hook dùng để hẹn giờ tick). */
  tracking(): boolean;
  /** Cử chỉ đã bắn trong lượt này: hook nuốt cú click đi kèm. */
  consumed(): boolean;
}

export function createTouchRecognizer(cfgIn: Partial<TouchConfig> = {}): TouchRecognizer {
  const cfg: TouchConfig = { ...TOUCH_DEFAULTS, ...cfgIn };
  let cur: { id: number; x0: number; y0: number; t0: number; moved: boolean; fired: boolean } | null = null;
  const active = new Set<number>(); // các ngón đang chạm; từ hai ngón trở lên là chụm/zoom: bỏ cả lượt
  let lastConsumed = false;

  const valid = (p: PointerSample) => finite(p.x) && finite(p.y) && finite(p.t) && (p.type === "touch" || p.type === "pen");

  return {
    down(p, ctx) {
      if (!valid(p)) return null;
      active.add(p.id);
      if (active.size > 1) { cur = null; return null; }
      if (!ctx.overIsland || !ctx.touch) { cur = null; return null; }
      cur = { id: p.id, x0: p.x, y0: p.y, t0: p.t, moved: false, fired: false };
      lastConsumed = false;
      return null;
    },
    move(p, ctx) {
      if (!valid(p) || !cur || cur.id !== p.id || cur.fired || !ctx.overIsland || !ctx.touch) return null;
      const dx = p.x - cur.x0, dy = p.y - cur.y0;
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if (ax > cfg.slopPx || ay > cfg.slopPx) cur.moved = true;
      let action: GestureAction | null = null;
      if (ay >= cfg.dragPx && ay >= cfg.dominance * ax) {
        if (dy > 0 && !ctx.expanded) action = { type: "expand" };
        else if (dy < 0 && ctx.expanded && ctx.collapsible !== false) action = { type: "collapse" };
      } else if (ax >= cfg.swipePx && ax >= cfg.dominance * ay) {
        action = { type: "swipe-tab", dir: dx < 0 ? 1 : -1 }; // kéo sang trái ⇒ tab kế tiếp
      }
      if (action) { cur.fired = true; lastConsumed = true; }
      return action;
    },
    up(p) {
      active.delete(p.id);
      if (cur && cur.id === p.id) cur = null;
      return null;
    },
    cancel() { cur = null; active.clear(); },
    tick(now, ctx) {
      if (!cur || cur.fired || cur.moved || !finite(now) || !ctx.overIsland || !ctx.touch) return null;
      if (now - cur.t0 < cfg.holdMs) return null;
      cur.fired = true; lastConsumed = true;
      return { type: "peek" };
    },
    tracking: () => cur !== null && !cur.fired,
    consumed: () => lastConsumed,
  };
}
